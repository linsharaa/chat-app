import { useEffect, useState } from 'react';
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
  Pin,
  Plus,
  Search,
  Star,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { PrivacyPolicy } from './PrivacyPolicy';
import { Button, IconButton, SegmentedTabs, SurfaceCard, TextInput, ToggleSwitch } from './ui';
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

export function BottomTabBar({
  navTab,
  totalUnreadCount,
  onChangeNavTab,
  className = '',
}: {
  navTab: NavTab;
  totalUnreadCount: number;
  onChangeNavTab: (tab: NavTab) => void;
  className?: string;
}) {
  const items: { value: NavTab; label: string; icon: React.ReactNode }[] = [
    {
      value: 'chats',
      label: '聊天',
      icon: (
        <>
          <MessageCircle size={20} strokeWidth={navTab === 'chats' ? 2.1 : 1.75} fill={navTab === 'chats' ? 'currentColor' : 'none'} />
          {totalUnreadCount > 0 && (
            <span className="nc-tab-badge">{totalUnreadCount > 99 ? '99+' : totalUnreadCount}</span>
          )}
        </>
      ),
    },
    {
      value: 'contacts',
      label: '通讯录',
      icon: <Users size={20} strokeWidth={navTab === 'contacts' ? 2.1 : 1.75} />,
    },
    {
      value: 'moments',
      label: '动态',
      icon: <Compass size={20} strokeWidth={navTab === 'moments' ? 2.1 : 1.75} />,
    },
    {
      value: 'settings',
      label: '我',
      icon: <User size={20} strokeWidth={navTab === 'settings' ? 2.1 : 1.75} />,
    },
  ];

  return (
    <nav className={`nc-nav-bar-wrap ${className}`.trim()} aria-label="主导航" role="tablist">
      {items.map((item) => {
        const active = navTab === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`nc-tab-item${active ? ' is-active' : ''}`}
            onClick={() => onChangeNavTab(item.value)}
          >
            <span className="nc-tab-icon">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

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
    navTab === 'contacts' ? '通讯录' : navTab === 'settings' ? '我' : navTab === 'moments' ? '动态' : '聊天';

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
        <h2 className="nc-sidebar-title">{headerTitle}</h2>

        <div className="nc-sidebar-head-right">
          {currentUser && navTab === 'chats' && onOpenStarred && (
            <IconButton
              size="sm"
              onClick={onOpenStarred}
              title={starredCount > 0 ? `收藏 (${starredCount})` : '收藏'}
              aria-label="收藏消息"
            >
              <Star />
            </IconButton>
          )}
          {currentUser && navTab !== 'settings' && (
            <IconButton
              size="sm"
              onClick={onOpenCommandSearch}
              title="全局搜索 (⌘K)"
              aria-label="全局搜索"
            >
              <Search />
            </IconButton>
          )}
          {navTab === 'contacts' && (
            <IconButton
              size="sm"
              onClick={() => setContactSort((s) => (s === 'lastSeen' ? 'name' : 'lastSeen'))}
              title={contactSort === 'lastSeen' ? '按姓名排序' : '按上线时间排序'}
              aria-label="切换排序"
            >
              <ListFilter />
            </IconButton>
          )}
          {navTab !== 'settings' && (
            <IconButton
              size="sm"
              onClick={() => (currentUser ? onOpenNewChat() : onSignIn())}
              title="新对话"
              aria-label="新对话"
            >
              <Plus />
            </IconButton>
          )}
        </div>
      </header>

      {navTab !== 'settings' && (
        <div className="nc-search-wrap">
          <TextInput
            size="sm"
            value={searchText}
            onValueChange={onChangeSearch}
            start={<Search />}
            placeholder="搜索"
            clearLabel="清除搜索"
            aria-label="搜索"
          />
        </div>
      )}

      {currentUser && navTab === 'chats' && (
        <div className="nc-filter-wrap nc-chatlist-filters">
          <SegmentedTabs<FilterTab>
            aria-label="筛选对话"
            variant="pills"
            value={filter}
            onValueChange={onChangeFilter}
            options={[
              { value: 'all', label: '全部' },
              {
                value: 'unread',
                label: totalUnreadChats > 0 ? `未读 ${totalUnreadChats > 99 ? '99+' : totalUnreadChats}` : '未读',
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
          <div style={{ padding: 14 }}>
            <SurfaceCard padding="lg" style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>连接超时</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{initError}</div>
              {onRetryInit && (
                <Button variant="primary" size="md" className="w-full" onClick={onRetryInit}>
                  重试
                </Button>
              )}
            </SurfaceCard>
          </div>
        )}

        {!currentUser && !authLoading && !initError && (
          <div style={{ padding: 14 }}>
            <SurfaceCard padding="lg" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <img src="/icon.svg" alt="" width={52} height={52} style={{ borderRadius: 12 }} />
              <Button variant="primary" size="md" icon={<LogIn />} className="w-full" onClick={onSignIn}>
                进入聊天
              </Button>
            </SurfaceCard>
          </div>
        )}

        {authLoading && (
          <div className="nc-pane-loading" role="status" aria-label="加载中">
            <div className="nc-auth-spinner" />
          </div>
        )}

        {/* === CONTACTS (desktop sidebar fallback) === */}
        {currentUser && navTab === 'contacts' && (
          <div>
            <button type="button" className="nc-action-row" onClick={copyInviteLink}>
              <span className="nc-action-icon">
                <UserPlus size={18} />
              </span>
              <span>邀请朋友</span>
            </button>

            <button type="button" className="nc-action-row" onClick={onOpenNewChat}>
              <span className="nc-action-icon">
                <Users size={18} />
              </span>
              <span>发起群聊</span>
            </button>

            <div className="nc-list-section-label">联系人</div>

            {contactsList.length === 0 ? (
              <div style={{ padding: '28px 20px', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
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
                    <Avatar name={u.displayName} photoURL={u.photoURL} seed={u.uid} size={40} online={isOnline} />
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
        {currentUser && (navTab === 'chats' || navTab === 'moments') && (
          <div>
            {filteredConvs.length === 0 ? (
              <div style={{ padding: '40px 20px', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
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
                      size={46}
                      variant={disp.variant}
                      online={disp.online}
                    />

                    <div className="nc-row-body">
                      <div className="nc-row-top">
                        <div className="nc-row-title">
                          <span>{disp.title}</span>
                          {disp.tag && <span className="nc-row-tag">{disp.tag}</span>}
                          {st?.isMuted && (
                            <BellOff size={12} style={{ opacity: 0.45, flexShrink: 0 }} aria-label="已静音" />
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
                            <span>正在输入…</span>
                          ) : draft ? (
                            <>
                              <span className="nc-draft-tag">草稿：</span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{draft}</span>
                            </>
                          ) : (
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{previewText}</span>
                          )}
                        </div>

                        <div className="nc-row-badges">
                          {st?.isPinned && unread === 0 && <Pin size={12} aria-label="已置顶" />}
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

        {/* === SETTINGS (我) === */}
        {currentUser && navTab === 'settings' && (
          <div className="nc-settings-pane">
            <SurfaceCard className="nc-profile-hero">
              <Avatar name={currentUser.displayName} photoURL={currentUser.photoURL} seed={currentUser.uid} size={56} />
              <div className="nc-profile-hero-info">
                <div className="nc-profile-name">{currentUser.displayName}</div>
                <button
                  type="button"
                  className="nc-profile-handle"
                  onClick={() => {
                    navigator.clipboard.writeText(`@${currentUser.handle}`);
                    onNotify(`已复制 @${currentUser.handle}`);
                  }}
                >
                  <span>@{currentUser.handle}</span>
                  <Copy size={12} />
                </button>
              </div>
            </SurfaceCard>

            <SurfaceCard className="nc-settings-group">
              <button type="button" className="nc-settings-link" onClick={onOpenFileHelper}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <FolderUp size={17} color="var(--accent)" />
                  <span>文件助手</span>
                </span>
                <ChevronRight size={16} color="var(--text-muted)" />
              </button>
              <button type="button" className="nc-settings-link" onClick={copyInviteLink}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <UserPlus size={17} color="var(--accent)" />
                  <span>复制邀请链接</span>
                </span>
                <ChevronRight size={16} color="var(--text-muted)" />
              </button>
            </SurfaceCard>

            <SurfaceCard className="nc-settings-form-group">
              <div className="nc-field">
                <label>昵称</label>
                <TextInput size="md" value={editName} onValueChange={setEditName} clearable={false} maxLength={60} />
              </div>
              <div className="nc-field">
                <label>用户名</label>
                <TextInput size="md" value={editHandle} onValueChange={setEditHandle} clearable={false} maxLength={24} />
              </div>
              <div className="nc-field">
                <label>简介</label>
                <TextInput size="md" value={editBio} onValueChange={setEditBio} clearable={false} maxLength={160} placeholder="介绍一下自己" />
              </div>
              {settingsErr && <div style={{ fontSize: 12.5, color: 'var(--danger)' }}>{settingsErr}</div>}
              <Button variant="primary" size="md" className="w-full" disabled={savingSettings} onClick={handleSaveProfile}>
                {savingSettings ? '保存中…' : '保存资料'}
              </Button>
            </SurfaceCard>

            <SurfaceCard className="nc-settings-group">
              <ToggleSwitch
                label="已读回执"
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
              <ToggleSwitch
                label="提示音"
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
              <ToggleSwitch
                label="桌面通知"
                checked={desktopNotify}
                onChange={() => onToggleDesktopNotify()}
              />
              <ToggleSwitch
                label="深色模式"
                checked={theme === 'dark'}
                onChange={() => onToggleTheme()}
              />
            </SurfaceCard>

            <SurfaceCard className="nc-settings-group">
              <button type="button" className="nc-settings-link" onClick={() => setPrivacyOpen(true)}>
                <span>隐私政策</span>
                <ChevronRight size={16} color="var(--text-muted)" />
              </button>
              <button
                type="button"
                className="nc-settings-link"
                style={{ color: 'var(--danger)' }}
                onClick={onSignOut}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <LogOut size={16} />
                  <span>退出登录</span>
                </span>
              </button>
              {onDeleteAccount && (
                <button
                  type="button"
                  className="nc-settings-link"
                  style={{ color: 'var(--danger)' }}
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
                  <span>{deletingAccount ? '正在删除…' : confirmDelete ? '确认删除账号' : '删除账号'}</span>
                </button>
              )}
            </SurfaceCard>

            {privacyOpen && <PrivacyPolicy onClose={() => setPrivacyOpen(false)} />}
          </div>
        )}
      </div>

      <BottomTabBar
        navTab={navTab}
        totalUnreadCount={totalUnreadCount}
        onChangeNavTab={onChangeNavTab}
      />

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
              top: Math.min(convMenu.y, window.innerHeight - 140),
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
