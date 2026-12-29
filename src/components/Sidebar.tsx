import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BellOff,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderUp,
  ListFilter,
  LogIn,
  LogOut,
  MessageCircle,
  Moon,
  Pin,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { GlassTabBar, GlassTabBarPanel } from '@/components/liquid-glass/glass-tab-bar';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { saveUserConvState } from '../lib/chatService';
import { formatLastSeen, formatSidebarTime, tsToDate } from '../lib/utils';
import type {
  Conversation,
  ConversationMember,
  FilterTab,
  UserConvState,
  UserProfile,
} from '../types/chat';
import '../styles/chatlist.css';

export type NavTab = 'contacts' | 'chats' | 'settings';

interface SidebarProps {
  currentUser: UserProfile | null;
  authLoading: boolean;
  initError?: string | null;
  onRetryInit?: () => void;
  conversations: Conversation[];
  myMembers: Record<string, ConversationMember>;
  myConvStates: Record<string, UserConvState>;
  peerTypingByConv: Record<string, boolean>;
  usersById: Record<string, UserProfile>;
  activeConvId: string | null;
  navTab: NavTab;
  filter: FilterTab;
  searchText: string;
  theme: 'light' | 'dark';
  soundEnabled: boolean;
  desktopNotify: boolean;
  onToggleDesktopNotify: () => void;
  onChangeNavTab: (tab: NavTab) => void;
  onSelectConv: (convId: string) => void;
  onOpenFileHelper: () => void;
  onStartDirect: (peerUid: string) => Promise<void>;
  onChangeFilter: (tab: FilterTab) => void;
  onChangeSearch: (q: string) => void;
  onOpenCommandSearch: () => void;
  onOpenNewChat: () => void;
  onToggleTheme: () => void;
  onTogglePinConv: (convId: string, pinned: boolean) => void;
  onToggleMuteConv: (convId: string, muted: boolean) => void;
  onToggleArchiveConv?: (convId: string, archived: boolean) => void;
  starredCount?: number;
  onSaveSettings: (updates: {
    displayName: string;
    handle: string;
    bio: string;
    readReceiptsEnabled: boolean;
    soundEnabled: boolean;
    theme: 'light' | 'dark';
  }) => Promise<void>;
  onSignIn: () => void;
  onSignOut: () => void;
  onNotify: (msg: string) => void;
}

