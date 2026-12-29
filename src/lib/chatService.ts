import type { User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { fetchMediaDataUrl, uploadMediaBlob, type PreparedMedia } from './media';
import type {
  ChatMessage,
  Conversation,
  DisappearingTtl,
  MediaMeta,
  ReplyPreview,
  UserConvState,
  UserPrivatePrefs,
  UserProfile,
} from '../types/chat';

export function buildSavedConvId(uid: string): string {
  return `saved_${uid}`;
}

export function buildDirectConvId(uidA: string, uidB: string): string {
  return `dm_${[uidA, uidB].sort().join('_')}`;
}

function sanitizeHandleBase(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleaned.length >= 3) return cleaned.slice(0, 18);
  return `user_${cleaned || 'chat'}`.slice(0, 18);
}

const VALID_USER_KEYS = new Set([
  'uid',
  'handle',
  'displayName',
  'photoURL',
  'bio',
  'readReceiptsEnabled',
  'lastSeenAt',
  'createdAt',
]);

function isCleanUserDoc(data: Record<string, unknown>): boolean {
  const keys = Object.keys(data);
  if (keys.length !== VALID_USER_KEYS.size) return false;
  for (const k of keys) {
    if (!VALID_USER_KEYS.has(k)) return false;
  }
  return (
    typeof data.uid === 'string' &&
    typeof data.handle === 'string' &&
    /^[a-z0-9_]{3,24}$/.test(data.handle) &&
    typeof data.displayName === 'string' &&
    typeof data.photoURL === 'string' &&
    typeof data.bio === 'string' &&
    typeof data.readReceiptsEnabled === 'boolean'
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout after ${ms}ms: ${label}`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function ensureUserAndSavedChat(
  user: User
): Promise<{ profile: UserProfile; prefs: UserPrivatePrefs }> {
  const userRef = doc(db, 'users', user.uid);
  const prefsRef = doc(db, 'users_private', user.uid);
  const savedId = buildSavedConvId(user.uid);
  const savedRef = doc(db, 'conversations', savedId);
  let profile: UserProfile | null = null;
  let prefs: UserPrivatePrefs = {
    uid: user.uid,
    soundEnabled: true,
    theme: 'light',
    updatedAt: null,
  };
  let savedSnapExists = false;
  let savedSnapValid = false;

  try {
    const [snap, prefsSnap, savedSnap] = await withTimeout(
      Promise.all([getDoc(userRef), getDoc(prefsRef), getDoc(savedRef)]),
      10000,
      'initial-docs'
    );

    if (savedSnap.exists()) {
      savedSnapExists = true;
      const sd = savedSnap.data() as Record<string, unknown>;
      savedSnapValid =
        sd.type === 'saved' &&
        Array.isArray(sd.memberIds) &&
        sd.memberIds.length === 1 &&
        sd.memberIds[0] === user.uid &&
        typeof sd.messageSeq === 'number' &&
        typeof sd.lastMessageId === 'string';
    }

    if (prefsSnap.exists()) {
      prefs = prefsSnap.data() as UserPrivatePrefs;
    } else {
      setDoc(prefsRef, {
        uid: user.uid,
        soundEnabled: true,
        theme: 'light',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    if (snap.exists()) {
      const raw = snap.data() as Record<string, unknown>;
      const existingHandle =
        typeof raw.handle === 'string' && /^[a-z0-9_]{3,24}$/.test(raw.handle)
          ? raw.handle
          : sanitizeHandleBase(user.email ? user.email.split('@')[0] : user.displayName || 'user');
      const normalized: UserProfile = {
        uid: user.uid,
        handle: existingHandle,
        displayName: (typeof raw.displayName === 'string' && raw.displayName.trim()
          ? raw.displayName
          : user.displayName || existingHandle
        ).slice(0, 60),
        photoURL: (user.photoURL || (typeof raw.photoURL === 'string' ? raw.photoURL : '')).slice(
          0,
          500
        ),
        bio: (typeof raw.bio === 'string' ? raw.bio : '随时在线').slice(0, 160),
        readReceiptsEnabled:
          typeof raw.readReceiptsEnabled === 'boolean' ? raw.readReceiptsEnabled : true,
        lastSeenAt: null,
        createdAt: (raw.createdAt as Timestamp) || null,
      };

      const handleRef = doc(db, 'handles', existingHandle);
      const hSnap = await withTimeout(getDoc(handleRef), 8000, 'handle-check');

      if (hSnap.exists() && hSnap.data()?.uid === user.uid && isCleanUserDoc(raw)) {
        // Fast path: skip runTransaction completely on returning logins to avoid contention/stalls
        updateDoc(userRef, {
          lastSeenAt: serverTimestamp(),
          photoURL: normalized.photoURL,
        }).catch(() => {});
      } else {
        await withTimeout(
          runTransaction(db, async (tx) => {
            const txHandle = await tx.get(handleRef);
            if (!txHandle.exists()) {
              tx.set(handleRef, { uid: user.uid, createdAt: serverTimestamp() });
            } else if (txHandle.data()?.uid !== user.uid) {
              throw new Error('Existing handle conflict');
            }
            if (isCleanUserDoc(raw)) {
              tx.update(userRef, {
                lastSeenAt: serverTimestamp(),
                photoURL: normalized.photoURL,
              });
            } else {
              tx.set(userRef, {
                uid: user.uid,
                handle: normalized.handle,
                displayName: normalized.displayName,
                photoURL: normalized.photoURL,
                bio: normalized.bio,
                readReceiptsEnabled: normalized.readReceiptsEnabled,
                lastSeenAt: serverTimestamp(),
                createdAt: raw.createdAt || serverTimestamp(),
              });
            }
          }),
          10000,
          'user-sync-tx'
        );
      }
      profile = normalized;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
  }

  if (!profile) {
    const emailPrefix = user.email ? user.email.split('@')[0] : user.displayName || 'user';
    const base = sanitizeHandleBase(emailPrefix);
    let chosenHandle = base;

    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate =
        attempt === 0 ? base : `${base.slice(0, 14)}_${Math.floor(1000 + Math.random() * 9000)}`;
      const handleRef = doc(db, 'handles', candidate);
      try {
        const claimed = await withTimeout(
          runTransaction(db, async (tx) => {
            const existing = await tx.get(handleRef);
            if (existing.exists() && existing.data()?.uid !== user.uid) {
              return false;
            }
            if (!existing.exists()) {
              tx.set(handleRef, { uid: user.uid, createdAt: serverTimestamp() });
            }
            tx.set(userRef, {
              uid: user.uid,
              handle: candidate,
              displayName: (user.displayName || candidate).slice(0, 60),
              photoURL: (user.photoURL || '').slice(0, 500),
              bio: '',
              readReceiptsEnabled: true,
              lastSeenAt: serverTimestamp(),
              createdAt: serverTimestamp(),
            });
            return true;
          }),
          10000,
          'claim-handle-tx'
        );
        if (claimed) {
          chosenHandle = candidate;
          break;
        }
      } catch (err) {
        if (attempt === 5) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
        }
      }
    }

    profile = {
      uid: user.uid,
      handle: chosenHandle,
      displayName: (user.displayName || chosenHandle).slice(0, 60),
      photoURL: (user.photoURL || '').slice(0, 500),
      bio: '',
      readReceiptsEnabled: true,
      lastSeenAt: null,
      createdAt: null,
    };
  }

  // Ensure pinned Saved Messages personal space exists (and clean legacy saved doc if needed)
  try {
    let needsCreate = !savedSnapExists;
    if (savedSnapExists && !savedSnapValid) {
      await deleteDoc(doc(db, 'conversations', savedId, 'members', user.uid)).catch(() => {});
      await deleteDoc(savedRef);
      needsCreate = true;
    }

    if (needsCreate) {
      const batch = writeBatch(db);
      const welcomeMsgRef = doc(collection(db, 'conversations', savedId, 'messages'));
      const welcomeText = '可在此发送图片、文件和备忘。';
      batch.set(savedRef, {
        id: savedId,
        type: 'saved',
        memberIds: [user.uid],
        createdBy: user.uid,
        title: '文件助手',
        disappearingTtlSeconds: 0,
        messageSeq: 1,
        pinnedMessageId: null,
        pinnedMessagePreview: null,
        lastMessageId: welcomeMsgRef.id,
        lastMessageText: '文件与备忘',
        lastMessageSenderId: user.uid,
        lastMessageType: 'text',
        lastMessageSilent: true,
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'conversations', savedId, 'members', user.uid), {
        uid: user.uid,
        role: 'owner',
        lastDeliveredSeq: 1,
        lastReadSeq: 1,
        typingAt: null,
        joinedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users_private', user.uid, 'conv_state', savedId), {
        convId: savedId,
        isPinned: true,
        isMuted: false,
        draftText: '',
        privateReadSeq: 1,
        updatedAt: serverTimestamp(),
      });
      batch.set(welcomeMsgRef, {
        id: welcomeMsgRef.id,
        conversationId: savedId,
        senderId: user.uid,
        seq: 1,
        type: 'text',
        content: welcomeText,
        mediaId: null,
        mediaMeta: null,
        replyTo: null,
        forwardedFrom: null,
        reactions: {},
        isSilent: true,
        editedAt: null,
        deletedAt: null,
        expiresAt: null,
        createdAt: serverTimestamp(),
      });
      await withTimeout(batch.commit(), 10000, 'saved-chat-init');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${savedId}`);
  }

  return { profile, prefs };
}

