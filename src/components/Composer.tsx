import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BellOff,
  Check,
  EyeOff,
  Mic,
  Paperclip,
  Plus,
  Smile,
  Sticker,
  Trash2,
  Vote,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { prepareFileAttachment, type PreparedMedia } from '../lib/media';
import {
  isVoiceRecordingSupported,
  startVoiceRecording,
  type ActiveVoiceRecording,
} from '../lib/voiceRecorder';
import { formatBytes, formatDuration } from '../lib/utils';
import type { ChatMessage, ReplyPreview } from '../types/chat';
import '../styles/composer.css';

const COMMON_EMOJIS = [
  '😀', '😄', '😁', '😂', '🤣', '😊', '😍', '🥰',
  '😘', '😎', '🤔', '😅', '😭', '😤', '😮', '😴',
  '👍', '👎', '👌', '✌️', '🤝', '👏', '🙏', '💪',
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '💔',
  '🔥', '✨', '🎉', '🎊', '💯', '✅', '❌', '⭐',
  '☀️', '🌙', '☕', '🍵', '🍔', '🍕', '🎂', '🚀',
  '👀', '🫡', '🫠', '🤩', '🥳', '🥺', '🤗', '🤭',
  '💬', '📎', '📷', '🎧', '💻', '⏰', '📍', '💡',
];

const STICKERS = [
  '😀', '😂', '🥰', '😎', '😭', '😡', '👍', '🙏',
  '🎉', '🔥', '❤️', '🌹', '🍀', '⭐', '💯', '🤝',
];

type ComposerPanel = 'emoji' | 'sticker' | 'poll' | 'plus' | null;

interface ComposerProps {
  value: string;
  onChange: (val: string) => void;
  replyTo: ReplyPreview | null;
  editingMessage: ChatMessage | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSendText: (text: string, isSilent: boolean) => Promise<void>;
  onSendMedia: (
    type: 'image' | 'file' | 'voice',
    caption: string,
    media: PreparedMedia,
    isSilent: boolean,
    viewOnce?: boolean
  ) => Promise<void>;
  onEditLastOwnMessage: () => void;
  onTyping: () => void;
  onError: (msg: string) => void;
  disabled?: boolean;
  onSendSticker?: (sticker: string, isSilent: boolean) => Promise<void> | void;
  onSendPoll?: (question: string, options: string[], isSilent: boolean) => Promise<void> | void;
  onSendViewOnceImage?: (
    caption: string,
    media: PreparedMedia,
    isSilent: boolean
  ) => Promise<void> | void;
}

