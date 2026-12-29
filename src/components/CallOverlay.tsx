import { useEffect, useRef, useState, type JSX } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import {
  acceptIncomingCall,
  ensureCallSocket,
  getCallSnapshot,
  hangupCall,
  presentIncomingCall,
  rejectIncomingCall,
  setCallCameraOff,
  setCallMuted,
  startCall as startCallSession,
  subscribeCall,
  type CallSnapshot,
  type IncomingCallInfo,
  type StartCallOptions,
} from '../lib/calls';
import '../styles/calls.css';

export type { IncomingCallInfo, StartCallOptions };

export async function startCall(options: StartCallOptions): Promise<void> {
  return startCallSession(options);
}

function formatElapsed(startedAt: number | null, now: number): string {
  if (!startedAt) return '00:00';
  const total = Math.max(0, Math.floor((now - startedAt) / 1000));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function statusText(snap: CallSnapshot, elapsed: string): string {
  if (snap.error) return snap.error;
  if (snap.phase === 'incoming') return snap.video ? '邀请你视频通话' : '邀请你语音通话';
  if (snap.phase === 'outgoing') return '正在呼叫…';
  if (snap.phase === 'connecting') return '正在连接…';
  if (snap.phase === 'active') return elapsed;
  if (snap.phase === 'ended') return '通话已结束';
  return '';
}

export function CallOverlay(props: {
  currentUid: string;
  peerName: string;
  incoming?: { callId: string; fromUid: string; video: boolean } | null;
  onClose: () => void;
}): JSX.Element | null {
  const { currentUid, peerName, incoming, onClose } = props;
  const [snap, setSnap] = useState<CallSnapshot>(() => getCallSnapshot());
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const closedRef = useRef(false);

  useEffect(() => {
    ensureCallSocket().catch(() => {});
    return subscribeCall(setSnap);
  }, []);

  useEffect(() => {
    if (!incoming) return;
    if (incoming.fromUid === currentUid) return;
    presentIncomingCall(incoming, peerName);
  }, [incoming, peerName, currentUid]);

  useEffect(() => {
    if (snap.phase !== 'active' || !snap.startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [snap.phase, snap.startedAt]);

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = snap.localStream;
  }, [snap.localStream, snap.cameraOff]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = snap.remoteStream;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = snap.remoteStream;
  }, [snap.remoteStream]);

  useEffect(() => {
    if (snap.phase === 'idle') {
      closedRef.current = false;
      return;
    }
    if (snap.phase === 'ended' && !closedRef.current) {
      closedRef.current = true;
      const timer = window.setTimeout(() => onClose(), 900);
      return () => window.clearTimeout(timer);
    }
  }, [snap.phase, onClose]);

  const visible = snap.phase !== 'idle' || !!incoming;
  if (!visible) return null;

  const displayName = peerName || snap.peerName || '对方';
  const elapsed = formatElapsed(snap.startedAt, now);
  const showVideo = snap.video && (!!snap.remoteStream || !!snap.localStream);
  const incomingRinging = snap.phase === 'incoming' || (!!incoming && snap.phase === 'idle');

  const onAccept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await acceptIncomingCall(incoming || snap.incoming);
    } catch {
      // error is stored on the snapshot
    } finally {
      setBusy(false);
    }
  };

  const onReject = () => {
    rejectIncomingCall(incoming || snap.incoming);
    onClose();
  };

  const onHangup = () => {
    hangupCall();
    onClose();
  };

  return (
    <div className="nc-call-overlay" role="dialog" aria-modal="true" aria-label="通话" data-uid={currentUid}>
      <audio ref={remoteAudioRef} autoPlay />
      {showVideo ? (
        <video
          ref={remoteVideoRef}
          className="nc-call-remote-video"
          autoPlay
          playsInline
        />
      ) : (
        <div className="nc-call-voice-stage">
          <div className="nc-call-avatar" aria-hidden="true">
            {displayName.slice(0, 1)}
          </div>
        </div>
      )}

      {snap.video && snap.localStream && !snap.cameraOff && (
        <video
          ref={localVideoRef}
          className="nc-call-local-video"
          autoPlay
          playsInline
          muted
        />
      )}

      <GlassCard surface="liquid" className="nc-call-top rounded-[28px]">
        <div className="nc-call-peer">{displayName}</div>
        <div className={`nc-call-status${snap.error ? ' is-error' : ''}`}>{statusText(snap, elapsed)}</div>
      </GlassCard>

      <GlassCard surface="liquid" className="nc-call-controls rounded-[32px]">
        {incomingRinging ? (
          <>
            <GlassButton
              size="xl"
              surface="liquid"
              material="tinted"
              pull={false}
              className="nc-call-btn decline w-16 !px-0 bg-[#ef4444] text-white"
              onClick={onReject}
              aria-label="拒绝"
            >
              <PhoneOff />
            </GlassButton>
            <GlassButton
              size="xl"
              surface="liquid"
              material="tinted"
              pull={false}
              className="nc-call-btn accept w-16 !px-0 bg-[#22c55e] text-white"
              onClick={onAccept}
              disabled={busy}
              aria-label="接听"
            >
              {snap.video ? <Video /> : <Phone />}
            </GlassButton>
          </>
        ) : (
          <>
            <GlassButton
              size="xl"
              surface="liquid"
              material={snap.muted ? 'tinted' : 'clear'}
              pull={false}
              className={`nc-call-btn w-16 !px-0${snap.muted ? ' is-off bg-white text-[#111827]' : ' text-white'}`}
              onClick={() => setCallMuted(!snap.muted)}
              aria-label={snap.muted ? '取消静音' : '静音'}
            >
              {snap.muted ? <MicOff /> : <Mic />}
            </GlassButton>
            {snap.video && (
              <GlassButton
                size="xl"
                surface="liquid"
                material={snap.cameraOff ? 'tinted' : 'clear'}
                pull={false}
                className={`nc-call-btn w-16 !px-0${snap.cameraOff ? ' is-off bg-white text-[#111827]' : ' text-white'}`}
                onClick={() => setCallCameraOff(!snap.cameraOff)}
                aria-label={snap.cameraOff ? '打开摄像头' : '关闭摄像头'}
              >
                {snap.cameraOff ? <VideoOff /> : <Video />}
              </GlassButton>
            )}
            <GlassButton
              size="xl"
              surface="liquid"
              material="tinted"
              pull={false}
              className="nc-call-btn decline w-16 !px-0 bg-[#ef4444] text-white"
              onClick={onHangup}
              aria-label="挂断"
            >
              <PhoneOff />
            </GlassButton>
          </>
        )}
      </GlassCard>
    </div>
  );
}