export async function updateUserProfile(
  uid: string,
  currentHandle: string,
  updates: {
    displayName?: string;
    bio?: string;
    handle?: string;
    readReceiptsEnabled?: boolean;
  }
): Promise<void> {
  const userRef = doc(db, 'users', uid);

  if (updates.handle && updates.handle !== currentHandle) {
    const nextHandle = updates.handle.toLowerCase().trim();
    if (!/^[a-z0-9_]{3,24}$/.test(nextHandle)) {
      throw new Error('用户名须为 3–24 位小写字母、数字或下划线');
    }
    const newHandleRef = doc(db, 'handles', nextHandle);
    const oldHandleRef = doc(db, 'handles', currentHandle);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(newHandleRef);
        if (snap.exists() && snap.data()?.uid !== uid) {
          throw new Error('该用户名已被占用');
        }
        if (!snap.exists()) {
          tx.set(newHandleRef, { uid, createdAt: serverTimestamp() });
        }
        if (currentHandle && currentHandle !== nextHandle) {
          tx.delete(oldHandleRef);
        }
        tx.update(userRef, {
          ...updates,
          handle: nextHandle,
          lastSeenAt: serverTimestamp(),
        });
      });
      return;
    } catch (err) {
      if (err instanceof Error && err.message === '该用户名已被占用') {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `handles/${nextHandle}`);
    }
  }

  try {
    await updateDoc(userRef, {
      ...updates,
      lastSeenAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserPrivatePrefs(
  uid: string,
  updates: {
    soundEnabled?: boolean;
    theme?: 'light' | 'dark';
  }
): Promise<void> {
  const path = `users_private/${uid}`;
  try {
    await updateDoc(doc(db, 'users_private', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveUserConvState(
  uid: string,
  convId: string,
  existing: UserConvState | undefined,
  partial: {
    isPinned?: boolean;
    isMuted?: boolean;
    draftText?: string;
    privateReadSeq?: number;
  }
): Promise<void> {
  const path = `users_private/${uid}/conv_state/${convId}`;
  const full = {
    convId,
    isPinned: partial.isPinned ?? existing?.isPinned ?? false,
    isMuted: partial.isMuted ?? existing?.isMuted ?? false,
    draftText: (partial.draftText ?? existing?.draftText ?? '').slice(0, 4000),
    privateReadSeq: Math.max(
      existing?.privateReadSeq ?? 0,
      partial.privateReadSeq ?? existing?.privateReadSeq ?? 0
    ),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users_private', uid, 'conv_state', convId), full);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function touchUserPresence(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), { lastSeenAt: serverTimestamp() });
  } catch {
    // Non-critical presence heartbeat
  }
}

export async function findUserByHandle(rawHandle: string): Promise<UserProfile | null> {
  const handle = rawHandle.replace(/^@/, '').toLowerCase().trim();
  if (!handle) return null;
  try {
    const hSnap = await getDoc(doc(db, 'handles', handle));
    if (!hSnap.exists()) return null;
    const uid = hSnap.data()?.uid as string | undefined;
    if (!uid) return null;
    const uSnap = await getDoc(doc(db, 'users', uid));
    return uSnap.exists() ? (uSnap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `handles/${handle}`);
  }
}

export async function listDirectoryUsers(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(collection(db, 'users'));
    const list: UserProfile[] = [];
    snap.forEach((d) => list.push(d.data() as UserProfile));
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function startDirectChat(currentUid: string, peerUid: string): Promise<string> {
  if (currentUid === peerUid) {
    return buildSavedConvId(currentUid);
  }
  const convId = buildDirectConvId(currentUid, peerUid);
  const convRef = doc(db, 'conversations', convId);
  const sortedMembers = [currentUid, peerUid].sort();

  try {
    const existing = await getDoc(convRef);
    if (existing.exists()) {
      const data = existing.data() as Conversation;
      if (
        data.type === 'direct' &&
        Array.isArray(data.memberIds) &&
        data.memberIds.length === 2 &&
        data.memberIds[0] === sortedMembers[0] &&
        data.memberIds[1] === sortedMembers[1]
      ) {
        return convId;
      }
      throw new Error('会话校验失败，无法打开该私聊');
    }
    const batch = writeBatch(db);
    batch.set(convRef, {
      id: convId,
      type: 'direct',
      memberIds: sortedMembers,
      createdBy: currentUid,
      title: '',
      disappearingTtlSeconds: 0,
      messageSeq: 0,
      pinnedMessageId: null,
      pinnedMessagePreview: null,
      lastMessageId: '',
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageType: '',
      lastMessageSilent: false,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    for (const uid of sortedMembers) {
      batch.set(doc(db, 'conversations', convId, 'members', uid), {
        uid,
        role: uid === currentUid ? 'owner' : 'member',
        lastDeliveredSeq: 0,
        lastReadSeq: 0,
        typingAt: null,
        joinedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return convId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}`);
  }
}

export async function createGroupChat(
  currentUid: string,
  creatorName: string,
  title: string,
  otherUids: string[]
): Promise<string> {
  const cleanTitle = title.trim().slice(0, 80);
  if (!cleanTitle) throw new Error('请输入群聊名称');
  const uniqueMembers = Array.from(new Set([currentUid, ...otherUids])).slice(0, 50);
  const convRef = doc(collection(db, 'conversations'));
  const convId = convRef.id;
  const sysMsgRef = doc(collection(db, 'conversations', convId, 'messages'));
  const introText = `${creatorName} 创建了群聊「${cleanTitle}」`;

  try {
    const batch = writeBatch(db);
    batch.set(convRef, {
      id: convId,
      type: 'group',
      memberIds: uniqueMembers,
      createdBy: currentUid,
      title: cleanTitle,
      disappearingTtlSeconds: 0,
      messageSeq: 1,
      pinnedMessageId: null,
      pinnedMessagePreview: null,
      lastMessageId: sysMsgRef.id,
      lastMessageText: introText.slice(0, 140),
      lastMessageSenderId: currentUid,
      lastMessageType: 'system',
      lastMessageSilent: true,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    for (const uid of uniqueMembers) {
      batch.set(doc(db, 'conversations', convId, 'members', uid), {
        uid,
        role: uid === currentUid ? 'owner' : 'member',
        lastDeliveredSeq: uid === currentUid ? 1 : 0,
        lastReadSeq: uid === currentUid ? 1 : 0,
        typingAt: null,
        joinedAt: serverTimestamp(),
      });
    }
    batch.set(sysMsgRef, {
      id: sysMsgRef.id,
      conversationId: convId,
      senderId: currentUid,
      seq: 1,
      type: 'system',
      content: introText,
      mediaId: null,
      mediaMeta: null,
      replyTo: null,
      forwardedFrom: null,
      reactions: {},
      isSilent: true,
      editedAt: null,
      deletedAt: null,
      expiresAt: null,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return convId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}`);
  }
}

export async function addGroupMembers(
  conv: Conversation,
  actorUid: string,
  actorName: string,
  newMembers: UserProfile[]
): Promise<void> {
  if (conv.type !== 'group' || newMembers.length === 0) return;
  const existingSet = new Set(conv.memberIds);
  const toAdd = newMembers.filter((u) => !existingSet.has(u.uid));
  if (toAdd.length === 0) return;

  const nextSeq = (conv.messageSeq || 0) + 1;
  const names = toAdd.map((u) => u.displayName).join('、');
  const sysText = `${actorName} 邀请了 ${names} 加入群聊`;
  const convRef = doc(db, 'conversations', conv.id);
  const sysMsgRef = doc(collection(db, 'conversations', conv.id, 'messages'));

  try {
    const batch = writeBatch(db);
    batch.update(convRef, {
      memberIds: arrayUnion(...toAdd.map((u) => u.uid)),
      messageSeq: increment(1),
      lastMessageId: sysMsgRef.id,
      lastMessageText: sysText.slice(0, 140),
      lastMessageSenderId: actorUid,
      lastMessageType: 'system',
      lastMessageSilent: true,
      updatedAt: serverTimestamp(),
    });
    for (const u of toAdd) {
      batch.set(doc(db, 'conversations', conv.id, 'members', u.uid), {
        uid: u.uid,
        role: 'member',
        lastDeliveredSeq: nextSeq,
        lastReadSeq: nextSeq,
        typingAt: null,
        joinedAt: serverTimestamp(),
      });
    }
    batch.set(sysMsgRef, {
      id: sysMsgRef.id,
      conversationId: conv.id,
      senderId: actorUid,
      seq: nextSeq,
      type: 'system',
      content: sysText,
      mediaId: null,
      mediaMeta: null,
      replyTo: null,
      forwardedFrom: null,
      reactions: {},
      isSilent: true,
      editedAt: null,
      deletedAt: null,
      expiresAt: null,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conv.id}`);
  }
}

export interface SendMessageParams {
  conv: Conversation;
  senderUid: string;
  senderConvState?: UserConvState;
  type: 'text' | 'image' | 'voice' | 'file';
  content: string;
  preparedMedia?: PreparedMedia;
  replyTo?: ReplyPreview | null;
  isSilent?: boolean;
  forwardedFrom?: string | null;
}

export async function sendMessage(params: SendMessageParams): Promise<string> {
  const {
    conv,
    senderUid,
    senderConvState,
    type,
    preparedMedia,
    replyTo = null,
    isSilent = false,
    forwardedFrom = null,
  } = params;
  const content = params.content.trim().slice(0, 4000);
  if (type === 'text' && !content) return '';

  const msgRef = doc(collection(db, 'conversations', conv.id, 'messages'));
  let mediaId: string | null = null;
  let mediaMeta: MediaMeta | null = null;

  if (preparedMedia) {
    mediaId = msgRef.id;
    mediaMeta = preparedMedia.meta;
    await uploadMediaBlob(conv.id, mediaId, senderUid, preparedMedia);
  }

  const nextSeq = (conv.messageSeq || 0) + 1;
  const expiresAt =
    conv.disappearingTtlSeconds > 0
      ? Timestamp.fromMillis(Date.now() + conv.disappearingTtlSeconds * 1000)
      : null;

  const previewText =
    type === 'image'
      ? content
        ? `[图片] ${content}`
        : '[图片]'
      : type === 'voice'
        ? `[语音 ${Math.max(1, Math.round(mediaMeta?.durationSec || 1))}"]`
        : type === 'file'
          ? `[文件] ${mediaMeta?.fileName || '附件'}`
          : content;

  try {
    const batch = writeBatch(db);
    batch.set(msgRef, {
      id: msgRef.id,
      conversationId: conv.id,
      senderId: senderUid,
      seq: nextSeq,
      type,
      content,
      mediaId,
      mediaMeta,
      replyTo,
      forwardedFrom,
      reactions: {},
      isSilent,
      editedAt: null,
      deletedAt: null,
      expiresAt,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversations', conv.id), {
      messageSeq: increment(1),
      lastMessageId: msgRef.id,
      lastMessageText: previewText.slice(0, 140),
      lastMessageSenderId: senderUid,
      lastMessageType: type,
      lastMessageSilent: isSilent,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversations', conv.id, 'members', senderUid), {
      lastDeliveredSeq: nextSeq,
      lastReadSeq: nextSeq,
      typingAt: null,
    });
    batch.set(doc(db, 'users_private', senderUid, 'conv_state', conv.id), {
      convId: conv.id,
      isPinned: senderConvState?.isPinned ?? false,
      isMuted: senderConvState?.isMuted ?? false,
      draftText: '',
      privateReadSeq: nextSeq,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return msgRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${conv.id}/messages/${msgRef.id}`);
  }
}

export async function forwardMessageToConv(
  targetConv: Conversation,
  senderUid: string,
  senderConvState: UserConvState | undefined,
  originalSenderName: string,
  sourceMsg: ChatMessage
): Promise<void> {
  let preparedMedia: PreparedMedia | undefined;
  if (sourceMsg.mediaId && sourceMsg.mediaMeta) {
    const dataUrl = await fetchMediaDataUrl(sourceMsg.conversationId, sourceMsg.mediaId);
    if (dataUrl) {
      preparedMedia = {
        dataUrl,
        meta: sourceMsg.mediaMeta,
      };
    }
  }
  const type = sourceMsg.type === 'system' ? 'text' : sourceMsg.type;
  await sendMessage({
    conv: targetConv,
    senderUid,
    senderConvState,
    type,
    content: sourceMsg.content,
    preparedMedia,
    forwardedFrom: sourceMsg.forwardedFrom || originalSenderName,
    isSilent: false,
  });
}

export async function editTextMessage(
  conv: Conversation,
  msgId: string,
  newContent: string,
  isLatest: boolean
): Promise<void> {
  const clean = newContent.trim().slice(0, 4000);
  if (!clean) return;
  const path = `conversations/${conv.id}/messages/${msgId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', conv.id, 'messages', msgId), {
      content: clean,
      editedAt: serverTimestamp(),
    });
    if (isLatest && conv.lastMessageId === msgId) {
      batch.update(doc(db, 'conversations', conv.id), {
        lastMessageText: clean.slice(0, 140),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMessageForEveryone(
  conv: Conversation,
  msg: ChatMessage,
  isLatest: boolean
): Promise<void> {
  const path = `conversations/${conv.id}/messages/${msg.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', conv.id, 'messages', msg.id), {
      content: '',
      mediaId: null,
      mediaMeta: null,
      deletedAt: serverTimestamp(),
    });
    if (msg.mediaId) {
      batch.delete(doc(db, 'conversations', conv.id, 'media', msg.mediaId));
    }
    const convUpdates: Record<string, unknown> = {};
    if (isLatest && conv.lastMessageId === msg.id) {
      convUpdates.lastMessageText = '此消息已撤回';
    }
    if (conv.pinnedMessageId === msg.id) {
      convUpdates.pinnedMessageId = null;
      convUpdates.pinnedMessagePreview = null;
    }
    if (Object.keys(convUpdates).length > 0) {
      batch.update(doc(db, 'conversations', conv.id), convUpdates);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleMessageReaction(
  convId: string,
  msgId: string,
  emoji: string,
  uid: string,
  currentReactions: Record<string, string[]>
): Promise<void> {
  const next: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(currentReactions || {})) {
    if (Array.isArray(v) && v.length > 0) {
      next[k] = [...v];
    }
  }
  const existing = next[emoji] || [];
  if (existing.includes(uid)) {
    const filtered = existing.filter((id) => id !== uid);
    if (filtered.length === 0) {
      delete next[emoji];
    } else {
      next[emoji] = filtered;
    }
  } else {
    if (!next[emoji] && Object.keys(next).length >= 6) {
      return;
    }
    next[emoji] = [...existing, uid];
  }

  const path = `conversations/${convId}/messages/${msgId}`;
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      reactions: next,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function togglePinMessage(
  convId: string,
  msg: ChatMessage | null
): Promise<void> {
  const path = `conversations/${convId}`;
  try {
    const preview = msg
      ? msg.type === 'image'
        ? msg.content
          ? `[图片] ${msg.content}`
          : '[图片]'
        : msg.type === 'voice'
          ? '[语音消息]'
          : msg.type === 'file'
            ? `[文件] ${msg.mediaMeta?.fileName || '附件'}`
            : msg.content
      : null;

    await updateDoc(doc(db, 'conversations', convId), {
      pinnedMessageId: msg ? msg.id : null,
      pinnedMessagePreview: preview ? preview.slice(0, 140) : null,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setDisappearingTimer(
  conv: Conversation,
  actorUid: string,
  actorName: string,
  ttl: DisappearingTtl
): Promise<void> {
  if (conv.disappearingTtlSeconds === ttl) return;
  const label =
    ttl === 0 ? '关闭' : ttl === 60 ? '1 分钟' : ttl === 86400 ? '24 小时' : '7 天';
  const sysText =
    ttl === 0
      ? `${actorName} 关闭了阅后即焚`
      : `${actorName} 开启了阅后即焚（新消息 ${label} 后自动销毁）`;
  const nextSeq = (conv.messageSeq || 0) + 1;
  const sysMsgRef = doc(collection(db, 'conversations', conv.id, 'messages'));

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', conv.id), {
      disappearingTtlSeconds: ttl,
      messageSeq: increment(1),
      lastMessageId: sysMsgRef.id,
      lastMessageText: sysText.slice(0, 140),
      lastMessageSenderId: actorUid,
      lastMessageType: 'system',
      lastMessageSilent: true,
      updatedAt: serverTimestamp(),
    });
    batch.set(sysMsgRef, {
      id: sysMsgRef.id,
      conversationId: conv.id,
      senderId: actorUid,
      seq: nextSeq,
      type: 'system',
      content: sysText,
      mediaId: null,
      mediaMeta: null,
      replyTo: null,
      forwardedFrom: null,
      reactions: {},
      isSilent: true,
      editedAt: null,
      deletedAt: null,
      expiresAt: null,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conv.id}`);
  }
}

export async function updateMyMemberState(
  convId: string,
  uid: string,
  partial: {
    lastDeliveredSeq?: number;
    lastReadSeq?: number;
    typingAt?: ReturnType<typeof serverTimestamp> | null;
  }
): Promise<void> {
  const path = `conversations/${convId}/members/${uid}`;
  try {
    await updateDoc(doc(db, 'conversations', convId, 'members', uid), partial);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
