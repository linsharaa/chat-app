import { readBlobAsDataUrl, type PreparedMedia } from './media';

export interface ActiveVoiceRecording {
  stop: () => Promise<PreparedMedia | null>;
  cancel: () => void;
}

export function isVoiceRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined'
  );
}

export async function startVoiceRecording(
  onLevel: (level: number, elapsedSec: number) => void
): Promise<ActiveVoiceRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ua = navigator.userAgent || '';
  const appleTouch =
    /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const preferredTypes = appleTouch
    ? ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

  const recorder = new MediaRecorder(
    stream,
    mimeType ? { mimeType, audioBitsPerSecond: 24000 } : undefined
  );
  const chunks: Blob[] = [];
  const rawLevels: number[] = [];
  const startedAt = Date.now();
  let cancelled = false;

  // Web Audio analyser for real waveform visualization
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const audioCtx = AudioCtx ? new AudioCtx() : null;
  let analyser: AnalyserNode | null = null;
  let dataArray: Uint8Array<ArrayBuffer> | null = null;

  if (audioCtx) {
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const source = audioCtx.createMediaStreamSource(stream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }

  const timer = window.setInterval(() => {
    let level = 0.25;
    if (analyser && dataArray) {
      analyser.getByteTimeDomainData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const v = (dataArray[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / dataArray.length);
      level = Math.min(1, Math.max(0.12, rms * 4.5));
    }
    rawLevels.push(level);
    const elapsedSec = (Date.now() - startedAt) / 1000;
    onLevel(level, elapsedSec);
  }, 100);

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.start(150);

  const cleanup = () => {
    window.clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    audioCtx?.close().catch(() => {});
  };

  return {
    cancel: () => {
      cancelled = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      cleanup();
    },
    stop: () =>
      new Promise((resolve, reject) => {
        if (cancelled) {
          resolve(null);
          return;
        }
        recorder.onstop = async () => {
          cleanup();
          if (cancelled) {
            resolve(null);
            return;
          }
          const durationSec = Math.max(1, (Date.now() - startedAt) / 1000);
          const finalMime = recorder.mimeType || mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size < 200) {
            resolve(null);
            return;
          }
          try {
            if (Math.round(durationSec) > 65) {
              reject(new Error('语音过长，请控制在 60 秒以内'));
              return;
            }
            const dataUrl = await readBlobAsDataUrl(blob);
            if (dataUrl.length > 900_000) {
              reject(new Error('语音过长，请控制在 60 秒以内'));
              return;
            }
            // Downsample waveform to 28 crisp digit bars ('1'..'9')
            const bars = 28;
            let waveform = '';
            for (let i = 0; i < bars; i++) {
              let val = 0.25 + ((i * 7) % 5) * 0.12;
              if (rawLevels.length > 0) {
                const start = Math.floor((i * rawLevels.length) / bars);
                const end = Math.max(start + 1, Math.floor(((i + 1) * rawLevels.length) / bars));
                let avg = 0;
                for (let j = start; j < end && j < rawLevels.length; j++) {
                  avg += rawLevels[j];
                }
                val = avg / Math.max(1, end - start);
              }
              const digit = Math.min(9, Math.max(1, Math.round(val * 9)));
              waveform += String(digit);
            }
            const extension = finalMime.includes('mp4') || finalMime.includes('aac')
              ? 'm4a'
              : finalMime.includes('ogg')
                ? 'ogg'
                : 'webm';
            resolve({
              dataUrl,
              meta: {
                fileName: `voice_${Date.now()}.${extension}`,
                mimeType: finalMime,
                sizeBytes: blob.size,
                durationSec: Math.round(durationSec),
                waveform,
              },
            });
          } catch (err) {
            reject(err);
          }
        };
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          cleanup();
          resolve(null);
        }
      }),
  };
}
