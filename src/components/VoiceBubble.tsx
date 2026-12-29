import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { fetchMediaDataUrl } from '../lib/media';
import { formatDuration } from '../lib/utils';

interface VoiceBubbleProps {
  convId: string;
  mediaId: string | null;
  durationSec: number;
  waveform?: string;
}

export function VoiceBubble({ convId, mediaId, durationSec, waveform }: VoiceBubbleProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const bars =
    typeof waveform === 'string' && waveform.length > 0
      ? Array.from(waveform).map((ch) => {
          const n = Number(ch);
          return Number.isFinite(n) ? Math.min(1, Math.max(0.12, n / 9)) : 0.35;
        })
      : [0.3, 0.5, 0.7, 0.4, 0.85, 0.6, 0.35, 0.75, 0.9, 0.5, 0.4, 0.65, 0.8, 0.45, 0.3, 0.55, 0.7, 0.5, 0.35, 0.6];

  useEffect(() => {
    let active = true;
    if (!mediaId) return;
    fetchMediaDataUrl(convId, mediaId)
      .then((url) => {
        if (active && url) setSrc(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [convId, mediaId]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = rate;
  }, [rate]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !el.duration || !Number.isFinite(el.duration)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * el.duration;
    setProgress(ratio);
  };

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRate((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  return (
    <div className="nc-voice-box">
      <GlassButton
        size="sm"
        material="tinted"
        className="w-8 !px-0 bg-[#007aff] text-white dark:bg-[#2f95ff]"
        onClick={togglePlay}
        disabled={!src}
        aria-label={playing ? '暂停语音' : '播放语音'}
      >
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </GlassButton>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div className="nc-voice-bars" onClick={handleSeek}>
          {bars.map((v, idx) => {
            const ratio = (idx + 1) / bars.length;
            const played = ratio <= progress;
            return (
              <span
                key={idx}
                className={`nc-voice-bar ${played ? 'played' : ''}`}
                style={{ height: `${Math.max(18, Math.round(v * 100))}%` }}
              />
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--text-muted)' }}>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {playing ? formatDuration(currentTime) : formatDuration(durationSec)}
          </span>
          <button type="button" className="nc-voice-speed" onClick={cycleRate}>
            {rate}x
          </button>
        </div>
      </div>

      {src && (
        <audio
          ref={audioRef}
          src={src}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
            setCurrentTime(0);
          }}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (el.duration && Number.isFinite(el.duration)) {
              setProgress(el.currentTime / el.duration);
              setCurrentTime(el.currentTime);
            }
          }}
        />
      )}
    </div>
  );
}
