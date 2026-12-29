import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  ArrowDown,
  ArrowLeft,
  ExternalLink,
  Info,
  Moon,
  Pin,
  Search,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  ensureLocalhostOrigin,
  getStandaloneUrl,
  handleFirestoreError,
  isEmbeddedFrame,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  addGroupMembers,
  buildSavedConvId,
  createGroupChat,
  deleteMessageForEveryone,
  editTextMessage,
  ensureUserAndSavedChat,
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
} from './lib/chatService';
import type { PreparedMedia } from './lib/media';
import { formatDateDivider, formatLastSeen, playMessageChime, tsToDate } from './lib/utils';
import { Avatar } from './components/Avatar';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { Sidebar, type NavTab } from './components/Sidebar';
import { MessageBubble } from './components/MessageBubble';
import { MessageContextMenu } from './components/MessageContextMenu';
import { Composer } from './components/Composer';
import { InfoDrawer } from './components/InfoDrawer';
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
  UserPrivatePrefs,
  UserProfile,
} from './types/chat';

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authNotice, setAuthNotice] = useState<{
    message: string;
    needsExternalBrowser?: boolean;
  } | null>(null);
  const [embedded] = useState(() => isEmbeddedFrame());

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

  // Normalize 127.0.0.1 -> localhost on load
  useEffect(() => {
    ensureLocalhostOrigin();
  }, []);

  // Theme application (syncs Tailwind .dark variant + iOS status bar color)
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', isDark);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#000000' : '#ffffff');
    }
    const statusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (statusMeta) {
      statusMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
    }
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

  // Auth listener + profile/Saved Messages provisioning + ?chat=@handle invite deep link
  useEffect(() => {
    let active = true;
    const safetyTimer = window.setTimeout(() => {
      if (!active) return;
      setAuthLoading((loading) => {
        if (loading) {
          setInitError('网络响应较慢，请检查网络或点击下方按钮重试。');
        }
        return false;
      });
    }, 14_000);

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setAuthUser(user);
      if (!user) {
        window.clearTimeout(safetyTimer);
        setInitError(null);
        setProfile(null);
        setConversations([]);
        setMyMembers({});
        setMyConvStates({});
        setActiveMembers({});
        setMessages([]);
        setUsersById({});
        setActiveConvId(null);
        setAuthLoading(false);
        return;
      }
      setInitError(null);
      try {
        const ensured = await ensureUserAndSavedChat(user);
        if (!active) return;
        setProfile(ensured.profile);
        setTheme(ensured.prefs.theme || 'light');
        setSoundEnabled(ensured.prefs.soundEnabled ?? true);
        setInitError(null);

        const params = new URLSearchParams(window.location.search);
        const inviteHandle = params.get('chat');
        if (inviteHandle && !handledInviteRef.current) {
          handledInviteRef.current = true;
          const cleanHandle = inviteHandle.replace(/^@/, '').trim().toLowerCase();
          if (cleanHandle && cleanHandle !== ensured.profile.handle) {
            const peer = await findUserByHandle(cleanHandle);
            if (!active) return;
            if (peer) {
              const convId = await startDirectChat(user.uid, peer.uid);
              setNavTab('chats');
              setActiveConvId(convId);
              showToast(`已打开与 ${peer.displayName} 的对话`);
              window.history.replaceState({}, '', window.location.pathname);
              return;
            }
            showToast(`未找到用户 @${cleanHandle}`);
          }
          window.history.replaceState({}, '', window.location.pathname);
        }

        if (window.innerWidth > 820) {
          setActiveConvId((prev) => prev || buildSavedConvId(user.uid));
        }
      } catch (err) {
        if (!active) return;
        console.error(err);
        setInitError('账号连接失败，请点击下方按钮重试。');
        showToast('账号初始化失败，请点击重试');
      } finally {
        if (active) {
          window.clearTimeout(safetyTimer);
          setAuthLoading(false);
        }
      }
    });
    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, [showToast, initRetryKey]);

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

  // Authenticated listeners: self profile, private prefs & conv_state, directory users, conversations
  useEffect(() => {
    if (!authUser) return;

    const unsubSelf = onSnapshot(
      doc(db, 'users', authUser.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
          setInitError(null);
          setAuthLoading(false);
          if (window.innerWidth > 820) {
            setActiveConvId((prev) => prev || buildSavedConvId(authUser.uid));
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${authUser.uid}`)
    );

    const unsubPrefs = onSnapshot(
      doc(db, 'users_private', authUser.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPrivatePrefs;
          setTheme(data.theme || 'light');
          setSoundEnabled(data.soundEnabled ?? true);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users_private/${authUser.uid}`)
    );

    const unsubConvStates = onSnapshot(
      collection(db, 'users_private', authUser.uid, 'conv_state'),
      (snap) => {
        const map: Record<string, UserConvState> = {};
        snap.forEach((d) => {
          map[d.id] = d.data() as UserConvState;
        });
        setMyConvStates(map);
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `users_private/${authUser.uid}/conv_state`)
    );

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(100)),
      (snap) => {
        const map: Record<string, UserProfile> = {};
        snap.forEach((d) => {
          map[d.id] = d.data() as UserProfile;
        });
        setUsersById(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubConvs = onSnapshot(
      query(collection(db, 'conversations'), where('memberIds', 'array-contains', authUser.uid)),
      (snap) => {
        const list: Conversation[] = [];
        snap.forEach((d) => {
          list.push(d.data() as Conversation);
        });
        setConversations(list);

        // Chime & Desktop Notification for incoming non-silent, non-muted messages
        for (const c of list) {
          const prev = prevSeqRef.current[c.id];
          if (
            prev !== undefined &&
            c.messageSeq > prev &&
            c.lastMessageSenderId !== authUser.uid &&
            !c.lastMessageSilent
          ) {
            const st = myConvStatesRef.current[c.id];
            if (!st?.isMuted) {
              if (soundEnabledRef.current) {
                playMessageChime();
              }
              if (
                desktopNotifyRef.current &&
                typeof document !== 'undefined' &&
                document.visibilityState === 'hidden' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                const title = c.type === 'group' ? c.title || '新群聊消息' : '收到新消息';
                const n = new Notification(title, {
                  body: c.lastMessageText || '收到一条新消息',
                  icon: '/icon.svg',
                });
                n.onclick = () => {
                  window.focus();
                  setNavTab('chats');
                  setActiveConvId(c.id);
                  n.close();
                };
              }
            }
          }
          prevSeqRef.current[c.id] = c.messageSeq || 0;
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );

    return () => {
      unsubSelf();
      unsubPrefs();
      unsubConvStates();
      unsubUsers();
      unsubConvs();
    };
  }, [authUser]);

  // Subscribe to my member state doc for every joined conversation
  const convIdsKey = useMemo(
    () =>
      conversations
        .map((c) => c.id)
        .sort()
        .join('|'),
    [conversations]
  );

  useEffect(() => {
    if (!authUser || !convIdsKey) return;
    const ids = convIdsKey.split('|').filter(Boolean);
    const unsubs: Unsubscribe[] = ids.map((convId) =>
      onSnapshot(
        doc(db, 'conversations', convId, 'members', authUser.uid),
        (snap) => {
          if (snap.exists()) {
            setMyMembers((prev) => ({
              ...prev,
              [convId]: snap.data() as ConversationMember,
            }));
          }
        },
        (err) =>
          handleFirestoreError(err, OperationType.GET, `conversations/${convId}/members/${authUser.uid}`)
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authUser, convIdsKey]);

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

  // Active conversation: subscribe to all members & message stream
  useEffect(() => {
    if (!authUser || !activeConvId) {
      setActiveMembers({});
      setMessages([]);
      return;
    }

    const unsubMembers = onSnapshot(
      collection(db, 'conversations', activeConvId, 'members'),
      (snap) => {
        const map: Record<string, ConversationMember> = {};
        snap.forEach((d) => {
          map[d.id] = d.data() as ConversationMember;
        });
        setActiveMembers(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${activeConvId}/members`)
    );

    const unsubMsgs = onSnapshot(
      query(
        collection(db, 'conversations', activeConvId, 'messages'),
        orderBy('createdAt', 'asc'),
        limitToLast(200)
      ),
      { includeMetadataChanges: true },
      (snap) => {
        const list: ChatMessage[] = [];
        snap.forEach((d) => {
          list.push({
            ...(d.data() as ChatMessage),
            hasPendingWrites: d.metadata.hasPendingWrites,
          });
        });
        setMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${activeConvId}/messages`)
    );

    return () => {
      unsubMembers();
      unsubMsgs();
    };
  }, [authUser, activeConvId]);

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
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [visibleMessages.length, activeConvId]);

  // Trigger Google Sign-In
  const handleSignIn = async (): Promise<User | null> => {
    setAuthNotice(null);
    const result = await signInWithGoogle();
    if (result.user) {
      setAuthNotice(null);
      return result.user;
    }
    if (result.errorMessage) {
      setAuthNotice({
        message: result.errorMessage,
        needsExternalBrowser: result.needsExternalBrowser,
      });
    }
    return null;
  };

  // Typing heartbeat throttled to 2.5s
  const handleTyping = useCallback(() => {
    if (!authUser || !activeConvId) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    updateMyMemberState(activeConvId, authUser.uid, {
      typingAt: serverTimestamp(),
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
      await handleSignIn();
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
    isSilent: boolean
  ) => {
    if (!authUser || !activeConv) {
      await handleSignIn();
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
    });
    setReplyTo(null);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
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
        : activePeer?.displayName || '联系人';

  const activeSubtitle =
    typingNames.length > 0
      ? activeConv?.type === 'group'
        ? `${typingNames.join('、')} 正在输入`
        : '正在输入'
      : activeConv?.type === 'saved'
        ? '仅自己'
        : activeConv?.type === 'group'
          ? `${activeConv.memberIds.length} 人`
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
      <div className="nc-auth-screen">
        {/* Ambient luminous orbs + whisper-fine optical grid so WebGL2 glass visibly refracts light */}
        <div className="nc-auth-ambient" aria-hidden="true">
          <span className="nc-orb nc-orb-1" />
          <span className="nc-orb nc-orb-2" />
          <span className="nc-orb nc-orb-3" />
          <span className="nc-orb nc-orb-4" />
        </div>
        <div className="nc-auth-grid" aria-hidden="true" />

        <GlassButton
          size="md"
          surface="hybrid"
          onClick={handleToggleTheme}
          title={theme === 'dark' ? '浅色' : '深色'}
          aria-label="切换主题"
          className="!fixed !top-[max(18px,env(safe-area-inset-top))] !right-[max(18px,env(safe-area-inset-right))] z-20 w-10 !px-0"
        >
          {theme === 'dark' ? <Sun /> : <Moon />}
        </GlassButton>

        {authLoading ? (
          <GlassCard
            surface="hybrid"
            className="relative z-10 flex w-full max-w-[300px] flex-col items-center gap-5 rounded-[38px] px-8 py-12"
            role="status"
          >
            <div className="nc-tg-auth-logo-wrap">
              <img src="/icon.svg" alt="" width={76} height={76} className="nc-tg-auth-logo" />
            </div>
            <div className="nc-auth-spinner" />
          </GlassCard>
        ) : (
          <GlassCard
            surface="hybrid"
            className="nc-tg-auth-glass-card relative z-10 flex w-full max-w-[336px] flex-col items-center gap-8 rounded-[38px] px-7 pt-12 pb-9 text-center"
          >
            <div className="nc-tg-auth-logo-wrap">
              <img src="/icon.svg" alt="" width={84} height={84} className="nc-tg-auth-logo" />
            </div>

            <GlassButton
              size="lg"
              material="tinted"
              onClick={handleSignIn}
              iconPosition="start"
              icon={
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
              }
              className="relative z-10 w-full border border-white/70 bg-white/92 text-neutral-900 dark:border-white/25 dark:bg-white/95 dark:text-neutral-900"
            >
              使用 Google 登录
            </GlassButton>

            {(embedded || authNotice?.needsExternalBrowser) && (
              <div className="nc-auth-alert" role="alert">
                <div>
                  {authNotice?.message ||
                    '当前在嵌入式预览窗口中运行，如果弹窗登录受限，请在新标签页打开完整网址完成登录：'}
                </div>
                <a href={getStandaloneUrl()} target="_blank" rel="noopener noreferrer">
                  在新窗口打开以登录{' '}
                  <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
                </a>
              </div>
            )}

            {authNotice && !authNotice.needsExternalBrowser && (
              <div className="nc-auth-alert" role="alert">
                {authNotice.message}
              </div>
            )}
          </GlassCard>
        )}

        {toast && (
          <div className="nc-toast" role="status">
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`nc-shell ${activeConvId && authUser ? 'chat-open' : ''}`}>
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
        onChangeNavTab={setNavTab}
        onSelectConv={openConversation}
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
          saveUserConvState(authUser.uid, convId, myConvStates[convId], { isPinned: pinned });
          showToast(pinned ? '已置顶对话' : '已取消置顶');
        }}
        onToggleMuteConv={(convId, muted) => {
          if (!authUser) return;
          saveUserConvState(authUser.uid, convId, myConvStates[convId], { isMuted: muted });
          showToast(muted ? '已静音该对话' : '已恢复通知');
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
        onSignIn={handleSignIn}
        onSignOut={async () => {
          await signOutUser();
          showToast('已退出登录');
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

          {!activeConv ? (
            <div className="nc-welcome-center">
              <GlassCard
                surface="hybrid"
                className="rounded-full px-6 py-2.5 text-sm font-medium"
              >
                选择对话
              </GlassCard>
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

                  <div className="nc-header-actions">
                    <GlassButtonGroup size="md" aria-label="对话操作">
                      <GlassButtonGroupItem
                        aria-label="搜索"
                        title="搜索"
                        className={`px-0 ${inChatSearchOpen ? 'text-[#007aff] dark:text-[#2f95ff]' : ''}`}
                        onClick={() => {
                          setInChatSearchOpen((o) => !o);
                          setInChatQuery('');
                        }}
                      >
                        <Search />
                      </GlassButtonGroupItem>
                      <GlassButtonGroupItem
                        aria-label="信息"
                        title="信息"
                        className={`px-0 ${infoOpen ? 'text-[#007aff] dark:text-[#2f95ff]' : ''}`}
                        onClick={() => setInfoOpen((o) => !o)}
                      >
                        <Info />
                      </GlassButtonGroupItem>
                    </GlassButtonGroup>
                  </div>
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
                          isGroup={activeConv.type === 'group'}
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
          onClose={() => setContextMenu(null)}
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
            await signOutUser();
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
        />
      )}

      {lightbox && (
        <ImageLightbox
          url={lightbox.url}
          fileName={lightbox.fileName}
          onClose={() => setLightbox(null)}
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
