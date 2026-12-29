import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BellOff,
  Check,
  CheckCheck,
  ChevronRight,
  Compass,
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
  Star,
  Sun,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { PrivacyPolicy } from './PrivacyPolicy';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { GlassTabBar, GlassTabBarPanel } from '@/components/liquid-glass/glass-tab-bar';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { formatLastSeen, formatSidebarTime, tsToDate } from '../lib/utils';
import type {
  Conversation,
  ConversationMember,
  FilterTab,
  UserConvState,
  UserProfile,
} from '../types/chat';
import '../styles/chatlist.css';

export type NavTab = 'contacts' | 'chats' | 'moments' | 'settings';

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
  onOpenStarred?: () => void;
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
  onDeleteAccount?: () => Promise<void> | void;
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
  onOpenStarred,
  starredCount = 0,
  onSaveSettings,
  onSignIn,
  onSignOut,
  onDeleteAccount,
  onNotify,
}: SidebarProps) {
  const [contactSort, setContactSort] = useState<'lastSeen' | 'name'>('lastSeen');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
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

  const totalUnreadChats = conversations.filter((c) => getUnread(c) > 0).length;
  const totalUnreadCount = conversations.reduce((sum, c) => sum + getUnread(c), 0);
  const hasRealPeers = conversations.some((c) => c.type !== 'saved');

  const filteredConvs = conversations
    .filter((conv) => {
      const st = myConvStates[conv.id];
      const unread = getUnread(conv);
      const archived = !!st?.isArchived;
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
        const hay = `${disp.title} ${disp.subtitle} ${conv.lastMessageText}`.toLowerCase();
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
            size="lg"
            surface="liquid"
            onClick={onToggleTheme}
            title={theme === 'dark' ? '浅色' : '深色'}
            aria-label="切换主题"
            className="w-12 !px-0"
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </GlassButton>
        </div>

        <h2 className="nc-sidebar-title">{headerTitle}</h2>

        <div className="nc-sidebar-head-right">
          {navTab === 'contacts' && (
            <GlassButton
              size="lg"
              surface="liquid"
              onClick={() => setContactSort((s) => (s === 'lastSeen' ? 'name' : 'lastSeen'))}
              title={contactSort === 'lastSeen' ? '按姓名排序' : '按上线时间排序'}
              aria-label="切换排序"
              className="w-12 !px-0"
            >
              <ListFilter />
            </GlassButton>
          )}

          {navTab !== 'settings' && (
            <GlassButton
              size="lg"
              surface="liquid"
              material="tinted"
              onClick={() => (currentUser ? onOpenNewChat() : onSignIn())}
              title="新对话"
              aria-label="新对话"
              className="w-12 !px-0 bg-[#007aff] text-white dark:bg-[#2f95ff]"
            >
              <Plus strokeWidth={2.3} />
            </GlassButton>
          )}
        </div>
      </header>

      {navTab !== 'settings' && (
        <div className="nc-search-wrap">
          <GlassInput
            size="lg"
            surface="liquid"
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
            surface="liquid"
            size="lg"
            className="nc-chatlist-tabs"
            value={filter}
            onValueChange={onChangeFilter}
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
              { value: 'archived', label: '归档' },
            ]}
          />
        </div>
      )}

      <div className="nc-pane-scroll">
        {!currentUser && !authLoading && initError && (
          <div style={{ padding: '16px 12px' }}>
            <GlassCard
              surface="liquid"
              className="nc-settings-group relative isolate flex flex-col items-center text-center"
              style={{ padding: '24px 18px', gap: 10 }}
            >
              <div style={{ fontSize: 15.5, fontWeight: 600 }}>连接超时</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {initError}
              </div>
              {onRetryInit && (
                <GlassButton
                  size="lg"
                  surface="liquid"
                  material="tinted"
                  className="mt-1 w-full bg-[#007aff] text-white dark:bg-[#2f95ff]"
                  onClick={onRetryInit}
                >
                  重试
                </GlassButton>
              )}
            </GlassCard>
          </div>
        )}

        {!currentUser && !authLoading && !initError && (
          <div style={{ padding: '12px 8px' }}>
            <GlassCard
              surface="liquid"
              className="nc-settings-group relative isolate flex flex-col items-center text-center"
              style={{ padding: '24px 18px' }}
            >
              <img src="/icon.svg" alt="" width={62} height={62} style={{ borderRadius: '50%' }} />
              <GlassButton
                size="lg"
                surface="liquid"
                material="tinted"
                icon={<LogIn />}
                iconPosition="start"
                className="mt-2 w-full bg-[#007aff] text-white dark:bg-[#2f95ff]"
                onClick={onSignIn}
              >
                进入聊天
              </GlassButton>
            </GlassCard>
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
            {onOpenStarred && (
              <button type="button" className="nc-action-row" onClick={onOpenStarred}>
                <span className="nc-action-icon">
                  <Star size={19} />
                </span>
                <span>收藏{starredCount > 0 ? ` · ${starredCount}` : ''}</span>
              </button>
            )}
            {filteredConvs.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', fontSize: 13.5, color: 'var(--text-muted)' }}>
                {searchText || filter !== 'all' ? '无结果' : '暂无对话'}
              </div>
            ) : (
              filteredConvs.map((conv) => {
                const disp = resolveConvDisplay(conv);
                const st = myConvStates[conv.id];
                const unread = getUnread(conv);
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
                    className={`nc-row ${isActive ? 'active' : ''}`}
                    onClick={() => onSelectConv(conv.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setConvMenu({
                        x: e.clientX,
                        y: e.clientY,
                        convId: conv.id,
                        isPinned: !!st?.isPinned,
                        isMuted: !!st?.isMuted,
                        isArchived: !!st?.isArchived,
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
                          {disp.tag && <span className="nc-row-tag">{disp.tag}</span>}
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
            <GlassCard surface="liquid" className="nc-profile-hero relative isolate">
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
                className="nc-profile-handle"
                onClick={() => {
                  navigator.clipboard.writeText(`@${currentUser.handle}`);
                  onNotify(`已复制 @${currentUser.handle}`);
                }}
              >
                <span>@{currentUser.handle}</span>
                <Copy size={13} />
              </button>
            </GlassCard>

            <GlassCard surface="liquid" className="nc-settings-group relative isolate">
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
            </GlassCard>

            <GlassCard surface="liquid" className="nc-settings-group relative isolate">
              <div className="nc-field">
                <label>昵称</label>
                <GlassInput
                  size="lg"
                  surface="liquid"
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
                  size="lg"
                  surface="liquid"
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
                  size="lg"
                  surface="liquid"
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
                size="lg"
                surface="liquid"
                material="tinted"
                className="w-full bg-[#007aff] text-white dark:bg-[#2f95ff]"
                disabled={savingSettings}
                onClick={handleSaveProfile}
              >
                {savingSettings ? '保存中...' : '保存'}
              </GlassButton>
            </GlassCard>

            <GlassCard surface="liquid" className="nc-settings-group relative isolate">
              <div className="nc-switch-row">
                <Switch
                  label="已读回执"
                  labelSide="left"
                  size="lg"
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
                  size="lg"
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
                  size="lg"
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
                  size="lg"
                  theme={theme}
                  color={theme === 'dark' ? '#2f95ff' : '#007aff'}
                  checked={theme === 'dark'}
                  onChange={() => onToggleTheme()}
                />
              </div>
            </GlassCard>

            <GlassButton
              size="lg"
              surface="liquid"
              className="w-full"
              onClick={() => setPrivacyOpen(true)}
            >
              隐私政策
            </GlassButton>
            <GlassButton
              size="lg"
              surface="liquid"
              icon={<LogOut />}
              iconPosition="start"
              className="w-full text-[#ff3b30] dark:text-[#ff453a]"
              onClick={onSignOut}
            >
              退出登录
            </GlassButton>
            {onDeleteAccount && (
              <GlassButton
                size="lg"
                surface="liquid"
                className="nc-delete-account w-full text-[#ff3b30] dark:text-[#ff453a]"
                disabled={deletingAccount}
                onClick={async () => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    onNotify('再点一次即可删除账号，删除后无法恢复');
                    return;
                  }
                  setDeletingAccount(true);
                  try {
                    await onDeleteAccount();
                  } catch (err) {
                    setConfirmDelete(false);
                    onNotify(err instanceof Error ? err.message : '删除账号失败');
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
              >
                {deletingAccount ? '正在删除…' : confirmDelete ? '确认删除账号' : '删除账号'}
              </GlassButton>
            )}
            {privacyOpen && <PrivacyPolicy onClose={() => setPrivacyOpen(false)} />}
          </div>
        )}
      </div>

      {/* Floating liquid capsule: 聊天 / 通讯录 / 动态 / 我 */}
      <nav
        className="nc-nav-bar-wrap"
        aria-label="主导航"
        onPointerUp={(event) => {
          if (event.button !== 0) return;
          const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
          const index = tabs.findIndex((tab) => {
            const rect = tab.getBoundingClientRect();
            return (
              event.clientX >= rect.left &&
              event.clientX <= rect.right &&
              event.clientY >= rect.top &&
              event.clientY <= rect.bottom
            );
          });
          const next = (['chats', 'contacts', 'moments', 'settings'] as const)[index];
          if (next) onChangeNavTab(next);
        }}
      >
        <GlassTabBar<NavTab>
          aria-label="主导航"
          surface="liquid"
          lens="liquid"
          value={navTab}
          onValueChange={onChangeNavTab}
          className="pointer-events-auto"
          style={{
            width: '100%',
            maxWidth: '100%',
            ['--tab-bar-accent' as string]: theme === 'dark' ? '#2f95ff' : '#007aff',
          }}
          items={[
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
              value: 'contacts',
              label: '通讯录',
              icon: (
                <span className="relative flex size-full items-center justify-center">
                  <Users size={23} strokeWidth={navTab === 'contacts' ? 2.15 : 1.85} />
                </span>
              ),
            },
            {
              value: 'moments',
              label: '动态',
              icon: (
                <span className="relative flex size-full items-center justify-center">
                  <Compass size={23} strokeWidth={navTab === 'moments' ? 2.15 : 1.85} />
                </span>
              ),
            },
            {
              value: 'settings',
              label: '我',
              icon: (
                <span className="relative flex size-full items-center justify-center">
                  <User size={23} strokeWidth={navTab === 'settings' ? 2.15 : 1.85} />
                </span>
              ),
            },
          ]}
        >
          <GlassTabBarPanel value="chats" className="sr-only">
            聊天
          </GlassTabBarPanel>
          <GlassTabBarPanel value="contacts" className="sr-only">
            通讯录
          </GlassTabBarPanel>
          <GlassTabBarPanel value="moments" className="sr-only">
            动态
          </GlassTabBarPanel>
          <GlassTabBarPanel value="settings" className="sr-only">
            我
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
              top: Math.min(convMenu.y, window.innerHeight - 120),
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
              <span>{convMenu.isPinned ? '取消置顶' : '置顶对话'}</span>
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
              <span>{convMenu.isMuted ? '取消静音' : '静音通知'}</span>
            </button>
            <button
              type="button"
              className="nc-ctx-item"
              onClick={() => {
                onToggleArchiveConv?.(convMenu.convId, !convMenu.isArchived);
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
