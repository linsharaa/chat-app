const origin = process.env.CHAT_ORIGIN || 'http://127.0.0.1:8080';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, { token, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${origin}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.error || JSON.stringify(data);
    throw new Error(`${method} ${path} failed (${res.status}): ${detail}`);
  }
  return data;
}

async function joinUser(displayName, handle) {
  const data = await request('/api/join', {
    method: 'POST',
    body: { displayName, handle },
  });
  assert(data.session?.token && data.session?.uid, `join ${handle} did not return a session`);
  return data.session;
}

async function main() {
  const health = await request('/api/health');
  assert(health.status === 'ok', `health check failed: ${JSON.stringify(health)}`);

  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const alice = await joinUser('Smoke Alice', `smoke_a_${suffix}`.slice(0, 24));
  const bob = await joinUser('Smoke Bob', `smoke_b_${suffix}`.slice(0, 24));

  const dm = await request('/api/conversations/direct', {
    token: alice.token,
    method: 'POST',
    body: { peerUid: bob.uid },
  });
  const dmId = dm.conversation?.id;
  assert(dmId, 'direct conversation was not created');

  const aliceText = `hello from alice ${suffix}`;
  const bobText = `hello from bob ${suffix}`;
  const fromAlice = await request(`/api/conversations/${encodeURIComponent(dmId)}/messages`, {
    token: alice.token,
    method: 'POST',
    body: { type: 'text', content: aliceText },
  });
  const fromBob = await request(`/api/conversations/${encodeURIComponent(dmId)}/messages`, {
    token: bob.token,
    method: 'POST',
    body: { type: 'text', content: bobText },
  });
  assert(fromAlice.message?.id && fromBob.message?.id, 'DM text messages were not created');

  const dmHistory = await request(`/api/conversations/${encodeURIComponent(dmId)}/messages`, {
    token: bob.token,
  });
  const dmContents = (dmHistory.messages || []).map((message) => message.content);
  assert(dmContents.includes(aliceText), 'alice DM text missing from history');
  assert(dmContents.includes(bobText), 'bob DM text missing from history');

  const statusText = `smoke status ${suffix}`;
  const postedStatus = await request('/api/status', {
    token: alice.token,
    method: 'POST',
    body: { text: statusText },
  });
  assert(postedStatus.status?.id, 'status was not created');
  const statuses = await request('/api/status', { token: bob.token });
  assert(
    (statuses.statuses || []).some((item) => item.id === postedStatus.status.id && item.text === statusText),
    'posted status was not visible'
  );

  const group = await request('/api/conversations/group', {
    token: alice.token,
    method: 'POST',
    body: { title: `Smoke Group ${suffix}`, memberUids: [] },
  });
  const groupId = group.conversation?.id;
  assert(groupId, 'group conversation was not created');

  const announcement = `smoke announcement ${suffix}`;
  const announced = await request(`/api/conversations/${encodeURIComponent(groupId)}/announce`, {
    token: alice.token,
    method: 'POST',
    body: { announcement },
  });
  assert(announced.conversation?.announcement === announcement, 'group announcement was not saved');

  const invite = await request(`/api/conversations/${encodeURIComponent(groupId)}/invite`, {
    token: alice.token,
    method: 'POST',
    body: {},
  });
  assert(invite.code, 'invite code was not created');

  const joined = await request('/api/join-invite', {
    token: bob.token,
    method: 'POST',
    body: { code: invite.code },
  });
  assert(
    Array.isArray(joined.conversation?.memberIds) && joined.conversation.memberIds.includes(bob.uid),
    'second user did not join the group invite'
  );

  const pollQuestion = `Lunch ${suffix}?`;
  const pollMsg = await request(`/api/conversations/${encodeURIComponent(groupId)}/messages`, {
    token: alice.token,
    method: 'POST',
    body: {
      type: 'poll',
      content: pollQuestion,
      poll: {
        question: pollQuestion,
        options: [{ text: 'Noodles' }, { text: 'Rice' }],
      },
    },
  });
  const optionId = pollMsg.message?.poll?.options?.[0]?.id;
  assert(pollMsg.message?.id && optionId, 'poll message was not created');

  const voted = await request(
    `/api/conversations/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(pollMsg.message.id)}/vote`,
    {
      token: bob.token,
      method: 'POST',
      body: { optionId },
    }
  );
  const votedOption = (voted.message?.poll?.options || []).find((option) => option.id === optionId);
  assert(votedOption?.voterIds?.includes(bob.uid), 'poll vote was not recorded');

  const starred = await request(
    `/api/conversations/${encodeURIComponent(dmId)}/messages/${encodeURIComponent(fromAlice.message.id)}/star`,
    {
      token: bob.token,
      method: 'POST',
      body: { starred: true },
    }
  );
  assert(
    (starred.stars || []).some(
      (star) => star.conversationId === dmId && star.messageId === fromAlice.message.id
    ),
    'starred message was not saved'
  );
  const starredList = await request('/api/starred', { token: bob.token });
  assert(
    (starredList.stars || []).some(
      (star) => star.conversationId === dmId && star.messageId === fromAlice.message.id
    ),
    'starred message missing from /api/starred'
  );

  await request('/api/account/delete', {
    token: bob.token,
    method: 'POST',
    body: {},
  });
  let resumeFailed = false;
  try {
    await request('/api/resume', { method: 'POST', body: { token: bob.token } });
  } catch {
    resumeFailed = true;
  }
  assert(resumeFailed, 'deleted account token should stop working');

  console.log('OK');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : err);
  process.exit(1);
});
