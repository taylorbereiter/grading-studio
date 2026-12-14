// Direct browser-to-browser WebRTC data channel between a teacher's own signed-in devices.
// Handshake (offers, answers and trickle ICE candidates) is exchanged through one small file
// in the teacher's private Drive appDataFolder via google-request.js (gsync). No server,
// no TURN relay, and no modifications to grading-studio-sync.json.
//
// Security by construction:
//   - The handshake file lives in the signed-in Google account's private appDataFolder
//     (drive.appdata scope). A browser signed in to a different Google account has a
//     separate appDataFolder and cannot read or write SDP or DTLS fingerprints here.
//   - Only peers discovered in this account's appDataFolder with valid endpoint IDs
//     (<devId>:<tabId>), matching protocol version, and verified DTLS fingerprints can
//     open a channel and deliver messages.
//
// Seam for callers:
//   start()        - begin connecting when signed in and visible
//   stop()         - close channels, clear timers/listeners, state -> 'off'
//   send(message)  - send any JSON-serialisable value; returns true if a direct link is up
//   onMessage(fn)  - subscribe to whole received messages; returns unsubscribe fn
//   state()        - 'off' | 'connecting' | 'direct' | 'none'
//   onState(fn)    - subscribe to state changes; returns unsubscribe fn

import { G, GOK, gcid, gAuto, gLive, G_REDIRECT, onGoogle } from './google.js';
import { gsync } from './google-request.js';
import { devId, TAB } from '../shared/tabs.js';
import { sampleOn } from '../app/sample.js';
import {
  WIRE_VERSION,
  DEFAULT_CHUNK_BYTES,
  FRAME_PING,
  FRAME_PONG,
  encodeControl,
  encodeMessage,
  createReassembler,
} from './live-link-wire.js';

export const SIGNAL_FILE_NAME = 'grading-studio-signal.json';
export const SIGNAL_VERSION = 1;
export { WIRE_VERSION };

// Only the teacher's devices and Drive participate. No public STUN service.
// Never add TURN relays here.
export const ALLOW_PUBLIC_STUN = false;
export const PUBLIC_STUN_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

const SIGNAL_APP = 'Grading Studio live-link';
const CHANNEL_LABEL = 'gs-live';
const ENDPOINT_RE = /^[A-Za-z0-9_-]{2,40}:[A-Za-z0-9_-]{1,20}$/;

const DEFAULTS = {
  // Drive request rate limit & ceilings: serialized, non-overlapping, <= 4 req/s per tab.
  minDriveGapMs: 250,
  maxReqsPerAttempt: 24,
  pollNegotiatingMs: 250,
  pollConnectingMs: 300,
  pollIdleConnectMs: 1200,
  // Zero Drive polling while direct or hidden.
  pollDirectMs: 0,
  // Exceeds lone-tab probe interval (15 s) + handshake so a late joiner never gives up before the lone tab wakes.
  connectWindowMs: 22000,
  // Lone visible tab reads Drive at most once per 15.2 s (<= 4 req/min, 0 writes while alone).
  backoffStepsMs: [15200],
  // Minimum interval between effective poke() calls so callers cannot spin Drive.
  pokeCooldownMs: 5000,
  // Multi-second ICE gather wait with immediate early exit on 'complete' + trickle for late candidates.
  iceGatherTimeoutMs: 2500,
  trickleFlushMs: 250,
  lanAttemptTimeoutMs: 5000,
  peerActiveMs: 45000,
  signalTtlMs: 60000,
  probeTimeoutMs: 600,
  // SCTP chunk size negotiated up to 64 KB via pc.sctp.maxMessageSize, conservative 16 KB fallback.
  chunkBytes: 65536,
  fallbackChunkBytes: DEFAULT_CHUNK_BYTES,
  // Strict per-peer memory bound under backpressure.
  highWaterBytes: 512 * 1024,
  lowWaterBytes: 128 * 1024,
  maxQueuedBytes: 2 * 1024 * 1024,
  allowPublicStun: ALLOW_PUBLIC_STUN,
};

function makeGen() {
  try {
    const a = new Uint32Array(2);
    crypto.getRandomValues(a);
    return a[0].toString(36) + a[1].toString(36);
  } catch {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
}

function isValidEndpointId(id) {
  return typeof id === 'string' && ENDPOINT_RE.test(id);
}

function devOfEndpoint(id) {
  const i = id.indexOf(':');
  return i > 0 ? id.slice(0, i) : id;
}

function emptyDoc() {
  return { app: SIGNAL_APP, v: SIGNAL_VERSION, peers: {}, sig: {} };
}

function normalizeDoc(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { doc: emptyDoc(), corrupt: true, incompatible: false };
  if (raw.app !== SIGNAL_APP) return { doc: emptyDoc(), corrupt: true, incompatible: false };
  if (raw.v !== SIGNAL_VERSION) return { doc: emptyDoc(), corrupt: false, incompatible: true };
  const peers = raw.peers && typeof raw.peers === 'object' && !Array.isArray(raw.peers) ? { ...raw.peers } : {};
  const sig = raw.sig && typeof raw.sig === 'object' && !Array.isArray(raw.sig) ? { ...raw.sig } : {};
  return { doc: { app: SIGNAL_APP, v: SIGNAL_VERSION, peers, sig }, corrupt: false, incompatible: false };
}

function parseRetryAfterMs(headerVal, now, streak) {
  const fallback = Math.min(60000, 1000 * Math.pow(2, Math.min(streak, 6)));
  if (!headerVal) return fallback;
  const trimmed = String(headerVal).trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (Number.isFinite(secs) && secs >= 0) return Math.min(120000, Math.max(250, Math.ceil(secs * 1000)));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(120000, Math.max(250, dateMs - now));
  }
  return fallback;
}

