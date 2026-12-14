// Binary framing, chunking and reassembly for live-link data channels.
// Header (11 bytes, big-endian):
//   [0]     version: WIRE_VERSION (1) — frames with an unknown version are ignored cleanly
//   [1]     type: 1 = data chunk, 2 = ping, 3 = pong
//   [2]     flags: 0 = UTF-8 JSON
//   [3..6]  msgId: uint32 (1..0xffffffff)
//   [7..8]  seq: uint16 (0..total-1)
//   [9..10] total: uint16 (1..65535)
// Every message is delivered whole at most once, or dropped completely.

export const WIRE_VERSION = 1;
export const HEADER_BYTES = 11;
export const FRAME_DATA = 1;
export const FRAME_PING = 2;
export const FRAME_PONG = 3;
export const FLAG_JSON = 0;

// Conservative fallback WebRTC SCTP chunk size when sctp.maxMessageSize is unavailable.
export const DEFAULT_CHUNK_BYTES = 16384;

const enc = new TextEncoder();
const dec = new TextDecoder();

export function encodeControl(type, id = 0) {
  const out = new Uint8Array(HEADER_BYTES);
  const dv = new DataView(out.buffer);
  out[0] = WIRE_VERSION;
  out[1] = type;
  out[2] = 0;
  dv.setUint32(3, id >>> 0, false);
  dv.setUint16(7, 0, false);
  dv.setUint16(9, 1, false);
  return out;
}

export function encodeMessage(msgId, value, maxFrameBytes = DEFAULT_CHUNK_BYTES) {
  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    return null;
  }
  if (typeof json !== 'string') return null;
  const payload = enc.encode(json);
  const maxPayload = Math.max(256, (maxFrameBytes | 0) - HEADER_BYTES);
  const total = Math.max(1, Math.ceil(payload.byteLength / maxPayload));
  if (total > 0xffff) return null;

  const frames = new Array(total);
  for (let seq = 0; seq < total; seq++) {
    const start = seq * maxPayload;
    const end = Math.min(payload.byteLength, start + maxPayload);
    const len = end - start;
    const frame = new Uint8Array(HEADER_BYTES + len);
    const dv = new DataView(frame.buffer);
    frame[0] = WIRE_VERSION;
    frame[1] = FRAME_DATA;
    frame[2] = FLAG_JSON;
    dv.setUint32(3, msgId >>> 0, false);
    dv.setUint16(7, seq, false);
    dv.setUint16(9, total, false);
    if (len > 0) frame.set(payload.subarray(start, end), HEADER_BYTES);
    frames[seq] = frame;
  }
  return frames;
}

export function decodeHeader(bytes) {
  if (!bytes || bytes.byteLength < HEADER_BYTES) return null;
  if (bytes[0] !== WIRE_VERSION) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, HEADER_BYTES);
  return {
    version: bytes[0],
    type: bytes[1],
    flags: bytes[2],
    msgId: dv.getUint32(3, false),
    seq: dv.getUint16(7, false),
    total: dv.getUint16(9, false),
  };
}

export function createReassembler({ maxPartialAgeMs = 10000, maxSeenIds = 512, maxPartials = 64 } = {}) {
  const partials = new Map();
  const seen = new Set();
  const seenOrder = [];

  function remember(msgId) {
    if (seen.has(msgId)) return;
    seen.add(msgId);
    seenOrder.push(msgId);
    if (seenOrder.length > maxSeenIds) {
      const old = seenOrder.shift();
      seen.delete(old);
    }
  }

  function prune(now) {
    for (const [id, entry] of partials) {
      if (now - entry.at > maxPartialAgeMs) partials.delete(id);
    }
    while (partials.size > maxPartials) {
      const oldestKey = partials.keys().next().value;
      if (oldestKey === undefined) break;
      partials.delete(oldestKey);
    }
  }

  function decodePayload(flags, bytes) {
    if (flags !== FLAG_JSON) return { ok: false, value: undefined };
    try {
      return { ok: true, value: JSON.parse(dec.decode(bytes)) };
    } catch {
      return { ok: false, value: undefined };
    }
  }

  function push(raw, now = Date.now()) {
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    const h = decodeHeader(bytes);
    if (!h) return null;
    if (h.type === FRAME_PING || h.type === FRAME_PONG) {
      return { kind: h.type === FRAME_PING ? 'ping' : 'pong', id: h.msgId };
    }
    if (h.type !== FRAME_DATA) return null;
    if (h.total === 0 || h.seq >= h.total) return null;
    if (seen.has(h.msgId)) return null;

    const body = bytes.subarray(HEADER_BYTES);

    // Fast path for single-frame messages.
    if (h.total === 1 && h.seq === 0) {
      remember(h.msgId);
      const parsed = decodePayload(h.flags, body);
      return parsed.ok ? { kind: 'message', id: h.msgId, value: parsed.value } : null;
    }

    if (partials.size > 0) prune(now);

    let entry = partials.get(h.msgId);
    if (!entry) {
      entry = {
        flags: h.flags,
        total: h.total,
        count: 0,
        bytes: 0,
        chunks: new Array(h.total),
        at: now,
      };
      partials.set(h.msgId, entry);
    } else if (entry.total !== h.total || entry.flags !== h.flags) {
      partials.delete(h.msgId);
      return null;
    }

    if (entry.chunks[h.seq]) return null;
    // Copy slice so retaining the chunk does not pin an underlying larger buffer.
    const copy = new Uint8Array(body.byteLength);
    copy.set(body);
    entry.chunks[h.seq] = copy;
    entry.count++;
    entry.bytes += copy.byteLength;
    entry.at = now;

    if (entry.count < entry.total) return null;

    partials.delete(h.msgId);
    remember(h.msgId);

    const whole = new Uint8Array(entry.bytes);
    let offset = 0;
    for (let i = 0; i < entry.total; i++) {
      whole.set(entry.chunks[i], offset);
      offset += entry.chunks[i].byteLength;
    }
    const parsed = decodePayload(entry.flags, whole);
    return parsed.ok ? { kind: 'message', id: h.msgId, value: parsed.value } : null;
  }

  function clear() {
    partials.clear();
  }

  function reset() {
    partials.clear();
    seen.clear();
    seenOrder.length = 0;
  }

  return { push, clear, reset, pendingCount: () => partials.size };
}
