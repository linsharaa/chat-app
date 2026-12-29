import { readSession } from './session';

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';

export interface IncomingCallInfo {
  callId: string;
  fromUid: string;
  video: boolean;
}

export interface StartCallOptions {
  toUid: string;
  conversationId: string;
  video?: boolean;
  peerName?: string;
  currentUid?: string;
}

export interface CallSnapshot {
  phase: CallPhase;
  callId: string | null;
  peerUid: string | null;
  peerName: string;
  conversationId: string | null;
  video: boolean;
  muted: boolean;
  cameraOff: boolean;
  error: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  startedAt: number | null;
  incoming: IncomingCallInfo | null;
}

type CallListener = (snapshot: CallSnapshot) => void;

interface SignalPayload {
  type?: string;
  toUid?: string;
  callId?: string;
  fromUid?: string;
  conversationId?: string;
  video?: boolean;
  sdp?: RTCSessionDescriptionInit | null;
  candidate?: RTCIceCandidateInit | null;
  call?: {
    id?: string;
    fromUid?: string;
    toUid?: string;
    conversationId?: string;
    video?: boolean;
  };
  from?: { uid?: string; displayName?: string };
}

const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
const RING_TIMEOUT_MS = 45_000;
const ENDED_RESET_MS = 1_600;

const listeners = new Set<CallListener>();

let snapshot: CallSnapshot = emptySnapshot();
let socket: WebSocket | null = null;
let socketReady: Promise<WebSocket> | null = null;
let pingTimer: number | null = null;
let retryTimer: number | null = null;
let retryCount = 0;
let socketClosed = false;
let ringTimer: number | null = null;
let endedTimer: number | null = null;

let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let remoteStream: MediaStream | null = null;
let pendingOffer: RTCSessionDescriptionInit | null = null;
let pendingRemoteOffer: RTCSessionDescriptionInit | null = null;
let pendingRemoteIce: RTCIceCandidateInit[] = [];
let pendingLocalIce: RTCIceCandidateInit[] = [];
let remoteReady = false;
let offerSent = false;

function emptySnapshot(): CallSnapshot {
  return {
    phase: 'idle',
    callId: null,
    peerUid: null,
    peerName: '',
    conversationId: null,
    video: false,
    muted: false,
    cameraOff: false,
    error: null,
    localStream: null,
    remoteStream: null,
    startedAt: null,
    incoming: null,
  };
}

function emit(): void {
  const copy = { ...snapshot };
  for (const listener of listeners) listener(copy);
}

function patch(partial: Partial<CallSnapshot>): void {
  snapshot = { ...snapshot, ...partial };
  emit();
}

export function getCallSnapshot(): CallSnapshot {
  return { ...snapshot };
}

export function subscribeCall(listener: CallListener): () => void {
  listeners.add(listener);
  listener(getCallSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function describeMediaError(err: unknown, video: boolean): string {
  const name =
    err && typeof err === 'object' && 'name' in err ? String((err as { name?: string }).name || '') : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return video ? '无法开始视频通话：请允许使用麦克风和摄像头。' : '无法开始语音通话：请允许使用麦克风。';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return video ? '未找到可用的麦克风或摄像头。' : '未找到可用的麦克风。';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '麦克风或摄像头正被其他应用占用。';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return '当前设备无法满足通话所需的音视频设置。';
  }
  if (name === 'SecurityError') {
    return '当前页面无法访问麦克风或摄像头，请使用 HTTPS 或本地地址打开。';
  }
  if (name === 'AbortError') {
    return '获取麦克风或摄像头时被中断，请重试。';
  }
  if (name === 'NotSupportedError' || name === 'TypeError') {
    return '当前浏览器不支持语音或视频通话。';
  }
  return video ? '无法获取摄像头或麦克风权限。' : '无法获取麦克风权限。';
}

export function isCallMediaSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof RTCPeerConnection !== 'undefined'
  );
}

export async function getCallMedia(video: boolean): Promise<MediaStream> {
  if (!isCallMediaSupported()) {
    throw Object.assign(new Error('当前浏览器不支持语音或视频通话。'), { name: 'NotSupportedError' });
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: video ? { facingMode: 'user' } : false,
    });
  } catch (err) {
    if (video) {
      const name =
        err && typeof err === 'object' && 'name' in err ? String((err as { name?: string }).name || '') : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
    }
    throw err;
  }
}

function wsUrl(token: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}

function clearSocketTimers(): void {
  if (pingTimer) window.clearInterval(pingTimer);
  if (retryTimer) window.clearTimeout(retryTimer);
  pingTimer = null;
  retryTimer = null;
}