function toArrayBuffer(data) {
  if (data instanceof ArrayBuffer) return Promise.resolve(data);
  if (ArrayBuffer.isView(data)) {
    return Promise.resolve(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.arrayBuffer();
  return Promise.resolve(null);
}

function isValidSdp(sdp) {
  return typeof sdp === 'string' && sdp.length >= 16 && sdp.startsWith('v=0');
}

export function createLiveLink(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const request = cfg.gsync || gsync;
  const getDevId = cfg.devId || devId;
  const getTabId = cfg.tabId || (() => TAB);
  const isSample = cfg.sampleOn || sampleOn;
  const isSignedIn = cfg.isSignedIn || (() => !!G.email);
  const canAuth = cfg.canAuth || (() => GOK && !!gcid());
  const canSignalAuth = cfg.canSignalAuth || (() => {
    if (G.quiet) return false;
    // Never call gToken(false) on iOS/standalone when no live token exists: it redirects the page.
    if (G_REDIRECT && !gLive()) return false;
    return gLive() || gAuto();
  });
  const subscribeGoogle = cfg.onGoogle || onGoogle;
  const nowFn = cfg.now || (() => Date.now());
  const isVisible = cfg.isVisible || (() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  const isOnline = cfg.isOnline || (() => typeof navigator === 'undefined' || navigator.onLine !== false);

  let started = false;
  let curState = 'off';
  let myDevId = '';
  let myId = '';
  let myGen = '';
  let msgSeq = 0;
  let pingSeq = 0;

  let fileId = null;
  let fileVer = null;
  let lastDoc = null;
  let createdByMe = false;
  let writeChain = Promise.resolve();

  // Sequential, rate-capped Drive request gate (never overlaps, <= 4 req/s).
  let driveChain = Promise.resolve();
  let lastDriveAt = 0;
  let retryAfterUntil = 0;
  let rateLimitStreak = 0;
  let attemptReqs = 0;

  let pollTimer = null;
  let connectDeadline = 0;
  let directSettleUntil = 0;
  let sawMultiFile = false;
  let backoffIdx = 0;
  let idlePolls = 0;
  let tickBusy = false;
  let tickQueued = false;
  let lastPresenceAt = 0;
  let lastPokeAt = 0;

  // peerId (endpointId) -> PeerEntry
  const peers = new Map();
  // Recently dropped peers waiting for fast reconnect without presence clobber.
  const reconnectPeers = new Map();
  // Peer endpoint+gen pairs that already failed to connect so a dead tab's stale entry doesn't re-trigger connecting.
  const deadPeerGens = new Map();
  // Last offer gen we already answered per peer, so a dropped channel never re-answers a stale offer.
  const answeredOfferGens = new Map();
  // Pre-gathered standby LAN offer created in parallel with initial Drive discovery.
  let standbyOffer = null;
  const msgListeners = new Set();
  const stateListeners = new Set();
  let unsubGoogle = null;
  let boundEvents = false;

  const metrics = {
    driveReads: 0,
    driveWrites: 0,
    driveLists: 0,
    driveConflicts: 0,
    driveRateLimits: 0,
    messagesSent: 0,
    messagesReceived: 0,
    messagesDropped: 0,
    trickleSent: 0,
    trickleApplied: 0,
  };

  function setState(next) {
    if (curState === next) return;
    curState = next;
    for (const fn of stateListeners) {
      try { fn(curState); } catch (e) { console.error(e); }
    }
  }

  function hasOpenPeer() {
    for (const p of peers.values()) {
      if (p.dc && p.dc.readyState === 'open') return true;
    }
    return false;
  }

  function hasNegotiatingPeer() {
    for (const p of peers.values()) {
      if (!p.closed && p.state !== 'open') return true;
    }
    return false;
  }

  function isSettledDirect() {
    return hasOpenPeer() && !hasNegotiatingPeer() && nowFn() >= directSettleUntil;
  }

  function enterConnecting() {
    attemptReqs = 0;
    backoffIdx = 0;
    idlePolls = 0;
    connectDeadline = nowFn() + cfg.connectWindowMs;
    setState('connecting');
  }

  function enterNone() {
    const now = nowFn();
    // Only blacklist peers that were previously open, dropped, and failed to reconnect — so a dead tab's
    // lingering Drive entry cannot pull us back into 'connecting', without blinding us to a slow new peer.
    for (const [rid, info] of reconnectPeers) {
      if (info && info.gen) deadPeerGens.set(rid, { gen: info.gen, at: now });
    }
    for (const [pid, p] of peers) {
      if (p.state !== 'open') closePeer(pid);
    }
    reconnectPeers.clear();
    setState('none');
    backoffIdx = Math.min(backoffIdx + 1, cfg.backoffStepsMs.length - 1);
  }

  function recomputeState() {
    if (!started || !canRun()) {
      setState('off');
      return;
    }
    if (hasOpenPeer()) {
      backoffIdx = 0;
      if (isSettledDirect()) {
        attemptReqs = 0;
        clearPoll();
      }
      setState('direct');
      return;
    }
    if (curState === 'direct') {
      enterConnecting();
      return;
    }
    if (curState === 'off') {
      enterConnecting();
    }
  }

  function canRun() {
    if (!started) return false;
    if (isSample()) return false;
    if (!isSignedIn()) return false;
    if (!canAuth()) return false;
    if (typeof RTCPeerConnection === 'undefined') return false;
    return true;
  }

  function canSignal() {
    if (!canRun()) return false;
    if (!isVisible()) return false;
    if (!isOnline()) return false;
    if (!canSignalAuth()) return false;
    return true;
  }

  function clearPoll() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function schedulePoll(delayMs) {
    clearPoll();
    if (!started || !canRun() || !isVisible()) return;
    if (curState === 'none' && cfg.externalWatch) return;
    if (isSettledDirect() && cfg.pollDirectMs <= 0) return;
    const now = nowFn();
    const waitForRate = retryAfterUntil > now ? retryAfterUntil - now : 0;
    const actualDelay = Math.max(0, delayMs, waitForRate);
    pollTimer = setTimeout(() => {
      pollTimer = null;
      runTick();
    }, actualDelay);
  }

  function nextPollDelay() {
    if (isSettledDirect()) return cfg.pollDirectMs;
    if (hasNegotiatingPeer() || reconnectPeers.size > 0) return cfg.pollNegotiatingMs;
    if (curState === 'none') {
      const idx = Math.min(backoffIdx, cfg.backoffStepsMs.length - 1);
      const base = cfg.backoffStepsMs[idx];
      return base + Math.floor(Math.random() * Math.min(500, base * 0.05));
    }
    if (idlePolls <= 4) return cfg.pollConnectingMs;
    return Math.min(cfg.pollIdleConnectMs, cfg.pollConnectingMs + (idlePolls - 4) * 150);
  }

  // --- Rate-limited, serialized Drive signaling helpers ---

  function driveFetch(url, opt = {}) {
    const task = async () => {
      if (!canSignal()) throw Object.assign(new Error('signaling paused'), { why: 'paused' });
      const now = nowFn();
      if (retryAfterUntil > now) {
        throw Object.assign(new Error('rate limited'), { why: 'ratelimit', status: 429 });
      }
      if (!hasOpenPeer() && attemptReqs >= cfg.maxReqsPerAttempt) {
        throw Object.assign(new Error('attempt request ceiling reached'), { why: 'ceiling' });
      }
      const gap = cfg.minDriveGapMs - (now - lastDriveAt);
      if (gap > 0) {
        await new Promise(r => setTimeout(r, gap));
        if (!canSignal()) throw Object.assign(new Error('signaling paused'), { why: 'paused' });
      }
      lastDriveAt = nowFn();
      attemptReqs++;
      try {
        const res = await request(url, opt, false);
        rateLimitStreak = 0;
        return res;
      } catch (e) {
        if (e && (e.status === 429 || e.status === 403)) {
          metrics.driveRateLimits++;
          rateLimitStreak++;
          const delay = parseRetryAfterMs(e.retryAfter, nowFn(), rateLimitStreak) + Math.random() * 500;
          retryAfterUntil = Math.max(retryAfterUntil, nowFn() + delay);
        }
        throw e;
      }
    };
    const p = driveChain.then(task, task);
    driveChain = p.catch(() => {});
    return p;
  }

  async function findSignalFile() {
    metrics.driveLists++;
    const q = encodeURIComponent("name='" + SIGNAL_FILE_NAME + "' and trashed=false");
    const r = await driveFetch(
      'files?spaces=appDataFolder&orderBy=createdTime&fields=files(id,version)&q=' + q,
      {},
    );
    const data = await r.json();
    const list = Array.isArray(data && data.files) ? data.files : [];
    if (!list.length) return null;
    return { id: list[0].id, ver: list[0].version != null ? String(list[0].version) : null, count: list.length };
  }

  async function readSignalDoc({ forceRelist = false, retry404 = true } = {}) {
    if (!fileId || forceRelist) {
      const found = await findSignalFile();
      if (!found) {
        fileId = null;
        fileVer = null;
        lastDoc = null;
        return { doc: emptyDoc(), ver: null, exists: false, incompatible: false };
      }
      if (fileId && found.id !== fileId) {
        // Converge to the oldest canonical file when two devices created one at the same instant.
        lastPresenceAt = 0;
      }
      if (found.count > 2) {
        sawMultiFile = true;
      }
      createdByMe = false;
      fileId = found.id;
      if (found.ver != null) fileVer = found.ver;
    }
    try {
      metrics.driveReads++;
      const r = await driveFetch('files/' + fileId + '?alt=media', {});
      const etag = r.headers && r.headers.get ? r.headers.get('ETag') : null;
      const v = etag ? etag.replace(/^"|"$/g, '') : fileVer;
      const text = await r.text();
      if (v != null) fileVer = v;
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      const { doc, incompatible } = normalizeDoc(parsed);
      if (!incompatible) lastDoc = doc;
      return { doc, ver: v, exists: true, incompatible };
    } catch (e) {
      if (e && e.status === 404) {
        fileId = null;
        fileVer = null;
        lastDoc = null;
        // Re-list once so we adopt a newly recreated canonical file if another peer already created it.
        if (retry404) return readSignalDoc({ forceRelist: true, retry404: false });
        return { doc: emptyDoc(), ver: null, exists: false, incompatible: false };
      }
      throw e;
    }
  }

  function pruneDoc(doc, now) {
    const ttl = cfg.signalTtlMs;
    for (const [id, p] of Object.entries(doc.peers)) {
      if (id === myId) continue;
      if (!p || typeof p !== 'object' || typeof p.at !== 'number' || now - p.at > ttl) {
        delete doc.peers[id];
      }
    }
    for (const [k, s] of Object.entries(doc.sig)) {
      if (!s || typeof s !== 'object' || typeof s.at !== 'number' || now - s.at > ttl) {
        delete doc.sig[k];
      }
    }
  }

  function updateSignalDoc(mutator, { baseDoc = null, baseVer = null, knownMissing = false } = {}) {
    const run = async () => {
      let useBase = baseDoc;
      let useVer = baseVer;
      let useMissing = knownMissing;
      for (let attempt = 0; attempt < 3; attempt++) {
        const now = nowFn();
        let doc, ver, exists, incompatible = false;
        if (useBase && fileId) {
          ({ doc, incompatible } = normalizeDoc(useBase));
          ver = useVer != null ? useVer : fileVer;
          exists = true;
          useBase = null;
          useVer = null;
        } else if (useMissing && !fileId) {
          doc = emptyDoc();
          ver = null;
          exists = false;
          useMissing = false;
        } else {
          ({ doc, ver, exists, incompatible } = await readSignalDoc());
        }
        if (incompatible) return doc;
        pruneDoc(doc, now);
        const changed = mutator(doc, now);
        if (changed === false) return doc;
        const body = JSON.stringify(doc);

        if (exists && fileId) {
          metrics.driveWrites++;
          try {
            const r = await driveFetch(
              'https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=media&fields=id,version',
              { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body },
            );
            let nextVer = null;
            try {
              const j = await r.json();
              if (j && j.version != null) nextVer = String(j.version);
            } catch {}
            if (nextVer != null) fileVer = nextVer;
            lastDoc = doc;
            if (ver != null && nextVer != null && Number(nextVer) > Number(ver) + 1) {
              metrics.driveConflicts++;
              sawMultiFile = true;
            }
            return doc;
          } catch (e) {
            if (e && e.status === 404) {
              fileId = null;
              fileVer = null;
              lastDoc = null;
              continue;
            }
            throw e;
          }
        }

        // Create the signal file for the first time.
        const fd = new FormData();
        fd.append('metadata', new Blob([JSON.stringify({ name: SIGNAL_FILE_NAME, parents: ['appDataFolder'] })], { type: 'application/json' }));
        fd.append('file', new Blob([body], { type: 'application/json' }));
        metrics.driveWrites++;
        const r = await driveFetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,version',
          { method: 'POST', body: fd },
        );
        const j = await r.json();
        fileId = j.id;
        fileVer = j.version != null ? String(j.version) : '1';
        lastDoc = doc;
        createdByMe = true;
        return doc;
      }
      throw new Error('live-link signal write failed');
    };
    const p = writeChain.then(run, run);
    writeChain = p.catch(() => {});
    return p;
  }

  // --- Peer connection, trickle ICE & data channel management ---

  function closeStandbyOffer() {
    if (!standbyOffer) return;
    const s = standbyOffer;
    standbyOffer = null;
    s.cancelled = true;
    try { s.dc.close(); } catch {}
    try { s.pc.close(); } catch {}
  }

  function prepareStandbyOffer() {
    if (standbyOffer || typeof RTCPeerConnection === 'undefined') return;
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      const dc = pc.createDataChannel(CHANNEL_LABEL, { ordered: true });
      dc.binaryType = 'arraybuffer';
      const entry = { pc, dc, cancelled: false, sdpSnapshotted: false, lateIce: [], ready: null };
      pc.addEventListener('icecandidate', e => {
        if (entry.cancelled || !e.candidate || !e.candidate.candidate) return;
        if (!entry.sdpSnapshotted) return;
        entry.lateIce.push({
          candidate: e.candidate.candidate,
          sdpMid: e.candidate.sdpMid,
          sdpMLineIndex: e.candidate.sdpMLineIndex,
        });
      });
      entry.ready = (async () => {
        const offer = await pc.createOffer();
        if (entry.cancelled) return null;
        await pc.setLocalDescription(offer);
        await waitIceGather(pc);
        if (entry.cancelled || !pc.localDescription) return null;
        entry.sdpSnapshotted = true;
        return pc.localDescription.sdp;
      })().catch(() => null);
      standbyOffer = entry;
    } catch {}
  }

  function closePeer(peerId) {
    const p = peers.get(peerId);
    if (!p) return;
    peers.delete(peerId);
    p.closed = true;
    if (p.lanTimer) { clearTimeout(p.lanTimer); p.lanTimer = null; }
    if (p.probeTimer) { clearTimeout(p.probeTimer); p.probeTimer = null; }
    if (p.drainTimer) { clearTimeout(p.drainTimer); p.drainTimer = null; }
    if (p.trickleTimer) { clearTimeout(p.trickleTimer); p.trickleTimer = null; }
    p.sendQueue.length = 0;
    p.queuedBytes = 0;
    p.pendingTrickle.length = 0;
    p.reassembler.clear();
    if (p.dc) {
      p.dc.onopen = p.dc.onclose = p.dc.onerror = p.dc.onmessage = p.dc.onbufferedamountlow = null;
      try { p.dc.close(); } catch {}
      p.dc = null;
    }
    if (p.pc) {
      p.pc.oniceconnectionstatechange = p.pc.onconnectionstatechange = p.pc.ondatachannel = p.pc.onicegatheringstatechange = p.pc.onicecandidate = null;
      try { p.pc.close(); } catch {}
      p.pc = null;
    }
  }

  function closeAllPeers() {
    closeStandbyOffer();
    for (const id of [...peers.keys()]) closePeer(id);
  }

  function maxFrameForPeer(peer) {
    const sctpMax = peer.pc && peer.pc.sctp && peer.pc.sctp.maxMessageSize;
    if (typeof sctpMax === 'number' && sctpMax > 1024) {
      return Math.min(cfg.chunkBytes, sctpMax);
    }
    return cfg.fallbackChunkBytes;
  }

  function drainPeer(peer) {
    if (peer.closed || !peer.dc || peer.dc.readyState !== 'open') return;
    while (peer.sendQueue.length > 0) {
      if (peer.dc.bufferedAmount > cfg.highWaterBytes) {
        if (!peer.drainTimer) {
          // Fallback timer in case bufferedamountlow does not fire on a browser build.
          peer.drainTimer = setTimeout(() => {
            peer.drainTimer = null;
            drainPeer(peer);
          }, 25);
        }
        return;
      }
      const frame = peer.sendQueue.shift();
      peer.queuedBytes = Math.max(0, peer.queuedBytes - frame.byteLength);
      try {
        peer.dc.send(frame);
      } catch {
        // Channel broke mid-drain; drop remaining queued frames to avoid partial messages.
        peer.sendQueue.length = 0;
        peer.queuedBytes = 0;
        handlePeerDrop(peer);
        return;
      }
    }
    if (peer.drainTimer) {
      clearTimeout(peer.drainTimer);
      peer.drainTimer = null;
    }
  }

  function enqueueFramesForPeer(peer, frames) {
    if (peer.closed || !peer.dc || peer.dc.readyState !== 'open') return false;
    let totalBytes = 0;
    for (let i = 0; i < frames.length; i++) totalBytes += frames[i].byteLength;

    // Never enqueue a partial message or grow memory beyond maxQueuedBytes.
    if (peer.queuedBytes + totalBytes > cfg.maxQueuedBytes) {
      metrics.messagesDropped++;
      return false;
    }

    // Fast path when queue is empty and SCTP buffer has headroom.
    if (peer.sendQueue.length === 0) {
      let i = 0;
      for (; i < frames.length; i++) {
        if (peer.dc.bufferedAmount > cfg.highWaterBytes) break;
        if (peer.dc.readyState !== 'open') {
          handlePeerDrop(peer);
          return false;
        }
        try {
          peer.dc.send(frames[i]);
        } catch {
          handlePeerDrop(peer);
          return false;
        }
      }
      for (; i < frames.length; i++) {
        peer.sendQueue.push(frames[i]);
        peer.queuedBytes += frames[i].byteLength;
      }
      if (peer.sendQueue.length > 0 && !peer.drainTimer) {
        peer.drainTimer = setTimeout(() => {
          peer.drainTimer = null;
          drainPeer(peer);
        }, 25);
      }
      return true;
    }

    for (let i = 0; i < frames.length; i++) {
      peer.sendQueue.push(frames[i]);
      peer.queuedBytes += frames[i].byteLength;
    }
    drainPeer(peer);
    return true;
  }

  function sendPing(peer) {
    if (peer.closed || !peer.dc || peer.dc.readyState !== 'open') return;
    if (peer.probeTimer) return;
    const id = (++pingSeq) >>> 0 || 1;
    peer.probeId = id;
    try {
      peer.dc.send(encodeControl(FRAME_PING, id));
    } catch {
      handlePeerDrop(peer);
      return;
    }
    peer.probeTimer = setTimeout(() => {
      peer.probeTimer = null;
      if (!peer.closed && peer.probeId === id) {
        handlePeerDrop(peer);
      }
    }, cfg.probeTimeoutMs);
  }

  function handlePeerDrop(peer) {
    if (peer.closed) return;
    const peerId = peer.id;
    const wasOpen = peer.wasOpen;
    const lastRemoteGen = peer.remotePeerGen || peer.remoteGen;
    closePeer(peerId);
    recomputeState();
    if (!started || !canRun()) return;
    if (wasOpen) {
      enterConnecting();
      if (myId < peerId) {
        // Offerer immediately issues a fresh offer (toGen: null) using cached lastDoc to avoid an extra read RTT.
        reconnectPeers.set(peerId, { since: nowFn(), gen: lastRemoteGen });
        startOffer(peerId, null, false, lastDoc, fileVer).catch(() => {});
        schedulePoll(cfg.pollNegotiatingMs);
      } else {
        // Answerer polls for the offerer's fresh offer; falls back to presence refresh if none arrives.
        reconnectPeers.set(peerId, { since: nowFn(), gen: lastRemoteGen });
        lastPresenceAt = nowFn();
        schedulePoll(cfg.pollNegotiatingMs);
      }
    } else if (!hasOpenPeer()) {
      schedulePoll(nextPollDelay());
    }
  }

  function attachChannel(peer, dc) {
    if (peer.closed) {
      try { dc.close(); } catch {}
      return;
    }
    peer.dc = dc;
    dc.binaryType = 'arraybuffer';
    try { dc.bufferedAmountLowThreshold = cfg.lowWaterBytes; } catch {}

    dc.onopen = () => {
      if (peer.closed) return;
      peer.wasOpen = true;
      peer.state = 'open';
      reconnectPeers.delete(peer.id);
      if (peer.trickleTimer) { clearTimeout(peer.trickleTimer); peer.trickleTimer = null; }
      peer.pendingTrickle.length = 0;
      closeStandbyOffer();
      if (peer.lanTimer) { clearTimeout(peer.lanTimer); peer.lanTimer = null; }
      if (sawMultiFile && directSettleUntil === 0) {
        // 3+ simultaneous devices/tabs raced at startup: allow one brief post-open window to pick up late peers, then 0 polling.
        directSettleUntil = nowFn() + 1500;
        sawMultiFile = false;
      }
      recomputeState();
      // Zero polling once all peers are open and settled (unless caller configured pollDirectMs > 0).
      if (!isSettledDirect()) schedulePoll(cfg.pollNegotiatingMs);
      else if (cfg.pollDirectMs > 0) schedulePoll(cfg.pollDirectMs);
    };

    dc.onbufferedamountlow = () => {
      drainPeer(peer);
    };

    dc.onclose = () => {
      handlePeerDrop(peer);
    };

    dc.onerror = () => {
      if (dc.readyState !== 'open') handlePeerDrop(peer);
    };

    dc.onmessage = ev => {
      if (peer.closed) return;
      toArrayBuffer(ev.data).then(ab => {
        if (!ab || peer.closed) return;
        const item = peer.reassembler.push(ab, nowFn());
        if (!item) return;
        if (item.kind === 'ping') {
          try {
            if (peer.dc && peer.dc.readyState === 'open') {
              peer.dc.send(encodeControl(FRAME_PONG, item.id));
            }
          } catch {}
          return;
        }
        if (item.kind === 'pong') {
          if (peer.probeId === item.id && peer.probeTimer) {
            clearTimeout(peer.probeTimer);
            peer.probeTimer = null;
          }
          return;
        }
        if (item.kind === 'message') {
          metrics.messagesReceived++;
          for (const fn of msgListeners) {
            try { fn(item.value, { from: peer.id }); } catch (e) { console.error(e); }
          }
        }
      });
    };
  }

  // Multi-second ICE gather wait with immediate early exit once gathering completes.
  // Any candidates that still arrive after iceGatherTimeoutMs are published via trickle ICE.
  function waitIceGather(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        pc.removeEventListener('icecandidate', onCand);
        resolve();
      };
      const onState = () => {
        if (pc.iceGatheringState === 'complete') finish();
      };
      const onCand = e => {
        if (!e.candidate) finish();
      };
      const timer = setTimeout(finish, cfg.iceGatherTimeoutMs);
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCand);
    });
  }

  function scheduleTrickleFlush(peer) {
    if (peer.closed || peer.state === 'open' || !peer.localPublished || !peer.pendingTrickle.length) return;
    if (peer.trickleTimer) return;
    peer.trickleTimer = setTimeout(() => {
      peer.trickleTimer = null;
      flushTrickle(peer).catch(() => {});
    }, cfg.trickleFlushMs);
  }

  async function flushTrickle(peer) {
    if (peer.closed || peer.state === 'open' || !peer.localPublished || !peer.pendingTrickle.length) return;
    if (!canSignal()) return;
    const batch = peer.pendingTrickle.splice(0);
    const sigKey = myId + '>' + peer.id;
    const expectGen = peer.role === 'offerer' ? peer.localOfferGen : myGen;
    try {
      await updateSignalDoc((doc, now) => {
        const cur = doc.sig[sigKey];
        if (!cur || cur.gen !== expectGen) return false;
        const existing = Array.isArray(cur.ice) ? cur.ice : [];
        cur.ice = existing.concat(batch);
        cur.at = now;
        doc.peers[myId] = { v: SIGNAL_VERSION, dev: myDevId, at: now, gen: myGen };
        lastPresenceAt = now;
        return true;
      });
      metrics.trickleSent += batch.length;
    } catch {
      // Re-queue if still negotiating so a slow candidate isn't lost on a transient error.
      if (!peer.closed && peer.state !== 'open') {
        peer.pendingTrickle.unshift(...batch);
      }
    }
  }

  async function applyRemoteIce(peer, iceList) {
    if (!Array.isArray(iceList) || !peer.remoteApplied || peer.closed || !peer.pc) return;
    while (peer.appliedIceCount < iceList.length) {
      const cand = iceList[peer.appliedIceCount++];
      if (!cand || typeof cand.candidate !== 'string') continue;
      try {
        await peer.pc.addIceCandidate(cand);
        metrics.trickleApplied++;
      } catch {}
    }
  }

  function createPeerEntry(peerId, role, useStun, existingPc = null) {
    closePeer(peerId);
    const iceServers = useStun && cfg.allowPublicStun ? PUBLIC_STUN_SERVERS : [];
    const pc = existingPc || new RTCPeerConnection({ iceServers });
    const peer = {
      id: peerId,
      role,
      useStun: !!useStun,
      pc,
      dc: null,
      state: 'negotiating',
      wasOpen: false,
      closed: false,
      localOfferGen: '',
      sdpSnapshotted: false,
      localPublished: false,
      remoteGen: '',
      remotePeerGen: '',
      remoteOfferGen: '',
      remoteApplied: false,
      appliedIceCount: 0,
      pendingTrickle: [],
      trickleTimer: null,
      reassembler: createReassembler(),
      sendQueue: [],
      queuedBytes: 0,
      lanTimer: null,
      probeTimer: null,
      probeId: 0,
      drainTimer: null,
    };
    peers.set(peerId, peer);

    // Keep listening for late-arriving Wi-Fi / iPhone mDNS / STUN candidates for trickle ICE.
    pc.addEventListener('icecandidate', e => {
      if (peer.closed || peer.state === 'open' || !e.candidate || !e.candidate.candidate) return;
      if (!peer.sdpSnapshotted) return;
      peer.pendingTrickle.push({
        candidate: e.candidate.candidate,
        sdpMid: e.candidate.sdpMid,
        sdpMLineIndex: e.candidate.sdpMLineIndex,
      });
      if (peer.localPublished) scheduleTrickleFlush(peer);
    });

    const onTransportState = () => {
      if (peer.closed) return;
      const cs = pc.connectionState;
      const is = pc.iceConnectionState;
      if (cs === 'failed' || is === 'failed') {
        if (!peer.wasOpen && !peer.useStun && cfg.allowPublicStun && role === 'offerer') {
          const remoteGen = peer.remoteGen;
          closePeer(peerId);
          startOffer(peerId, remoteGen, true).catch(() => {});
          return;
        }
        handlePeerDrop(peer);
      } else if (cs === 'closed' || is === 'closed') {
        handlePeerDrop(peer);
      } else if (is === 'disconnected' && peer.wasOpen) {
        sendPing(peer);
      }
    };

    pc.onconnectionstatechange = onTransportState;
    pc.oniceconnectionstatechange = onTransportState;
    return peer;
  }

  async function startOffer(peerId, remoteGen, useStun = false, baseDoc = null, baseVer = null) {
    if (!canSignal()) return;
    const pre = !useStun && standbyOffer ? standbyOffer : null;
    if (pre) standbyOffer = null;
    const peer = createPeerEntry(peerId, 'offerer', useStun, pre ? pre.pc : null);
    peer.remoteGen = remoteGen;
    peer.remotePeerGen = remoteGen || (baseDoc && baseDoc.peers && baseDoc.peers[peerId] && baseDoc.peers[peerId].gen) || '';
    peer.localOfferGen = makeGen();
    const dc = pre ? pre.dc : peer.pc.createDataChannel(CHANNEL_LABEL, { ordered: true });
    attachChannel(peer, dc);

    try {
      if (pre) {
        await pre.ready;
        if (peer.closed || !peer.pc.localDescription) return;
        if (pre.lateIce.length) peer.pendingTrickle.push(...pre.lateIce.splice(0));
      } else {
        const offer = await peer.pc.createOffer();
        if (peer.closed) return;
        await peer.pc.setLocalDescription(offer);
        await waitIceGather(peer.pc);
        if (peer.closed || !peer.pc.localDescription) return;
      }
      const sdp = peer.pc.localDescription.sdp;
      peer.sdpSnapshotted = true;
      const sigKey = myId + '>' + peerId;
      await updateSignalDoc((doc, now) => {
        doc.peers[myId] = { v: SIGNAL_VERSION, dev: myDevId, at: now, gen: myGen };
        doc.sig[sigKey] = {
          v: SIGNAL_VERSION,
          gen: peer.localOfferGen,
          toGen: remoteGen,
          kind: 'offer',
          sdp,
          ice: [],
          stun: !!useStun,
          at: now,
        };
        lastPresenceAt = now;
        return true;
      }, { baseDoc, baseVer });
      peer.localPublished = true;
      if (peer.pendingTrickle.length) scheduleTrickleFlush(peer);
    } catch {
      if (!peer.closed) closePeer(peerId);
    }
  }

  async function handleIncomingOffer(peerId, off, baseDoc = null, baseVer = null) {
    if (!canSignal()) return;
    if (!isValidSdp(off.sdp)) return;
    const existing = peers.get(peerId);
    if (existing && !existing.closed && existing.remoteOfferGen === off.gen) {
      await applyRemoteIce(existing, off.ice);
      // Self-heal if our published answer was clobbered by a concurrent multi-device or trickle write.
      const sigKey = myId + '>' + peerId;
      const mySig = baseDoc && baseDoc.sig && baseDoc.sig[sigKey];
      const answerMissing = existing.localPublished && existing.state !== 'open' && (!mySig || mySig.toGen !== off.gen);
      if (answerMissing && existing.pc && existing.pc.localDescription) {
        const sdp = existing.pc.localDescription.sdp;
        await updateSignalDoc((doc, now) => {
          doc.peers[myId] = { v: SIGNAL_VERSION, dev: myDevId, at: now, gen: myGen };
          doc.sig[sigKey] = { v: SIGNAL_VERSION, gen: myGen, toGen: off.gen, kind: 'answer', sdp, ice: [], stun: !!off.stun, at: now };
          lastPresenceAt = now;
          return true;
        });
      }
      return;
    }
    if (answeredOfferGens.get(peerId) === off.gen) return;
    answeredOfferGens.set(peerId, off.gen);
    const peer = createPeerEntry(peerId, 'answerer', !!off.stun);
    peer.remoteOfferGen = off.gen;
    peer.remoteGen = off.gen;
    peer.remotePeerGen = (baseDoc && baseDoc.peers && baseDoc.peers[peerId] && baseDoc.peers[peerId].gen) || '';
    peer.pc.ondatachannel = ev => attachChannel(peer, ev.channel);

    try {
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: off.sdp });
      if (peer.closed) return;
      peer.remoteApplied = true;
      await applyRemoteIce(peer, off.ice);
      const ans = await peer.pc.createAnswer();
      if (peer.closed) return;
      await peer.pc.setLocalDescription(ans);
      await waitIceGather(peer.pc);
      if (peer.closed || !peer.pc.localDescription) return;
      const sdp = peer.pc.localDescription.sdp;
      peer.sdpSnapshotted = true;
      const sigKey = myId + '>' + peerId;
      await updateSignalDoc((doc, now) => {
        doc.peers[myId] = { v: SIGNAL_VERSION, dev: myDevId, at: now, gen: myGen };
        doc.sig[sigKey] = {
          v: SIGNAL_VERSION,
          gen: myGen,
          toGen: off.gen,
          kind: 'answer',
          sdp,
          ice: [],
          stun: !!off.stun,
          at: now,
        };
        lastPresenceAt = now;
        return true;
      }, { baseDoc, baseVer });
      peer.localPublished = true;
      if (peer.pendingTrickle.length) scheduleTrickleFlush(peer);
    } catch {
      if (!peer.closed) closePeer(peerId);
    }
  }

  async function handleIncomingAnswer(peerId, ans) {
    if (!isValidSdp(ans.sdp)) return;
    const peer = peers.get(peerId);
    if (!peer || peer.closed || peer.role !== 'offerer') return;
    if (ans.toGen !== peer.localOfferGen) return;
    if (peer.remoteApplied) {
      await applyRemoteIce(peer, ans.ice);
      return;
    }
    peer.remoteApplied = true;
    try {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: ans.sdp });
      await applyRemoteIce(peer, ans.ice);
      if (!peer.closed && !peer.useStun && cfg.allowPublicStun) {
        peer.lanTimer = setTimeout(() => {
          peer.lanTimer = null;
          if (!peer.closed && peer.state !== 'open') {
            const rg = peer.remoteGen;
            closePeer(peerId);
            startOffer(peerId, rg, true).catch(() => {});
          }
        }, cfg.lanAttemptTimeoutMs);
      }
    } catch {
      if (!peer.closed) handlePeerDrop(peer);
    }
  }

  async function processDoc(doc, docVer = null) {
    const now = nowFn();
    const tasks = [];
    let sawActiveRemote = false;

    for (const [id, d] of deadPeerGens) {
      if (now - d.at > cfg.signalTtlMs) deadPeerGens.delete(id);
    }

    for (const [peerId, info] of Object.entries(doc.peers || {})) {
      if (peerId === myId || !isValidEndpointId(peerId)) continue;
      if (!info || typeof info !== 'object') continue;
      if (info.v !== SIGNAL_VERSION) continue;
      if (typeof info.at !== 'number' || typeof info.gen !== 'string' || !info.gen) continue;
      if (now - info.at > cfg.peerActiveMs) continue;
      // Never open a WebRTC peer connection to another tab of the same browser/device.
      const remoteDev = typeof info.dev === 'string' && info.dev ? info.dev : devOfEndpoint(peerId);
      if (remoteDev === myDevId) continue;
      const dead = deadPeerGens.get(peerId);
      if (dead && dead.gen === info.gen) continue;

      sawActiveRemote = true;

      if (myId < peerId) {
        // We are the deterministic offerer for this pair.
        const existing = peers.get(peerId);
        const mySig = doc.sig && doc.sig[myId + '>' + peerId];
        const offerMissing = existing && existing.localPublished && existing.state !== 'open' && (!mySig || mySig.gen !== existing.localOfferGen);
        const remoteRestarted = existing && existing.remoteGen && existing.remoteGen !== info.gen;
        if (!existing || existing.closed || remoteRestarted || offerMissing) {
          tasks.push(startOffer(peerId, info.gen, false, doc, docVer));
        }
      }
    }

    for (const [key, sig] of Object.entries(doc.sig || {})) {
      if (!sig || typeof sig !== 'object') continue;
      if (sig.v !== SIGNAL_VERSION) continue;
      if (typeof sig.at !== 'number' || now - sig.at > cfg.signalTtlMs) continue;
      if (typeof sig.gen !== 'string' || !sig.gen) continue;
      const sep = key.indexOf('>');
      if (sep <= 0) continue;
      const fromId = key.slice(0, sep);
      const toId = key.slice(sep + 1);
      if (toId !== myId || fromId === myId || !isValidEndpointId(fromId)) continue;
      if (devOfEndpoint(fromId) === myDevId) continue;

      if (sig.kind === 'offer' && fromId < myId) {
        if (!sig.toGen || sig.toGen === myGen) {
          tasks.push(handleIncomingOffer(fromId, sig, doc, docVer));
        }
      } else if (sig.kind === 'answer' && myId < fromId) {
        tasks.push(handleIncomingAnswer(fromId, sig));
      }
    }

    if (tasks.length) await Promise.all(tasks);
    return { sawActiveRemote, wroteSignal: tasks.length > 0 };
  }

  async function runTick() {
    if (!started) return;
    if (!canRun()) {
      closeAllPeers();
      setState('off');
      return;
    }
    if (!canSignal()) {
      if (!hasOpenPeer() && curState === 'connecting' && nowFn() >= connectDeadline) {
        enterNone();
      }
      return;
    }
    // Zero polling while direct and settled unless explicitly enabled.
    if (isSettledDirect() && cfg.pollDirectMs <= 0) return;

    if (tickBusy) {
      tickQueued = true;
      return;
    }
    tickBusy = true;
    try {
      const now = nowFn();
      // A lone tab waking from 'none' backoff gets a fresh request budget for its single read-only probe
      // (and for a full connect attempt if a remote peer is discovered).
      if (curState === 'none') {
        attemptReqs = 0;
      }
      // If a fast reconnect wait exceeds 1.5s (e.g. remote restarted from scratch), fall back to full presence refresh.
      for (const [rid, info] of reconnectPeers) {
        const since = typeof info === 'number' ? info : info.since;
        if (now - since > 1500) {
          reconnectPeers.delete(rid);
          if (info && info.gen) deadPeerGens.set(rid, { gen: info.gen, at: now });
          myGen = makeGen();
          lastPresenceAt = 0;
        }
      }
      let doc;
      let docVer = null;
      let sawRemote = false;
      let incompatible = false;

      if (curState === 'direct' && !isSettledDirect()) {
        // Still inside brief post-connect settle window: read-only check for late-converging 3rd peer/tab.
        const res = await readSignalDoc({ forceRelist: createdByMe });
        incompatible = res.incompatible;
        if (!incompatible) {
          const proc = await processDoc(res.doc, res.ver);
          sawRemote = proc.sawActiveRemote;
        }
      } else {
        const forceRelist = createdByMe && !hasOpenPeer();
        const res = await readSignalDoc({ forceRelist });
        incompatible = res.incompatible;
        if (!incompatible) {
          doc = res.doc;
          docVer = res.ver;
          const proc = await processDoc(doc, docVer);
          sawRemote = proc.sawActiveRemote;
          const mine = doc.peers && doc.peers[myId];
          const mineFresh = !!(mine && mine.gen === myGen && typeof mine.at === 'number' && (now - mine.at) < cfg.peerActiveMs * 0.5);
          // Write/refresh presence while connecting or immediately upon discovering a peer from 'none',
          // but stay strictly read-only (0 writes) when alone in 'none'.
          const shouldPublishPresence = (curState === 'connecting' || sawRemote) && !hasOpenPeer() && !proc.wroteSignal && !mineFresh;
          if (shouldPublishPresence) {
            doc = await updateSignalDoc((d, t) => {
              d.peers[myId] = { v: SIGNAL_VERSION, dev: myDevId, at: t, gen: myGen };
              lastPresenceAt = t;
              return true;
            }, res.exists ? { baseDoc: doc, baseVer: docVer } : { knownMissing: true });
          }
        }
      }

      if (incompatible) {
        enterNone();
      } else {
        if (sawRemote || peers.size > 0) idlePolls = 0;
        else idlePolls++;

        if (hasOpenPeer()) {
          recomputeState();
        } else if (sawRemote && curState === 'none') {
          enterConnecting();
          // Ensure an active handshake triggered right after waking has time to finish (still bounded by maxReqsPerAttempt).
          connectDeadline = Math.max(connectDeadline, nowFn() + 6000);
        } else if (curState === 'connecting' && sawRemote && hasNegotiatingPeer() && attemptReqs < cfg.maxReqsPerAttempt && !reconnectPeers.size) {
          // Do not abort an active in-flight handshake just because discovery happened near the end of connectWindowMs.
          connectDeadline = Math.max(connectDeadline, nowFn() + 4000);
        } else if (curState === 'connecting' && (nowFn() >= connectDeadline || attemptReqs >= cfg.maxReqsPerAttempt)) {
          enterNone();
        } else if (curState === 'none') {
          backoffIdx = Math.min(backoffIdx + 1, cfg.backoffStepsMs.length - 1);
        }
      }
    } catch (e) {
      if (!hasOpenPeer()) {
        if (e && e.why === 'ceiling') {
          enterNone();
        } else if (curState === 'connecting' && nowFn() >= connectDeadline) {
          enterNone();
        } else if (curState === 'none') {
          backoffIdx = Math.min(backoffIdx + 1, cfg.backoffStepsMs.length - 1);
        }
      }
    } finally {
      tickBusy = false;
      if (tickQueued) {
        tickQueued = false;
        if (started && canRun() && isVisible() && (!isSettledDirect() || cfg.pollDirectMs > 0)) {
          schedulePoll(cfg.pollNegotiatingMs);
        }
      } else if (started && canRun() && isVisible()) {
        schedulePoll(nextPollDelay());
      }
    }
  }

  // --- Lifecycle events ---

  function onResume() {
    if (!started || !canRun()) return;
    if (!isVisible()) return;
    if (hasOpenPeer()) {
      for (const p of peers.values()) {
        if (p.dc && p.dc.readyState === 'open') sendPing(p);
      }
      return;
    }
    // Reset attempt budget and backoff so unlocking the phone reconnects promptly.
    lastPresenceAt = 0;
    deadPeerGens.clear();
    enterConnecting();
    prepareStandbyOffer();
    schedulePoll(0);
  }

  function onHide() {
    clearPoll();
    closeStandbyOffer();
  }

  function onVisibility() {
    if (isVisible()) onResume();
    else onHide();
  }

  function onOffline() {
    clearPoll();
    if (!hasOpenPeer() && started && canRun()) setState('none');
  }

  function bindBrowserEvents() {
    if (boundEvents || typeof window === 'undefined') return;
    boundEvents = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    window.addEventListener('pageshow', onResume);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('online', onResume);
    window.addEventListener('offline', onOffline);
  }

  function unbindBrowserEvents() {
    if (!boundEvents || typeof window === 'undefined') return;
    boundEvents = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    window.removeEventListener('pageshow', onResume);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('online', onResume);
    window.removeEventListener('offline', onOffline);
  }

  function onAuthChange() {
    if (!started) return;
    if (!canRun()) {
      clearPoll();
      closeAllPeers();
      reconnectPeers.clear();
      answeredOfferGens.clear();
      fileId = null;
      fileVer = null;
      lastDoc = null;
      lastPresenceAt = 0;
      attemptReqs = 0;
      retryAfterUntil = 0;
      setState('off');
      return;
    }
    if (curState === 'off') {
      myDevId = getDevId();
      myId = myDevId + ':' + getTabId();
      myGen = makeGen();
      enterConnecting();
      if (isVisible()) {
        prepareStandbyOffer();
        schedulePoll(0);
      }
    }
  }

  // --- Public API ---

  function start() {
    if (started) return;
    started = true;
    bindBrowserEvents();
    unsubGoogle = subscribeGoogle(onAuthChange);
    if (!canRun()) {
      setState('off');
      return;
    }
    myDevId = getDevId();
    myId = myDevId + ':' + getTabId();
    myGen = makeGen();
    lastPresenceAt = 0;
    lastPokeAt = 0;
    retryAfterUntil = 0;
    rateLimitStreak = 0;
    enterConnecting();
    if (isVisible()) {
      prepareStandbyOffer();
      schedulePoll(0);
    }
  }

  function stop() {
    if (!started) return;
    started = false;
    clearPoll();
    unbindBrowserEvents();
    if (unsubGoogle) { unsubGoogle(); unsubGoogle = null; }
    closeAllPeers();
    reconnectPeers.clear();
    deadPeerGens.clear();
    answeredOfferGens.clear();
    fileId = null;
    fileVer = null;
    lastDoc = null;
    directSettleUntil = 0;
    sawMultiFile = false;
    createdByMe = false;
    lastPresenceAt = 0;
    lastPokeAt = 0;
    attemptReqs = 0;
    retryAfterUntil = 0;
    rateLimitStreak = 0;
    tickQueued = false;
    setState('off');
  }

  function send(message) {
    if (!started || !hasOpenPeer()) return false;
    const openPeers = [];
    let minFrame = cfg.chunkBytes;
    for (const p of peers.values()) {
      if (p.dc && p.dc.readyState === 'open') {
        openPeers.push(p);
        const mf = maxFrameForPeer(p);
        if (mf < minFrame) minFrame = mf;
      }
    }
    if (!openPeers.length) return false;
    msgSeq = (msgSeq + 1) >>> 0 || 1;
    const frames = encodeMessage(msgSeq, message, minFrame);
    if (!frames) return false;
    let sentAny = false;
    for (const p of openPeers) {
      if (enqueueFramesForPeer(p, frames)) sentAny = true;
    }
    if (sentAny) metrics.messagesSent++;
    return sentAny;
  }

  function onMessage(fn) {
    msgListeners.add(fn);
    return () => msgListeners.delete(fn);
  }

  function onState(fn) {
    stateListeners.add(fn);
    return () => stateListeners.delete(fn);
  }

  function state() {
    return curState;
  }

  // Hint from the sync layer that another device may have just arrived.
  // Resets backoff and attempt budget and runs a probe immediately when in 'none' or 'connecting'.
  // No-op when 'off', hidden, offline, settled 'direct', or within pokeCooldownMs of the last effective poke.
  function poke() {
    if (!started || !canRun() || !isVisible() || !isOnline()) return false;
    if (curState === 'off' || isSettledDirect()) return false;
    const now = nowFn();
    if (lastPokeAt && now - lastPokeAt < cfg.pokeCooldownMs) return false;
    lastPokeAt = now;
    lastPresenceAt = 0;
    deadPeerGens.clear();
    enterConnecting();
    connectDeadline = Math.max(connectDeadline, now + 6000);
    prepareStandbyOffer();
    schedulePoll(0);
    return true;
  }

  function stats() {
    let queuedBytes = 0;
    let openPeers = 0;
    for (const p of peers.values()) {
      queuedBytes += p.queuedBytes;
      if (p.dc && p.dc.readyState === 'open') openPeers++;
    }
    return {
      ...metrics,
      state: curState,
      myDevId,
      myId,
      myGen,
      openPeers,
      totalPeers: peers.size,
      attemptReqs,
      queuedBytes,
      retryAfterUntil,
    };
  }

  // Test/benchmark helpers (not part of the app's primary 6-function seam).
  function _dropPeers() {
    for (const p of [...peers.values()]) {
      if (p.dc) {
        try { p.dc.close(); } catch {}
      }
      if (p.pc) {
        try { p.pc.close(); } catch {}
      }
      handlePeerDrop(p);
    }
  }

  function _debugPeers() {
    return peers;
  }

  return { start, stop, poke, send, onMessage, state, onState, stats, _dropPeers, _debugPeers };
}

const defaultLink = createLiveLink();

export const start = () => defaultLink.start();
export const stop = () => defaultLink.stop();
export const poke = () => defaultLink.poke();
export const send = message => defaultLink.send(message);
export const onMessage = fn => defaultLink.onMessage(fn);
export const state = () => defaultLink.state();
export const onState = fn => defaultLink.onState(fn);
