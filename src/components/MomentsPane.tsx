import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { postStatus, viewStatus } from '../lib/plusApi';
import { prepareFileAttachment, type PreparedMedia } from '../lib/media';
import type { StatusItem, UserProfile } from '../types/chat';
import '../styles/moments.css';

const TEXT_MAX = 280;
const MEDIA_MAX_CHARS = 900_000;
const VIEWER_MS = 5000;

export interface MomentsPaneProps {
  currentUid: string;
  usersById: Record<string, UserProfile>;
  statuses: StatusItem[];
  onPosted: () => void;
  onNotify: (msg: string) => void;
}

interface StatusGroup {
  uid: string;
  items: StatusItem[];
  latestAt: number;
  hasUnseen: boolean;
}

function authorName(uid: string, usersById: Record<string, UserProfile>, currentUid: string): string {
  const user = usersById[uid];
  if (user?.displayName?.trim()) return user.displayName.trim();
  if (user?.handle?.trim()) return user.handle.trim();
  if (uid === currentUid) return '我';
  return '未知用户';
}

function formatStatusTime(createdAt: number): string {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const clock = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (sameDay) return clock;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${clock}`;
  }
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日 ${clock}`;
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${clock}`;
}

function remainingLabel(expiresAt: number, now: number): string {
  const ms = expiresAt - now;
  if (ms <= 0) return '已过期';
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  if (hours >= 1) return `还剩 ${hours} 小时`;
  if (minutes >= 1) return `还剩 ${minutes} 分钟`;
  return '即将消失';
}

function isLive(status: StatusItem, now: number): boolean {
  return Boolean(status?.id) && status.expiresAt > now;
}

function isSeen(status: StatusItem, currentUid: string, localSeen: Set<string>): boolean {
  if (status.uid === currentUid) return true;
  if (localSeen.has(status.id)) return true;
  return Array.isArray(status.viewerIds) && status.viewerIds.includes(currentUid);
}

export function MomentsPane({
  currentUid,
  usersById,
  statuses,
  onPosted,
  onNotify,
}: MomentsPaneProps): JSX.Element {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const viewedRef = useRef<Set<string>>(new Set());
  const stepViewerRef = useRef<(delta: number) => void>(() => {});

  const [now, setNow] = useState(() => Date.now());
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<PreparedMedia | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [posting, setPosting] = useState(false);
  const [localSeen, setLocalSeen] = useState<Set<string>>(() => new Set());
  const [viewer, setViewer] = useState<{ uid: string; index: number } | null>(null);
  const [viewerProgress, setViewerProgress] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const liveStatuses = useMemo(() => {
    return (statuses || [])
      .filter((item) => isLive(item, now))
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [statuses, now]);

  const groups = useMemo(() => {
    const byUid = new Map<string, StatusItem[]>();
    for (const item of liveStatuses) {
      const list = byUid.get(item.uid);
      if (list) list.push(item);
      else byUid.set(item.uid, [item]);
    }
    const next: StatusGroup[] = [];
    for (const [uid, items] of byUid) {
      items.sort((a, b) => a.createdAt - b.createdAt);
      next.push({
        uid,
        items,
        latestAt: items[items.length - 1]?.createdAt || 0,
        hasUnseen: items.some((item) => !isSeen(item, currentUid, localSeen)),
      });
    }
    next.sort((a, b) => {
      if (a.uid === currentUid) return -1;
      if (b.uid === currentUid) return 1;
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      return b.latestAt - a.latestAt;
    });
    return next;
  }, [liveStatuses, currentUid, localSeen]);

  const myGroup = groups.find((group) => group.uid === currentUid) || null;
  const viewerGroup = viewer ? groups.find((group) => group.uid === viewer.uid) || null : null;
  const viewerItem =
    viewer && viewerGroup ? viewerGroup.items[Math.min(viewer.index, viewerGroup.items.length - 1)] : null;

  const markViewed = useCallback(
    async (status: StatusItem) => {
      if (!status?.id) return;
      if (isSeen(status, currentUid, viewedRef.current)) return;
      viewedRef.current.add(status.id);
      setLocalSeen((prev) => {
        if (prev.has(status.id)) return prev;
        const next = new Set(prev);
        next.add(status.id);
        return next;
      });
      try {
        await viewStatus(status.id);
      } catch (err) {
        viewedRef.current.delete(status.id);
        setLocalSeen((prev) => {
          if (!prev.has(status.id)) return prev;
          const next = new Set(prev);
          next.delete(status.id);
          return next;
        });
        onNotify(err instanceof Error ? err.message : '标记已读失败');
      }
    },
    [currentUid, onNotify]
  );

  const openGroup = useCallback(
    (uid: string, startIndex?: number) => {
      const group = groups.find((item) => item.uid === uid);
      if (!group || group.items.length === 0) return;
      const firstUnseen = group.items.findIndex((item) => !isSeen(item, currentUid, localSeen));
      const index =
        typeof startIndex === 'number'
          ? Math.min(Math.max(0, startIndex), group.items.length - 1)
          : firstUnseen >= 0
            ? firstUnseen
            : 0;
      setViewer({ uid, index });
      setViewerProgress(0);
    },
    [groups, currentUid, localSeen]
  );

  const closeViewer = useCallback(() => {
    setViewer(null);
    setViewerProgress(0);
  }, []);

  const stepViewer = useCallback(
    (delta: number) => {
      if (!viewer) return;
      const groupIndex = groups.findIndex((group) => group.uid === viewer.uid);
      if (groupIndex < 0) {
        closeViewer();
        return;
      }
      const group = groups[groupIndex];
      const nextIndex = viewer.index + delta;
      if (nextIndex >= 0 && nextIndex < group.items.length) {
        setViewer({ uid: viewer.uid, index: nextIndex });
        setViewerProgress(0);
        return;
      }
      const neighbor = groups[groupIndex + delta];
      if (!neighbor) {
        if (delta > 0) closeViewer();
        return;
      }
      setViewer({
        uid: neighbor.uid,
        index: delta > 0 ? 0 : neighbor.items.length - 1,
      });
      setViewerProgress(0);
    },
    [viewer, groups, closeViewer]
  );

  useEffect(() => {
    if (!viewerItem) return;
    void markViewed(viewerItem);
  }, [viewerItem, markViewed]);

  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeViewer();
      if (e.key === 'ArrowRight') stepViewer(1);
      if (e.key === 'ArrowLeft') stepViewer(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer, closeViewer, stepViewer]);

  useEffect(() => {
    stepViewerRef.current = stepViewer;
  }, [stepViewer]);

  useEffect(() => {
    if (!viewer || !viewerItem) return;
    setViewerProgress(0);
    const started = Date.now();
    const tick = window.setInterval(() => {
      const ratio = Math.min(1, (Date.now() - started) / VIEWER_MS);
      setViewerProgress(ratio);
      if (ratio >= 1) {
        window.clearInterval(tick);
        stepViewerRef.current(1);
      }
    }, 50);
    return () => window.clearInterval(tick);
  }, [viewer?.uid, viewer?.index, viewerItem?.id]);

  const attachImage = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('动态仅支持图片');
      return;
    }
    setAttaching(true);
    try {
      const prepared = await prepareFileAttachment(file);
      if (prepared.dataUrl.length > MEDIA_MAX_CHARS) {
        onNotify('动态图片过大');
        return;
      }
      setPendingImage(prepared);
      textareaRef.current?.focus();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '图片处理失败');
    } finally {
      setAttaching(false);
    }
  };

  const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await attachImage(file);
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void attachImage(file);
          return;
        }
      }
    }
  };

  const submit = async () => {
    if (posting || attaching) return;
    const text = draft.trim().slice(0, TEXT_MAX);
    const mediaDataUrl = pendingImage?.dataUrl || '';
    if (!text && !mediaDataUrl) {
      onNotify('请输入动态内容');
      return;
    }
    setPosting(true);
    try {
      await postStatus(text, mediaDataUrl);
      setDraft('');
      setPendingImage(null);
      onPosted();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '发布失败');
    } finally {
      setPosting(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const onComposerKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const canPost = Boolean(draft.trim() || pendingImage) && !posting && !attaching;
  const me = usersById[currentUid];
  const myName = authorName(currentUid, usersById, currentUid);

  return (
    <section className="mm-pane" aria-label="动态">
      <header className="mm-header">
        <h2 className="mm-title">动态</h2>
        <p className="mm-subtitle">好友动态会保留 24 小时</p>
      </header>

      <form className="mm-composer-shell" onSubmit={onSubmit}>
        <GlassCard surface="liquid" className="mm-composer rounded-[24px]">
          <div className="mm-composer-top">
            <Avatar name={myName} photoURL={me?.photoURL} seed={currentUid} size={40} />
            <textarea
              ref={textareaRef}
              className="mm-composer-input"
              rows={2}
              maxLength={TEXT_MAX}
              value={draft}
              placeholder="分享此刻的想法…"
              onChange={(e) => setDraft(e.target.value.slice(0, TEXT_MAX))}
              onKeyDown={onComposerKey}
              onPaste={onPaste}
              disabled={posting}
            />
          </div>

          {pendingImage && (
            <div className="mm-composer-preview">
              <img src={pendingImage.dataUrl} alt="待发布图片" />
              <GlassButton
                type="button"
                size="lg"
                surface="liquid"
                className="mm-preview-remove w-12 !px-0"
                onClick={() => setPendingImage(null)}
                aria-label="移除图片"
              >
                <X />
              </GlassButton>
            </div>
          )}

          <div className="mm-composer-bar">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => void onPickFile(e)}
            />
            <GlassButton
              type="button"
              size="lg"
              surface="liquid"
              className="mm-attach-btn"
              icon={<ImagePlus />}
              iconPosition="start"
              onClick={() => fileInputRef.current?.click()}
              disabled={posting || attaching}
              title="添加图片"
              aria-label="添加图片"
            >
              {attaching ? '处理中' : '图片'}
            </GlassButton>
            <span className="mm-char-count">
              {draft.trim().length}/{TEXT_MAX}
            </span>
            <GlassButton
              type="submit"
              size="lg"
              surface="liquid"
              material="tinted"
              className="mm-post-btn bg-[#07c160] text-white"
              icon={<Send />}
              iconPosition="start"
              disabled={!canPost}
              aria-label="发布动态"
            >
              {posting ? '发布中' : '发布'}
            </GlassButton>
          </div>
        </GlassCard>
      </form>

      {groups.length > 0 && (
        <div className="mm-rings" role="list" aria-label="状态">
          <button
            type="button"
            className={`mm-ring ${myGroup ? (myGroup.hasUnseen ? 'unseen' : 'seen') : 'mine-empty'}`}
            onClick={() => {
              if (myGroup) openGroup(currentUid);
              else textareaRef.current?.focus();
            }}
            role="listitem"
          >
            <span className="mm-ring-avatar">
              <Avatar name={myName} photoURL={me?.photoURL} seed={currentUid} size={52} />
              {!myGroup && <span className="mm-ring-plus">+</span>}
            </span>
            <span className="mm-ring-name">{myGroup ? '我的动态' : '发动态'}</span>
          </button>
          {groups
            .filter((group) => group.uid !== currentUid)
            .map((group) => {
              const name = authorName(group.uid, usersById, currentUid);
              const user = usersById[group.uid];
              return (
                <button
                  key={group.uid}
                  type="button"
                  className={`mm-ring ${group.hasUnseen ? 'unseen' : 'seen'}`}
                  onClick={() => openGroup(group.uid)}
                  role="listitem"
                >
                  <span className="mm-ring-avatar">
                    <Avatar name={name} photoURL={user?.photoURL} seed={group.uid} size={52} />
                  </span>
                  <span className="mm-ring-name">{name}</span>
                </button>
              );
            })}
        </div>
      )}

      <div className="mm-feed">
        {liveStatuses.length === 0 ? (
          <GlassCard surface="liquid" className="mm-empty rounded-[24px]">
            <div className="mm-empty-title">还没有动态</div>
            <p className="mm-empty-copy">发布一条动态，或等好友分享近况。内容会在 24 小时后自动消失。</p>
          </GlassCard>
        ) : (
          liveStatuses.map((item) => {
            const name = authorName(item.uid, usersById, currentUid);
            const user = usersById[item.uid];
            const seen = isSeen(item, currentUid, localSeen);
            const group = groups.find((entry) => entry.uid === item.uid);
            const indexInGroup = group ? group.items.findIndex((entry) => entry.id === item.id) : 0;
            return (
              <GlassCard
                key={item.id}
                surface="liquid"
                className={`mm-card rounded-[22px] ${seen ? 'seen' : 'unseen'}`}
                onClick={() => openGroup(item.uid, Math.max(0, indexInGroup))}
              >
                <button
                  type="button"
                  className="mm-card-avatar"
                  onClick={(e) => {
                    e.stopPropagation();
                    openGroup(item.uid, Math.max(0, indexInGroup));
                  }}
                  aria-label={`查看 ${name} 的动态`}
                >
                  <span className={`mm-ring-avatar compact ${seen ? 'seen' : 'unseen'}`}>
                    <Avatar name={name} photoURL={user?.photoURL} seed={item.uid} size={42} />
                  </span>
                </button>
                <div className="mm-card-body">
                  <div className="mm-card-meta">
                    <span className="mm-card-name">{name}</span>
                    {item.uid === currentUid && <span className="mm-mine-tag">我</span>}
                    {!seen && <span className="mm-unseen-dot" aria-label="未读" />}
                  </div>
                  <div className="mm-card-time">
                    <span>{formatStatusTime(item.createdAt)}</span>
                    <span className="mm-dot">·</span>
                    <span>{remainingLabel(item.expiresAt, now)}</span>
                  </div>
                  {item.text ? <p className="mm-card-text">{item.text}</p> : null}
                  {item.mediaDataUrl ? (
                    <img className="mm-card-image" src={item.mediaDataUrl} alt={`${name} 的动态图片`} />
                  ) : null}
                  {item.uid === currentUid && (
                    <div className="mm-card-views">
                      {Math.max(0, (item.viewerIds || []).filter((id) => id !== currentUid).length)} 人看过
                    </div>
                  )}
                </div>
              </GlassCard>
            );
          })
        )}
      </div>

      {viewer && viewerGroup && viewerItem && (
        <div className="mm-viewer" role="dialog" aria-modal="true" aria-label="查看动态">
          <div className="mm-viewer-progress">
            {viewerGroup.items.map((item, index) => (
              <span key={item.id} className="mm-viewer-seg">
                <span
                  className="mm-viewer-seg-fill"
                  style={{
                    width:
                      index < viewer.index ? '100%' : index === viewer.index ? `${viewerProgress * 100}%` : '0%',
                  }}
                />
              </span>
            ))}
          </div>
          <div className="mm-viewer-top">
            <Avatar
              name={authorName(viewerItem.uid, usersById, currentUid)}
              photoURL={usersById[viewerItem.uid]?.photoURL}
              seed={viewerItem.uid}
              size={36}
            />
            <div className="mm-viewer-who">
              <div className="mm-viewer-name">{authorName(viewerItem.uid, usersById, currentUid)}</div>
              <div className="mm-viewer-time">
                {formatStatusTime(viewerItem.createdAt)} · {remainingLabel(viewerItem.expiresAt, now)}
              </div>
            </div>
            <GlassButton
              type="button"
              size="lg"
              surface="liquid"
              className="mm-viewer-close w-12 !px-0"
              onClick={closeViewer}
              aria-label="关闭"
            >
              <X />
            </GlassButton>
          </div>
          <div className="mm-viewer-stage">
            <button
              type="button"
              className="mm-viewer-hit left"
              onClick={() => stepViewer(-1)}
              aria-label="上一条"
            />
            <button
              type="button"
              className="mm-viewer-hit right"
              onClick={() => stepViewer(1)}
              aria-label="下一条"
            />
            {viewerItem.mediaDataUrl ? (
              <img className="mm-viewer-image" src={viewerItem.mediaDataUrl} alt="" />
            ) : null}
            {viewerItem.text ? <p className="mm-viewer-text">{viewerItem.text}</p> : null}
          </div>
        </div>
      )}
    </section>
  );
}