export function Sidebar({
  currentUser,
  authLoading,
  initError,
  onRetryInit,
  conversations,
  myMembers,
  myConvStates,
  peerTypingByConv,
  usersById,
  activeConvId,
  navTab,
  filter,
  searchText,
  theme,
  soundEnabled,
  desktopNotify,
  onToggleDesktopNotify,
  onChangeNavTab,
  onSelectConv,
  onOpenFileHelper,
  onStartDirect,
  onChangeFilter,
  onChangeSearch,
  onOpenCommandSearch,
  onOpenNewChat,
  onToggleTheme,
  onTogglePinConv,
  onToggleMuteConv,
  onToggleArchiveConv,
  starredCount,
  onSaveSettings,
  onSignIn,
  onSignOut,
  onNotify,
}: SidebarProps) {
  const [contactSort, setContactSort] = useState<'lastSeen' | 'name'>('lastSeen');
  const [archiveOverrides, setArchiveOverrides] = useState<Record<string, boolean>>({});
  const [convMenu, setConvMenu] = useState<{
    x: number;
    y: number;
    convId: string;
    isPinned: boolean;
    isMuted: boolean;
    isArchived: boolean;
  } | null>(null);

  const [editName, setEditName] = useState(currentUser?.displayName || '');
  const [editHandle, setEditHandle] = useState(currentUser?.handle || '');
  const [editBio, setEditBio] = useState(currentUser?.bio || '');
  const [editReceipts, setEditReceipts] = useState(currentUser?.readReceiptsEnabled ?? true);
  const [editSound, setEditSound] = useState(soundEnabled);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsErr, setSettingsErr] = useState('');

  useEffect(() => {
    if (currentUser) {
      setEditName(currentUser.displayName);
      setEditHandle(currentUser.handle);
      setEditBio(currentUser.bio || '');
      setEditReceipts(currentUser.readReceiptsEnabled);
    }
  }, [currentUser]);

  useEffect(() => {
    setEditSound(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    setArchiveOverrides((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [convId, archived] of Object.entries(prev)) {
        if (!!myConvStates[convId]?.isArchived === archived) {
          delete next[convId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [myConvStates]);

  const isConvArchived = (convId: string) => {
    if (Object.prototype.hasOwnProperty.call(archiveOverrides, convId)) {
      return archiveOverrides[convId];
    }
    return !!myConvStates[convId]?.isArchived;
  };

  const toggleArchiveConv = (convId: string, archived: boolean) => {
    setArchiveOverrides((prev) => ({ ...prev, [convId]: archived }));
    if (onToggleArchiveConv) {
      onToggleArchiveConv(convId, archived);
    } else if (currentUser) {
      void saveUserConvState(currentUser.uid, convId, myConvStates[convId], {
        isArchived: archived,
      }).catch(() => {
        setArchiveOverrides((prev) => {
          const next = { ...prev };
          delete next[convId];
          return next;
        });
        onNotify('归档失败，请稍后重试');
      });
    }
    onNotify(archived ? '已归档对话' : '已取消归档');
  };

  const copyInviteLink = () => {
    if (!currentUser) return;
    const url = `${window.location.origin}/?chat=@${currentUser.handle}`;
    navigator.clipboard.writeText(url).then(() => {
      onNotify(`已复制专属邀请链接（@${currentUser.handle}）`);
    });
  };

  const resolveConvDisplay = (conv: Conversation) => {
    if (conv.type === 'saved') {
      return {
        title: '文件助手',
        tag: '',
        subtitle: '仅自己',
        photoURL: '',
        online: false,
        variant: 'saved' as const,
        seed: conv.id,
        peerUid: null as string | null,
      };
    }
    if (conv.type === 'group') {
      return {
        title: conv.title || '群聊',
        tag: '',
        subtitle: `${conv.memberIds.length} 人`,
        photoURL: '',
        online: false,
        variant: 'group' as const,
        seed: conv.id,
        peerUid: null as string | null,
      };
    }
    if (conv.type === 'channel') {
      return {
        title: conv.title || '频道',
        tag: '频道',
        subtitle: `${conv.memberIds.length} 人`,
        photoURL: '',
        online: false,
        variant: 'group' as const,
        seed: conv.id,
        peerUid: null as string | null,
      };
    }
    const peerUid = conv.memberIds.find((id) => id !== currentUser?.uid) || currentUser?.uid || '';
    const peer = usersById[peerUid];
    const lastSeen = tsToDate(peer?.lastSeenAt);
    const online = !!lastSeen && Date.now() - lastSeen.getTime() < 90_000;
    return {
      title: peer?.displayName || '联系人',
      tag: '',
      subtitle: peer ? `@${peer.handle}` : '',
      photoURL: peer?.photoURL || '',
      online,
      variant: 'user' as const,
      seed: peerUid || conv.id,
      peerUid,
    };
  };

  const getUnread = (conv: Conversation): number => {
    const m = myMembers[conv.id];
    const st = myConvStates[conv.id];
    const readSeq = Math.max(m?.lastReadSeq || 0, st?.privateReadSeq || 0);
    return Math.max(0, (conv.messageSeq || 0) - readSeq);
  };

  const inboxConvs = conversations.filter((c) => !isConvArchived(c.id));
  const archivedConvs = conversations.filter((c) => isConvArchived(c.id));
  const totalUnreadChats = inboxConvs.filter((c) => getUnread(c) > 0).length;
  const totalUnreadCount = inboxConvs.reduce((sum, c) => sum + getUnread(c), 0);
  const archivedUnreadCount = archivedConvs.reduce((sum, c) => sum + getUnread(c), 0);
  const hasRealPeers = conversations.some((c) => c.type !== 'saved');

  const filteredConvs = conversations
    .filter((conv) => {
      const st = myConvStates[conv.id];
      const unread = getUnread(conv);
      const archived = isConvArchived(conv.id);
      if (filter === 'archived') {
        if (!archived) return false;
      } else if (archived) {
        return false;
      }
      if (filter === 'unread' && unread <= 0) return false;
      if (filter === 'groups' && conv.type !== 'group') return false;
      if (filter === 'channels' && conv.type !== 'channel') return false;
      if (filter === 'pinned' && !st?.isPinned) return false;

      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const disp = resolveConvDisplay(conv);
        const hay = `${disp.title} ${disp.subtitle} ${disp.tag} ${conv.lastMessageText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const pinA = myConvStates[a.id]?.isPinned ? 1 : 0;
      const pinB = myConvStates[b.id]?.isPinned ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      const timeA = tsToDate(a.updatedAt)?.getTime() || 0;
      const timeB = tsToDate(b.updatedAt)?.getTime() || 0;
      return timeB - timeA;
    });

  const contactsList = Object.values(usersById)
    .filter((u) => {
      if (u.uid === currentUser?.uid) return false;
      if (!searchText.trim()) return true;
      const q = searchText.trim().replace(/^@/, '').toLowerCase();
      return u.displayName.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (contactSort === 'name') {
        return a.displayName.localeCompare(b.displayName, 'zh-CN');
      }
      const tA = tsToDate(a.lastSeenAt)?.getTime() || 0;
      const tB = tsToDate(b.lastSeenAt)?.getTime() || 0;
      return tB - tA;
    });

  const headerTitle =
    navTab === 'contacts' ? '联系人' : navTab === 'settings' ? '设置' : '聊天';

  const handleSaveProfile = async () => {
    if (!currentUser) return;
    setSettingsErr('');
    setSavingSettings(true);
    try {
      await onSaveSettings({
        displayName: editName.trim() || currentUser.displayName,
        handle: editHandle.trim().toLowerCase(),
        bio: editBio.trim(),
        readReceiptsEnabled: editReceipts,
        soundEnabled: editSound,
        theme,
      });
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <aside className="nc-sidebar">
      <header className="nc-sidebar-header">
        <div className="nc-sidebar-head-left">
          <GlassButton
            size="md"
            surface="hybrid"
            onClick={onToggleTheme}
            title={theme === 'dark' ? '浅色' : '深色'}
            aria-label="切换主题"
            className="w-10 !px-0"
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </GlassButton>
        </div>

        <h2 className="nc-sidebar-title">{headerTitle}</h2>

        <div className="nc-sidebar-head-right">
          {navTab === 'contacts' && (
            <GlassButton
              size="md"
              surface="hybrid"
              onClick={() => setContactSort((s) => (s === 'lastSeen' ? 'name' : 'lastSeen'))}
              title={contactSort === 'lastSeen' ? '按姓名排序' : '按上线时间排序'}
              aria-label="切换排序"
              className="w-10 !px-0"
            >
              <ListFilter />
            </GlassButton>
          )}

          {navTab !== 'settings' && (
            <GlassButton
              size="md"
              material="tinted"
              onClick={() => (currentUser ? onOpenNewChat() : onSignIn())}
              title="新对话"
              aria-label="新对话"
              className="w-10 !px-0 bg-[#007aff] text-white dark:bg-[#2f95ff]"
            >
              <Plus strokeWidth={2.3} />
            </GlassButton>
          )}
        </div>
      </header>

      {navTab !== 'settings' && (
        <div className="nc-search-wrap">
          <GlassInput
            size="md"
            type="text"
            value={searchText}
            onValueChange={(next) => onChangeSearch(next)}
            start={<Search />}
            placeholder="搜索"
            clearLabel="清除搜索"
            aria-label="搜索"
            className="w-full"
          />
        </div>
      )}

      {currentUser && navTab === 'chats' && (
        <div className="nc-filter-wrap nc-chatlist-filters">
          <GlassTabs<FilterTab>
            aria-label="筛选对话"
            surface="hybrid"
            size="sm"
            value={filter}
            onValueChange={onChangeFilter}
            className="nc-chatlist-tabs"
            options={[
              { value: 'all', label: '全部' },
              {
                value: 'unread',
                label: (
                  <span className="inline-flex items-center gap-1">
                    <span>未读</span>
                    {totalUnreadChats > 0 && (
                      <span className="nc-chatlist-count">
                        {totalUnreadChats > 99 ? '99+' : totalUnreadChats}
                      </span>
                    )}
                  </span>
                ),
              },
              { value: 'groups', label: '群聊' },
              { value: 'channels', label: '频道' },
              { value: 'pinned', label: '置顶' },
              {
                value: 'archived',
                label: (
                  <span className="inline-flex items-center gap-1">
                    <span>归档</span>
                    {archivedConvs.length > 0 && (
                      <span className="nc-chatlist-count">
                        {archivedConvs.length > 99 ? '99+' : archivedConvs.length}
                      </span>
                    )}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}

      {currentUser && navTab === 'chats' && typeof starredCount === 'number' && (
        <div className="nc-starred-chip" title="收藏消息">
          <Star size={13} />
          <span>收藏 {starredCount > 99 ? '99+' : starredCount}</span>
        </div>
      )}

      <div className="nc-pane-scroll">
        {!currentUser && !authLoading && initError && (
          <div style={{ padding: '16px 12px' }}>
            <div
              className="nc-settings-group"
              style={{ textAlign: 'center', alignItems: 'center', padding: '24px 18px', gap: 10 }}
            >
              <div style={{ fontSize: 15.5, fontWeight: 600 }}>连接超时</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {initError}
              </div>
              {onRetryInit && (
                <GlassButton
                  size="md"
                  material="tinted"
                  className="mt-1 w-full bg-[#007aff] text-white dark:bg-[#2f95ff]"
                  onClick={onRetryInit}
                >
                  重试
                </GlassButton>
              )}
            </div>
          </div>
        )}

        {!currentUser && !authLoading && !initError && (
          <div style={{ padding: '12px 8px' }}>
            <div
              className="nc-settings-group"
              style={{ textAlign: 'center', alignItems: 'center', padding: '24px 18px' }}
            >
              <img src="/icon.svg" alt="" width={62} height={62} style={{ borderRadius: '50%' }} />
              <GlassButton
                size="md"
                material="tinted"
                icon={<LogIn />}
                iconPosition="start"
                className="mt-2 w-full bg-[#007aff] text-white dark:bg-[#2f95ff]"
                onClick={onSignIn}
              >
                进入聊天
              </GlassButton>
            </div>
          </div>
        )}

        {authLoading && (
          <div className="nc-pane-loading" role="status" aria-label="加载中">
            <div className="nc-auth-spinner" />
          </div>
        )}

        {/* === CONTACTS === */}
        {currentUser && navTab === 'contacts' && (
          <div>
            <button type="button" className="nc-action-row" onClick={copyInviteLink}>
              <span className="nc-action-icon">
                <UserPlus size={19} />
              </span>
              <span>邀请朋友</span>
            </button>

            <button type="button" className="nc-action-row" onClick={onOpenNewChat}>
              <span className="nc-action-icon">
                <Users size={19} />
              </span>
              <span>发起群聊</span>
            </button>

            <div className="nc-list-section-label">联系人</div>

            {contactsList.length === 0 ? (
              <div
                style={{
                  padding: '28px 20px',
                  textAlign: 'center',
                  fontSize: 13.5,
                  color: 'var(--text-muted)',
                }}
              >
                {searchText ? '无结果' : '暂无联系人'}
              </div>
            ) : (
              contactsList.map((u) => {
                const lastSeen = tsToDate(u.lastSeenAt);
                const isOnline = !!lastSeen && Date.now() - lastSeen.getTime() < 90_000;
                return (
                  <button
                    key={u.uid}
                    type="button"
                    className="nc-row"
                    onClick={() => onStartDirect(u.uid)}
                  >
                    <Avatar
                      name={u.displayName}
                      photoURL={u.photoURL}
                      seed={u.uid}
                      size={44}
                      online={isOnline}
                    />
                    <div className="nc-row-body">
                      <div className="nc-row-top">
                        <div className="nc-row-title">{u.displayName}</div>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>@{u.handle}</span>
                      </div>
                      <div className={`nc-row-preview ${isOnline ? 'online' : ''}`}>
                        {formatLastSeen(u.lastSeenAt)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* === CHATS === */}
        {currentUser && navTab === 'chats' && (
          <div>
            {filter === 'archived' && (
              <button
                type="button"
                className="nc-row nc-archive-back"
                onClick={() => onChangeFilter('all')}
              >
                <span className="nc-archive-icon">
                  <ChevronLeft size={20} />
                </span>
                <div className="nc-row-body">
                  <div className="nc-row-top">
                    <div className="nc-row-title">已归档的聊天</div>
                  </div>
                  <div className="nc-row-preview">返回全部对话</div>
                </div>
              </button>
            )}

            {filter === 'all' && !searchText.trim() && archivedConvs.length > 0 && (
              <button
                type="button"
                className="nc-row nc-archive-entry"
                onClick={() => onChangeFilter('archived')}
              >
                <span className="nc-archive-icon">
                  <Archive size={22} />
                </span>
                <div className="nc-row-body">
                  <div className="nc-row-top">
                    <div className="nc-row-title">已归档</div>
                    <span
                      className={`nc-archive-count ${archivedUnreadCount > 0 ? 'unread' : ''}`}
                    >
                      {archivedUnreadCount > 0
                        ? archivedUnreadCount > 99
                          ? '99+'
                          : archivedUnreadCount
                        : archivedConvs.length}
                    </span>
                  </div>
                  <div className="nc-row-preview">
                    {archivedConvs.length} 个对话已从聊天列表隐藏
                  </div>
                </div>
              </button>
            )}

            {filteredConvs.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', fontSize: 13.5, color: 'var(--text-muted)' }}>
                {searchText
                  ? '无结果'
                  : filter === 'archived'
                    ? '暂无归档对话'
                    : filter !== 'all'
                      ? '无结果'
                      : '暂无对话'}
              </div>
            ) : (
              filteredConvs.map((conv) => {
                const disp = resolveConvDisplay(conv);
                const st = myConvStates[conv.id];
                const unread = getUnread(conv);
                const archived = isConvArchived(conv.id);
                const isTyping = !!peerTypingByConv[conv.id];
                const isActive = conv.id === activeConvId;
                const draft = !isActive && st?.draftText?.trim() ? st.draftText.trim() : '';
                const lastByMe = conv.lastMessageSenderId === currentUser.uid;
                const previewText =
                  conv.type === 'saved' &&
                  (!conv.lastMessageText ||
                    conv.lastMessageText.includes('收藏夹') ||
                    conv.lastMessageText.includes('传文件、发备忘'))
                    ? '文件与备忘'
                    : conv.lastMessageText || '';

                return (
                  <button
                    key={conv.id}
                    type="button"
                    className={`nc-row ${isActive ? 'active' : ''} ${archived ? 'archived' : ''}`}
                    onClick={() => onSelectConv(conv.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setConvMenu({
                        x: e.clientX,
                        y: e.clientY,
                        convId: conv.id,
                        isPinned: !!st?.isPinned,
                        isMuted: !!st?.isMuted,
                        isArchived: archived,
                      });
                    }}
                  >
                    <Avatar
                      name={disp.title}
                      photoURL={disp.photoURL}
                      seed={disp.seed}
                      size={54}
                      variant={disp.variant}
                      online={disp.online}
                    />

                    <div className="nc-row-body">
                      <div className="nc-row-top">
                        <div className="nc-row-title">
                          <span>{disp.title}</span>
                          {disp.tag && (
                            <span className={`nc-row-tag ${conv.type === 'channel' ? 'nc-channel-tag' : ''}`}>
                              {disp.tag}
                            </span>
                          )}
                          {st?.isMuted && (
                            <BellOff
                              size={12}
                              style={{ opacity: 0.5, flexShrink: 0 }}
                              aria-label="已静音"
                            />
                          )}
                        </div>
                        <span className="nc-row-meta">
                          {lastByMe && conv.lastMessageType !== 'system' && conv.lastMessageText && (
                            <span style={{ display: 'inline-flex', color: 'var(--accent)' }}>
                              {conv.type === 'saved' ? <CheckCheck size={14} /> : <Check size={13} />}
                            </span>
                          )}
                          <span className={`nc-row-time ${unread > 0 && !st?.isMuted ? 'unread' : ''}`}>
                            {formatSidebarTime(conv.updatedAt)}
                          </span>
                        </span>
                      </div>

                      <div className="nc-row-bottom">
                        <div className={`nc-row-preview ${isTyping ? 'typing' : ''}`}>
                          {isTyping ? (
                            <span>正在输入</span>
                          ) : draft ? (
                            <>
                              <span className="nc-draft-tag">草稿：</span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {draft}
                              </span>
                            </>
                          ) : (
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {previewText}
                            </span>
                          )}
                        </div>

                        <div className="nc-row-badges">
                          {st?.isPinned && unread === 0 && <Pin size={13} aria-label="已置顶" />}
                          {unread > 0 && (
                            <span className={`nc-unread-badge ${st?.isMuted ? 'muted' : ''}`}>
                              {unread > 99 ? '99+' : unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* === SETTINGS === */}
        {currentUser && navTab === 'settings' && (
          <div className="nc-settings-pane">
            <div className="nc-profile-hero">
              <Avatar
                name={currentUser.displayName}
                photoURL={currentUser.photoURL}
                seed={currentUser.uid}
                size={80}
              />
              <div style={{ fontSize: 19, fontWeight: 700, marginTop: 6 }}>
                {currentUser.displayName}
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(`@${currentUser.handle}`);
                  onNotify(`已复制 @${currentUser.handle}`);
                }}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--accent)',
                  fontSize: 13.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <span>@{currentUser.handle}</span>
                <Copy size={13} />
              </button>
            </div>

            <div className="nc-settings-group">
              <button
                type="button"
                className="nc-settings-link"
                onClick={onOpenFileHelper}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <FolderUp size={18} color="var(--accent)" />
                  <span>文件助手</span>
                </span>
                <ChevronRight size={17} color="var(--text-muted)" />
              </button>
              <button
                type="button"
                className="nc-settings-link"
                onClick={copyInviteLink}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <UserPlus size={18} color="var(--accent)" />
                  <span>复制邀请链接</span>
                </span>
                <ChevronRight size={17} color="var(--text-muted)" />
              </button>
            </div>

            <div className="nc-settings-group">
              <div className="nc-field">
                <label>昵称</label>
                <GlassInput
                  size="md"
                  type="text"
                  value={editName}
                  onValueChange={setEditName}
                  clearable={false}
                  maxLength={60}
                  className="w-full"
                />
              </div>
              <div className="nc-field">
                <label>用户名</label>
                <GlassInput
                  size="md"
                  type="text"
                  value={editHandle}
                  onValueChange={setEditHandle}
                  clearable={false}
                  maxLength={24}
                  className="w-full"
                />
              </div>
              <div className="nc-field">
                <label>简介</label>
                <GlassInput
                  size="md"
                  type="text"
                  value={editBio}
                  onValueChange={setEditBio}
                  clearable={false}
                  maxLength={160}
                  placeholder="简介"
                  className="w-full"
                />
              </div>
              {settingsErr && (
                <div style={{ fontSize: 13, color: 'var(--danger)' }}>{settingsErr}</div>
              )}
              <GlassButton
                size="md"
                material="tinted"
                className="w-full bg-[#007aff] text-white dark:bg-[#2f95ff]"
                disabled={savingSettings}
                onClick={handleSaveProfile}
              >
                {savingSettings ? '保存中...' : '保存'}
              </GlassButton>
            </div>

            <div className="nc-settings-group">
              <div className="nc-switch-row">
                <Switch
                  label="已读回执"
                  labelSide="left"
                  size="md"
                  theme={theme}
                  color={theme === 'dark' ? '#2f95ff' : '#007aff'}
                  checked={editReceipts}
                  onChange={(next) => {
                    setEditReceipts(next);
                    onSaveSettings({
                      displayName: currentUser.displayName,
                      handle: currentUser.handle,
                      bio: currentUser.bio || '',
                      readReceiptsEnabled: next,
                      soundEnabled: editSound,
                      theme,
                    });
                  }}
                />
              </div>

              <div className="nc-switch-row">
                <Switch
                  label="提示音"
                  labelSide="left"
                  size="md"
                  theme={theme}
                  color={theme === 'dark' ? '#2f95ff' : '#007aff'}
                  checked={editSound}
                  onChange={(next) => {
                    setEditSound(next);
                    onSaveSettings({
                      displayName: currentUser.displayName,
                      handle: currentUser.handle,
                      bio: currentUser.bio || '',
                      readReceiptsEnabled: editReceipts,
                      soundEnabled: next,
                      theme,
                    });
                  }}
                />
              </div>

              <div className="nc-switch-row">
                <Switch
                  label="桌面通知"
                  labelSide="left"
                  size="md"
                  theme={theme}
                  color={theme === 'dark' ? '#2f95ff' : '#007aff'}
                  checked={desktopNotify}
                  onChange={() => onToggleDesktopNotify()}
                />
              </div>

              <div className="nc-switch-row">
                <Switch
                  label="深色模式"
                  labelSide="left"
                  size="md"
                  theme={theme}
                  color={theme === 'dark' ? '#2f95ff' : '#007aff'}
                  checked={theme === 'dark'}
                  onChange={() => onToggleTheme()}
                />
              </div>
            </div>

            <GlassButton
              size="md"
              icon={<LogOut />}
              iconPosition="start"
              className="w-full text-[#ff3b30] dark:text-[#ff453a]"
              onClick={onSignOut}
            >
              退出登录
            </GlassButton>
          </div>
        )}
      </div>

      {/* === Real WebGL2 Liquid Glass 3-Tab Bottom Bar === */}
      <nav className="nc-nav-bar-wrap" aria-label="主导航">
        <GlassTabBar<NavTab>
          aria-label="主导航"
          surface="hybrid"
          lens="liquid"
          value={navTab}
          onValueChange={onChangeNavTab}
          className="pointer-events-auto"
          style={{
            width: '100%',
            maxWidth: 336,
            ['--tab-bar-accent' as string]: theme === 'dark' ? '#2f95ff' : '#007aff',
          }}
          items={[
            {
              value: 'contacts',
              label: '联系人',
              icon: (
                <span className="relative flex size-full items-center justify-center">
                  <Users size={23} strokeWidth={navTab === 'contacts' ? 2.15 : 1.85} />
                </span>
              ),
            },
            {
              value: 'chats',
              label: '聊天',
              icon: (
                <span className="relative flex size-full items-center justify-center">
                  <MessageCircle
                    size={23}
                    strokeWidth={navTab === 'chats' ? 2.0 : 1.85}
                    fill={navTab === 'chats' ? 'currentColor' : 'none'}
                  />
                  {totalUnreadCount > 0 && (
                    <span className="nc-nav-badge-dot">
                      {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                    </span>
                  )}
                </span>
              ),
            },
            {
              value: 'settings',
              label: '设置',
              icon: (
                <span className="relative flex size-full items-center justify-center">
                  <Settings size={23} strokeWidth={navTab === 'settings' ? 2.15 : 1.85} />
                </span>
              ),
            },
          ]}
        >
          <GlassTabBarPanel value="contacts" className="sr-only">
            联系人
          </GlassTabBarPanel>
          <GlassTabBarPanel value="chats" className="sr-only">
            聊天
          </GlassTabBarPanel>
          <GlassTabBarPanel value="settings" className="sr-only">
            设置
          </GlassTabBarPanel>
        </GlassTabBar>
      </nav>

      {convMenu && (
        <div
          className="nc-ctx-backdrop"
          onClick={() => setConvMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setConvMenu(null);
          }}
        >
          <div
            className="nc-ctx-menu"
            style={{
              left: Math.min(convMenu.x, window.innerWidth - 200),
              top: Math.min(convMenu.y, window.innerHeight - 168),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="nc-ctx-item"
              onClick={() => {
                onTogglePinConv(convMenu.convId, !convMenu.isPinned);
                setConvMenu(null);
              }}
            >
              <Pin size={15} />
              <span>{convMenu.isPinned ? '取消置顶' : '置顶'}</span>
            </button>
            <button
              type="button"
              className="nc-ctx-item"
              onClick={() => {
                onToggleMuteConv(convMenu.convId, !convMenu.isMuted);
                setConvMenu(null);
              }}
            >
              <BellOff size={15} />
              <span>{convMenu.isMuted ? '取消静音' : '静音'}</span>
            </button>
            <button
              type="button"
              className="nc-ctx-item"
              onClick={() => {
                toggleArchiveConv(convMenu.convId, !convMenu.isArchived);
                setConvMenu(null);
              }}
            >
              {convMenu.isArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              <span>{convMenu.isArchived ? '取消归档' : '归档'}</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
