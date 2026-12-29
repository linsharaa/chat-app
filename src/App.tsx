import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Pin,
  Search,
  Timer,
  X,
} from 'lucide-react';
import {
  addGroupMembers,
  buildSavedConvId,
  createGroupChat,
  deleteMessageForEveryone,
  editTextMessage,
  findUserByHandle,
  forwardMessageToConv,
  saveUserConvState,
  sendMessage,
  setDisappearingTimer,
  startDirectChat,
  toggleMessageReaction,
  togglePinMessage,
  touchUserPresence,
  updateMyMemberState,
  updateUserPrivatePrefs,
  updateUserProfile,
  deleteAccount,
} from './lib/chatService';
import type { PreparedMedia } from './lib/media';
import { formatDateDivider, formatLastSeen, playMessageChime, tsToDate } from './lib/utils';
import { joinChat, resumeChat } from './lib/api';
import { createChannel, joinInvite, markViewOnce, setMessageStar, votePoll } from './lib/plusApi';
import { startCall } from './lib/calls';
import { hydrateBootstrap, type ChatBootstrap } from './lib/hydrate';
import { connectRealtime } from './lib/realtime';
import { clearSession, readSession, writeSession, type ChatSession } from './lib/session';
import { nativeBackendMissing } from './lib/origin';
import { syncIosStatusBar } from './lib/ios';
import { Avatar } from './components/Avatar';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { Sidebar, type NavTab } from './components/Sidebar';
import { MessageBubble } from './components/MessageBubble';
import { MessageContextMenu } from './components/MessageContextMenu';
import { Composer } from './components/Composer';
import { InfoDrawer } from './components/InfoDrawer';
import { JoinScreen } from './components/JoinScreen';
import { MomentsPane } from './components/MomentsPane';
import { ContactsPane } from './components/ContactsPane';
import { StarredPane } from './components/StarredPane';
import { ChatHeaderActions } from './components/ChatHeaderActions';
import { CallOverlay } from './components/CallOverlay';
import {
  CommandSearchModal,
  ForwardModal,
  ImageLightbox,
  NewChatModal,
  SettingsModal,
} from './components/Modals';
import type {
  ChatMessage,
  Conversation,
  ConversationMember,
  DisappearingTtl,
  FilterTab,
  ReplyPreview,
  UserConvState,
  UserProfile,
  StarredMessage,
  StatusItem,
  ContactRelation,
} from './types/chat';

