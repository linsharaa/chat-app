import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  LogOut,
  Megaphone,
  MessageSquarePlus,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { Button, IconButton, SegmentedTabs, SurfaceCard, TextInput, ToggleSwitch } from './ui';
import { findUserByHandle } from '../lib/chatService';
import { createChannel, searchMessages } from '../lib/plusApi';
import type { ChatMessage, Conversation, UserProfile } from '../types/chat';
import '../styles/group.css';
import '../styles/search.css';

function ModalPane({
  label,
  className = '',
  onClose,
  children,
}: {
  label: string;
  className?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="nc-modal-backdrop" onClick={onClose}>
      <div
        className={`nc-modal ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

/* === New Chat / Group Modal === */
export function NewChatModal({
  currentUser,
  directoryUsers,
  onClose,
  onStartDirect,
  onCreateGroup,
  onCreateChannel,
}: {
  currentUser: UserProfile;
  directoryUsers: UserProfile[];
  onClose: () => void;
  onStartDirect: (peerUid: string) => Promise<void>;
  onCreateGroup: (title: string, memberUids: string[]) => Promise<void>;
  onCreateChannel?: (title: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<'direct' | 'group' | 'channel'>('direct');
  const [query, setQuery] = useState('');
  const [groupTitle, setGroupTitle] = useState('');
  const [channelTitle, setChannelTitle] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const others = directoryUsers.filter((u) => u.uid !== currentUser.uid);
  const filtered = others.filter((u) => {
    if (!query.trim()) return true;
    const q = query.trim().replace(/^@/, '').toLowerCase();
    return u.handle.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q);
  });

  const handleExactHandleSearch = async () => {
    const cleaned = query.trim().replace(/^@/, '').toLowerCase();
    if (!cleaned) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const found = await findUserByHandle(cleaned);
      if (!found) {
        setStatusMsg(`未找到 @${cleaned}`);
      } else {
        await onStartDirect(found.uid);
        onClose();
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '搜索失败');
    } finally {
      setBusy(false);
    }
  };

  const toggleMember = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleGroupSubmit = async () => {
    if (!groupTitle.trim()) {
      setStatusMsg('请填写群名称');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      await onCreateGroup(groupTitle, selectedUids);
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '创建失败');
    } finally {
      setBusy(false);
    }
  };

  const handleChannelSubmit = async () => {
    const title = channelTitle.trim();
    if (!title) {
      setStatusMsg('请填写频道名称');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      if (onCreateChannel) {
        await onCreateChannel(title);
      } else {
        await createChannel(title);
      }
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '创建失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPane label="新对话" onClose={onClose}>
      <div className="nc-modal-head">
        <span>新对话</span>
        <IconButton size="sm" onClick={onClose} aria-label="关闭">
          <X />
        </IconButton>
      </div>

      <div className="nc-modal-body">
        <SegmentedTabs<'direct' | 'group' | 'channel'>
          aria-label="对话类型"
          value={mode}
          onValueChange={(next) => {
            setMode(next);
            setStatusMsg('');
          }}
          options={[
            { value: 'direct', label: '私聊', icon: <MessageSquarePlus /> },
            { value: 'group', label: '群聊', icon: <Users /> },
            { value: 'channel', label: '频道', icon: <Megaphone /> },
          ]}
        />

        {mode === 'group' && (
          <div className="nc-field">
            <label>群名称</label>
            <TextInput
              size="md"
              value={groupTitle}
              onValueChange={setGroupTitle}
              placeholder="输入群名称"
              clearable={false}
              maxLength={80}
            />
          </div>
        )}

        {mode === 'channel' && (
          <>
            <div className="nc-field">
              <label>频道名称</label>
              <TextInput
                size="md"
                value={channelTitle}
                onValueChange={setChannelTitle}
                placeholder="输入频道名称"
                clearable={false}
                maxLength={80}
              />
            </div>
            <div className="nc-channel-hint" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              创建后可通过邀请链接添加订阅者，仅管理员可发言。
            </div>
          </>
        )}

        {mode !== 'channel' && (
          <div className="nc-modal-search-row" style={{ display: 'flex', gap: 8 }}>
            <TextInput
              size="md"
              value={query}
              onValueChange={setQuery}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && mode === 'direct') handleExactHandleSearch();
              }}
              start={<Search />}
              placeholder="@用户名或昵称"
              clearLabel="清除"
            />
            {mode === 'direct' && (
              <Button
                variant="primary"
                size="md"
                disabled={busy || !query.trim()}
                onClick={handleExactHandleSearch}
              >
                查找
              </Button>
            )}
          </div>
        )}

        {statusMsg && <div className="nc-modal-status">{statusMsg}</div>}

        {mode !== 'channel' && (
          <div className="nc-modal-list">
            {filtered.length === 0 ? (
              <div className="nc-modal-empty">暂无联系人</div>
            ) : (
              filtered.map((u) => {
                const picked = selectedUids.includes(u.uid);
                return (
                  <button
                    key={u.uid}
                    type="button"
                    className="nc-ctx-item"
                    style={{
                      background: picked ? 'var(--accent-soft)' : undefined,
                    }}
                    disabled={busy}
                    onClick={async () => {
                      if (mode === 'group') {
                        toggleMember(u.uid);
                      } else {
                        setBusy(true);
                        await onStartDirect(u.uid);
                        setBusy(false);
                        onClose();
                      }
                    }}
                  >
                    <Avatar name={u.displayName} photoURL={u.photoURL} seed={u.uid} size={34} />
                    <div className="nc-modal-person">
                      <div className="nc-modal-person-name">{u.displayName}</div>
                      <div className="nc-modal-person-handle">@{u.handle}</div>
                    </div>
                    {mode === 'group' && picked && <Check size={16} color="var(--accent)" />}
                  </button>
                );
              })
            )}
          </div>
        )}

        {mode === 'group' && (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            disabled={busy || !groupTitle.trim()}
            onClick={handleGroupSubmit}
          >
            {selectedUids.length > 0 ? `创建群聊 (${selectedUids.length})` : '创建群聊'}
          </Button>
        )}

        {mode === 'channel' && (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            disabled={busy || !channelTitle.trim()}
            onClick={handleChannelSubmit}
          >
            创建频道
          </Button>
        )}
      </div>
    </ModalPane>
  );
}

/* === Settings Modal === */
export function SettingsModal({
  profile,
  soundEnabled: initialSound,
  theme: initialTheme,
  onClose,
  onSave,
  onSignOut,
  onNotify,
}: {
  profile: UserProfile;
  soundEnabled: boolean;
  theme: 'light' | 'dark';
  onClose: () => void;
  onSave: (updates: {
    displayName: string;
    handle: string;
    bio: string;
    readReceiptsEnabled: boolean;
    soundEnabled: boolean;
    theme: 'light' | 'dark';
  }) => Promise<void>;
  onSignOut: () => void;
  onNotify: (msg: string) => void;
}) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio || '');
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(profile.readReceiptsEnabled);
  const [soundEnabled, setSoundEnabled] = useState(initialSound);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      await onSave({
        displayName: displayName.trim() || profile.displayName,
        handle: handle.trim().toLowerCase(),
        bio: bio.trim(),
        readReceiptsEnabled,
        soundEnabled,
        theme,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPane label="资料与设置" onClose={onClose}>
      <div className="nc-modal-head">
        <span>资料与设置</span>
        <IconButton size="sm" onClick={onClose} aria-label="关闭">
          <X />
        </IconButton>
      </div>

      <div className="nc-modal-body">
        <div className="nc-settings-profile">
          <Avatar
            name={profile.displayName}
            photoURL={profile.photoURL}
            seed={profile.uid}
            size={50}
          />
          <div className="nc-settings-profile-main">
            <div className="nc-settings-profile-name">{profile.displayName}</div>
            <button
              type="button"
              className="nc-copy-handle"
              onClick={() => {
                navigator.clipboard.writeText(`@${profile.handle}`);
                onNotify(`已复制用户名 @${profile.handle}`);
              }}
            >
              <span>@{profile.handle}</span>
              <Copy size={12} />
            </button>
          </div>
        </div>

        <div className="nc-field">
          <label>昵称</label>
          <TextInput size="md" value={displayName} onValueChange={setDisplayName} clearable={false} maxLength={60} />
        </div>

        <div className="nc-field">
          <label>用户名</label>
          <TextInput size="md" value={handle} onValueChange={setHandle} clearable={false} maxLength={24} />
        </div>

        <div className="nc-field">
          <label>简介</label>
          <TextInput size="md" value={bio} onValueChange={setBio} clearable={false} maxLength={160} placeholder="输入简介" />
        </div>

        <SurfaceCard className="nc-section-card" padding="sm">
          <ToggleSwitch label="已读回执" checked={readReceiptsEnabled} onChange={setReadReceiptsEnabled} />
          <ToggleSwitch label="提示音" checked={soundEnabled} onChange={setSoundEnabled} />
          <ToggleSwitch label="深色模式" checked={theme === 'dark'} onChange={(on) => setTheme(on ? 'dark' : 'light')} />
        </SurfaceCard>

        {error && <div className="nc-modal-status">{error}</div>}

        <div className="nc-settings-actions" style={{ display: 'flex', gap: 8 }}>
          <Button variant="danger" size="md" icon={<LogOut />} onClick={onSignOut}>
            退出登录
          </Button>
          <Button variant="primary" size="md" className="flex-1" disabled={saving} onClick={handleSave}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </div>
      </div>
    </ModalPane>
  );
}

/* === Forward Message Modal === */
export function ForwardModal({
  conversations,
  currentUid,
  usersById,
  onClose,
  onPick,
}: {
  conversations: Conversation[];
  currentUid: string;
  usersById: Record<string, UserProfile>;
  onClose: () => void;
  onPick: (targetConv: Conversation) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <ModalPane label="转发" onClose={onClose}>
      <div className="nc-modal-head">
        <span>转发给</span>
        <IconButton size="sm" onClick={onClose} aria-label="关闭">
          <X />
        </IconButton>
      </div>
      <div className="nc-modal-body nc-forward-body">
        {conversations.map((conv) => {
          const peerUid =
            conv.type === 'direct' ? conv.memberIds.find((id) => id !== currentUid) : undefined;
          const peer = peerUid ? usersById[peerUid] : undefined;
          const title =
            conv.type === 'saved'
              ? '文件助手'
              : conv.type === 'group'
                ? conv.title || '群聊'
                : conv.type === 'channel'
                  ? conv.title || '频道'
                  : peer?.displayName || '联系人';
          return (
            <button
              key={conv.id}
              type="button"
              className="nc-ctx-item"
              disabled={busyId !== null}
              onClick={async () => {
                setBusyId(conv.id);
                await onPick(conv);
                setBusyId(null);
                onClose();
              }}
            >
              <Avatar
                name={title}
                photoURL={peer?.photoURL}
                seed={peerUid || conv.id}
                size={34}
                variant={conv.type === 'saved' ? 'saved' : conv.type === 'group' || conv.type === 'channel' ? 'group' : 'user'}
              />
              <span className="nc-forward-title">{title}</span>
              {busyId === conv.id && <span className="nc-forward-busy">发送中…</span>}
            </button>
          );
        })}
      </div>
    </ModalPane>
  );
}

/* === Global Command Search (⌘K) === */
type RemoteSearchHit = {
  conversationId: string;
  messageId: string;
  snippet: string;
};

function conversationTitle(
  conv: Conversation | undefined,
  currentUid: string,
  usersById: Record<string, UserProfile>
): string {
  if (!conv) return '会话';
  if (conv.type === 'saved') return '文件助手';
  if (conv.type === 'group' || conv.type === 'channel') return conv.title || (conv.type === 'channel' ? '频道' : '群聊');
  const peerUid = conv.memberIds.find((id) => id !== currentUid);
  const peer = peerUid ? usersById[peerUid] : undefined;
  return peer?.displayName || '联系人';
}

function parseRemoteHit(hit: { conversationId: string; message: unknown }): RemoteSearchHit | null {
  if (!hit?.conversationId || !hit.message || typeof hit.message !== 'object') return null;
  const msg = hit.message as Partial<ChatMessage>;
  const messageId = typeof msg.id === 'string' ? msg.id : '';
  if (!messageId) return null;
  const content = typeof msg.content === 'string' ? msg.content.trim() : '';
  const fileName =
    msg.mediaMeta && typeof msg.mediaMeta.fileName === 'string' ? msg.mediaMeta.fileName.trim() : '';
  return {
    conversationId: hit.conversationId,
    messageId,
    snippet: content || fileName || '（无文本）',
  };
}

function highlightSnippet(text: string, needle: string): React.ReactNode {
  const q = needle.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const target = q.toLowerCase();
  const idx = lower.indexOf(target);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="nc-search-mark">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function CommandSearchModal({
  currentUid,
  conversations,
  usersById,
  activeMessages,
  onClose,
  onSelectConv,
  onStartDirect,
  onJumpMessage,
  onJumpRemoteMessage,
}: {
  currentUid: string;
  conversations: Conversation[];
  usersById: Record<string, UserProfile>;
  activeMessages: ChatMessage[];
  onClose: () => void;
  onSelectConv: (convId: string) => void;
  onStartDirect: (peerUid: string) => Promise<void>;
  onJumpMessage: (msgId: string) => void;
  onJumpRemoteMessage?: (conversationId: string, messageId: string) => void;
}) {
  const [q, setQ] = useState('');
  const [remoteHits, setRemoteHits] = useState<RemoteSearchHit[]>([]);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [remoteError, setRemoteError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rawQuery = q.trim();
  const query = rawQuery.toLowerCase().replace(/^@/, '');

  useEffect(() => {
    if (rawQuery.length < 1) {
      setRemoteHits([]);
      setRemoteBusy(false);
      setRemoteError('');
      return;
    }

    let cancelled = false;
    setRemoteBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const data = await searchMessages(rawQuery);
        if (cancelled) return;
        const next: RemoteSearchHit[] = [];
        for (const hit of data.hits || []) {
          const parsed = parseRemoteHit(hit);
          if (parsed) next.push(parsed);
        }
        setRemoteHits(next);
        setRemoteError('');
      } catch (err) {
        if (cancelled) return;
        setRemoteHits([]);
        setRemoteError(err instanceof Error ? err.message : '搜索失败');
      } finally {
        if (!cancelled) setRemoteBusy(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawQuery]);

  const matchedConvs = conversations.filter((c) => {
    const peerUid = c.type === 'direct' ? c.memberIds.find((id) => id !== currentUid) : undefined;
    const peer = peerUid ? usersById[peerUid] : undefined;
    const label =
      c.type === 'saved'
        ? '文件助手 saved'
        : c.type === 'group' || c.type === 'channel'
          ? c.title
          : `${peer?.displayName || ''} ${peer?.handle || ''}`;
    return !query || `${label} ${c.lastMessageText}`.toLowerCase().includes(query);
  });

  const matchedUsers = Object.values(usersById).filter(
    (u) =>
      u.uid !== currentUid &&
      query.length > 0 &&
      (u.handle.toLowerCase().includes(query) || u.displayName.toLowerCase().includes(query))
  );

  const matchedMsgs = query
    ? activeMessages
        .filter((m) => !m.deletedAt && m.content.toLowerCase().includes(query))
        .slice(-8)
        .reverse()
    : [];

  const convById = new Map(conversations.map((c) => [c.id, c]));

  const jumpRemoteHit = (hit: RemoteSearchHit) => {
    if (onJumpRemoteMessage) {
      onJumpRemoteMessage(hit.conversationId, hit.messageId);
    } else {
      onSelectConv(hit.conversationId);
    }
    onClose();
  };

  return (
    <ModalPane label="搜索" className="nc-search-modal" onClose={onClose}>
      <div className="nc-search-head" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid var(--separator)' }}>
        <TextInput
          autoFocus
          size="md"
          value={q}
          onValueChange={setQ}
          start={<Search />}
          placeholder="搜索会话、联系人和消息"
          clearLabel="清除"
        />
        <IconButton size="sm" onClick={onClose} aria-label="关闭搜索">
          <X />
        </IconButton>
      </div>

      <div className="nc-modal-body nc-search-body">
        <div>
          <div className="nc-section-title nc-search-section-title">会话</div>
          {matchedConvs.length === 0 ? (
            <div className="nc-search-empty">无结果</div>
          ) : (
            matchedConvs.slice(0, 6).map((conv) => {
              const peerUid =
                conv.type === 'direct' ? conv.memberIds.find((id) => id !== currentUid) : undefined;
              const peer = peerUid ? usersById[peerUid] : undefined;
              const title = conversationTitle(conv, currentUid, usersById);
              return (
                <button
                  key={conv.id}
                  type="button"
                  className="nc-ctx-item"
                  onClick={() => {
                    onSelectConv(conv.id);
                    onClose();
                  }}
                >
                  <Avatar
                    name={title}
                    photoURL={peer?.photoURL}
                    seed={peerUid || conv.id}
                    size={30}
                    variant={
                      conv.type === 'saved'
                        ? 'saved'
                        : conv.type === 'group' || conv.type === 'channel'
                          ? 'group'
                          : 'user'
                    }
                  />
                  <span className="nc-search-conv-title">{title}</span>
                </button>
              );
            })
          )}
        </div>

        {matchedUsers.length > 0 && (
          <div>
            <div className="nc-section-title nc-search-section-title">联系人</div>
            {matchedUsers.slice(0, 5).map((u) => (
              <button
                key={u.uid}
                type="button"
                className="nc-ctx-item"
                onClick={async () => {
                  await onStartDirect(u.uid);
                  onClose();
                }}
              >
                <Avatar name={u.displayName} photoURL={u.photoURL} seed={u.uid} size={30} />
                <span>{u.displayName}</span>
                <span className="nc-search-handle">@{u.handle}</span>
              </button>
            ))}
          </div>
        )}

        {matchedMsgs.length > 0 && (
          <div>
            <div className="nc-section-title nc-search-section-title">当前会话消息</div>
            {matchedMsgs.map((m) => (
              <button
                key={m.id}
                type="button"
                className="nc-ctx-item nc-search-local-msg"
                onClick={() => {
                  onJumpMessage(m.id);
                  onClose();
                }}
              >
                <span className="nc-search-snippet">{highlightSnippet(m.content, rawQuery)}</span>
              </button>
            ))}
          </div>
        )}

        {rawQuery.length >= 1 && (
          <div>
            <div className="nc-section-title nc-search-section-title">消息</div>
            {remoteBusy && remoteHits.length === 0 && !remoteError ? (
              <div className="nc-search-status">正在搜索消息…</div>
            ) : null}
            {remoteError ? <div className="nc-search-status nc-search-error">{remoteError}</div> : null}
            {!remoteBusy && !remoteError && remoteHits.length === 0 ? (
              <div className="nc-search-empty">无匹配消息</div>
            ) : null}
            {remoteHits.map((hit) => {
              const conv = convById.get(hit.conversationId);
              const title = conversationTitle(conv, currentUid, usersById);
              const peerUid =
                conv?.type === 'direct' ? conv.memberIds.find((id) => id !== currentUid) : undefined;
              const peer = peerUid ? usersById[peerUid] : undefined;
              return (
                <button
                  key={`${hit.conversationId}:${hit.messageId}`}
                  type="button"
                  className="nc-ctx-item nc-search-hit"
                  onClick={() => jumpRemoteHit(hit)}
                >
                  <Avatar
                    name={title}
                    photoURL={peer?.photoURL}
                    seed={peerUid || hit.conversationId}
                    size={32}
                    variant={
                      conv?.type === 'saved'
                        ? 'saved'
                        : conv?.type === 'group' || conv?.type === 'channel'
                          ? 'group'
                          : 'user'
                    }
                  />
                  <span className="nc-search-hit-main">
                    <span className="nc-search-hit-title">{title}</span>
                    <span className="nc-search-snippet">{highlightSnippet(hit.snippet, rawQuery)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </ModalPane>
  );
}

/* === Image Lightbox === */
export function ImageLightbox({
  url,
  fileName,
  onClose,
}: {
  url: string;
  fileName: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="nc-lightbox" onClick={onClose}>
      <div
        className="nc-lightbox-top"
        style={{ background: 'rgba(20,22,26,0.78)', borderRadius: 12, padding: '8px 12px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="nc-lightbox-name">{fileName}</span>
        <div className="nc-lightbox-actions" style={{ display: 'flex', gap: 6 }}>
          <a
            href={url}
            download={fileName}
            aria-label="下载图片"
            className="nc-ic-btn nc-ic-btn-sm"
            style={{ color: '#fff' }}
          >
            <Download size={18} />
          </a>
          <IconButton size="sm" onClick={onClose} aria-label="关闭大图" style={{ color: '#fff' }}>
            <X />
          </IconButton>
        </div>
      </div>
      <div className="nc-lightbox-body" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt={fileName} />
      </div>
    </div>
  );
}
