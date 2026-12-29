import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  canPostInConversation,
  ensurePlusStore,
  handleCreateChannel,
  handleJoinInvite,
  handlePlusApi,
  handlePlusWs,
  plusBootstrap,
} from './server-plus.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const dataDir = process.env.CHAT_DATA_DIR || path.join(__dirname, 'data');
const storePath = path.join(dataDir, 'chat-store.json');
const mediaDir = path.join(dataDir, 'media');
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || (process.env.K_SERVICE || process.env.CHAT_DEV ? '0.0.0.0' : '127.0.0.1');
const isDevApiOnly = process.env.CHAT_DEV === '1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;
const QUICK_REACTIONS = new Set(['👍', '❤️', '😂', '😮', '😢', '🙏']);
const TTL_VALUES = new Set([0, 60, 86400, 604800]);

function now() {
  return Date.now();
}

function uid(prefix = 'u') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function token() {
  return crypto.randomBytes(24).toString('hex');
}

function msgId() {
  return `m_${crypto.randomBytes(8).toString('hex')}`;
}

function ensureDataDirs() {
  fs.mkdirSync(mediaDir, { recursive: true });
}

function emptyStore() {
  return {
    users: {},
    handles: {},
    tokens: {},
    conversations: {},
    members: {},
    messages: {},
    convState: {},
    prefs: {},
    stars: {},
    statuses: {},
    contacts: {},
    invites: {},
    calls: {},
  };
}

function loadStore() {
  try {
    if (!fs.existsSync(storePath)) return emptyStore();
    const raw = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return { ...emptyStore(), ...raw };
  } catch {
    return emptyStore();
  }
}

const store = loadStore();
let persistTimer = null;

function persistSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      ensureDataDirs();
      const tmp = `${storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store));
      fs.renameSync(tmp, storePath);
    } catch (err) {
      console.error('persist failed', err);
    }
  }, 80);
}

function publicUser(user) {
  if (!user) return null;
  return {
    uid: user.uid,
    handle: user.handle,
    displayName: user.displayName,
    photoURL: user.photoURL || '',
    bio: user.bio || '',
    readReceiptsEnabled: user.readReceiptsEnabled !== false,
    lastSeenAt: user.lastSeenAt || null,
    createdAt: user.createdAt || null,
    deleted: !!user.deletedAt,
  };
}

function sanitizeHandleBase(raw) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleaned.length >= 3) return cleaned.slice(0, 18);
  return `user_${cleaned || 'chat'}`.slice(0, 18);
}

function allocateHandle(base, preferred) {
  const start = preferred && HANDLE_RE.test(preferred) ? preferred : sanitizeHandleBase(base);
  if (!store.handles[start]) return start;
  for (let i = 0; i < 40; i++) {
    const candidate = `${start.slice(0, 14)}_${Math.floor(1000 + Math.random() * 9000)}`;
    if (!store.handles[candidate]) return candidate;
  }
  return `user_${crypto.randomBytes(4).toString('hex')}`;
}

function savedConvId(userUid) {
  return `saved_${userUid}`;
}

function directConvId(a, b) {
  return `dm_${[a, b].sort().join('_')}`;
}

function getMembers(convId) {
  if (!store.members[convId]) store.members[convId] = {};
  return store.members[convId];
}

function getMessages(convId) {
  if (!store.messages[convId]) store.messages[convId] = [];
  return store.messages[convId];
}

function getConvStateMap(userUid) {
  if (!store.convState[userUid]) store.convState[userUid] = {};
  return store.convState[userUid];
}

function ensureSavedChat(user) {
  const convId = savedConvId(user.uid);
  if (store.conversations[convId]) return store.conversations[convId];
  const createdAt = now();
  const welcomeId = msgId();
  const conv = {
    id: convId,
    type: 'saved',
    memberIds: [user.uid],
    createdBy: user.uid,
    title: '文件助手',
    disappearingTtlSeconds: 0,
    messageSeq: 1,
    pinnedMessageId: null,
    pinnedMessagePreview: null,
    lastMessageId: welcomeId,
    lastMessageText: '文件与备忘',
    lastMessageSenderId: user.uid,
    lastMessageType: 'text',
    lastMessageSilent: true,
    updatedAt: createdAt,
    createdAt,
  };
  store.conversations[convId] = conv;
  getMembers(convId)[user.uid] = {
    uid: user.uid,
    role: 'owner',
    lastDeliveredSeq: 1,
    lastReadSeq: 1,
    typingAt: null,
    joinedAt: createdAt,
  };
  getConvStateMap(user.uid)[convId] = {
    convId,
    isPinned: true,
    isMuted: false,
    draftText: '',
    privateReadSeq: 1,
    updatedAt: createdAt,
  };
  getMessages(convId).push({
    id: welcomeId,
    conversationId: convId,
    senderId: user.uid,
    seq: 1,
    type: 'text',
    content: '可在此发送图片、文件和备忘。',
    mediaId: null,
    mediaMeta: null,
    replyTo: null,
    forwardedFrom: null,
    reactions: {},
    isSilent: true,
    editedAt: null,
    deletedAt: null,
    expiresAt: null,
    createdAt,
  });
  persistSoon();
  return conv;
}

function userFromToken(rawToken) {
  if (!rawToken) return null;
  const userUid = store.tokens[rawToken];
  const user = userUid ? store.users[userUid] || null : null;
  if (!user || user.deletedAt) return null;
  return user;
}

function authUser(req) {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const url = new URL(req.url || '/', 'http://localhost');
  return userFromToken(bearer || url.searchParams.get('token') || '');
}

function isMember(conv, userUid) {
  return !!conv && Array.isArray(conv.memberIds) && conv.memberIds.includes(userUid);
}

function previewFor(type, content, mediaMeta) {
  if (type === 'image') return content ? `[图片] ${content}` : '[图片]';
  if (type === 'voice') return `[语音 ${Math.max(1, Math.round(mediaMeta?.durationSec || 1))}"]`;
  if (type === 'file') return `[文件] ${mediaMeta?.fileName || '附件'}`;
  return content;
}

