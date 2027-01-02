import { useMemo, useState, type JSX } from 'react';
import {
  Ban,
  ChevronLeft,
  MessageCircle,
  Pencil,
  Search,
  Star,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { Button, SegmentedTabs, SurfaceCard, TextInput } from './ui';
import { updateContact } from '../lib/plusApi';
import { formatLastSeen, tsToDate } from '../lib/utils';
import type { ContactRelation, UserProfile } from '../types/chat';
import '../styles/contacts.css';

const PINYIN_HEADS: Array<[string, string]> = [
  ['A', '阿'], ['B', '芭'], ['C', '擦'], ['D', '搭'], ['E', '蛾'],
  ['F', '发'], ['G', '噶'], ['H', '哈'], ['J', '击'], ['K', '喀'],
  ['L', '垃'], ['M', '妈'], ['N', '拿'], ['O', '哦'], ['P', '啪'],
  ['Q', '期'], ['R', '然'], ['S', '撒'], ['T', '塌'], ['W', '挖'],
  ['X', '昔'], ['Y', '压'], ['Z', '匝'],
];

const INDEX_LETTERS = [
  '星', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L',
  'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'W', 'X', 'Y', 'Z', '#',
];

function emptyRelation(uid: string): ContactRelation {
  return { uid, remark: '', blocked: false, starred: false };
}

function relationOf(
  contacts: Record<string, ContactRelation>,
  uid: string
): ContactRelation {
  const found = contacts[uid];
  if (!found) return emptyRelation(uid);
  return {
    uid,
    remark: found.remark || '',
    blocked: !!found.blocked,
    starred: !!found.starred,
  };
}

function shownName(user: UserProfile, relation: ContactRelation): string {
  const remark = relation.remark.trim();
  return remark || user.displayName || user.handle || '联系人';
}

function indexLetter(name: string): string {
  const ch = (name || '').trim().charAt(0);
  if (!ch) return '#';
  const upper = ch.toUpperCase();
  if (upper >= 'A' && upper <= 'Z') return upper;
  if (ch >= '\u4e00' && ch <= '\u9fff') {
    let letter = '#';
    for (const [latin, bound] of PINYIN_HEADS) {
      if (ch.localeCompare(bound, 'zh-CN') >= 0) letter = latin;
      else break;
    }
    return letter;
  }
  return '#';
}

function matchesQuery(
  user: UserProfile,
  relation: ContactRelation,
  query: string
): boolean {
  if (!query) return true;
  const q = query.replace(/^@/, '').toLowerCase();
  return (
    user.displayName.toLowerCase().includes(q) ||
    user.handle.toLowerCase().includes(q) ||
    relation.remark.toLowerCase().includes(q)
  );
}

function isOnline(user: UserProfile): boolean {
  const lastSeen = tsToDate(user.lastSeenAt);
  return !!lastSeen && Date.now() - lastSeen.getTime() < 90_000;
}

export function ContactsPane(props: {
  currentUser: UserProfile;
  users: UserProfile[];
  contacts: Record<string, ContactRelation>;
  onStartDirect: (peerUid: string) => Promise<void>;
  onContactsChange: (contacts: Record<string, ContactRelation>) => void;
  onNotify: (msg: string) => void;
}): JSX.Element {
  const { currentUser, users, contacts, onStartDirect, onContactsChange, onNotify } = props;

  const [query, setQuery] = useState('');
  const [listTab, setListTab] = useState<'all' | 'starred' | 'blocked'>('all');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [editingRemark, setEditingRemark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);

  const people = useMemo(() => {
    return users
      .filter((u) => u.uid !== currentUser.uid)
      .map((user) => {
        const relation = relationOf(contacts, user.uid);
        return { user, relation, name: shownName(user, relation) };
      })
      .filter((row) => matchesQuery(row.user, row.relation, query.trim()))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }, [users, currentUser.uid, contacts, query]);

  const starred = people.filter((row) => row.relation.starred && !row.relation.blocked);
  const blocked = people.filter((row) => row.relation.blocked);
  const regular = people.filter((row) => !row.relation.blocked);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof regular>();
    for (const row of regular) {
      const letter = indexLetter(row.name);
      const list = map.get(letter) || [];
      list.push(row);
      map.set(letter, list);
    }
    const letters = [...map.keys()].sort((a, b) => {
      if (a === '#') return 1;
      if (b === '#') return -1;
      return a.localeCompare(b);
    });
    return letters.map((letter) => ({ letter, rows: map.get(letter) || [] }));
  }, [regular]);

  const selected = selectedUid
    ? people.find((row) => row.user.uid === selectedUid) ||
      (() => {
        const user = users.find((u) => u.uid === selectedUid);
        if (!user || user.uid === currentUser.uid) return null;
        const relation = relationOf(contacts, user.uid);
        return { user, relation, name: shownName(user, relation) };
      })()
    : null;

  const applyPatch = async (peerUid: string, patch: Partial<ContactRelation>, okMsg: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      const data = await updateContact(peerUid, patch);
      const next = data.contact || {
        ...relationOf(contacts, peerUid),
        ...patch,
        uid: peerUid,
      };
      onContactsChange({ ...contacts, [peerUid]: next });
      onNotify(okMsg);
      return true;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '操作失败');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openProfile = (uid: string) => {
    const relation = relationOf(contacts, uid);
    setSelectedUid(uid);
    setRemarkDraft(relation.remark);
    setEditingRemark(false);
    setConfirmBlock(false);
  };

  const closeProfile = () => {
    setSelectedUid(null);
    setEditingRemark(false);
    setConfirmBlock(false);
  };

  const startChat = async (peerUid: string, blockedPeer: boolean) => {
    if (blockedPeer) {
      onNotify('请先将该联系人移出黑名单');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await onStartDirect(peerUid);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '无法发起对话');
    } finally {
      setBusy(false);
    }
  };

  const saveRemark = async () => {
    if (!selected) return;
    const remark = remarkDraft.trim().slice(0, 40);
    const ok = await applyPatch(
      selected.user.uid,
      { remark },
      remark ? `备注已设为「${remark}」` : '已清除备注'
    );
    if (ok) setEditingRemark(false);
  };

  const jumpTo = (letter: string) => {
    const id = letter === '星' ? 'nc-contacts-starred' : `nc-contacts-letter-${letter}`;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  };

  const renderRow = (row: (typeof people)[number], extra?: string) => {
    const online = isOnline(row.user);
    return (
      <button
        key={row.user.uid}
        type="button"
        className={`nc-contacts-row${row.relation.blocked ? ' is-blocked' : ''}`}
        onClick={() => openProfile(row.user.uid)}
      >
        <Avatar
          name={row.name}
          photoURL={row.user.photoURL}
          seed={row.user.uid}
          size={40}
          online={online && !row.relation.blocked}
        />
        <span className="nc-contacts-row-body">
          <span className="nc-contacts-row-top">
            <span className="nc-contacts-row-name">
              {row.relation.starred && !row.relation.blocked && (
                <Star size={13} className="nc-contacts-star" fill="currentColor" />
              )}
              {row.name}
            </span>
            {extra && <span className="nc-contacts-tag">{extra}</span>}
          </span>
          <span className="nc-contacts-row-sub">
            {row.relation.remark.trim()
              ? `${row.user.displayName} · @${row.user.handle}`
              : `@${row.user.handle}`}
            {' · '}
            {row.relation.blocked ? '已加入黑名单' : formatLastSeen(row.user.lastSeenAt)}
          </span>
        </span>
      </button>
    );
  };

  if (selected) {
    const { user, relation, name } = selected;
    const online = isOnline(user);
    return (
      <div className="nc-contacts">
        <header className="nc-contacts-head" style={{ justifyContent: 'space-between' }}>
          <Button variant="ghost" size="sm" icon={<ChevronLeft />} onClick={closeProfile}>
            通讯录
          </Button>
          <h2 className="nc-contacts-title">详细资料</h2>
          <span style={{ width: 64 }} />
        </header>

        <div className="nc-contacts-profile" style={{ border: 'none !important', background: 'transparent !important', padding: 16, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520, width: '100%', margin: '0 auto' }}>
          <SurfaceCard className="nc-contacts-hero" padding="md">
            <Avatar
              name={name}
              photoURL={user.photoURL}
              seed={user.uid}
              size={64}
              online={online && !relation.blocked}
            />
            <div className="nc-contacts-hero-text">
              <div className="nc-contacts-hero-name">
                {relation.starred && !relation.blocked && (
                  <Star size={15} className="nc-contacts-star" fill="currentColor" />
                )}
                {name}
              </div>
              {relation.remark.trim() && (
                <div className="nc-contacts-hero-nick">昵称：{user.displayName}</div>
              )}
              <div className="nc-contacts-hero-handle">@{user.handle}</div>
              <div className={`nc-contacts-hero-seen${online ? ' is-online' : ''}`}>
                {relation.blocked ? '已加入黑名单' : formatLastSeen(user.lastSeenAt)}
              </div>
            </div>
          </SurfaceCard>

          {user.bio.trim() && (
            <SurfaceCard className="nc-contacts-bio" padding="md">
              {user.bio}
            </SurfaceCard>
          )}

          <Button
            variant="primary"
            size="lg"
            className="w-full"
            icon={<MessageCircle />}
            disabled={busy || relation.blocked}
            onClick={() => startChat(user.uid, relation.blocked)}
          >
            发消息
          </Button>
          {relation.blocked && (
            <p className="nc-contacts-hint">移出黑名单后可发消息</p>
          )}

          <SurfaceCard className="nc-contacts-actions" padding="sm">
            <div
              className={`nc-contacts-action${editingRemark ? ' is-editing' : ''}`}
              onClick={() => {
                if (editingRemark) return;
                setRemarkDraft(relation.remark);
                setEditingRemark(true);
              }}
            >
              <div className="nc-contacts-action-label">
                <Pencil size={15} />
                <span>备注</span>
              </div>
              {editingRemark ? (
                <div
                  className="nc-contacts-remark-edit"
                  onClick={(e) => e.stopPropagation()}
                >
                  <TextInput
                    size="md"
                    value={remarkDraft}
                    maxLength={40}
                    autoFocus
                    placeholder="添加备注名"
                    aria-label="备注"
                    clearLabel="清除备注"
                    onValueChange={setRemarkDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveRemark();
                      if (e.key === 'Escape') {
                        setEditingRemark(false);
                        setRemarkDraft(relation.remark);
                      }
                    }}
                  />
                  <div className="nc-contacts-remark-btns" style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    <Button variant="primary" size="sm" disabled={busy} onClick={() => void saveRemark()}>
                      保存
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditingRemark(false);
                        setRemarkDraft(relation.remark);
                      }}
                    >
                      取消
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="nc-contacts-action-value"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRemarkDraft(relation.remark);
                    setEditingRemark(true);
                  }}
                >
                  {relation.remark.trim() || '未设置'}
                </button>
              )}
            </div>

            <button
              type="button"
              className="nc-contacts-action"
              disabled={busy}
              onClick={() =>
                void applyPatch(
                  user.uid,
                  { starred: !relation.starred },
                  relation.starred ? '已取消星标朋友' : '已设为星标朋友'
                )
              }
            >
              <div className="nc-contacts-action-label">
                <Star size={15} fill={relation.starred ? 'currentColor' : 'none'} />
                <span>星标朋友</span>
              </div>
              <span className={`nc-contacts-switch${relation.starred ? ' is-on' : ''}`}>
                {relation.starred ? '已星标' : '未星标'}
              </span>
            </button>

            {confirmBlock && !relation.blocked ? (
              <div className="nc-contacts-confirm">
                <p>将「{name}」加入黑名单后，对方将无法给你发消息。确定加入？</p>
                <div className="nc-contacts-confirm-btns" style={{ display: 'flex', gap: 8 }}>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmBlock(false);
                      void applyPatch(user.uid, { blocked: true }, '已加入黑名单');
                    }}
                  >
                    加入黑名单
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setConfirmBlock(false)}>
                    取消
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className={`nc-contacts-action${relation.blocked ? '' : ' is-danger'}`}
                disabled={busy}
                onClick={() => {
                  if (relation.blocked) {
                    void applyPatch(user.uid, { blocked: false }, '已移出黑名单');
                  } else {
                    setConfirmBlock(true);
                  }
                }}
              >
                <div className="nc-contacts-action-label">
                  <Ban size={15} />
                  <span>{relation.blocked ? '移出黑名单' : '加入黑名单'}</span>
                </div>
              </button>
            )}
          </SurfaceCard>
        </div>
      </div>
    );
  }

  const searching = query.trim().length > 0;
  const empty = people.length === 0;

  return (
    <div className="nc-contacts">
      <header className="nc-contacts-head" style={{ justifyContent: 'space-between' }}>
        <h2 className="nc-contacts-title">通讯录</h2>
        <span className="nc-contacts-count">{regular.length} 位朋友</span>
      </header>

      <div className="nc-contacts-search" style={{ padding: '10px 14px 6px' }}>
        <TextInput
          size="md"
          type="search"
          value={query}
          onValueChange={setQuery}
          start={<Search />}
          placeholder="搜索姓名、用户名或备注"
          aria-label="搜索联系人"
          clearLabel="清除"
        />
      </div>

      {!searching && (
        <div className="nc-contacts-tabs" style={{ padding: '4px 14px 10px' }}>
          <SegmentedTabs<'all' | 'starred' | 'blocked'>
            aria-label="筛选联系人"
            value={listTab}
            onValueChange={setListTab}
            options={[
              { value: 'all', label: '全部' },
              { value: 'starred', label: '星标' },
              { value: 'blocked', label: '黑名单' },
            ]}
          />
        </div>
      )}

      <div className="nc-contacts-body">
        <div className="nc-contacts-scroll">
          {empty ? (
            <SurfaceCard className="nc-contacts-empty" padding="lg">
              {searching ? '无结果' : '暂无联系人'}
            </SurfaceCard>
          ) : searching ? (
            <section>
              <div className="nc-contacts-section">搜索结果</div>
              {people.map((row) =>
                renderRow(row, row.relation.blocked ? '黑名单' : undefined)
              )}
            </section>
          ) : listTab === 'starred' ? (
            starred.length === 0 ? (
              <SurfaceCard className="nc-contacts-empty" padding="lg">
                暂无星标朋友
              </SurfaceCard>
            ) : (
              <section id="nc-contacts-starred">
                <div className="nc-contacts-section">星标朋友</div>
                {starred.map((row) => renderRow(row))}
              </section>
            )
          ) : listTab === 'blocked' ? (
            blocked.length === 0 ? (
              <SurfaceCard className="nc-contacts-empty" padding="lg">
                暂无黑名单
              </SurfaceCard>
            ) : (
              <section id="nc-contacts-blocked">
                <div className="nc-contacts-section">黑名单</div>
                {blocked.map((row) => renderRow(row, '已拉黑'))}
              </section>
            )
          ) : (
            <>
              {starred.length > 0 && (
                <section id="nc-contacts-starred">
                  <div className="nc-contacts-section">星标朋友</div>
                  {starred.map((row) => renderRow(row))}
                </section>
              )}

              {grouped.map((group) => (
                <section key={group.letter} id={`nc-contacts-letter-${group.letter}`}>
                  <div className="nc-contacts-section">{group.letter}</div>
                  {group.rows.map((row) => renderRow(row))}
                </section>
              ))}

              {blocked.length > 0 && (
                <section id="nc-contacts-blocked">
                  <div className="nc-contacts-section">黑名单</div>
                  {blocked.map((row) => renderRow(row, '已拉黑'))}
                </section>
              )}
            </>
          )}
        </div>

        {!searching && !empty && listTab === 'all' && (
          <nav className="nc-contacts-index" aria-label="字母索引">
            {INDEX_LETTERS.map((letter) => {
              const enabled =
                letter === '星'
                  ? starred.length > 0
                  : grouped.some((g) => g.letter === letter);
              return (
                <button
                  key={letter}
                  type="button"
                  disabled={!enabled}
                  onClick={() => jumpTo(letter)}
                >
                  {letter}
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