export default function App() {
  const [authUser, setAuthUser] = useState<ChatSession | null>(() => readSession());
  const [authLoading, setAuthLoading] = useState(() => !!readSession());
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, ChatMessage[]>>({});
  const [membersByConv, setMembersByConv] = useState<Record<string, Record<string, ConversationMember>>>({});
  const [stars, setStars] = useState<StarredMessage[]>([]);
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [contacts, setContacts] = useState<Record<string, ContactRelation>>({});
  const [stickers, setStickers] = useState<string[]>([]);
  const [starredOpen, setStarredOpen] = useState(false);
  const [incomingCall, setIncomingCall] = useState<{
    callId: string;
    fromUid: string;
    video: boolean;
  } | null>(null);
  const [callOpen, setCallOpen] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [desktopNotify, setDesktopNotify] = useState(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    return Notification.permission === 'granted' && localStorage.getItem('nc_notify') !== '0';
  });
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Realtime Firestore state (strictly scoped to authenticated user)
  const [usersById, setUsersById] = useState<Record<string, UserProfile>>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [myMembers, setMyMembers] = useState<Record<string, ConversationMember>>({});
  const [myConvStates, setMyConvStates] = useState<Record<string, UserConvState>>({});
  const [activeMembers, setActiveMembers] = useState<Record<string, ConversationMember>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // UI state
  const [navTab, setNavTab] = useState<NavTab>('chats');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [entryReadSeq, setEntryReadSeq] = useState<number | null>(null);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [draftInput, setDraftInput] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyPreview | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [recalledTexts, setRecalledTexts] = useState<Record<string, string>>({});
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cmdSearchOpen, setCmdSearchOpen] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; fileName: string } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    message: ChatMessage;
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesBoxRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const lastTypingSentRef = useRef<number>(0);
  const prevSeqRef = useRef<Record<string, number>>({});
  const soundEnabledRef = useRef(true);
  const desktopNotifyRef = useRef(false);
  const myConvStatesRef = useRef<Record<string, UserConvState>>({});
  const handledInviteRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const applyBootstrap = useCallback((data: ChatBootstrap) => {
    setProfile(data.profile);
    setTheme(data.prefs.theme || 'light');
    setSoundEnabled(data.prefs.soundEnabled ?? true);
    setUsersById(data.users);
    setConversations(data.conversations);
    setMyConvStates(data.convStates);
    setMembersByConv(data.members);
    setMessagesByConv(data.messages);
    setStars(data.stars || []);
    setStatuses(data.statuses || []);
    setContacts(data.contacts || {});
    setStickers(data.stickers || []);
    const mine: Record<string, ConversationMember> = {};
    for (const [convId, map] of Object.entries(data.members)) {
      if (data.profile.uid && map[data.profile.uid]) {
        mine[convId] = map[data.profile.uid];
      }
    }
    setMyMembers(mine);
    setInitError(null);
    setAuthLoading(false);
  }, []);

  // Theme application (syncs Tailwind .dark variant + iOS status bar color)
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', isDark);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#070b14' : '#eef3fb');
    }
    const statusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (statusMeta) {
      statusMeta.setAttribute('content', 'black-translucent');
    }
    void syncIosStatusBar(theme);
  }, [theme]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    desktopNotifyRef.current = desktopNotify;
  }, [desktopNotify]);

  useEffect(() => {
    myConvStatesRef.current = myConvStates;
  }, [myConvStates]);

  // Network online/offline listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Global ⌘K / Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authUser) setCmdSearchOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authUser]);

  // Live ticker for disappearing messages & typing indicator freshness
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 3000);
    return () => window.clearInterval(id);
  }, []);

  const openInviteIfNeeded = useCallback(
    async (user: ChatSession, currentProfile: UserProfile) => {
      const params = new URLSearchParams(window.location.search);
      const joinCode = params.get('join');
      if (joinCode && !handledInviteRef.current) {
        handledInviteRef.current = true;
        try {
          const joined = await joinInvite(joinCode);
          setNavTab('chats');
          setActiveConvId(joined.conversation.id);
          showToast('已通过邀请加入');
        } catch (err) {
          showToast(err instanceof Error ? err.message : '邀请无效');
        }
        window.history.replaceState({}, '', window.location.pathname);
        return;
      }
      const inviteHandle = params.get('chat');
      if (!inviteHandle || handledInviteRef.current) return;
      handledInviteRef.current = true;
      const cleanHandle = inviteHandle.replace(/^@/, '').trim().toLowerCase();
      if (cleanHandle && cleanHandle !== currentProfile.handle) {
        const peer = await findUserByHandle(cleanHandle);
        if (peer) {
          const convId = await startDirectChat(user.uid, peer.uid);
          setNavTab('chats');
          setActiveConvId(convId);
          showToast(`已打开与 ${peer.displayName} 的对话`);
        } else {
          showToast(`未找到用户 @${cleanHandle}`);
        }
      }
      window.history.replaceState({}, '', window.location.pathname);
    },
    [showToast]
  );

  // Resume saved session, then keep a live socket. No splash gate.
  useEffect(() => {
    let active = true;
    const saved = readSession();
    if (!saved) {
      setAuthUser(null);
      setAuthLoading(false);
      return;
    }

    resumeChat(saved.token)
      .then(async ({ session, bootstrap }) => {
        if (!active) return;
        writeSession(session);
        setAuthUser(session);
        const hydrated = hydrateBootstrap(bootstrap);
        applyBootstrap(hydrated);
        await openInviteIfNeeded(session, hydrated.profile);
        if (window.innerWidth > 820) {
          setActiveConvId((prev) => prev || buildSavedConvId(session.uid));
        }
      })
      .catch(() => {
        if (!active) return;
        clearSession();
        setAuthUser(null);
        setProfile(null);
        setAuthLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applyBootstrap, openInviteIfNeeded, initRetryKey]);

  useEffect(() => {
    if (!authUser) return;
    return connectRealtime({
      onBootstrap: (data) => {
        applyBootstrap(data);
        if (window.innerWidth > 820) {
          setActiveConvId((prev) => prev || buildSavedConvId(authUser.uid));
        }
      },
      onUser: (user) => {
        setUsersById((prev) => ({ ...prev, [user.uid]: user }));
        if (user.uid === authUser.uid) setProfile(user);
      },
      onConversation: (conversation, members) => {
        setConversations((prev) => {
          const next = prev.filter((c) => c.id !== conversation.id);
          next.push(conversation);
          const prevSeq = prevSeqRef.current[conversation.id];
          if (
            prevSeq !== undefined &&
            conversation.messageSeq > prevSeq &&
            conversation.lastMessageSenderId !== authUser.uid &&
            !conversation.lastMessageSilent
          ) {
            const st = myConvStatesRef.current[conversation.id];
            if (!st?.isMuted) {
              if (soundEnabledRef.current) playMessageChime();
              if (
                desktopNotifyRef.current &&
                typeof document !== 'undefined' &&
                document.visibilityState === 'hidden' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                const title = conversation.type === 'group' ? conversation.title || '新群聊消息' : '收到新消息';
                const n = new Notification(title, {
                  body: conversation.lastMessageText || '收到一条新消息',
                  icon: '/icon.svg',
                });
                n.onclick = () => {
                  window.focus();
                  setNavTab('chats');
                  setActiveConvId(conversation.id);
                  n.close();
                };
              }
            }
          }
          prevSeqRef.current[conversation.id] = conversation.messageSeq || 0;
          return next;
        });
        if (members && Object.keys(members).length > 0) {
          setMembersByConv((prev) => ({ ...prev, [conversation.id]: members }));
          if (members[authUser.uid]) {
            setMyMembers((prev) => ({ ...prev, [conversation.id]: members[authUser.uid] }));
          }
        }
      },
      onMember: (conversationId, member) => {
        setMembersByConv((prev) => ({
          ...prev,
          [conversationId]: { ...(prev[conversationId] || {}), [member.uid]: member },
        }));
        if (member.uid === authUser.uid) {
          setMyMembers((prev) => ({ ...prev, [conversationId]: member }));
        }
      },
      onMessage: (conversationId, message) => {
        setMessagesByConv((prev) => {
          const list = prev[conversationId] ? [...prev[conversationId]] : [];
          const idx = list.findIndex((m) => m.id === message.id);
          if (idx >= 0) list[idx] = message;
          else list.push(message);
          list.sort((a, b) => a.seq - b.seq);
          return { ...prev, [conversationId]: list.slice(-200) };
        });
      },
      onStatus: (connected) => setIsOnline(connected ? navigator.onLine : false),
      onEvent: (payload) => {
        if (payload.type === 'status' && payload.status) {
          setStatuses((prev) => {
            const next = prev.filter((s) => s.id !== (payload.status as StatusItem).id);
            next.unshift(payload.status as StatusItem);
            return next;
          });
        }
        if (payload.type === 'call-invite' && payload.call) {
          const call = payload.call as { id: string; fromUid: string; video: boolean };
          setIncomingCall({ callId: call.id, fromUid: call.fromUid, video: !!call.video });
          setCallOpen(true);
        }
      },
    });
  }, [authUser, applyBootstrap]);

  // Presence heartbeat every 45s while authenticated and initialized
  useEffect(() => {
    if (!authUser || authLoading) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        touchUserPresence(authUser.uid);
      }
    }, 45_000);
    return () => window.clearInterval(interval);
  }, [authUser, authLoading]);

  // Auto-mark messages as delivered across all conversations
  useEffect(() => {
    if (!authUser) return;
    for (const c of conversations) {
      const m = myMembers[c.id];
      if (m && (c.messageSeq || 0) > (m.lastDeliveredSeq || 0)) {
        updateMyMemberState(c.id, authUser.uid, {
          lastDeliveredSeq: c.messageSeq,
        }).catch(() => {});
      }
    }
  }, [authUser, conversations, myMembers]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  useEffect(() => {
    if (!authUser || !activeConvId) {
      setActiveMembers({});
      setMessages([]);
      return;
    }
    setActiveMembers(membersByConv[activeConvId] || {});
    setMessages(messagesByConv[activeConvId] || []);
  }, [authUser, activeConvId, membersByConv, messagesByConv]);

  // Sync private draft text when switching active conversation
  useEffect(() => {
    setReplyTo(null);
    setEditingMsg(null);
    setInChatSearchOpen(false);
    setInChatQuery('');
    if (!activeConvId) {
      setDraftInput('');
      return;
    }
    setDraftInput(myConvStates[activeConvId]?.draftText || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId]);

  // Debounced owner-only cloud draft sync (strictly private in users_private)
  useEffect(() => {
    if (!authUser || !activeConvId || editingMsg) return;
    const existingState = myConvStates[activeConvId];
    const saved = existingState?.draftText || '';
    if (draftInput === saved) return;
    const t = window.setTimeout(() => {
      saveUserConvState(authUser.uid, activeConvId, existingState, {
        draftText: draftInput.slice(0, 4000),
      }).catch(() => {});
    }, 550);
    return () => window.clearTimeout(t);
  }, [authUser, activeConvId, draftInput, editingMsg, myConvStates]);

  // Auto-mark active conversation as read (private cursor always; shared cursor respects readReceiptsEnabled)
  useEffect(() => {
    if (!authUser || !activeConv) return;
    const markRead = () => {
      if (document.visibilityState !== 'visible') return;
      const m = myMembers[activeConv.id];
      const st = myConvStates[activeConv.id];
      const seq = activeConv.messageSeq || 0;
      if (seq > (st?.privateReadSeq || 0)) {
        saveUserConvState(authUser.uid, activeConv.id, st, {
          privateReadSeq: seq,
        }).catch(() => {});
      }
      const shareReadReceipt =
        activeConv.type !== 'direct' || (profile?.readReceiptsEnabled ?? true);
      if (shareReadReceipt && m && seq > (m.lastReadSeq || 0)) {
        updateMyMemberState(activeConv.id, authUser.uid, {
          lastReadSeq: seq,
          lastDeliveredSeq: Math.max(m.lastDeliveredSeq || 0, seq),
        }).catch(() => {});
      }
    };
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => document.removeEventListener('visibilitychange', markRead);
  }, [authUser, activeConv, myMembers, myConvStates, profile?.readReceiptsEnabled]);

  // Filter out expired disappearing messages smoothly
  const visibleMessages = useMemo(
    () =>
      messages.filter((m) => {
        if (!m.expiresAt) return true;
        const d = tsToDate(m.expiresAt);
        return !d || d.getTime() > nowTick;
      }),
    [messages, nowTick]
  );

  // Auto-scroll to bottom on new messages when near bottom
  useEffect(() => {
    const box = messagesBoxRef.current;
    if (!box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 180;
    if (nearBottom) {
      stickToBottomRef.current = true;
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [visibleMessages.length, activeConvId]);

  useEffect(() => {
    const stick = () => {
      const box = messagesBoxRef.current;
      if (!box || !stickToBottomRef.current) return;
      box.scrollTop = box.scrollHeight;
      window.requestAnimationFrame(() => {
        const next = messagesBoxRef.current;
        if (next && stickToBottomRef.current) next.scrollTop = next.scrollHeight;
      });
      window.setTimeout(() => {
        const next = messagesBoxRef.current;
        if (next && stickToBottomRef.current) next.scrollTop = next.scrollHeight;
      }, 90);
    };
    window.addEventListener('nc-viewport', stick);
    window.visualViewport?.addEventListener('resize', stick);
    return () => {
      window.removeEventListener('nc-viewport', stick);
      window.visualViewport?.removeEventListener('resize', stick);
    };
  }, [activeConvId]);

  const handleJoin = async (displayName: string, handle: string) => {
    setJoinBusy(true);
    setJoinError(null);
    if (nativeBackendMissing()) {
      setJoinError('这台 iPhone 应用还没有配置聊天服务器地址');
      setJoinBusy(false);
      return;
    }
    try {
      const { session, bootstrap } = await joinChat(displayName, handle || undefined);
      writeSession(session);
      setAuthUser(session);
      const hydrated = hydrateBootstrap(bootstrap);
      applyBootstrap(hydrated);
      await openInviteIfNeeded(session, hydrated.profile);
      if (window.innerWidth > 820) {
        setActiveConvId((prev) => prev || buildSavedConvId(session.uid));
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : '进入失败，请重试');
    } finally {
      setJoinBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    await deleteAccount();
    await handleSignOut();
  };

  const handleSignOut = async () => {
    clearSession();
    setAuthUser(null);
    setProfile(null);
    setConversations([]);
    setMyMembers({});
    setMyConvStates({});
    setActiveMembers({});
    setMessages([]);
    setUsersById({});
    setMessagesByConv({});
    setMembersByConv({});
    setActiveConvId(null);
    handledInviteRef.current = false;
  };

  // Typing heartbeat throttled to 2.5s
  const handleTyping = useCallback(() => {
    if (!authUser || !activeConvId) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    updateMyMemberState(activeConvId, authUser.uid, {
      typingAt: Date.now(),
    }).catch(() => {});
  }, [authUser, activeConvId]);

  // Compute active peer info & typing state
  const activePeerUid =
    activeConv?.type === 'direct'
      ? activeConv.memberIds.find((id) => id !== authUser?.uid)
      : undefined;
  const activePeer = activePeerUid ? usersById[activePeerUid] : undefined;

  const typingNames = useMemo(() => {
    if (!authUser || !activeConv) return [];
    return Object.values(activeMembers)
      .filter((m) => {
        if (m.uid === authUser.uid || !m.typingAt) return false;
        const d = tsToDate(m.typingAt);
        return !!d && nowTick - d.getTime() < 4500;
      })
      .map((m) => usersById[m.uid]?.displayName || '对方');
  }, [authUser, activeConv, activeMembers, usersById, nowTick]);

  const peerTypingByConv = useMemo(() => {
    const map: Record<string, boolean> = {};
    if (activeConv && typingNames.length > 0) {
      map[activeConv.id] = true;
    }
    return map;
  }, [activeConv, typingNames.length]);

  // Compute receipt state for outgoing message (WhatsApp symmetric privacy!)
  const getReceiptState = (msg: ChatMessage): 'pending' | 'sent' | 'delivered' | 'read' | 'none' => {
    if (!authUser || msg.senderId !== authUser.uid || !activeConv) return 'none';
    if (msg.hasPendingWrites) return 'pending';
    if (activeConv.type === 'saved') return 'read';

    const others = Object.values(activeMembers).filter((m) => m.uid !== authUser.uid);
    if (others.length === 0) return 'sent';

    const canShowRead =
      activeConv.type === 'group' ||
      ((profile?.readReceiptsEnabled ?? true) && (activePeer?.readReceiptsEnabled ?? true));

    if (canShowRead && others.some((m) => (m.lastReadSeq || 0) >= msg.seq)) {
      return 'read';
    }
    if (others.some((m) => (m.lastDeliveredSeq || 0) >= msg.seq)) {
      return 'delivered';
    }
    return 'sent';
  };

  const jumpToMessage = useCallback((msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (!el) {
      showToast('原消息不在当前加载范围内');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => setHighlightedMsgId((cur) => (cur === msgId ? null : cur)), 1500);
  }, [showToast]);

  const handleSendText = async (text: string, isSilent: boolean) => {
    if (!authUser || !activeConv) {
      return;
    }
    if (editingMsg) {
      const isLatest = visibleMessages[visibleMessages.length - 1]?.id === editingMsg.id;
      await editTextMessage(activeConv, editingMsg.id, text, isLatest);
      setEditingMsg(null);
      return;
    }
    await sendMessage({
      conv: activeConv,
      senderUid: authUser.uid,
      senderConvState: myConvStates[activeConv.id],
      type: 'text',
      content: text,
      replyTo,
      isSilent,
    });
    setReplyTo(null);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSendMedia = async (
    type: 'image' | 'file' | 'voice',
    caption: string,
    media: PreparedMedia,
    isSilent: boolean,
    viewOnce = false
  ) => {
    if (!authUser || !activeConv) {
      return;
    }
    await sendMessage({
      conv: activeConv,
      senderUid: authUser.uid,
      senderConvState: myConvStates[activeConv.id],
      type,
      content: caption,
      preparedMedia: media,
      replyTo,
      isSilent,
      viewOnce,
    });
    setReplyTo(null);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSendSticker = async (sticker: string, isSilent: boolean) => {
    if (!authUser || !activeConv) return;
    await sendMessage({
      conv: activeConv,
      senderUid: authUser.uid,
      senderConvState: myConvStates[activeConv.id],
      type: 'sticker',
      content: sticker,
      replyTo,
      isSilent,
    });
    setReplyTo(null);
  };

  const handleSendPoll = async (question: string, options: string[], isSilent: boolean) => {
    if (!authUser || !activeConv) return;
    await sendMessage({
      conv: activeConv,
      senderUid: authUser.uid,
      senderConvState: myConvStates[activeConv.id],
      type: 'poll',
      content: question,
      poll: { question, options: options.map((text) => ({ text })) },
      isSilent,
    });
  };

  const handleEditLastOwn = () => {
    if (!authUser) return;
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      const m = visibleMessages[i];
      if (m.senderId === authUser.uid && m.type === 'text' && !m.deletedAt) {
        setEditingMsg(m);
        setDraftInput(m.content);
        setReplyTo(null);
        return;
      }
    }
  };

  const handleToggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (authUser) {
      updateUserPrivatePrefs(authUser.uid, { theme: next }).catch(() => {});
    }
  };

  const handleToggleDesktopNotify = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('当前浏览器不支持桌面通知');
      return;
    }
    if (desktopNotify) {
      setDesktopNotify(false);
      localStorage.setItem('nc_notify', '0');
      showToast('已关闭桌面通知');
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (perm === 'granted') {
      setDesktopNotify(true);
      localStorage.setItem('nc_notify', '1');
      showToast('已开启桌面通知');
    } else {
      showToast('请在浏览器地址栏允许通知权限');
    }
  };

  const openConversation = useCallback(
    (convId: string) => {
      const m = myMembers[convId];
      const st = myConvStates[convId];
      const conv = conversations.find((c) => c.id === convId);
      const readSeq = Math.max(m?.lastReadSeq || 0, st?.privateReadSeq || 0);
      if (conv && conv.messageSeq > readSeq) {
        setEntryReadSeq(readSeq);
      } else {
        setEntryReadSeq(null);
      }
      setActiveConvId(convId);
      setInfoOpen(false);
    },
    [conversations, myMembers, myConvStates]
  );

  const handleQuickReply = useCallback(
    (m: ChatMessage) => {
      if (!authUser) return;
      const sender = usersById[m.senderId]?.displayName || '成员';
      const preview =
        m.type === 'image'
          ? m.content || '[图片]'
          : m.type === 'voice'
            ? '[语音消息]'
            : m.type === 'file'
              ? `[文件] ${m.mediaMeta?.fileName || '附件'}`
              : m.content;
      setEditingMsg(null);
      setReplyTo({
        messageId: m.id,
        senderId: m.senderId,
        senderName: m.senderId === authUser.uid ? '我' : sender,
        preview: preview.slice(0, 80),
      });
    },
    [authUser, usersById]
  );

  const activeTitle =
    activeConv?.type === 'saved'
      ? '文件助手'
      : activeConv?.type === 'group'
        ? activeConv.title || '群聊'
        : activeConv?.type === 'channel'
          ? activeConv.title || '频道'
          : activePeer?.displayName || '联系人';

  const activeSubtitle =
    typingNames.length > 0
      ? activeConv?.type === 'group' || activeConv?.type === 'channel'
        ? `${typingNames.join('、')} 正在输入`
        : '正在输入'
      : activeConv?.type === 'saved'
        ? '仅自己'
        : activeConv?.type === 'group'
          ? `${activeConv.memberIds.length} 人`
          : activeConv?.type === 'channel'
            ? `${activeConv.memberIds.length} 位订阅者`
            : formatLastSeen(activePeer?.lastSeenAt);

  const ttlLabel =
    activeConv?.disappearingTtlSeconds === 60
      ? '1分钟'
      : activeConv?.disappearingTtlSeconds === 86400
        ? '24小时'
        : activeConv?.disappearingTtlSeconds === 604800
          ? '7天'
          : '';

  const firstUnreadMsgId = useMemo(() => {
    if (entryReadSeq === null || !authUser) return null;
    const found = visibleMessages.find(
      (m) => m.seq > entryReadSeq && m.senderId !== authUser.uid && m.type !== 'system'
    );
    return found ? found.id : null;
  }, [entryReadSeq, visibleMessages, authUser]);

  if (!authUser) {
    return (
      <>
        <JoinScreen
          theme={theme}
          busy={joinBusy}
          error={joinError}
          onToggleTheme={handleToggleTheme}
          onJoin={handleJoin}
        />
        {toast && (
          <div className="nc-toast" role="status">
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      className={`nc-shell nc-lg-stage ${activeConvId ? 'chat-open' : ''} ${
        navTab === 'moments' || navTab === 'contacts' || starredOpen ? 'aux-open' : ''
      }`}
    >
      <div className="nc-lg-orbs" aria-hidden="true">
        <span className="nc-lg-orb nc-lg-orb-1" />
        <span className="nc-lg-orb nc-lg-orb-2" />
        <span className="nc-lg-orb nc-lg-orb-3" />
      </div>
      <div className="nc-lg-grid" aria-hidden="true" />
      <Sidebar
        currentUser={profile}
        authLoading={authLoading}
        initError={initError}
        onRetryInit={() => {
          setInitError(null);
          setAuthLoading(true);
          setInitRetryKey((k) => k + 1);
        }}
        conversations={conversations}
        myMembers={myMembers}
        myConvStates={myConvStates}
        peerTypingByConv={peerTypingByConv}
        usersById={usersById}
        activeConvId={activeConvId}
        navTab={navTab}
        filter={filter}
        searchText={sidebarSearch}
        theme={theme}
        soundEnabled={soundEnabled}
        desktopNotify={desktopNotify}
        onToggleDesktopNotify={handleToggleDesktopNotify}
        onChangeNavTab={(tab) => {
          setStarredOpen(false);
          setNavTab(tab);
        }}
        onSelectConv={openConversation}
        onOpenStarred={() => {
          setStarredOpen(true);
          setActiveConvId(null);
        }}
        starredCount={stars.length}
        onOpenFileHelper={() => {
          if (!authUser) return;
          setNavTab('chats');
          openConversation(buildSavedConvId(authUser.uid));
        }}
        onStartDirect={async (peerUid) => {
          if (!authUser) return;
          const convId = await startDirectChat(authUser.uid, peerUid);
          setNavTab('chats');
          openConversation(convId);
        }}
        onChangeFilter={setFilter}
        onChangeSearch={setSidebarSearch}
        onOpenCommandSearch={() => setCmdSearchOpen(true)}
        onOpenNewChat={() => setNewChatOpen(true)}
        onToggleTheme={handleToggleTheme}
        onTogglePinConv={(convId, pinned) => {
          if (!authUser) return;
          setMyConvStates((prev) => ({
            ...prev,
            [convId]: { ...(prev[convId] || { convId, isPinned: false, isMuted: false, draftText: '', privateReadSeq: 0, updatedAt: null }), isPinned: pinned },
          }));
          saveUserConvState(authUser.uid, convId, myConvStates[convId], { isPinned: pinned });
          showToast(pinned ? '已置顶对话' : '已取消置顶');
        }}
        onToggleMuteConv={(convId, muted) => {
          if (!authUser) return;
          setMyConvStates((prev) => ({
            ...prev,
            [convId]: { ...(prev[convId] || { convId, isPinned: false, isMuted: false, draftText: '', privateReadSeq: 0, updatedAt: null }), isMuted: muted },
          }));
          saveUserConvState(authUser.uid, convId, myConvStates[convId], { isMuted: muted });
          showToast(muted ? '已静音该对话' : '已恢复通知');
        }}
        onToggleArchiveConv={(convId, archived) => {
          if (!authUser) return;
          setMyConvStates((prev) => ({
            ...prev,
            [convId]: { ...(prev[convId] || { convId, isPinned: false, isMuted: false, draftText: '', privateReadSeq: 0, updatedAt: null }), isArchived: archived },
          }));
          saveUserConvState(authUser.uid, convId, myConvStates[convId], { isArchived: archived });
          showToast(archived ? '已归档对话' : '已取消归档');
        }}
        onSaveSettings={async (updates) => {
          if (!profile) return;
          await Promise.all([
            updateUserProfile(profile.uid, profile.handle, {
              displayName: updates.displayName,
              handle: updates.handle,
              bio: updates.bio,
              readReceiptsEnabled: updates.readReceiptsEnabled,
            }),
            updateUserPrivatePrefs(profile.uid, {
              soundEnabled: updates.soundEnabled,
              theme: updates.theme,
            }),
          ]);
          setTheme(updates.theme);
          setSoundEnabled(updates.soundEnabled);
          showToast('设置已保存');
        }}
        onSignIn={() => {}}
        onSignOut={async () => {
          await handleSignOut();
          showToast('已退出登录');
        }}
        onDeleteAccount={async () => {
          await handleDeleteAccount();
          showToast('账号已删除');
        }}
        onNotify={showToast}
      />

      <main className="nc-stage-wrap">
        <section className="nc-stage">
          <div className="nc-stage-ambient" aria-hidden="true">
            <span className="nc-stage-orb nc-stage-orb-1" />
            <span className="nc-stage-orb nc-stage-orb-2" />
            <span className="nc-stage-orb nc-stage-orb-3" />
          </div>

          {!isOnline && (
            <div className="nc-offline-banner" role="status">
              已离线
            </div>
          )}

          {navTab === 'moments' && profile ? (
            <MomentsPane
              currentUid={profile.uid}
              usersById={usersById}
              statuses={statuses}
              onPosted={() => {
                resumeChat(authUser.token)
                  .then(({ bootstrap }) => applyBootstrap(hydrateBootstrap(bootstrap)))
                  .catch(() => {});
              }}
              onNotify={showToast}
            />
          ) : starredOpen ? (
            <StarredPane
              stars={stars}
              conversations={conversations}
              currentUid={authUser.uid}
              usersById={usersById}
              onClose={() => setStarredOpen(false)}
              onOpen={(conversationId, messageId) => {
                setStarredOpen(false);
                setNavTab('chats');
                setActiveConvId(conversationId);
                window.setTimeout(() => jumpToMessage(messageId), 250);
              }}
            />
          ) : navTab === 'contacts' && profile ? (
            <ContactsPane
              currentUser={profile}
              users={Object.values(usersById)}
              contacts={contacts}
              onStartDirect={async (peerUid) => {
                const convId = await startDirectChat(profile.uid, peerUid);
                setNavTab('chats');
                openConversation(convId);
              }}
              onContactsChange={setContacts}
              onNotify={showToast}
            />
          ) : !activeConv ? (
            <div className="nc-welcome-center">
              <GlassCard
                surface="hybrid"
                className="rounded-full px-6 py-2.5 text-sm font-medium"
              >
                选择对话
              </GlassCard>
              <button type="button" className="nc-join-submit" style={{ marginTop: 12 }} onClick={() => setStarredOpen(true)}>
                查看收藏
              </button>
            </div>
          ) : (
            <>
              <div className="nc-stage-top">
                <header className="nc-chat-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                    <GlassButton
                      size="md"
                      surface="hybrid"
                      className="w-10 !px-0 nc-mobile-back"
                      onClick={() => setActiveConvId(null)}
                      aria-label="返回"
                    >
                      <ArrowLeft />
                    </GlassButton>

                    <div className="nc-chat-peer" onClick={() => setInfoOpen((o) => !o)}>
                      <Avatar
                        name={activeTitle}
                        photoURL={activePeer?.photoURL}
                        seed={activePeerUid || activeConv.id}
                        size={38}
                        variant={
                          activeConv.type === 'saved'
                            ? 'saved'
                            : activeConv.type === 'group'
                              ? 'group'
                              : 'user'
                        }
                      />
                      <div className="nc-chat-peer-info">
                        <div className="nc-chat-peer-name">
                          <span>{activeTitle}</span>
                          {ttlLabel && (
                            <span className="nc-timer-chip" title="阅后即焚">
                              <Timer size={10} /> {ttlLabel}
                            </span>
                          )}
                        </div>
                        <div
                          className={`nc-chat-peer-sub ${
                            typingNames.length > 0
                              ? 'typing'
                              : activeSubtitle === '在线'
                                ? 'online'
                                : ''
                          }`}
                        >
                          {activeSubtitle}
                        </div>
                      </div>
                    </div>
                  </div>

                  <ChatHeaderActions
                    convType={activeConv.type}
                    memberCount={activeConv.memberIds.length}
                    searchOpen={inChatSearchOpen}
                    infoOpen={infoOpen}
                    onSearch={() => {
                      setInChatSearchOpen((o) => !o);
                      setInChatQuery('');
                    }}
                    onInfo={() => setInfoOpen((o) => !o)}
                    onVoiceCall={
                      activePeerUid
                        ? () => {
                            setCallOpen(true);
                            startCall({
                              toUid: activePeerUid,
                              conversationId: activeConv.id,
                              video: false,
                              peerName: activeTitle,
                              currentUid: authUser.uid,
                            }).catch((err) => showToast(err instanceof Error ? err.message : '无法发起通话'));
                          }
                        : undefined
                    }
                    onVideoCall={
                      activePeerUid
                        ? () => {
                            setCallOpen(true);
                            startCall({
                              toUid: activePeerUid,
                              conversationId: activeConv.id,
                              video: true,
                              peerName: activeTitle,
                              currentUid: authUser.uid,
                            }).catch((err) => showToast(err instanceof Error ? err.message : '无法发起通话'));
                          }
                        : undefined
                    }
                  />
                </header>

                {inChatSearchOpen && (
                  <div className="nc-inchat-search">
                    <GlassInput
                      autoFocus
                      size="sm"
                      type="text"
                      value={inChatQuery}
                      onValueChange={(next) => setInChatQuery(next)}
                      start={<Search />}
                      placeholder="搜索"
                      clearLabel="清除"
                      className="min-w-0 flex-1 !w-auto"
                    />
                    {inChatQuery && (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {
                          visibleMessages.filter(
                            (m) =>
                              !m.deletedAt &&
                              m.content.toLowerCase().includes(inChatQuery.trim().toLowerCase())
                          ).length
                        }{' '}
                        条匹配
                      </span>
                    )}
                    <GlassButton
                      size="sm"
                      className="w-8 !px-0"
                      onClick={() => {
                        setInChatSearchOpen(false);
                        setInChatQuery('');
                      }}
                      aria-label="关闭搜索"
                    >
                      <X />
                    </GlassButton>
                  </div>
                )}

                {activeConv.pinnedMessageId && activeConv.pinnedMessagePreview && (
                  <div
                    className="nc-pinned-bar"
                    onClick={() => jumpToMessage(activeConv.pinnedMessageId!)}
                  >
                    <div className="nc-pinned-bar-left">
                      <div style={{ minWidth: 0 }}>
                        <div className="nc-pinned-label">
                          <Pin size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                          置顶消息
                        </div>
                        <div className="nc-pinned-text">{activeConv.pinnedMessagePreview}</div>
                      </div>
                    </div>
                    <GlassButton
                      size="sm"
                      className="w-8 !px-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePinMessage(activeConv.id, null);
                      }}
                      title="取消置顶"
                      aria-label="取消置顶"
                    >
                      <X />
                    </GlassButton>
                  </div>
                )}
              </div>

              <div
                ref={messagesBoxRef}
                className="nc-messages"
                onScroll={(e) => {
                  const box = e.currentTarget;
                  const dist = box.scrollHeight - box.scrollTop - box.clientHeight;
                  stickToBottomRef.current = dist < 180;
                  setShowScrollDown(dist > 260);
                }}
              >
                <div className="nc-messages-inner">
                  {visibleMessages.map((msg, idx) => {
                    const prev = visibleMessages[idx - 1];
                    const next = visibleMessages[idx + 1];
                    const curDate = formatDateDivider(msg.createdAt);
                    const prevDate = prev ? formatDateDivider(prev.createdAt) : '';
                    const nextDate = next ? formatDateDivider(next.createdAt) : '';
                    const showDate = curDate !== prevDate;
                    const showUnreadBar = msg.id === firstUnreadMsgId;

                    const prevTime = tsToDate(prev?.createdAt)?.getTime() || 0;
                    const curTime = tsToDate(msg.createdAt)?.getTime() || Date.now();
                    const nextTime = tsToDate(next?.createdAt)?.getTime() || curTime;

                    const isFirstInGroup =
                      showDate ||
                      showUnreadBar ||
                      !prev ||
                      prev.type === 'system' ||
                      prev.senderId !== msg.senderId ||
                      curTime - prevTime > 180_000;

                    const isLastInGroup =
                      !next ||
                      next.type === 'system' ||
                      nextDate !== curDate ||
                      next.senderId !== msg.senderId ||
                      nextTime - curTime > 180_000;

                    return (
                      <React.Fragment key={msg.id}>
                        {showDate && <div className="nc-date-divider">{curDate}</div>}
                        {showUnreadBar && <div className="nc-unread-divider">新消息</div>}
                        <MessageBubble
                          message={msg}
                          isOwn={msg.senderId === authUser.uid}
                          isGroup={activeConv.type === 'group' || activeConv.type === 'channel'}
                          isFirstInGroup={isFirstInGroup}
                          isLastInGroup={isLastInGroup}
                          senderProfile={usersById[msg.senderId]}
                          receiptState={getReceiptState(msg)}
                          highlighted={highlightedMsgId === msg.id}
                          searchQuery={inChatSearchOpen ? inChatQuery : undefined}
                          recalledText={recalledTexts[msg.id]}
                          onReedit={(txt) => {
                            setDraftInput(txt);
                            setRecalledTexts((prevMap) => {
                              const copy = { ...prevMap };
                              delete copy[msg.id];
                              return copy;
                            });
                          }}
                          onQuickReply={handleQuickReply}
                          onOpenContextMenu={(e, targetMsg) =>
                            setContextMenu({ x: e.clientX, y: e.clientY, message: targetMsg })
                          }
                          onJumpToMessage={jumpToMessage}
                          onToggleReaction={(targetMsg, emoji) =>
                            toggleMessageReaction(
                              activeConv.id,
                              targetMsg.id,
                              emoji,
                              authUser.uid,
                              targetMsg.reactions
                            )
                          }
                          onOpenImage={(url, fileName) => setLightbox({ url, fileName })}
                          currentUid={authUser.uid}
                          onVotePoll={(target, optionId) => {
                            votePoll(activeConv.id, target.id, optionId).catch((err) =>
                              showToast(err instanceof Error ? err.message : '投票失败')
                            );
                          }}
                          onViewOnce={(target) => {
                            markViewOnce(activeConv.id, target.id).catch(() => {});
                          }}
                        />
                      </React.Fragment>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              {showScrollDown && (
                <GlassButton
                  size="md"
                  className="!absolute right-4 bottom-[86px] z-10 w-10 !px-0"
                  onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  aria-label="滚动到最新消息"
                >
                  <ArrowDown />
                </GlassButton>
              )}

              <Composer
                value={draftInput}
                onChange={setDraftInput}
                replyTo={replyTo}
                editingMessage={editingMsg}
                onCancelReply={() => setReplyTo(null)}
                onCancelEdit={() => {
                  setEditingMsg(null);
                  setDraftInput('');
                }}
                onSendText={handleSendText}
                onSendMedia={handleSendMedia}
                onSendSticker={handleSendSticker}
                onSendPoll={handleSendPoll}
                onEditLastOwnMessage={handleEditLastOwn}
                onTyping={handleTyping}
                onError={showToast}
              />
            </>
          )}
        </section>

        {infoOpen && activeConv && profile && (
          <InfoDrawer
            conv={activeConv}
            myConvState={myConvStates[activeConv.id]}
            currentUser={profile}
            usersById={usersById}
            messages={visibleMessages}
            members={activeMembers}
            theme={theme}
            onClose={() => setInfoOpen(false)}
            onTogglePin={() => {
              const next = !myConvStates[activeConv.id]?.isPinned;
              saveUserConvState(profile.uid, activeConv.id, myConvStates[activeConv.id], {
                isPinned: next,
              });
              showToast(next ? '已置顶对话' : '已取消置顶');
            }}
            onToggleMute={() => {
              const next = !myConvStates[activeConv.id]?.isMuted;
              saveUserConvState(profile.uid, activeConv.id, myConvStates[activeConv.id], {
                isMuted: next,
              });
              showToast(next ? '已静音该对话' : '已恢复通知');
            }}
            onChangeDisappearing={(ttl: DisappearingTtl) => {
              setDisappearingTimer(activeConv, profile.uid, profile.displayName, ttl);
              showToast(ttl === 0 ? '已关闭阅后即焚' : '已更新阅后即焚时长');
            }}
            onAddGroupMember={(user) => {
              addGroupMembers(activeConv, profile.uid, profile.displayName, [user]);
              showToast(`已邀请 ${user.displayName} 加入群聊`);
            }}
            onOpenImage={(url, fileName) => setLightbox({ url, fileName })}
            onNotify={showToast}
          />
        )}
      </main>

      {contextMenu && authUser && activeConv && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          message={contextMenu.message}
          isOwn={contextMenu.message.senderId === authUser.uid}
          isPinned={activeConv.pinnedMessageId === contextMenu.message.id}
          isStarred={stars.some((s) => s.messageId === contextMenu.message.id)}
          onClose={() => setContextMenu(null)}
          onToggleStar={() => {
            const starred = stars.some((s) => s.messageId === contextMenu.message.id);
            setMessageStar(activeConv.id, contextMenu.message.id, !starred)
              .then((data) => {
                setStars(data.stars || []);
                showToast(starred ? '已取消收藏' : '已收藏消息');
              })
              .catch((err) => showToast(err instanceof Error ? err.message : '收藏失败'));
          }}
          onReact={(emoji) =>
            toggleMessageReaction(
              activeConv.id,
              contextMenu.message.id,
              emoji,
              authUser.uid,
              contextMenu.message.reactions
            )
          }
          onReply={() => {
            const m = contextMenu.message;
            const sender = usersById[m.senderId]?.displayName || '成员';
            const preview =
              m.type === 'image'
                ? m.content || '[图片]'
                : m.type === 'voice'
                  ? '[语音消息]'
                  : m.type === 'file'
                    ? `[文件] ${m.mediaMeta?.fileName || '附件'}`
                    : m.content;
            setEditingMsg(null);
            setReplyTo({
              messageId: m.id,
              senderId: m.senderId,
              senderName: m.senderId === authUser.uid ? '我' : sender,
              preview: preview.slice(0, 80),
            });
          }}
          onCopy={() => {
            navigator.clipboard.writeText(contextMenu.message.content);
            showToast('已复制文字');
          }}
          onEdit={() => {
            setReplyTo(null);
            setEditingMsg(contextMenu.message);
            setDraftInput(contextMenu.message.content);
          }}
          onForward={() => setForwardMsg(contextMenu.message)}
          onTogglePin={() => {
            const isAlreadyPinned = activeConv.pinnedMessageId === contextMenu.message.id;
            togglePinMessage(activeConv.id, isAlreadyPinned ? null : contextMenu.message);
            showToast(isAlreadyPinned ? '已取消置顶' : '已置顶该消息');
          }}
          onDelete={async () => {
            const target = contextMenu.message;
            const originalText = target.type === 'text' ? target.content : '';
            const isLatest = visibleMessages[visibleMessages.length - 1]?.id === target.id;
            await deleteMessageForEveryone(activeConv, target, isLatest);
            if (originalText) {
              setRecalledTexts((prevMap) => ({ ...prevMap, [target.id]: originalText }));
              window.setTimeout(() => {
                setRecalledTexts((prevMap) => {
                  const copy = { ...prevMap };
                  delete copy[target.id];
                  return copy;
                });
              }, 120_000);
            }
            showToast('已撤回消息');
          }}
        />
      )}

      {newChatOpen && profile && (
        <NewChatModal
          currentUser={profile}
          directoryUsers={Object.values(usersById)}
          onClose={() => setNewChatOpen(false)}
          onStartDirect={async (peerUid) => {
            const convId = await startDirectChat(profile.uid, peerUid);
            setActiveConvId(convId);
          }}
            onCreateGroup={async (title, memberUids) => {
            const convId = await createGroupChat(profile.uid, profile.displayName, title, memberUids);
            setActiveConvId(convId);
          }}
          onCreateChannel={async (title) => {
            const created = await createChannel(title);
            setActiveConvId(created.conversation.id);
          }}
        />
      )}

      {settingsOpen && profile && (
        <SettingsModal
          profile={profile}
          soundEnabled={soundEnabled}
          theme={theme}
          onClose={() => setSettingsOpen(false)}
          onSave={async (updates) => {
            await Promise.all([
              updateUserProfile(profile.uid, profile.handle, {
                displayName: updates.displayName,
                handle: updates.handle,
                bio: updates.bio,
                readReceiptsEnabled: updates.readReceiptsEnabled,
              }),
              updateUserPrivatePrefs(profile.uid, {
                soundEnabled: updates.soundEnabled,
                theme: updates.theme,
              }),
            ]);
            setTheme(updates.theme);
            setSoundEnabled(updates.soundEnabled);
            showToast('设置已保存');
          }}
          onSignOut={async () => {
            await handleSignOut();
            setSettingsOpen(false);
            showToast('已退出登录');
          }}
          onNotify={showToast}
        />
      )}

      {forwardMsg && authUser && (
        <ForwardModal
          conversations={conversations}
          currentUid={authUser.uid}
          usersById={usersById}
          onClose={() => setForwardMsg(null)}
          onPick={async (targetConv) => {
            const origSender = usersById[forwardMsg.senderId]?.displayName || '成员';
            await forwardMessageToConv(
              targetConv,
              authUser.uid,
              myConvStates[targetConv.id],
              origSender,
              forwardMsg
            );
            showToast('已转发消息');
          }}
        />
      )}

      {cmdSearchOpen && authUser && (
        <CommandSearchModal
          currentUid={authUser.uid}
          conversations={conversations}
          usersById={usersById}
          activeMessages={visibleMessages}
          onClose={() => setCmdSearchOpen(false)}
          onSelectConv={(id) => setActiveConvId(id)}
          onStartDirect={async (peerUid) => {
            const convId = await startDirectChat(authUser.uid, peerUid);
            setActiveConvId(convId);
          }}
          onJumpMessage={jumpToMessage}
          onJumpRemoteMessage={(conversationId, messageId) => {
            setActiveConvId(conversationId);
            window.setTimeout(() => jumpToMessage(messageId), 250);
          }}
        />
      )}

      {lightbox && (
        <ImageLightbox
          url={lightbox.url}
          fileName={lightbox.fileName}
          onClose={() => setLightbox(null)}
        />
      )}

      {callOpen && (
        <CallOverlay
          currentUid={authUser.uid}
          peerName={
            incomingCall
              ? usersById[incomingCall.fromUid]?.displayName || '来电'
              : activeTitle
          }
          incoming={incomingCall}
          onClose={() => {
            setCallOpen(false);
            setIncomingCall(null);
          }}
        />
      )}

      {toast && (
        <div className="nc-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