function bootstrapFor(user) {
  ensureSavedChat(user);
  const conversations = Object.values(store.conversations).filter((c) => isMember(c, user.uid));
  const members = {};
  const convStates = { ...(store.convState[user.uid] || {}) };
  const messages = {};
  for (const conv of conversations) {
    members[conv.id] = { ...getMembers(conv.id) };
    messages[conv.id] = getMessages(conv.id).slice(-200);
  }
  const users = {};
  for (const u of Object.values(store.users)) {
    users[u.uid] = publicUser(u);
  }
  return {
    profile: publicUser(user),
    prefs: store.prefs[user.uid] || {
      uid: user.uid,
      soundEnabled: true,
      theme: 'light',
      updatedAt: now(),
    },
    users,
    conversations,
    members,
    convStates,
    messages,
    ...plusBootstrap(store, user, now()),
  };
}

const socketsByUid = new Map();

function addSocket(userUid, ws) {
  if (!socketsByUid.has(userUid)) socketsByUid.set(userUid, new Set());
  socketsByUid.get(userUid).add(ws);
}

function removeSocket(userUid, ws) {
  const set = socketsByUid.get(userUid);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) socketsByUid.delete(userUid);
}

function sendJson(ws, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function broadcastToUsers(uids, payload) {
  const seen = new Set();
  for (const userUid of uids) {
    if (seen.has(userUid)) continue;
    seen.add(userUid);
    const set = socketsByUid.get(userUid);
    if (!set) continue;
    for (const ws of set) sendJson(ws, payload);
  }
}

function broadcastConversation(conv, payload) {
  if (!conv) return;
  broadcastToUsers(conv.memberIds, payload);
}

function touchPresence(user) {
  user.lastSeenAt = now();
  persistSoon();
  broadcastToUsers(Object.keys(store.users), { type: 'user', user: publicUser(user) });
}

const DEFAULT_CORS_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
  'http://127.0.0.1',
  'https://127.0.0.1',
]);

