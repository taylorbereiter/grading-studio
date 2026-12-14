// Direct browser-to-browser WebRTC data channel between a teacher's own signed-in devices.
// Handshake (offers, answers and ICE candidates) is exchanged through one small file in the
// teacher's Drive appDataFolder via google-request.js (gsync). No server, no TURN relay,
// and no modifications to grading-studio-sync.json.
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
import { devId } from '../shared/tabs.js';
import { sampleOn } from '../app/sample.js';
import {
  DEFAULT_CHUNK_BYTES,
  FRAME_PING,
  FRAME_PONG,
  encodeControl,
  encodeMessage,
  createReassembler,
} from './live-link-wire.js';

export const SIGNAL_FILE_NAME = 'grading-studio-signal.json';

// Flip to false to disable the Google public STUN fallback and stay strictly LAN-only.
// Never add TURN relays here.
export const ALLOW_PUBLIC_STUN = true;
export const PUBLIC_STUN_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

const SIGNAL_APP = 'Grading Studio live-link';
const CHANNEL_LABEL = 'gs-live';

const DEFAULTS = {
  pollNegotiatingMs: 50,
  pollConnectingMs: 120,
  pollIdleConnectMs: 500,
  pollDirectMs: 120000,
  connectWindowMs: 15000,
  backoffStepsMs: [15000, 30000, 60000, 120000],
  iceGatherTimeoutMs: 1500,
  iceGraceMs: 30,
  lanAttemptTimeoutMs: 4000,
  peerActiveMs: 45000,
  signalTtlMs: 60000,
  probeTimeoutMs: 600,
  chunkBytes: 65536,
  fallbackChunkBytes: DEFAULT_CHUNK_BYTES,
  highWaterBytes: 1024 * 1024,
  lowWaterBytes: 256 * 1024,
  maxQueuedFrames: 512,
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

function emptyDoc() {
  return { app: SIGNAL_APP, v: 1, peers: {}, sig: {} };
}

function normalizeDoc(raw) {
  if (!raw || typeof raw !== 'object' || raw.app !== SIGNAL_APP) return emptyDoc();
  return {
    app: SIGNAL_APP,
    v: 1,
    peers: raw.peers && typeof raw.peers === 'object' ? { ...raw.peers } : {},
    sig: raw.sig && typeof raw.sig === 'object' ? { ...raw.sig } : {},
  };
}

function toArrayBuffer(data) {
  if (data instanceof ArrayBuffer) return Promise.resolve(data);
  if (ArrayBuffer.isView(data)) {
    return Promise.resolve(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.arrayBuffer();
  return Promise.resolve(null);
}

export function createLiveLink(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const request = cfg.gsync || gsync;
  const getDevId = cfg.devId || devId;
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
  let myId = '';
  let myGen = '';
  let msgSeq = 0;
  let pingSeq = 0;

  let fileId = null;
  let fileVer = null;
  let lastDoc = null;
  let createdByMe = false;
  let writeChain = Promise.resolve();

  let pollTimer = null;
  let connectDeadline = 0;
  let backoffIdx = 0;
  let idlePolls = 0;
  let tickBusy = false;
  let tickQueued = false;
  let lastPresenceAt = 0;

  // peerId -> PeerEntry
  const peers = new Map();
  // Recently dropped peers waiting for fast reconnect without presence clobber.
  const reconnectPeers = new Map();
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
    messagesSent: 0,
    messagesReceived: 0,
    messagesDropped: 0,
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

  function recomputeState() {
    if (!started || !canRun()) {
      setState('off');
      return;
    }
    if (hasOpenPeer()) {
      backoffIdx = 0;
      setState('direct');
      return;
    }
    if (curState === 'direct') {
      // Lost last direct connection: enter connecting immediately.
      connectDeadline = nowFn() + cfg.connectWindowMs;
      backoffIdx = 0;
      setState('connecting');
      return;
    }
    if (curState === 'off') {
      connectDeadline = nowFn() + cfg.connectWindowMs;
      setState('connecting');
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
    pollTimer = setTimeout(() => {
      pollTimer = null;
      runTick();
    }, Math.max(0, delayMs));
  }

  function nextPollDelay() {
    if (hasOpenPeer()) return cfg.pollDirectMs;
    if (curState === 'none') {
      const idx = Math.min(backoffIdx, cfg.backoffStepsMs.length - 1);
      const base = cfg.backoffStepsMs[idx];
      return base + Math.floor(Math.random() * Math.min(2000, base * 0.1));
    }
    if (createdByMe) return 0;
    if (peers.size > 0 || reconnectPeers.size > 0) return cfg.pollNegotiatingMs;
    // Poll fast while actively handshaking; gently relax if no remote peer has appeared yet.
    if (idlePolls <= 4) return cfg.pollConnectingMs;
    return Math.min(cfg.pollIdleConnectMs, cfg.pollConnectingMs + (idlePolls - 4) * 80);
  }

  // --- Drive signaling file helpers ---

  async function findSignalFile() {
    metrics.driveLists++;
    const q = encodeURIComponent("name='" + SIGNAL_FILE_NAME + "' and trashed=false");
    const r = await request(
      'files?spaces=appDataFolder&orderBy=createdTime&fields=files(id,version)&q=' + q,
      {},
      false,
    );
    const data = await r.json();
    const list = Array.isArray(data && data.files) ? data.files : [];
    if (!list.length) return null;
    return { id: list[0].id, ver: list[0].version != null ? String(list[0].version) : null };
  }

  async function readSignalDoc({ forceRelist = false } = {}) {
    if (!fileId || forceRelist) {
      const found = await findSignalFile();
      if (!found) {
        fileId = null;
        fileVer = null;
        return { doc: emptyDoc(), ver: null, exists: false };
      }
      if (fileId && found.id !== fileId) {
        // Converge to the oldest canonical file when two devices created one at the same instant.
        lastPresenceAt = 0;
      }
      createdByMe = false;
      fileId = found.id;
      if (found.ver != null) fileVer = found.ver;
    }
    try {
      metrics.driveReads++;
      const r = await request('files/' + fileId + '?alt=media', {}, false);
      const etag = r.headers && r.headers.get ? r.headers.get('ETag') : null;
      const v = etag ? etag.replace(/^"|"$/g, '') : fileVer;
      const text = await r.text();
      if (v != null) fileVer = v;
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      const normalized = normalizeDoc(parsed);
      lastDoc = normalized;
      return { doc: normalized, ver: v, exists: true };
    } catch (e) {
      if (e && e.status === 404) {
        fileId = null;
        fileVer = null;
        return { doc: emptyDoc(), ver: null, exists: false };
      }
      throw e;
    }
  }

  function pruneDoc(doc, now) {
    const ttl = cfg.signalTtlMs;
    for (const [id, p] of Object.entries(doc.peers)) {
      if (id === myId) continue;
      if (!p || typeof p !== 'object' || now - (p.at || 0) > ttl) delete doc.peers[id];
    }
    for (const [k, s] of Object.entries(doc.sig)) {
      if (!s || typeof s !== 'object' || now - (s.at || 0) > ttl) delete doc.sig[k];
    }
  }

  function updateSignalDoc(mutator, { baseDoc = null, baseVer = null } = {}) {
    const run = async () => {
      let useBase = baseDoc;
      let useVer = baseVer;
      for (let attempt = 0; attempt < 4; attempt++) {
        const now = nowFn();
        let doc, ver, exists;
        if (useBase && fileId) {
          doc = normalizeDoc(useBase);
          ver = useVer != null ? useVer : fileVer;
          exists = true;
          useBase = null;
          useVer = null;
        } else {
          ({ doc, ver, exists } = await readSignalDoc());
        }
        pruneDoc(doc, now);
        const changed = mutator(doc, now);
        if (changed === false) return doc;
        const body = JSON.stringify(doc);

        if (exists && fileId) {
          metrics.driveWrites++;
          const r = await request(
            'https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=media&fields=id,version',
            { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body },
            false,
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
          }
          return doc;
        }

        // Create the signal file for the first time.
        const fd = new FormData();
        fd.append('metadata', new Blob([JSON.stringify({ name: SIGNAL_FILE_NAME, parents: ['appDataFolder'] })], { type: 'application/json' }));
        fd.append('file', new Blob([body], { type: 'application/json' }));
        metrics.driveWrites++;
        const r = await request(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,version',
          { method: 'POST', body: fd },
          false,
        );
        const j = await r.json();
        fileId = j.id;
        fileVer = j.version != null ? String(j.version) : '1';
        lastDoc = doc;
        createdByMe = true;
        return doc;
      }
      throw new Error('live-link signal write conflict');
    };
    const p = writeChain.then(run, run);
    writeChain = p.catch(() => {});
    return p;
  }

  // --- Peer connection & data channel management ---

  function closePeer(peerId) {
    const p = peers.get(peerId);
    if (!p) return;
    peers.delete(peerId);
    p.closed = true;
    if (p.lanTimer) { clearTimeout(p.lanTimer); p.lanTimer = null; }
    if (p.probeTimer) { clearTimeout(p.probeTimer); p.probeTimer = null; }
    if (p.drainTimer) { clearTimeout(p.drainTimer); p.drainTimer = null; }
    p.sendQueue.length = 0;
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
      const entry = { pc, dc, cancelled: false, ready: null };
      entry.ready = (async () => {
        const offer = await pc.createOffer();
        if (entry.cancelled) return null;
        await pc.setLocalDescription(offer);
        await waitIceGather(pc);
        if (entry.cancelled || !pc.localDescription) return null;
        return pc.localDescription.sdp;
      })().catch(() => null);
      standbyOffer = entry;
    } catch {}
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
      try {
        peer.dc.send(frame);
      } catch {
        // Channel broke mid-drain; drop remaining queued frames to avoid partial messages.
        peer.sendQueue.length = 0;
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
    // Never enqueue a partial message: either all frames fit or drop the whole message.
    if (peer.sendQueue.length + frames.length > cfg.maxQueuedFrames) {
      metrics.messagesDropped++;
      return false;
    }
    // Fast path when queue is empty and buffer has headroom.
    if (peer.sendQueue.length === 0) {
      let i = 0;
      for (; i < frames.length; i++) {
        if (peer.dc.bufferedAmount > cfg.highWaterBytes) break;
        try {
          peer.dc.send(frames[i]);
        } catch {
          handlePeerDrop(peer);
          return false;
        }
      }
      for (; i < frames.length; i++) peer.sendQueue.push(frames[i]);
      if (peer.sendQueue.length > 0 && !peer.drainTimer) {
        peer.drainTimer = setTimeout(() => {
          peer.drainTimer = null;
          drainPeer(peer);
        }, 25);
      }
      return true;
    }
    for (let i = 0; i < frames.length; i++) peer.sendQueue.push(frames[i]);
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
    closePeer(peerId);
    recomputeState();
    if (!started || !canRun()) return;
    if (wasOpen) {
      idlePolls = 0;
      connectDeadline = nowFn() + cfg.connectWindowMs;
      backoffIdx = 0;
      setState('connecting');
      if (myId < peerId) {
        // Offerer immediately issues a fresh offer (toGen: null) using cached lastDoc to avoid an extra read RTT.
        reconnectPeers.set(peerId, nowFn());
        startOffer(peerId, null, false, lastDoc, fileVer).catch(() => {});
        schedulePoll(cfg.pollNegotiatingMs);
      } else {
        // Answerer polls immediately for the offerer's fresh offer; falls back to presence refresh if none arrives.
        reconnectPeers.set(peerId, nowFn());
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
      closeStandbyOffer();
      if (peer.lanTimer) { clearTimeout(peer.lanTimer); peer.lanTimer = null; }
      recomputeState();
      // Drop to near-zero Drive polling once direct.
      schedulePoll(nextPollDelay());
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

  function waitIceGather(pc, useStun = false) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      let done = false;
      let graceTimer = null;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (graceTimer) clearTimeout(graceTimer);
        pc.removeEventListener('icegatheringstatechange', onState);
        pc.removeEventListener('icecandidate', onCand);
        resolve();
      };
      const onState = () => {
        if (pc.iceGatheringState === 'complete') finish();
      };
      const onCand = e => {
        if (!e.candidate) { finish(); return; }
        const c = e.candidate.candidate || '';
        const usable = useStun ? c.includes('typ srflx') : c.includes('typ host');
        if (usable && !graceTimer) {
          graceTimer = setTimeout(finish, cfg.iceGraceMs);
        }
      };
      const timer = setTimeout(finish, cfg.iceGatherTimeoutMs);
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCand);
    });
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
      remoteGen: '',
      remoteOfferGen: '',
      remoteApplied: false,
      reassembler: createReassembler(),
      sendQueue: [],
      lanTimer: null,
      probeTimer: null,
      probeId: 0,
      drainTimer: null,
    };
    peers.set(peerId, peer);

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
    peer.localOfferGen = makeGen();
    const dc = pre ? pre.dc : peer.pc.createDataChannel(CHANNEL_LABEL, { ordered: true });
    attachChannel(peer, dc);

    try {
      // Overlap Drive read with ICE gathering when we don't already have a fresh baseDoc.
      const readP = (!baseDoc && fileId) ? readSignalDoc().catch(() => null) : null;
      if (pre) {
        await pre.ready;
        if (peer.closed || !peer.pc.localDescription) return;
      } else {
        const offer = await peer.pc.createOffer();
        if (peer.closed) return;
        await peer.pc.setLocalDescription(offer);
        await waitIceGather(peer.pc, useStun);
        if (peer.closed || !peer.pc.localDescription) return;
      }
      const sdp = peer.pc.localDescription.sdp;
      const sigKey = myId + '>' + peerId;
      let useDoc = baseDoc;
      let useVer = baseVer;
      if (readP) {
        const res = await readP;
        if (res && res.exists) { useDoc = res.doc; useVer = res.ver; }
      }
      await updateSignalDoc((doc, now) => {
        doc.peers[myId] = { at: now, gen: myGen };
        doc.sig[sigKey] = {
          gen: peer.localOfferGen,
          toGen: remoteGen,
          kind: 'offer',
          sdp,
          stun: !!useStun,
          at: now,
        };
        lastPresenceAt = now;
        return true;
      }, { baseDoc: useDoc, baseVer: useVer });
    } catch {
      if (!peer.closed) closePeer(peerId);
    }
  }

  async function handleIncomingOffer(peerId, off, baseDoc = null, baseVer = null) {
    if (!canSignal()) return;
    const existing = peers.get(peerId);
    if (existing && !existing.closed && existing.remoteOfferGen === off.gen) return;
    if (answeredOfferGens.get(peerId) === off.gen) return;
    answeredOfferGens.set(peerId, off.gen);
    const peer = createPeerEntry(peerId, 'answerer', !!off.stun);
    peer.remoteOfferGen = off.gen;
    peer.remoteGen = off.gen;
    peer.pc.ondatachannel = ev => attachChannel(peer, ev.channel);

    try {
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: off.sdp });
      if (peer.closed) return;
      const ans = await peer.pc.createAnswer();
      if (peer.closed) return;
      await peer.pc.setLocalDescription(ans);
      await waitIceGather(peer.pc, !!off.stun);
      if (peer.closed || !peer.pc.localDescription) return;
      const sdp = peer.pc.localDescription.sdp;
      const sigKey = myId + '>' + peerId;
      await updateSignalDoc((doc, now) => {
        doc.peers[myId] = { at: now, gen: myGen };
        doc.sig[sigKey] = {
          gen: myGen,
          toGen: off.gen,
          kind: 'answer',
          sdp,
          stun: !!off.stun,
          at: now,
        };
        lastPresenceAt = now;
        return true;
      }, { baseDoc, baseVer });
    } catch {
      if (!peer.closed) closePeer(peerId);
    }
  }

  async function handleIncomingAnswer(peerId, ans) {
    const peer = peers.get(peerId);
    if (!peer || peer.closed || peer.role !== 'offerer') return;
    if (ans.toGen !== peer.localOfferGen || peer.remoteApplied) return;
    peer.remoteApplied = true;
    try {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: ans.sdp });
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

    for (const [peerId, info] of Object.entries(doc.peers || {})) {
      if (peerId === myId || !info || typeof info !== 'object') continue;
      if (now - (info.at || 0) > cfg.peerActiveMs) continue;
      sawActiveRemote = true;

      if (myId < peerId) {
        // We are the deterministic offerer for this pair.
        const existing = peers.get(peerId);
        const remoteRestarted = existing && existing.remoteGen && existing.remoteGen !== info.gen;
        if (!existing || existing.closed || remoteRestarted) {
          tasks.push(startOffer(peerId, info.gen, false, doc, docVer));
        }
      }
    }

    for (const [key, sig] of Object.entries(doc.sig || {})) {
      if (!sig || typeof sig !== 'object') continue;
      if (now - (sig.at || 0) > cfg.signalTtlMs) continue;
      const sep = key.indexOf('>');
      if (sep <= 0) continue;
      const fromId = key.slice(0, sep);
      const toId = key.slice(sep + 1);
      if (toId !== myId || fromId === myId) continue;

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
        setState('none');
      }
      return;
    }
    if (tickBusy) {
      tickQueued = true;
      return;
    }
    tickBusy = true;
    try {
      const now = nowFn();
      // If a fast reconnect wait exceeds 1.2s (e.g. remote restarted from scratch), fall back to full presence refresh.
      for (const [rid, since] of reconnectPeers) {
        if (now - since > 1200) {
          reconnectPeers.delete(rid);
          myGen = makeGen();
          lastPresenceAt = 0;
        }
      }
      const needsPresence = !lastPresenceAt || now - lastPresenceAt > cfg.peerActiveMs * 0.5;
      let doc;
      let docVer = null;
      let sawRemote = false;
      if (needsPresence && !hasOpenPeer()) {
        doc = await updateSignalDoc((d, t) => {
          d.peers[myId] = { at: t, gen: myGen };
          lastPresenceAt = t;
          return true;
        });
        docVer = fileVer;
        ({ sawActiveRemote: sawRemote } = await processDoc(doc, docVer));
      } else {
        // If we created the file and haven't seen a peer yet, re-list once to converge if both created simultaneously.
        const forceRelist = createdByMe && !hasOpenPeer();
        const res = await readSignalDoc({ forceRelist });
        doc = res.doc;
        docVer = res.ver;
        // Run offer/answer processing first so presence piggybacks on an offer/answer write instead of a separate PATCH.
        const proc = await processDoc(doc, docVer);
        sawRemote = proc.sawActiveRemote;
        const mine = doc.peers && doc.peers[myId];
        if (!hasOpenPeer() && !proc.wroteSignal && (!mine || mine.gen !== myGen)) {
          doc = await updateSignalDoc((d, t) => {
            d.peers[myId] = { at: t, gen: myGen };
            lastPresenceAt = t;
            return true;
          }, { baseDoc: doc, baseVer: docVer });
        }
      }

      if (sawRemote || peers.size > 0) idlePolls = 0;
      else idlePolls++;

      if (hasOpenPeer()) {
        recomputeState();
      } else if (sawRemote && curState === 'none') {
        // Another device appeared while we were backed off: re-enter connecting right away.
        connectDeadline = nowFn() + cfg.connectWindowMs;
        backoffIdx = 0;
        setState('connecting');
      } else if (curState === 'connecting' && nowFn() >= connectDeadline) {
        setState('none');
        backoffIdx = Math.min(backoffIdx + 1, cfg.backoffStepsMs.length - 1);
      } else if (curState === 'none') {
        backoffIdx = Math.min(backoffIdx + 1, cfg.backoffStepsMs.length - 1);
      }
    } catch {
      if (!hasOpenPeer() && curState === 'connecting' && nowFn() >= connectDeadline) {
        setState('none');
        backoffIdx = Math.min(backoffIdx + 1, cfg.backoffStepsMs.length - 1);
      }
    } finally {
      tickBusy = false;
      if (tickQueued) {
        tickQueued = false;
        if (started && canRun()) schedulePoll(0);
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
    // Reset backoff and reconnect promptly on wake / tab return / network return.
    backoffIdx = 0;
    connectDeadline = nowFn() + cfg.connectWindowMs;
    lastPresenceAt = 0;
    setState('connecting');
    schedulePoll(0);
  }

  function onHide() {
    clearPoll();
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
      fileId = null;
      fileVer = null;
      lastPresenceAt = 0;
      setState('off');
      return;
    }
    if (curState === 'off') {
      myId = getDevId();
      myGen = makeGen();
      connectDeadline = nowFn() + cfg.connectWindowMs;
      backoffIdx = 0;
      setState('connecting');
      schedulePoll(0);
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
    myId = getDevId();
    myGen = makeGen();
    lastPresenceAt = 0;
    backoffIdx = 0;
    connectDeadline = nowFn() + cfg.connectWindowMs;
    setState('connecting');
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
    answeredOfferGens.clear();
    fileId = null;
    fileVer = null;
    lastDoc = null;
    createdByMe = false;
    lastPresenceAt = 0;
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

  function stats() {
    return {
      ...metrics,
      state: curState,
      myId,
      myGen,
      openPeers: [...peers.values()].filter(p => p.dc && p.dc.readyState === 'open').length,
      totalPeers: peers.size,
    };
  }

  // Test/benchmark helper: drops all open peer connections to exercise recovery.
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

  return { start, stop, send, onMessage, state, onState, stats, _dropPeers };
}

const defaultLink = createLiveLink();

export const start = () => defaultLink.start();
export const stop = () => defaultLink.stop();
export const send = message => defaultLink.send(message);
export const onMessage = fn => defaultLink.onMessage(fn);
export const state = () => defaultLink.state();
export const onState = fn => defaultLink.onState(fn);