export function Composer({
  value,
  onChange,
  replyTo,
  editingMessage,
  onCancelReply,
  onCancelEdit,
  onSendText,
  onSendMedia,
  onEditLastOwnMessage,
  onTyping,
  onError,
  disabled,
  onSendSticker,
  onSendPoll,
  onSendViewOnceImage,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<ActiveVoiceRecording | null>(null);
  const emojiWrapRef = useRef<HTMLDivElement | null>(null);

  const [pendingFile, setPendingFile] = useState<{
    kind: 'image' | 'file';
    prepared: PreparedMedia;
  } | null>(null);
  const [silentMode, setSilentMode] = useState(false);
  const [panel, setPanel] = useState<ComposerPanel>(null);
  const [viewOnce, setViewOnce] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [recording, setRecording] = useState(false);
  const [recElapsed, setRecElapsed] = useState(0);
  const [recBars, setRecBars] = useState<number[]>(Array(18).fill(0.2));
  const [sending, setSending] = useState(false);

  const panelOpen = panel !== null;
  const pollReady =
    pollQuestion.trim().length > 0 &&
    pollOptions.map((opt) => opt.trim()).filter(Boolean).length >= 2 &&
    pollOptions.every((opt) => opt.trim().length > 0);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [value]);

  useEffect(() => {
    if (replyTo || editingMessage) {
      textareaRef.current?.focus();
    }
  }, [replyTo, editingMessage]);

  useEffect(() => {
    if (!pendingFile || pendingFile.kind !== 'image') {
      setViewOnce(false);
    }
  }, [pendingFile]);

  useEffect(() => {
    if (!panelOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (emojiWrapRef.current && !emojiWrapRef.current.contains(e.target as Node)) {
        setPanel(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanel(null);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [panelOpen]);

  const closePanel = () => setPanel(null);

  const resetPoll = () => {
    setPollQuestion('');
    setPollOptions(['', '']);
  };

  const handleAttachFile = async (file: File) => {
    try {
      const prepared = await prepareFileAttachment(file);
      const kind = file.type.startsWith('image/') ? 'image' : 'file';
      setPendingFile({ kind, prepared });
      setViewOnce(false);
      closePanel();
      textareaRef.current?.focus();
    } catch (err) {
      onError(err instanceof Error ? err.message : '附件处理失败');
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value + emoji);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + emoji + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const sendSticker = async (sticker: string) => {
    if (sending || disabled) return;
    const isSilent = silentMode;
    try {
      setSending(true);
      closePanel();
      if (onSendSticker) {
        await onSendSticker(sticker, isSilent);
      } else {
        await onSendText(sticker, isSilent);
      }
      setSilentMode(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : '贴纸发送失败');
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const sendPoll = async () => {
    if (sending || disabled) return;
    const question = pollQuestion.trim();
    const options = pollOptions.map((opt) => opt.trim()).filter(Boolean);
    if (!question) {
      onError('请填写投票问题');
      return;
    }
    if (options.length < 2) {
      onError('投票至少需要两个选项');
      return;
    }
    if (options.length > 4) {
      onError('投票最多四个选项');
      return;
    }
    const isSilent = silentMode;
    try {
      setSending(true);
      if (onSendPoll) {
        await onSendPoll(question, options, isSilent);
      } else {
        onError('当前会话暂不支持发起投票');
        return;
      }
      resetPoll();
      closePanel();
      setSilentMode(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : '投票发送失败');
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const submit = async (forceSilent = false) => {
    if (sending || disabled) return;
    const isSilent = forceSilent || silentMode;
    try {
      setSending(true);
      closePanel();
      if (pendingFile) {
        const once = pendingFile.kind === 'image' && viewOnce;
        if (once && onSendViewOnceImage) {
          await onSendViewOnceImage(value, pendingFile.prepared, isSilent);
        } else {
          await onSendMedia(pendingFile.kind, value, pendingFile.prepared, isSilent, once);
        }
        setPendingFile(null);
        setViewOnce(false);
        onChange('');
        setSilentMode(false);
        return;
      }
      if (!value.trim()) return;
      await onSendText(value, isSilent);
      onChange('');
      setSilentMode(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : '发送失败');
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'ArrowUp' && !value && !editingMessage && !pendingFile) {
      e.preventDefault();
      onEditLastOwnMessage();
      return;
    }
    if (e.key === 'Escape') {
      if (panelOpen) closePanel();
      else if (editingMessage) onCancelEdit();
      else if (replyTo) onCancelReply();
      else if (pendingFile) setPendingFile(null);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit(false);
      return;
    }
    if (e.key === 'Enter' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit(true);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          handleAttachFile(f);
          return;
        }
      }
    }
  };

  const beginRecording = async () => {
    if (!isVoiceRecordingSupported()) {
      onError('当前浏览器不支持录音功能');
      return;
    }
    try {
      setRecElapsed(0);
      setRecording(true);
      const rec = await startVoiceRecording((level, elapsed) => {
        setRecElapsed(elapsed);
        setRecBars((prev) => [...prev.slice(1), level]);
        if (elapsed >= 60) {
          finishRecording();
        }
      });
      recorderRef.current = rec;
    } catch {
      setRecording(false);
      onError('无法访问麦克风，请检查浏览器录音权限');
    }
  };

  const cancelRecording = () => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setRecording(false);
  };

  const finishRecording = async () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (!rec) return;
    try {
      const prepared = await rec.stop();
      if (!prepared) return;
      await onSendMedia('voice', '', prepared, silentMode);
      setSilentMode(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : '语音发送失败');
    }
  };

  const canSend = Boolean(value.trim() || pendingFile);

  return (
    <div
      className="nc-composer-dock"
      ref={emojiWrapRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) handleAttachFile(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleAttachFile(f);
          e.target.value = '';
        }}
      />

      {(panel === 'emoji' || panel === 'sticker') && (
        <div
          className="nc-composer-panel"
          role="dialog"
          aria-label={panel === 'sticker' ? '选择贴纸' : '选择表情'}
        >
          <div className="nc-composer-tabs">
            <button
              type="button"
              className={`nc-composer-tab ${panel === 'emoji' ? 'active' : ''}`}
              onClick={() => setPanel('emoji')}
            >
              表情
            </button>
            <button
              type="button"
              className={`nc-composer-tab ${panel === 'sticker' ? 'active' : ''}`}
              onClick={() => setPanel('sticker')}
            >
              贴纸
            </button>
          </div>
          {panel === 'emoji' ? (
            <div className="nc-emoji-grid">
              {COMMON_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="nc-emoji-cell"
                  onClick={() => insertEmoji(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : (
            <div className="nc-sticker-grid">
              {STICKERS.map((sticker) => (
                <button
                  key={sticker}
                  type="button"
                  className="nc-sticker-cell"
                  onClick={() => sendSticker(sticker)}
                  aria-label={`发送贴纸 ${sticker}`}
                >
                  {sticker}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {panel === 'poll' && (
        <div className="nc-composer-panel nc-poll-panel" role="dialog" aria-label="发起投票">
          <div className="nc-poll-title">发起投票</div>
          <label className="nc-poll-label" htmlFor="nc-poll-question">
            投票问题
          </label>
          <input
            id="nc-poll-question"
            className="nc-poll-input"
            value={pollQuestion}
            maxLength={120}
            placeholder="想问大家什么？"
            onChange={(e) => setPollQuestion(e.target.value)}
          />
          <div className="nc-poll-label">选项（2–4 个）</div>
          {pollOptions.map((opt, idx) => (
            <div className="nc-poll-option-row" key={idx}>
              <input
                className="nc-poll-input"
                value={opt}
                maxLength={60}
                placeholder={`选项 ${idx + 1}`}
                onChange={(e) => {
                  const next = [...pollOptions];
                  next[idx] = e.target.value;
                  setPollOptions(next);
                }}
              />
              {pollOptions.length > 2 && (
                <button
                  type="button"
                  className="nc-poll-remove"
                  aria-label={`删除选项 ${idx + 1}`}
                  onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {pollOptions.length < 4 && (
            <button
              type="button"
              className="nc-poll-add"
              onClick={() => setPollOptions([...pollOptions, ''])}
            >
              添加选项
            </button>
          )}
          <div className="nc-poll-actions">
            <button
              type="button"
              className="nc-poll-btn ghost"
              onClick={() => {
                resetPoll();
                closePanel();
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="nc-poll-btn primary"
              disabled={!pollReady || sending}
              onClick={() => sendPoll()}
            >
              发送投票
            </button>
          </div>
        </div>
      )}

      {panel === 'plus' && (
        <div className="nc-plus-sheet" role="dialog" aria-label="更多">
          <div className="nc-plus-grid">
            <button
              type="button"
              className="nc-plus-item"
              onClick={() => {
                closePanel();
                fileInputRef.current?.click();
              }}
            >
              <span className="nc-plus-icon">
                <Paperclip size={22} />
              </span>
              文件
            </button>
            <button
              type="button"
              className="nc-plus-item"
              onClick={() => setPanel('sticker')}
            >
              <span className="nc-plus-icon">
                <Sticker size={22} />
              </span>
              贴纸
            </button>
            <button
              type="button"
              className="nc-plus-item"
              onClick={() => setPanel('poll')}
            >
              <span className="nc-plus-icon">
                <Vote size={22} />
              </span>
              投票
            </button>
            <button
              type="button"
              className="nc-plus-item"
              onClick={() => {
                setSilentMode((s) => !s);
                closePanel();
              }}
            >
              <span className="nc-plus-icon">
                <BellOff size={22} />
              </span>
              {silentMode ? '取消静音' : '静音发送'}
            </button>
          </div>
        </div>
      )}

      {!editingMessage && !recording && (
        <>
          <GlassButton
            size="lg"
            className="w-12 !px-0"
            onClick={() => fileInputRef.current?.click()}
            title="附件"
            aria-label="附件"
          >
            <Paperclip />
          </GlassButton>
          <GlassButton
            size="lg"
            className="w-12 !px-0"
            onClick={() => setPanel((cur) => (cur === 'plus' ? null : 'plus'))}
            title="更多"
            aria-label="更多"
          >
            <Plus />
          </GlassButton>
        </>
      )}

      <div className="nc-composer-card">
        {editingMessage && (
          <div className="nc-composer-banner">
            <div className="nc-composer-banner-body">
              <div style={{ minWidth: 0 }}>
                <div className="nc-composer-banner-title">编辑</div>
                <div className="nc-composer-banner-sub">{editingMessage.content}</div>
              </div>
            </div>
            <GlassButton size="sm" className="w-8 !px-0" onClick={onCancelEdit} aria-label="取消编辑">
              <X />
            </GlassButton>
          </div>
        )}

        {!editingMessage && replyTo && (
          <div className="nc-composer-banner">
            <div className="nc-composer-banner-body">
              <div style={{ minWidth: 0 }}>
                <div className="nc-composer-banner-title">回复 {replyTo.senderName}</div>
                <div className="nc-composer-banner-sub">{replyTo.preview}</div>
              </div>
            </div>
            <GlassButton size="sm" className="w-8 !px-0" onClick={onCancelReply} aria-label="取消回复">
              <X />
            </GlassButton>
          </div>
        )}

        {pendingFile && (
          <div className="nc-composer-banner">
            <div className="nc-composer-banner-body">
              {pendingFile.kind === 'image' && (
                <img
                  src={pendingFile.prepared.dataUrl}
                  alt=""
                  style={{ width: 42, height: 42, objectFit: 'cover', borderRadius: 8 }}
                />
              )}
              <div style={{ minWidth: 0 }}>
                <div className="nc-composer-banner-title">
                  {pendingFile.kind === 'image' ? (viewOnce ? '图片 · 仅看一次' : '图片') : '文件'}
                </div>
                <div className="nc-composer-banner-sub">
                  {pendingFile.prepared.meta.fileName} · {formatBytes(pendingFile.prepared.meta.sizeBytes)}
                </div>
              </div>
            </div>
            <div className="nc-composer-banner-actions">
              {pendingFile.kind === 'image' && (
                <button
                  type="button"
                  className={`nc-view-once ${viewOnce ? 'active' : ''}`}
                  onClick={() => setViewOnce((v) => !v)}
                  aria-pressed={viewOnce}
                  title="仅看一次"
                >
                  <EyeOff size={13} />
                  仅看一次
                </button>
              )}
              <GlassButton
                size="sm"
                className="w-8 !px-0"
                onClick={() => {
                  setPendingFile(null);
                  setViewOnce(false);
                }}
                aria-label="移除附件"
              >
                <X />
              </GlassButton>
            </div>
          </div>
        )}

        <div className="nc-composer-row">
          {recording ? (
            <>
              <GlassButton
                size="sm"
                className="w-8 !px-0 text-[#ff3b30] dark:text-[#ff453a]"
                onClick={cancelRecording}
                aria-label="取消录音"
              >
                <Trash2 />
              </GlassButton>
              <div className="nc-recording-bar">
                <span className="nc-rec-dot" />
                <span style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums', fontWeight: 500 }}>
                  {formatDuration(recElapsed)}
                </span>
                <div className="nc-rec-wave">
                  {recBars.map((b, i) => (
                    <span key={i} style={{ height: `${Math.max(18, Math.round(b * 100))}%` }} />
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`nc-icon-btn ${panel === 'emoji' || panel === 'sticker' ? 'active' : ''}`}
                onClick={() =>
                  setPanel((cur) => (cur === 'emoji' || cur === 'sticker' ? null : 'emoji'))
                }
                title="表情"
                aria-label="表情"
              >
                <Smile size={20} />
              </button>

              {!editingMessage && (
                <button
                  type="button"
                  className={`nc-icon-btn ${panel === 'sticker' ? 'active' : ''}`}
                  onClick={() => setPanel((cur) => (cur === 'sticker' ? null : 'sticker'))}
                  title="贴纸"
                  aria-label="贴纸"
                >
                  <Sticker size={18} />
                </button>
              )}

              {!editingMessage && (
                <button
                  type="button"
                  className={`nc-icon-btn ${panel === 'poll' ? 'active' : ''}`}
                  onClick={() => setPanel((cur) => (cur === 'poll' ? null : 'poll'))}
                  title="投票"
                  aria-label="投票"
                >
                  <Vote size={18} />
                </button>
              )}

              <textarea
                ref={textareaRef}
                rows={1}
                value={value}
                placeholder={
                  editingMessage
                    ? '编辑'
                    : silentMode
                      ? '静音发送'
                      : '消息'
                }
                onChange={(e) => {
                  onChange(e.target.value);
                  onTyping();
                }}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
              />

              {!editingMessage && (
                <button
                  type="button"
                  className={`nc-icon-btn ${silentMode ? 'active' : ''}`}
                  onClick={() => setSilentMode((s) => !s)}
                  title="静音发送"
                  aria-label="静音发送"
                >
                  <BellOff size={18} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {recording ? (
        <GlassButton
          size="lg"
          material="tinted"
          className="w-12 !px-0 bg-[#007aff] text-white dark:bg-[#2f95ff]"
          onClick={finishRecording}
          aria-label="发送语音"
        >
          <ArrowUp strokeWidth={2.4} />
        </GlassButton>
      ) : canSend || editingMessage ? (
        <GlassButton
          size="lg"
          material={silentMode ? 'clear' : 'tinted'}
          className={`w-12 !px-0 ${silentMode ? '' : 'bg-[#007aff] text-white dark:bg-[#2f95ff]'}`}
          onClick={() => submit(false)}
          onContextMenu={(e) => {
            if (editingMessage) return;
            e.preventDefault();
            submit(true);
          }}
          disabled={sending}
          title={editingMessage ? '保存' : '发送'}
          aria-label={editingMessage ? '保存' : '发送'}
        >
          {editingMessage ? <Check strokeWidth={2.4} /> : <ArrowUp strokeWidth={2.4} />}
        </GlassButton>
      ) : (
        <GlassButton
          size="lg"
          className="w-12 !px-0"
          onClick={beginRecording}
          title="语音"
          aria-label="语音"
        >
          <Mic />
        </GlassButton>
      )}
    </div>
  );
}