function allowedCorsOrigin(origin) {
  if (!origin) return '';
  if (DEFAULT_CORS_ORIGINS.has(origin)) return origin;
  const extra = String(process.env.CHAT_CORS_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (extra.includes(origin) || extra.includes('*')) return origin;
  try {
    const url = new URL(origin);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return origin;
  } catch {
    return '';
  }
  return '';
}

function applyCors(req, res) {
  const origin = allowedCorsOrigin(req.headers.origin);
  if (!origin) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
}

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function readBody(req, limit = 1_400_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('JSON 无效'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function requireUser(req, res) {
  const user = authUser(req);
  if (!user) {
    json(res, 401, { error: '请先进入聊天' });
    return null;
  }
  return user;
}

function createSession(user) {
  const sessionToken = token();
  store.tokens[sessionToken] = user.uid;
  persistSoon();
  return {
    token: sessionToken,
    uid: user.uid,
    handle: user.handle,
    displayName: user.displayName,
    photoURL: user.photoURL || '',
  };
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    json(res, 200, { status: 'ok', service: 'chat', users: Object.keys(store.users).length });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/join') {
    const body = await readBody(req);
    const displayName = String(body.displayName || '').trim().slice(0, 60);
    if (!displayName) {
      json(res, 400, { error: '请输入昵称' });
      return;
    }
    const preferred = String(body.handle || '')
      .trim()
      .replace(/^@/, '')
      .toLowerCase();
    if (preferred && !HANDLE_RE.test(preferred)) {
      json(res, 400, { error: '用户名须为 3–24 位小写字母、数字或下划线' });
      return;
    }
    if (preferred && store.handles[preferred]) {
      json(res, 409, { error: '该用户名已被占用' });
      return;
    }
    const userUid = uid('u');
    const handle = allocateHandle(displayName, preferred);
    const createdAt = now();
    const user = {
      uid: userUid,
      handle,
      displayName,
      photoURL: '',
      bio: '随时在线',
      readReceiptsEnabled: true,
      lastSeenAt: createdAt,
      createdAt,
    };
    store.users[userUid] = user;
    store.handles[handle] = userUid;
    store.prefs[userUid] = {
      uid: userUid,
      soundEnabled: true,
      theme: 'light',
      updatedAt: createdAt,
    };
    ensureSavedChat(user);
    const session = createSession(user);
    broadcastToUsers(Object.keys(store.users), { type: 'user', user: publicUser(user) });
    json(res, 200, { session, bootstrap: bootstrapFor(user) });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/resume') {
    const body = await readBody(req);
    const user = userFromToken(String(body.token || ''));
    if (!user) {
      json(res, 401, { error: '登录已失效，请重新进入' });
      return;
    }
    touchPresence(user);
    json(res, 200, {
      session: {
        token: String(body.token),
        uid: user.uid,
        handle: user.handle,
        displayName: user.displayName,
        photoURL: user.photoURL || '',
      },
      bootstrap: bootstrapFor(user),
    });
    return;
  }

  const user = requireUser(req, res);
  if (!user) return;
  touchPresence(user);
  ensurePlusStore(store);

  const plusCtx = {
    req,
    res,
    pathname,
    user,
    store,
    json,
    readBody,
    persistSoon,
    now,
    uid,
    msgId,
    publicUser,
    isMember,
    getMembers,
    getMessages,
    getConvStateMap,
    broadcastConversation,
    broadcastToUsers,
  };
  if (await handleJoinInvite(plusCtx)) return;
  if (await handleCreateChannel(plusCtx)) return;
  if (await handlePlusApi(plusCtx)) return;

  if (req.method === 'GET' && pathname === '/api/bootstrap') {
    json(res, 200, bootstrapFor(user));
    return;
  }

  if (req.method === 'GET' && pathname === '/api/users') {
    json(res, 200, {
      users: Object.values(store.users)
        .filter((item) => !item.deletedAt)
        .map(publicUser),
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/account/delete') {
    ensurePlusStore(store);
    for (const [sessionToken, ownerUid] of Object.entries(store.tokens)) {
      if (ownerUid === user.uid) delete store.tokens[sessionToken];
    }
    if (user.handle) delete store.handles[user.handle];
    delete store.prefs[user.uid];
    delete store.stars[user.uid];
    delete store.contacts[user.uid];
    for (const map of Object.values(store.contacts)) {
      if (map && typeof map === 'object') delete map[user.uid];
    }
    for (const [statusId, status] of Object.entries(store.statuses)) {
      if (status && status.uid === user.uid) delete store.statuses[statusId];
    }
    const sockets = socketsByUid.get(user.uid);
    if (sockets) {
      for (const ws of sockets) {
        try {
          ws.close();
        } catch {
          // ignore close errors
        }
      }
      socketsByUid.delete(user.uid);
    }
    user.displayName = '已注销用户';
    user.handle = `deleted_${String(user.uid).replace(/[^a-z0-9]/g, '').slice(-10) || 'user'}`;
    user.photoURL = '';
    user.bio = '';
    user.deletedAt = now();
    persistSoon();
    broadcastToUsers(Object.keys(store.users), { type: 'user', user: publicUser(user) });
    json(res, 200, { ok: true });
    return;
  }

  const handleMatch = pathname.match(/^\/api\/handles\/([a-z0-9_]{3,24})$/);
  if (req.method === 'GET' && handleMatch) {
    const peerUid = store.handles[handleMatch[1]];
    json(res, 200, { user: peerUid ? publicUser(store.users[peerUid]) : null });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/profile') {
    const body = await readBody(req);
    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      user.displayName = body.displayName.trim().slice(0, 60);
    }
    if (typeof body.bio === 'string') user.bio = body.bio.slice(0, 160);
    if (typeof body.readReceiptsEnabled === 'boolean') {
      user.readReceiptsEnabled = body.readReceiptsEnabled;
    }
    if (typeof body.handle === 'string') {
      const nextHandle = body.handle.trim().replace(/^@/, '').toLowerCase();
      if (!HANDLE_RE.test(nextHandle)) {
        json(res, 400, { error: '用户名须为 3–24 位小写字母、数字或下划线' });
        return;
      }
      if (nextHandle !== user.handle) {
        if (store.handles[nextHandle] && store.handles[nextHandle] !== user.uid) {
          json(res, 409, { error: '该用户名已被占用' });
          return;
        }
        delete store.handles[user.handle];
        store.handles[nextHandle] = user.uid;
        user.handle = nextHandle;
      }
    }
    persistSoon();
    broadcastToUsers(Object.keys(store.users), { type: 'user', user: publicUser(user) });
    json(res, 200, { profile: publicUser(user) });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/prefs') {
    const body = await readBody(req);
    const prefs = store.prefs[user.uid] || {
      uid: user.uid,
      soundEnabled: true,
      theme: 'light',
      updatedAt: now(),
    };
    if (typeof body.soundEnabled === 'boolean') prefs.soundEnabled = body.soundEnabled;
    if (body.theme === 'light' || body.theme === 'dark') prefs.theme = body.theme;
    prefs.updatedAt = now();
    store.prefs[user.uid] = prefs;
    persistSoon();
    json(res, 200, { prefs });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/conversations/direct') {
    const body = await readBody(req);
    const peerUid = String(body.peerUid || '');
    if (!store.users[peerUid]) {
      json(res, 404, { error: '未找到该用户' });
      return;
    }
    if (peerUid === user.uid) {
      json(res, 200, { conversation: ensureSavedChat(user) });
      return;
    }
    const convId = directConvId(user.uid, peerUid);
    if (!store.conversations[convId]) {
      const createdAt = now();
      const memberIds = [user.uid, peerUid].sort();
      store.conversations[convId] = {
        id: convId,
        type: 'direct',
        memberIds,
        createdBy: user.uid,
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
        updatedAt: createdAt,
        createdAt,
      };
      for (const memberUid of memberIds) {
        getMembers(convId)[memberUid] = {
          uid: memberUid,
          role: memberUid === user.uid ? 'owner' : 'member',
          lastDeliveredSeq: 0,
          lastReadSeq: 0,
          typingAt: null,
          joinedAt: createdAt,
        };
      }
      persistSoon();
      broadcastConversation(store.conversations[convId], {
        type: 'conversation',
        conversation: store.conversations[convId],
        members: getMembers(convId),
      });
    }
    json(res, 200, { conversation: store.conversations[convId] });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/conversations/group') {
    const body = await readBody(req);
    const title = String(body.title || '').trim().slice(0, 80);
    if (!title) {
      json(res, 400, { error: '请输入群聊名称' });
      return;
    }
    const others = Array.isArray(body.memberUids) ? body.memberUids.map(String) : [];
    const memberIds = Array.from(new Set([user.uid, ...others.filter((id) => store.users[id])])).slice(0, 50);
    const convId = uid('g');
    const createdAt = now();
    const sysId = msgId();
    const introText = `${user.displayName} 创建了群聊「${title}」`;
    const conv = {
      id: convId,
      type: 'group',
      memberIds,
      createdBy: user.uid,
      title,
      disappearingTtlSeconds: 0,
      messageSeq: 1,
      pinnedMessageId: null,
      pinnedMessagePreview: null,
      lastMessageId: sysId,
      lastMessageText: introText.slice(0, 140),
      lastMessageSenderId: user.uid,
      lastMessageType: 'system',
      lastMessageSilent: true,
      updatedAt: createdAt,
      createdAt,
    };
    store.conversations[convId] = conv;
    for (const memberUid of memberIds) {
      getMembers(convId)[memberUid] = {
        uid: memberUid,
        role: memberUid === user.uid ? 'owner' : 'member',
        lastDeliveredSeq: memberUid === user.uid ? 1 : 0,
        lastReadSeq: memberUid === user.uid ? 1 : 0,
        typingAt: null,
        joinedAt: createdAt,
      };
    }
    const sysMsg = {
      id: sysId,
      conversationId: convId,
      senderId: user.uid,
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
      createdAt,
    };
    getMessages(convId).push(sysMsg);
    persistSoon();
    broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
    broadcastConversation(conv, { type: 'message', conversationId: convId, message: sysMsg });
    json(res, 200, { conversation: conv });
    return;
  }

  const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)(?:\/(.*))?$/);
  if (convMatch) {
    const convId = decodeURIComponent(convMatch[1]);
    const rest = convMatch[2] || '';
    const conv = store.conversations[convId];
    if (!conv || !isMember(conv, user.uid)) {
      json(res, 404, { error: '会话不存在' });
      return;
    }

    if (req.method === 'GET' && rest === 'messages') {
      json(res, 200, { messages: getMessages(convId).slice(-200), members: getMembers(convId) });
      return;
    }

    const mediaMatch = rest.match(/^media\/([^/]+)$/);
    if (req.method === 'GET' && mediaMatch) {
      const mediaId = decodeURIComponent(mediaMatch[1]);
      const filePath = path.join(mediaDir, `${convId}__${mediaId}.json`);
      if (!filePath.startsWith(mediaDir) || !fs.existsSync(filePath)) {
        json(res, 404, { error: '附件不存在' });
        return;
      }
      const media = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      json(res, 200, media);
      return;
    }

    if (req.method === 'POST' && rest === 'messages') {
      const body = await readBody(req);
      const memberSelf = getMembers(convId)[user.uid];
      if (!canPostInConversation(conv, memberSelf)) {
        json(res, 403, { error: '频道仅管理员可发言' });
        return;
      }
      const peerUid = conv.type === 'direct' ? conv.memberIds.find((id) => id !== user.uid) : null;
      if (peerUid && store.contacts[peerUid]?.[user.uid]?.blocked) {
        json(res, 403, { error: '对方已限制接收你的消息' });
        return;
      }
      const type = body.type;
      if (!['text', 'image', 'voice', 'file', 'sticker', 'poll'].includes(type)) {
        json(res, 400, { error: '不支持的消息类型' });
        return;
      }
      const content = String(body.content || '').trim().slice(0, 4000);
      if (type === 'text' && !content) {
        json(res, 400, { error: '消息不能为空' });
        return;
      }
      if (type === 'sticker' && !content) {
        json(res, 400, { error: '请选择贴纸' });
        return;
      }
      let poll = null;
      if (type === 'poll') {
        const question = String(body.poll?.question || content || '').trim().slice(0, 120);
        const options = Array.isArray(body.poll?.options) ? body.poll.options : [];
        const cleanOptions = options
          .map((opt, idx) => ({
            id: `o${idx + 1}`,
            text: String(opt.text || opt || '').trim().slice(0, 60),
            voterIds: [],
          }))
          .filter((opt) => opt.text);
        if (!question || cleanOptions.length < 2) {
          json(res, 400, { error: '投票需要问题和至少两个选项' });
          return;
        }
        poll = { question, options: cleanOptions, multiple: false };
      }
      let mediaId = null;
      let mediaMeta = null;
      if (body.preparedMedia?.dataUrl && body.preparedMedia?.meta) {
        mediaId = msgId();
        mediaMeta = {
          fileName: String(body.preparedMedia.meta.fileName || 'attachment').slice(0, 160),
          mimeType: String(body.preparedMedia.meta.mimeType || 'application/octet-stream').slice(0, 100),
          sizeBytes: Number(body.preparedMedia.meta.sizeBytes || 0),
          width: body.preparedMedia.meta.width,
          height: body.preparedMedia.meta.height,
          durationSec: body.preparedMedia.meta.durationSec,
          waveform: body.preparedMedia.meta.waveform,
        };
        ensureDataDirs();
        fs.writeFileSync(
          path.join(mediaDir, `${convId}__${mediaId}.json`),
          JSON.stringify({
            uploaderId: user.uid,
            fileName: mediaMeta.fileName,
            mimeType: mediaMeta.mimeType,
            sizeBytes: mediaMeta.sizeBytes,
            dataUrl: String(body.preparedMedia.dataUrl),
            createdAt: now(),
          })
        );
      } else if (type === 'image' || type === 'voice' || type === 'file') {
        json(res, 400, { error: '缺少附件' });
        return;
      }

      const createdAt = now();
      const nextSeq = (conv.messageSeq || 0) + 1;
      const ttl = conv.disappearingTtlSeconds || 0;
      const message = {
        id: mediaId || msgId(),
        conversationId: convId,
        senderId: user.uid,
        seq: nextSeq,
        type,
        content,
        mediaId,
        mediaMeta,
        replyTo: body.replyTo || null,
        forwardedFrom: body.forwardedFrom || null,
        reactions: {},
        isSilent: !!body.isSilent,
        mentions: Array.isArray(body.mentions) ? body.mentions.map(String).slice(0, 20) : [],
        poll,
        viewOnce: !!body.viewOnce && type === 'image',
        viewedBy: [],
        starred: false,
        editedAt: null,
        deletedAt: null,
        expiresAt: ttl > 0 ? createdAt + ttl * 1000 : null,
        createdAt,
      };
      getMessages(convId).push(message);
      conv.messageSeq = nextSeq;
      conv.lastMessageId = message.id;
      conv.lastMessageText = (
        type === 'sticker' ? `[贴纸] ${content}` : type === 'poll' ? `[投票] ${poll?.question || content}` : previewFor(type, content, mediaMeta)
      ).slice(0, 140);
      conv.lastMessageSenderId = user.uid;
      conv.lastMessageType = type;
      conv.lastMessageSilent = !!body.isSilent;
      conv.updatedAt = createdAt;
      const member = getMembers(convId)[user.uid];
      if (member) {
        member.lastDeliveredSeq = nextSeq;
        member.lastReadSeq = nextSeq;
        member.typingAt = null;
      }
      const stateMap = getConvStateMap(user.uid);
      stateMap[convId] = {
        convId,
        isPinned: stateMap[convId]?.isPinned ?? false,
        isMuted: stateMap[convId]?.isMuted ?? false,
        draftText: '',
        privateReadSeq: nextSeq,
        updatedAt: createdAt,
      };
      persistSoon();
      broadcastConversation(conv, { type: 'message', conversationId: convId, message });
      broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
      json(res, 200, { message, conversation: conv });
      return;
    }

    const msgMatch = rest.match(/^messages\/([^/]+)(?:\/(.*))?$/);
    if (msgMatch) {
      const messageId = decodeURIComponent(msgMatch[1]);
      const action = msgMatch[2] || '';
      const list = getMessages(convId);
      const message = list.find((m) => m.id === messageId);
      if (!message) {
        json(res, 404, { error: '消息不存在' });
        return;
      }

      if (req.method === 'POST' && action === 'edit') {
        if (message.senderId !== user.uid || message.type !== 'text' || message.deletedAt) {
          json(res, 403, { error: '无法编辑该消息' });
          return;
        }
        const body = await readBody(req);
        const content = String(body.content || '').trim().slice(0, 4000);
        if (!content) {
          json(res, 400, { error: '消息不能为空' });
          return;
        }
        message.content = content;
        message.editedAt = now();
        if (conv.lastMessageId === message.id) conv.lastMessageText = content.slice(0, 140);
        persistSoon();
        broadcastConversation(conv, { type: 'message', conversationId: convId, message });
        broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
        json(res, 200, { message });
        return;
      }

      if (req.method === 'POST' && action === 'delete') {
        if (message.senderId !== user.uid) {
          json(res, 403, { error: '只能撤回自己的消息' });
          return;
        }
        message.content = '';
        message.mediaId = null;
        message.mediaMeta = null;
        message.deletedAt = now();
        if (conv.lastMessageId === message.id) conv.lastMessageText = '此消息已撤回';
        if (conv.pinnedMessageId === message.id) {
          conv.pinnedMessageId = null;
          conv.pinnedMessagePreview = null;
        }
        persistSoon();
        broadcastConversation(conv, { type: 'message', conversationId: convId, message });
        broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
        json(res, 200, { message });
        return;
      }

      if (req.method === 'POST' && action === 'react') {
        const body = await readBody(req);
        const emoji = String(body.emoji || '');
        if (!QUICK_REACTIONS.has(emoji)) {
          json(res, 400, { error: '不支持的表情' });
          return;
        }
        const reactions = { ...(message.reactions || {}) };
        const existing = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
        if (existing.includes(user.uid)) {
          const filtered = existing.filter((id) => id !== user.uid);
          if (filtered.length === 0) delete reactions[emoji];
          else reactions[emoji] = filtered;
        } else {
          if (!reactions[emoji] && Object.keys(reactions).length >= 6) {
            json(res, 400, { error: '表情回应已达上限' });
            return;
          }
          reactions[emoji] = [...existing, user.uid];
        }
        message.reactions = reactions;
        persistSoon();
        broadcastConversation(conv, { type: 'message', conversationId: convId, message });
        json(res, 200, { message });
        return;
      }
    }

    if (req.method === 'POST' && rest === 'pin') {
      const body = await readBody(req);
      if (!body.messageId) {
        conv.pinnedMessageId = null;
        conv.pinnedMessagePreview = null;
      } else {
        const message = getMessages(convId).find((m) => m.id === body.messageId);
        if (!message || message.deletedAt) {
          json(res, 404, { error: '消息不存在' });
          return;
        }
        conv.pinnedMessageId = message.id;
        conv.pinnedMessagePreview = previewFor(message.type, message.content, message.mediaMeta).slice(0, 140);
      }
      persistSoon();
      broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
      json(res, 200, { conversation: conv });
      return;
    }

    if (req.method === 'POST' && rest === 'ttl') {
      const body = await readBody(req);
      const ttl = Number(body.ttl);
      if (!TTL_VALUES.has(ttl)) {
        json(res, 400, { error: '无效的阅后即焚时长' });
        return;
      }
      if (conv.disappearingTtlSeconds === ttl) {
        json(res, 200, { conversation: conv });
        return;
      }
      const label = ttl === 0 ? '关闭' : ttl === 60 ? '1 分钟' : ttl === 86400 ? '24 小时' : '7 天';
      const sysText =
        ttl === 0
          ? `${user.displayName} 关闭了阅后即焚`
          : `${user.displayName} 开启了阅后即焚（新消息 ${label} 后自动销毁）`;
      const createdAt = now();
      const nextSeq = (conv.messageSeq || 0) + 1;
      const sysMsg = {
        id: msgId(),
        conversationId: convId,
        senderId: user.uid,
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
        createdAt,
      };
      conv.disappearingTtlSeconds = ttl;
      conv.messageSeq = nextSeq;
      conv.lastMessageId = sysMsg.id;
      conv.lastMessageText = sysText.slice(0, 140);
      conv.lastMessageSenderId = user.uid;
      conv.lastMessageType = 'system';
      conv.lastMessageSilent = true;
      conv.updatedAt = createdAt;
      getMessages(convId).push(sysMsg);
      persistSoon();
      broadcastConversation(conv, { type: 'message', conversationId: convId, message: sysMsg });
      broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
      json(res, 200, { conversation: conv });
      return;
    }

    if (req.method === 'POST' && rest === 'members') {
      if (conv.type !== 'group') {
        json(res, 400, { error: '只能向群聊添加成员' });
        return;
      }
      const body = await readBody(req);
      const addUids = Array.isArray(body.memberUids) ? body.memberUids.map(String) : [];
      const toAdd = addUids.filter((id) => store.users[id] && !conv.memberIds.includes(id));
      if (toAdd.length === 0) {
        json(res, 200, { conversation: conv });
        return;
      }
      if (conv.memberIds.length + toAdd.length > 50) {
        json(res, 400, { error: '群成员已满' });
        return;
      }
      const createdAt = now();
      const names = toAdd.map((id) => store.users[id].displayName).join('、');
      const sysText = `${user.displayName} 邀请了 ${names} 加入群聊`;
      const nextSeq = (conv.messageSeq || 0) + 1;
      conv.memberIds = [...conv.memberIds, ...toAdd];
      conv.messageSeq = nextSeq;
      const sysMsg = {
        id: msgId(),
        conversationId: convId,
        senderId: user.uid,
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
        createdAt,
      };
      conv.lastMessageId = sysMsg.id;
      conv.lastMessageText = sysText.slice(0, 140);
      conv.lastMessageSenderId = user.uid;
      conv.lastMessageType = 'system';
      conv.lastMessageSilent = true;
      conv.updatedAt = createdAt;
      for (const memberUid of toAdd) {
        getMembers(convId)[memberUid] = {
          uid: memberUid,
          role: 'member',
          lastDeliveredSeq: nextSeq,
          lastReadSeq: nextSeq,
          typingAt: null,
          joinedAt: createdAt,
        };
      }
      getMessages(convId).push(sysMsg);
      persistSoon();
      broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
      broadcastConversation(conv, { type: 'message', conversationId: convId, message: sysMsg });
      json(res, 200, { conversation: conv });
      return;
    }

    if (req.method === 'POST' && rest === 'state') {
      const body = await readBody(req);
      const stateMap = getConvStateMap(user.uid);
      const existing = stateMap[convId] || {
        convId,
        isPinned: false,
        isMuted: false,
        draftText: '',
        privateReadSeq: 0,
        updatedAt: now(),
      };
      if (typeof body.isPinned === 'boolean') existing.isPinned = body.isPinned;
      if (typeof body.isMuted === 'boolean') existing.isMuted = body.isMuted;
      if (typeof body.isArchived === 'boolean') existing.isArchived = body.isArchived;
      if (typeof body.folder === 'string') existing.folder = body.folder.slice(0, 24);
      if (typeof body.draftText === 'string') existing.draftText = body.draftText.slice(0, 4000);
      if (typeof body.privateReadSeq === 'number') {
        existing.privateReadSeq = Math.max(existing.privateReadSeq || 0, body.privateReadSeq);
      }
      existing.updatedAt = now();
      stateMap[convId] = existing;
      persistSoon();
      json(res, 200, { state: existing });
      return;
    }

    if (req.method === 'POST' && rest === 'member') {
      const body = await readBody(req);
      const member = getMembers(convId)[user.uid];
      if (!member) {
        json(res, 404, { error: '成员状态不存在' });
        return;
      }
      if (typeof body.lastDeliveredSeq === 'number') {
        member.lastDeliveredSeq = Math.max(member.lastDeliveredSeq || 0, body.lastDeliveredSeq);
      }
      if (typeof body.lastReadSeq === 'number') {
        member.lastReadSeq = Math.max(member.lastReadSeq || 0, Math.min(body.lastReadSeq, member.lastDeliveredSeq || body.lastReadSeq));
      }
      if (body.typing === true) member.typingAt = now();
      if (body.typing === false || body.typingAt === null) member.typingAt = null;
      persistSoon();
      broadcastConversation(conv, { type: 'member', conversationId: convId, member });
      json(res, 200, { member });
      return;
    }
  }

  json(res, 404, { error: '接口不存在' });
}

function sendFile(res, filePath, cacheControl) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://localhost:${port}`);
  const pathname = decodeURIComponent(reqUrl.pathname);
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, pathname);
    } catch (err) {
      const status = err && err.status ? err.status : 500;
      json(res, status, { error: err instanceof Error ? err.message : '服务器错误' });
    }
    return;
  }

  if (isDevApiOnly) {
    json(res, 404, { error: '开发模式下请通过 Vite 访问前端' });
    return;
  }

  const normalized = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
  const candidate = path.join(distDir, normalized === '/' ? 'index.html' : normalized);

  if (candidate.startsWith(distDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    const isAsset = pathname.startsWith('/assets/');
    sendFile(res, candidate, isAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
    return;
  }

  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    sendFile(res, indexHtml, 'no-cache');
    return;
  }

  res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Application bundle not built yet.');
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const reqUrl = new URL(req.url || '/', `http://localhost:${port}`);
  if (reqUrl.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const user = userFromToken(reqUrl.searchParams.get('token') || '');
  if (!user) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    addSocket(user.uid, ws);
    touchPresence(user);
    sendJson(ws, { type: 'hello', uid: user.uid });
    ws.on('message', (raw) => {
      try {
        const payload = JSON.parse(String(raw));
        if (payload?.type === 'ping') {
          touchPresence(user);
          sendJson(ws, { type: 'pong', t: now() });
        }
        if (payload?.type === 'typing' && payload.conversationId) {
          const conv = store.conversations[payload.conversationId];
          if (!isMember(conv, user.uid)) return;
          const member = getMembers(conv.id)[user.uid];
          if (!member) return;
          member.typingAt = now();
          broadcastConversation(conv, { type: 'member', conversationId: conv.id, member });
        }
        handlePlusWs(
          { store, broadcastToUsers, now, uid },
          user,
          payload
        );
      } catch {
        // ignore malformed frames
      }
    });
    ws.on('close', () => {
      removeSocket(user.uid, ws);
      if (!socketsByUid.has(user.uid)) {
        user.lastSeenAt = now();
        persistSoon();
        broadcastToUsers(Object.keys(store.users), { type: 'user', user: publicUser(user) });
      }
    });
  });
});

ensureDataDirs();
server.listen(port, host, () => {
  console.log(`chat server listening at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
});