function sendRaw(payload: Record<string, unknown>): void {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

export function ensureCallSocket(): Promise<WebSocket> {
  if (socket && socket.readyState === WebSocket.OPEN) return Promise.resolve(socket);
  if (socketReady) return socketReady;

  socketClosed = false;
  socketReady = new Promise((resolve, reject) => {
    const session = readSession();
    if (!session?.token) {
      socketReady = null;
      reject(new Error('尚未登录，无法发起通话。'));
      return;
    }

    const open = () => {
      if (socketClosed) return;
      const current = readSession();
      if (!current?.token) {
        socketReady = null;
        reject(new Error('尚未登录，无法发起通话。'));
        return;
      }
      const next = new WebSocket(wsUrl(current.token));
      socket = next;

      next.onopen = () => {
        retryCount = 0;
        pingTimer = window.setInterval(() => {
          if (next.readyState === WebSocket.OPEN) {
            next.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
        resolve(next);
      };

      next.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as SignalPayload;
          handleSignal(payload);
        } catch {
          // ignore malformed frames
        }
      };

      next.onerror = () => {
        // onclose handles retry
      };

      next.onclose = () => {
        clearSocketTimers();
        if (socket === next) socket = null;
        socketReady = null;
        if (socketClosed) return;
        const wait = Math.min(8000, 600 * 2 ** retryCount);
        retryCount += 1;
        retryTimer = window.setTimeout(() => {
          ensureCallSocket().catch(() => {});
        }, wait);
      };
    };

    open();
  });

  return socketReady;
}

function currentUid(): string {
  return readSession()?.uid || '';
}

function sendInvite(toUid: string, conversationId: string, video: boolean): void {
  sendRaw({ type: 'call-invite', toUid, conversationId, video });
}

function sendAnswer(toUid: string, callId: string, sdp: RTCSessionDescriptionInit): void {
  sendRaw({ type: 'call-answer', toUid, callId, sdp });
}

function sendIce(
  toUid: string,
  callId: string,
  candidate: RTCIceCandidateInit | null,
  sdp?: RTCSessionDescriptionInit | null
): void {
  const payload: Record<string, unknown> = { type: 'call-ice', toUid, callId, candidate };
  if (sdp) payload.sdp = sdp;
  sendRaw(payload);
}

function sendHangup(toUid: string, callId: string | null): void {
  if (!callId) return;
  sendRaw({ type: 'call-hangup', toUid, callId });
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function clearCallTimers(): void {
  if (ringTimer) window.clearTimeout(ringTimer);
  if (endedTimer) window.clearTimeout(endedTimer);
  ringTimer = null;
  endedTimer = null;
}

function resetPeer(): void {
  if (pc) {
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.close();
  }
  pc = null;
  stopStream(localStream);
  stopStream(remoteStream);
  localStream = null;
  remoteStream = null;
  pendingOffer = null;
  pendingRemoteOffer = null;
  pendingRemoteIce = [];
  pendingLocalIce = [];
  remoteReady = false;
  offerSent = false;
}

function finishCall(error: string | null, notifyPeer: boolean): void {
  const peerUid = snapshot.peerUid;
  const callId = snapshot.callId;
  clearCallTimers();
  if (notifyPeer && peerUid) sendHangup(peerUid, callId);
  resetPeer();
  patch({
    phase: error || snapshot.phase !== 'idle' ? 'ended' : 'idle',
    error,
    localStream: null,
    remoteStream: null,
    incoming: null,
    muted: false,
    cameraOff: false,
  });
  endedTimer = window.setTimeout(() => {
    snapshot = emptySnapshot();
    emit();
  }, ENDED_RESET_MS);
}

function armRingTimeout(): void {
  if (ringTimer) window.clearTimeout(ringTimer);
  ringTimer = window.setTimeout(() => {
    if (snapshot.phase === 'outgoing' || snapshot.phase === 'incoming') {
      finishCall(snapshot.phase === 'outgoing' ? '对方无应答。' : '未接来电。', true);
    }
  }, RING_TIMEOUT_MS);
}

function attachLocalTracks(connection: RTCPeerConnection, stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    connection.addTrack(track, stream);
  }
}

async function flushRemoteIce(): Promise<void> {
  if (!pc || !pc.remoteDescription) return;
  const queued = pendingRemoteIce;
  pendingRemoteIce = [];
  for (const candidate of queued) {
    try {
      await pc.addIceCandidate(candidate);
    } catch {
      // ignore stale candidates
    }
  }
}

function flushLocalIce(): void {
  const peerUid = snapshot.peerUid;
  const callId = snapshot.callId;
  if (!peerUid || !callId) return;
  const queued = pendingLocalIce;
  pendingLocalIce = [];
  for (const candidate of queued) {
    sendIce(peerUid, callId, candidate);
  }
}

function createPeer(): RTCPeerConnection {
  const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  remoteStream = new MediaStream();
  connection.ontrack = (event) => {
    const stream = event.streams[0];
    if (stream) {
      remoteStream = stream;
    } else if (remoteStream) {
      remoteStream.addTrack(event.track);
    }
    patch({ remoteStream });
  };
  connection.onicecandidate = (event) => {
    const candidate = event.candidate ? event.candidate.toJSON() : null;
    if (!snapshot.callId || !snapshot.peerUid) {
      if (candidate) pendingLocalIce.push(candidate);
      return;
    }
    sendIce(snapshot.peerUid, snapshot.callId, candidate);
  };
  connection.onconnectionstatechange = () => {
    if (!pc) return;
    if (pc.connectionState === 'connected') {
      clearCallTimers();
      patch({
        phase: 'active',
        startedAt: snapshot.startedAt || Date.now(),
        error: null,
      });
    } else if (pc.connectionState === 'failed') {
      finishCall('通话连接失败。', true);
    }
  };
  pc = connection;
  return connection;
}

async function sendOfferIfReady(): Promise<void> {
  if (!remoteReady || offerSent || !pendingOffer || !snapshot.callId || !snapshot.peerUid) return;
  offerSent = true;
  sendIce(snapshot.peerUid, snapshot.callId, null, pendingOffer);
  flushLocalIce();
}

async function applyRemoteOffer(sdp: RTCSessionDescriptionInit): Promise<void> {
  if (!pc) {
    pendingRemoteOffer = sdp;
    return;
  }
  if (pc.signalingState !== 'stable' && pc.remoteDescription) return;
  await pc.setRemoteDescription(sdp);
  await flushRemoteIce();
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  if (snapshot.peerUid && snapshot.callId && pc.localDescription) {
    sendAnswer(snapshot.peerUid, snapshot.callId, pc.localDescription.toJSON());
  }
  patch({ phase: snapshot.phase === 'incoming' ? 'connecting' : snapshot.phase });
}

async function applyRemoteAnswer(sdp: RTCSessionDescriptionInit): Promise<void> {
  if (!pc) return;
  if (pc.signalingState !== 'have-local-offer') return;
  await pc.setRemoteDescription(sdp);
  await flushRemoteIce();
  patch({ phase: 'connecting' });
}

function isOfferSdp(sdp: RTCSessionDescriptionInit | null | undefined): sdp is RTCSessionDescriptionInit {
  return !!sdp && (sdp.type === 'offer' || (!sdp.type && !!sdp.sdp));
}

function isAnswerSdp(sdp: RTCSessionDescriptionInit | null | undefined): sdp is RTCSessionDescriptionInit {
  return !!sdp && sdp.type === 'answer';
}

function handleSignal(payload: SignalPayload): void {
  if (!payload?.type) return;

  if (payload.type === 'call-invite') {
    const call = payload.call || {};
    const callId = String(call.id || payload.callId || '');
    const fromUid = String(call.fromUid || payload.fromUid || payload.from?.uid || '');
    if (!callId || !fromUid) return;
    if (fromUid === currentUid()) return;
    if (snapshot.phase !== 'idle' && snapshot.phase !== 'ended') {
      sendHangup(fromUid, callId);
      return;
    }
    clearCallTimers();
    const video = !!(call.video ?? payload.video);
    const peerName = payload.from?.displayName || snapshot.peerName || '对方';
    patch({
      phase: 'incoming',
      callId,
      peerUid: fromUid,
      peerName,
      conversationId: String(call.conversationId || payload.conversationId || ''),
      video,
      error: null,
      incoming: { callId, fromUid, video },
    });
    armRingTimeout();
    return;
  }

  const fromUid = String(payload.fromUid || '');
  const callId = String(payload.callId || '');
  if (fromUid && snapshot.peerUid && fromUid !== snapshot.peerUid) return;
  if (callId && snapshot.callId && callId !== snapshot.callId) return;

  if (payload.type === 'call-hangup') {
    if (snapshot.phase === 'idle') return;
    finishCall(snapshot.phase === 'incoming' ? '对方已取消。' : '通话已结束。', false);
    return;
  }

  if (payload.type === 'call-answer' && payload.sdp) {
    if (!snapshot.callId && callId) patch({ callId });
    if (isAnswerSdp(payload.sdp)) {
      applyRemoteAnswer(payload.sdp).catch(() => finishCall('无法接通通话。', true));
    } else if (isOfferSdp(payload.sdp)) {
      applyRemoteOffer(payload.sdp).catch(() => finishCall('无法接通通话。', true));
    }
    return;
  }

  if (payload.type === 'call-ice') {
    if (callId && !snapshot.callId) patch({ callId });
    if (payload.sdp && isOfferSdp(payload.sdp)) {
      applyRemoteOffer(payload.sdp).catch(() => finishCall('无法接通通话。', true));
    }
    if (payload.candidate) {
      if (pc?.remoteDescription) {
        pc.addIceCandidate(payload.candidate).catch(() => {});
      } else {
        pendingRemoteIce.push(payload.candidate);
      }
    } else if (!payload.sdp && snapshot.phase === 'outgoing') {
      remoteReady = true;
      sendOfferIfReady().catch(() => finishCall('无法接通通话。', true));
    }
  }
}

export async function startCall(options: StartCallOptions): Promise<void> {
  const toUid = String(options.toUid || '');
  const conversationId = String(options.conversationId || '');
  const video = !!options.video;
  if (!toUid || !conversationId) {
    throw new Error('无法发起通话：缺少对方或会话信息。');
  }
  if (snapshot.phase !== 'idle' && snapshot.phase !== 'ended') {
    throw new Error('当前已有通话进行中。');
  }

  clearCallTimers();
  resetPeer();
  patch({
    ...emptySnapshot(),
    phase: 'outgoing',
    peerUid: toUid,
    peerName: options.peerName || '对方',
    conversationId,
    video,
  });

  try {
    await ensureCallSocket();
    const stream = await getCallMedia(video);
    localStream = stream;
    const hasVideo = stream.getVideoTracks().length > 0;
    patch({ localStream: stream, video: hasVideo, cameraOff: !hasVideo && video });
    const connection = createPeer();
    attachLocalTracks(connection, stream);
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    pendingOffer = connection.localDescription?.toJSON() || offer;
    sendInvite(toUid, conversationId, hasVideo);
    armRingTimeout();
  } catch (err) {
    const message =
      err instanceof Error && /[\u4e00-\u9fff]/.test(err.message)
        ? err.message
        : describeMediaError(err, video);
    finishCall(message, false);
    throw new Error(message);
  }
}

export async function acceptIncomingCall(incoming?: IncomingCallInfo | null): Promise<void> {
  const info = incoming || snapshot.incoming;
  if (!info) throw new Error('没有待接听的来电。');
  if (snapshot.phase !== 'incoming' && snapshot.phase !== 'idle') {
    throw new Error('当前已有通话进行中。');
  }

  clearCallTimers();
  patch({
    phase: 'connecting',
    callId: info.callId,
    peerUid: info.fromUid,
    video: info.video,
    incoming: info,
    error: null,
  });

  try {
    await ensureCallSocket();
    const stream = await getCallMedia(info.video);
    localStream = stream;
    const hasVideo = stream.getVideoTracks().length > 0;
    patch({ localStream: stream, video: hasVideo || info.video, cameraOff: info.video && !hasVideo });
    const connection = createPeer();
    attachLocalTracks(connection, stream);
    sendIce(info.fromUid, info.callId, null);
    flushLocalIce();
    if (pendingRemoteOffer) {
      const offer = pendingRemoteOffer;
      pendingRemoteOffer = null;
      await applyRemoteOffer(offer);
    }
  } catch (err) {
    const message =
      err instanceof Error && /[\u4e00-\u9fff]/.test(err.message)
        ? err.message
        : describeMediaError(err, info.video);
    finishCall(message, true);
    throw new Error(message);
  }
}

export function rejectIncomingCall(incoming?: IncomingCallInfo | null): void {
  const info = incoming || snapshot.incoming;
  if (info) sendHangup(info.fromUid, info.callId);
  finishCall(null, false);
}

export function hangupCall(): void {
  if (snapshot.phase === 'idle') return;
  finishCall(null, true);
}

export function setCallMuted(muted: boolean): void {
  localStream?.getAudioTracks().forEach((track) => {
    track.enabled = !muted;
  });
  patch({ muted });
}

export function setCallCameraOff(cameraOff: boolean): void {
  localStream?.getVideoTracks().forEach((track) => {
    track.enabled = !cameraOff;
  });
  patch({ cameraOff });
}

export function presentIncomingCall(incoming: IncomingCallInfo, peerName?: string): void {
  if (snapshot.phase !== 'idle' && snapshot.phase !== 'ended') return;
  patch({
    phase: 'incoming',
    callId: incoming.callId,
    peerUid: incoming.fromUid,
    peerName: peerName || snapshot.peerName || '对方',
    video: incoming.video,
    incoming,
    error: null,
  });
  armRingTimeout();
}

export function closeCallSocket(): void {
  socketClosed = true;
  clearSocketTimers();
  socket?.close();
  socket = null;
  socketReady = null;
}
