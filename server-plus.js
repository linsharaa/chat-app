const STATUS_TTL_MS = 24 * 60 * 60 * 1000;
const STICKERS = ['😀', '😂', '🥰', '😎', '😭', '😡', '👍', '🙏', '🎉', '🔥', '❤️', '🌹', '🍀', '⭐', '💯', '🤝'];

export function ensurePlusStore(store) {
  if (!store.stars) store.stars = {};
  if (!store.statuses) store.statuses = {};
  if (!store.contacts) store.contacts = {};
  if (!store.invites) store.invites = {};
  if (!store.calls) store.calls = {};
}

function contactMap(store, uid) {
  if (!store.contacts[uid]) store.contacts[uid] = {};
  return store.contacts[uid];
}

function starMap(store, uid) {
  if (!store.stars[uid]) store.stars[uid] = {};
  return store.stars[uid];
}

function liveStatuses(store, now) {
  return Object.values(store.statuses)
    .filter((s) => s && s.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function plusBootstrap(store, user, now) {
  ensurePlusStore(store);
  const contacts = contactMap(store, user.uid);
  return {
    stars: Object.values(starMap(store, user.uid)),
    statuses: liveStatuses(store, now),
    contacts,
    stickers: STICKERS,
  };
}

export async function handlePlusApi(ctx) {
  const {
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
  } = ctx;

  ensurePlusStore(store);

  if (req.method === 'GET' && pathname === '/api/starred') {
    json(res, 200, { stars: Object.values(starMap(store, user.uid)) });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/status') {
    json(res, 200, { statuses: liveStatuses(store, now()) });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/status') {
    const body = await readBody(req);
    const text = String(body.text || '').trim().slice(0, 280);
    const mediaDataUrl = typeof body.mediaDataUrl === 'string' ? body.mediaDataUrl : '';
    if (!text && !mediaDataUrl) {
      json(res, 400, { error: '请输入动态内容' });
      return true;
    }
    if (mediaDataUrl && mediaDataUrl.length > 900000) {
      json(res, 400, { error: '动态图片过大' });
      return true;
    }
    const createdAt = now();
    const status = {
      id: uid('st'),
      uid: user.uid,
      text,
      mediaDataUrl: mediaDataUrl || '',
      createdAt,
      expiresAt: createdAt + STATUS_TTL_MS,
      viewerIds: [user.uid],
    };
    store.statuses[status.id] = status;
    persistSoon();
    broadcastToUsers(Object.keys(store.users), { type: 'status', status });
    json(res, 200, { status });
    return true;
  }

  const statusView = pathname.match(/^\/api\/status\/([^/]+)\/view$/);
  if (req.method === 'POST' && statusView) {
    const status = store.statuses[decodeURIComponent(statusView[1])];
    if (!status || status.expiresAt <= now()) {
      json(res, 404, { error: '动态不存在或已过期' });
      return true;
    }
    if (!status.viewerIds.includes(user.uid)) status.viewerIds.push(user.uid);
    persistSoon();
    json(res, 200, { status });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/contacts') {
    json(res, 200, { contacts: contactMap(store, user.uid) });
    return true;
  }

  const contactMatch = pathname.match(/^\/api\/contacts\/([^/]+)$/);
  if (req.method === 'POST' && contactMatch) {
    const peerUid = decodeURIComponent(contactMatch[1]);
    if (!store.users[peerUid] || peerUid === user.uid) {
      json(res, 404, { error: '联系人不存在' });
      return true;
    }
    const body = await readBody(req);
    const map = contactMap(store, user.uid);
    const existing = map[peerUid] || { uid: peerUid, remark: '', blocked: false, starred: false };
    if (typeof body.remark === 'string') existing.remark = body.remark.trim().slice(0, 40);
    if (typeof body.blocked === 'boolean') existing.blocked = body.blocked;
    if (typeof body.starred === 'boolean') existing.starred = body.starred;
    map[peerUid] = existing;
    persistSoon();
    json(res, 200, { contact: existing });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/search') {
    const url = new URL(req.url || '/', 'http://localhost');
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const hits = [];
    if (q) {
      for (const conv of Object.values(store.conversations)) {
        if (!isMember(conv, user.uid)) continue;
        for (const message of getMessages(conv.id)) {
          if (message.deletedAt) continue;
          const hay = `${message.content || ''} ${message.mediaMeta?.fileName || ''}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({ conversationId: conv.id, message });
            if (hits.length >= 40) break;
          }
        }
        if (hits.length >= 40) break;
      }
    }
    json(res, 200, { hits });
    return true;
  }

  const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)(?:\/(.*))?$/);
  if (!convMatch) return false;
  const convId = decodeURIComponent(convMatch[1]);
  const rest = convMatch[2] || '';
  const conv = store.conversations[convId];
  if (!conv || !isMember(conv, user.uid)) return false;

  if (req.method === 'POST' && rest === 'announce') {
    if (conv.type !== 'group' && conv.type !== 'channel') {
      json(res, 400, { error: '只有群聊或频道可以设置公告' });
      return true;
    }
    const member = getMembers(convId)[user.uid];
    if (!member || (member.role !== 'owner' && member.role !== 'admin')) {
      json(res, 403, { error: '只有管理员可以发布公告' });
      return true;
    }
    const body = await readBody(req);
    conv.announcement = String(body.announcement || '').trim().slice(0, 500);
    persistSoon();
    broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
    json(res, 200, { conversation: conv });
    return true;
  }

  if (req.method === 'POST' && rest === 'invite') {
    if (conv.type !== 'group' && conv.type !== 'channel') {
      json(res, 400, { error: '只有群聊或频道可以生成邀请' });
      return true;
    }
    const code = uid('inv').replace('inv_', '');
    store.invites[code] = { code, convId, createdBy: user.uid, createdAt: now() };
    persistSoon();
    json(res, 200, { code, url: `/?join=${code}` });
    return true;
  }

  if (req.method === 'POST' && rest === 'role') {
    const member = getMembers(convId)[user.uid];
    if (!member || member.role !== 'owner') {
      json(res, 403, { error: '只有群主可以设置管理员' });
      return true;
    }
    const body = await readBody(req);
    const target = getMembers(convId)[String(body.uid || '')];
    if (!target || target.uid === user.uid) {
      json(res, 404, { error: '成员不存在' });
      return true;
    }
    target.role = body.role === 'admin' ? 'admin' : 'member';
    persistSoon();
    broadcastConversation(conv, { type: 'member', conversationId: convId, member: target });
    json(res, 200, { member: target });
    return true;
  }

  const starMatch = rest.match(/^messages\/([^/]+)\/star$/);
  if (req.method === 'POST' && starMatch) {
    const messageId = decodeURIComponent(starMatch[1]);
    const message = getMessages(convId).find((m) => m.id === messageId);
    if (!message) {
      json(res, 404, { error: '消息不存在' });
      return true;
    }
    const body = await readBody(req);
    const key = `${convId}:${messageId}`;
    const stars = starMap(store, user.uid);
    if (body.starred === false) delete stars[key];
    else {
      stars[key] = {
        conversationId: convId,
        messageId,
        preview: (message.content || message.type).slice(0, 80),
        starredAt: now(),
      };
    }
    persistSoon();
    json(res, 200, { stars: Object.values(stars) });
    return true;
  }

  const voteMatch = rest.match(/^messages\/([^/]+)\/vote$/);
  if (req.method === 'POST' && voteMatch) {
    const message = getMessages(convId).find((m) => m.id === decodeURIComponent(voteMatch[1]));
    if (!message || message.type !== 'poll' || !message.poll) {
      json(res, 404, { error: '投票不存在' });
      return true;
    }
    const body = await readBody(req);
    const optionId = String(body.optionId || '');
    const option = message.poll.options.find((o) => o.id === optionId);
    if (!option) {
      json(res, 400, { error: '选项不存在' });
      return true;
    }
    for (const opt of message.poll.options) {
      opt.voterIds = (opt.voterIds || []).filter((id) => id !== user.uid);
    }
    option.voterIds = [...(option.voterIds || []), user.uid];
    persistSoon();
    broadcastConversation(conv, { type: 'message', conversationId: convId, message });
    json(res, 200, { message });
    return true;
  }

  const viewOnceMatch = rest.match(/^messages\/([^/]+)\/view-once$/);
  if (req.method === 'POST' && viewOnceMatch) {
    const message = getMessages(convId).find((m) => m.id === decodeURIComponent(viewOnceMatch[1]));
    if (!message || !message.viewOnce) {
      json(res, 404, { error: '消息不存在' });
      return true;
    }
    if (message.senderId !== user.uid) {
      message.viewedBy = Array.from(new Set([...(message.viewedBy || []), user.uid]));
      persistSoon();
      broadcastConversation(conv, { type: 'message', conversationId: convId, message });
    }
    json(res, 200, { message });
    return true;
  }

  return false;
}

export async function handleJoinInvite(ctx) {
  const { req, res, pathname, user, store, json, persistSoon, now, getMembers, broadcastConversation } = ctx;
  if (!(req.method === 'POST' && pathname === '/api/join-invite')) return false;
  const body = await ctx.readBody(req);
  const code = String(body.code || '').trim();
  const invite = store.invites[code];
  if (!invite) {
    json(res, 404, { error: '邀请无效' });
    return true;
  }
  const conv = store.conversations[invite.convId];
  if (!conv) {
    json(res, 404, { error: '会话不存在' });
    return true;
  }
  if (!conv.memberIds.includes(user.uid)) {
    if (conv.memberIds.length >= 200) {
      json(res, 400, { error: '成员已满' });
      return true;
    }
    conv.memberIds.push(user.uid);
    getMembers(conv.id)[user.uid] = {
      uid: user.uid,
      role: 'member',
      lastDeliveredSeq: conv.messageSeq || 0,
      lastReadSeq: conv.messageSeq || 0,
      typingAt: null,
      joinedAt: now(),
    };
    persistSoon();
    broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(conv.id) });
  }
  json(res, 200, { conversation: conv });
  return true;
}

export async function handleCreateChannel(ctx) {
  const { req, res, pathname, user, store, json, persistSoon, now, uid, msgId, getMembers, getMessages, broadcastConversation } = ctx;
  if (!(req.method === 'POST' && pathname === '/api/conversations/channel')) return false;
  const body = await ctx.readBody(req);
  const title = String(body.title || '').trim().slice(0, 80);
  if (!title) {
    json(res, 400, { error: '请输入频道名称' });
    return true;
  }
  const convId = uid('c');
  const createdAt = now();
  const sysId = msgId();
  const intro = `${user.displayName} 创建了频道「${title}」`;
  const conv = {
    id: convId,
    type: 'channel',
    memberIds: [user.uid],
    createdBy: user.uid,
    title,
    announcement: '',
    disappearingTtlSeconds: 0,
    messageSeq: 1,
    pinnedMessageId: null,
    pinnedMessagePreview: null,
    lastMessageId: sysId,
    lastMessageText: intro.slice(0, 140),
    lastMessageSenderId: user.uid,
    lastMessageType: 'system',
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
  getMessages(convId).push({
    id: sysId,
    conversationId: convId,
    senderId: user.uid,
    seq: 1,
    type: 'system',
    content: intro,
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
  broadcastConversation(conv, { type: 'conversation', conversation: conv, members: getMembers(convId) });
  json(res, 200, { conversation: conv });
  return true;
}

export function handlePlusWs(ctx, user, payload) {
  const { store, broadcastToUsers, now, uid } = ctx;
  ensurePlusStore(store);
  if (!payload || typeof payload !== 'object') return false;
  if (payload.type === 'call-invite' && payload.toUid && payload.conversationId) {
    const callId = uid('call');
    store.calls[callId] = {
      id: callId,
      fromUid: user.uid,
      toUid: String(payload.toUid),
      conversationId: String(payload.conversationId),
      video: !!payload.video,
      createdAt: now(),
    };
    broadcastToUsers([String(payload.toUid)], {
      type: 'call-invite',
      call: store.calls[callId],
      from: { uid: user.uid, displayName: user.displayName },
    });
    return true;
  }
  if ((payload.type === 'call-answer' || payload.type === 'call-ice' || payload.type === 'call-hangup') && payload.toUid) {
    broadcastToUsers([String(payload.toUid)], { ...payload, fromUid: user.uid });
    return true;
  }
  return false;
}

export function canPostInConversation(conv, member) {
  if (!conv || !member) return false;
  if (conv.type !== 'channel') return true;
  return member.role === 'owner' || member.role === 'admin';
}

export { STICKERS };
