import { useEffect, useMemo, useState } from 'react';
import { BellOff, Copy, Link2, Megaphone, Pin, Shield, Timer, UserPlus, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { Button, IconButton, SurfaceCard, ToggleSwitch } from './ui';
import { api } from '../lib/api';
import { fetchMediaDataUrl } from '../lib/media';
import { createInvite, setAnnouncement, setMemberRole } from '../lib/plusApi';
import { formatLastSeen } from '../lib/utils';
import type {
  ChatMessage,
  Conversation,
  ConversationMember,
  DisappearingTtl,
  UserConvState,
  UserProfile,
} from '../types/chat';
import '../styles/group.css';

type MemberRole = ConversationMember['role'];

interface InfoDrawerProps {
  conv: Conversation;
  myConvState?: UserConvState;
  currentUser: UserProfile;
  usersById: Record<string, UserProfile>;
  messages: ChatMessage[];
  members?: Record<string, ConversationMember>;
  theme?: 'light' | 'dark';
  onClose: () => void;
  onTogglePin: () => void;
  onToggleMute: () => void;
  onChangeDisappearing: (ttl: DisappearingTtl) => void;
  onAddGroupMember: (user: UserProfile) => void;
  onOpenImage: (url: string, fileName: string) => void;
  onNotify: (msg: string) => void;
}

function isGroupLike(type: Conversation['type']): boolean {
  return type === 'group' || type === 'channel';
}

function roleLabel(role: MemberRole, convType: Conversation['type']): string {
  if (role === 'owner') return convType === 'channel' ? '频道主' : '群主';
  if (role === 'admin') return '管理员';
  return convType === 'channel' ? '订阅者' : '成员';
}

function resolveRole(
  uid: string,
  conv: Conversation,
  members: Record<string, ConversationMember>
): MemberRole {
  const role = members[uid]?.role;
  if (role === 'owner' || role === 'admin' || role === 'member') return role;
  if (uid === conv.createdBy) return 'owner';
  return 'member';
}

function absoluteInviteUrl(url: string, code: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const path = url || `/?join=${code}`;
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path.startsWith('/') ? path : `/${path}`}`;
}

export function InfoDrawer({
  conv,
  myConvState,
  currentUser,
  usersById,
  messages,
  members,
  onClose,
  onTogglePin,
  onToggleMute,
  onChangeDisappearing,
  onAddGroupMember,
  onOpenImage,
  onNotify,
}: InfoDrawerProps) {
  const [imageThumbs, setImageThumbs] = useState<{ id: string; url: string; fileName: string }[]>([]);
  const [addingMember, setAddingMember] = useState(false);
  const [fetchedMembers, setFetchedMembers] = useState<Record<string, ConversationMember>>({});
  const [roleOverrides, setRoleOverrides] = useState<Record<string, MemberRole>>({});
  const [announcementText, setAnnouncementText] = useState(conv.announcement || '');
  const [announcementDraft, setAnnouncementDraft] = useState(conv.announcement || '');
  const [editingAnnouncement, setEditingAnnouncement] = useState(false);
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [roleBusyUid, setRoleBusyUid] = useState<string | null>(null);
  const [adminError, setAdminError] = useState('');

  const peerUid =
    conv.type === 'direct' ? conv.memberIds.find((id) => id !== currentUser.uid) : undefined;
  const peer = peerUid ? usersById[peerUid] : undefined;
  const groupLike = isGroupLike(conv.type);

  const title =
    conv.type === 'saved'
      ? '文件助手'
      : conv.type === 'group'
        ? conv.title || '群聊'
        : conv.type === 'channel'
          ? conv.title || '频道'
          : peer?.displayName || '联系人';

  const mediaMessages = messages.filter((m) => !m.deletedAt && m.type === 'image' && m.mediaId);

  const membersMap = useMemo(() => {
    const base = members || fetchedMembers;
    if (Object.keys(roleOverrides).length === 0) return base;
    const next = { ...base };
    for (const [uid, role] of Object.entries(roleOverrides)) {
      const existing = next[uid];
      next[uid] = existing
        ? { ...existing, role }
        : {
            uid,
            role,
            lastDeliveredSeq: 0,
            lastReadSeq: 0,
            typingAt: null,
            joinedAt: null,
          };
    }
    return next;
  }, [members, fetchedMembers, roleOverrides]);

  const myRole = resolveRole(currentUser.uid, conv, membersMap);
  const canEditAnnouncement = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';

  useEffect(() => {
    let active = true;
    const recent = mediaMessages.slice(-12).reverse();
    Promise.all(
      recent.map(async (m) => {
        const url = await fetchMediaDataUrl(conv.id, m.mediaId!);
        return url ? { id: m.id, url, fileName: m.mediaMeta?.fileName || 'image.webp' } : null;
      })
    ).then((res) => {
      if (active) {
        setImageThumbs(res.filter((item): item is NonNullable<typeof item> => item !== null));
      }
    });
    return () => {
      active = false;
    };
  }, [conv.id, mediaMessages.length]);

  useEffect(() => {
    setAddingMember(false);
    setRoleOverrides({});
    setInviteUrl('');
    setAdminError('');
    setEditingAnnouncement(false);
    setAnnouncementText(conv.announcement || '');
    setAnnouncementDraft(conv.announcement || '');
  }, [conv.id]);

  useEffect(() => {
    if (!editingAnnouncement) {
      setAnnouncementText(conv.announcement || '');
      setAnnouncementDraft(conv.announcement || '');
    }
  }, [conv.announcement, editingAnnouncement]);

  useEffect(() => {
    if (!groupLike || members) return;
    let active = true;
    api<{ members?: Record<string, ConversationMember> }>(
      `/api/conversations/${encodeURIComponent(conv.id)}/messages`
    )
      .then((data) => {
        if (active && data.members) setFetchedMembers(data.members);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [conv.id, groupLike, members]);

  const nonMembers = Object.values(usersById).filter((u) => !conv.memberIds.includes(u.uid));

  const sortedMemberIds = useMemo(() => {
    const rank = (uid: string) => {
      const role = resolveRole(uid, conv, membersMap);
      if (role === 'owner') return 0;
      if (role === 'admin') return 1;
      return 2;
    };
    return [...conv.memberIds].sort((a, b) => rank(a) - rank(b));
  }, [conv, membersMap]);

  const handleSaveAnnouncement = async () => {
    setSavingAnnouncement(true);
    setAdminError('');
    try {
      const next = announcementDraft.trim().slice(0, 500);
      const result = await setAnnouncement(conv.id, next);
      const saved = result.conversation?.announcement ?? next;
      setAnnouncementText(saved);
      setAnnouncementDraft(saved);
      setEditingAnnouncement(false);
      onNotify(saved ? '已更新公告' : '已清空公告');
    } catch (err) {
      const message = err instanceof Error ? err.message : '公告保存失败';
      setAdminError(message);
      onNotify(message);
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const handleCreateInvite = async () => {
    setCreatingInvite(true);
    setAdminError('');
    try {
      const result = await createInvite(conv.id);
      const url = absoluteInviteUrl(result.url, result.code);
      setInviteUrl(url);
      onNotify('已生成邀请链接');
    } catch (err) {
      const message = err instanceof Error ? err.message : '邀请链接生成失败';
      setAdminError(message);
      onNotify(message);
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      onNotify('已复制邀请链接');
    } catch {
      onNotify('复制失败');
    }
  };

  const handleSetRole = async (uid: string, role: 'admin' | 'member') => {
    setRoleBusyUid(uid);
    setAdminError('');
    try {
      await setMemberRole(conv.id, uid, role);
      setRoleOverrides((prev) => ({ ...prev, [uid]: role }));
      onNotify(role === 'admin' ? '已设为管理员' : '已取消管理员');
    } catch (err) {
      const message = err instanceof Error ? err.message : '角色更新失败';
      setAdminError(message);
      onNotify(message);
    } finally {
      setRoleBusyUid(null);
    }
  };

  return (
    <aside className="nc-drawer nc-info-drawer">
      <div className="nc-topbar" style={{ borderBottom: '1px solid var(--border)', padding: '0 12px 0 16px', height: 52 }}>
        <span className="nc-drawer-title" style={{ fontSize: 15, fontWeight: 600 }}>对话信息</span>
        <IconButton onClick={onClose} aria-label="关闭">
          <X />
        </IconButton>
      </div>

      <div className="nc-drawer-scroll" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="nc-drawer-profile">
          <Avatar
            name={title}
            photoURL={peer?.photoURL}
            seed={peerUid || conv.id}
            size={68}
            variant={conv.type === 'saved' ? 'saved' : groupLike ? 'group' : 'user'}
          />
          <div className="nc-drawer-profile-name">{title}</div>
          {peer && (
            <button
              type="button"
              className="nc-copy-handle"
              onClick={() => {
                navigator.clipboard.writeText(`@${peer.handle}`);
                onNotify(`已复制 @${peer.handle}`);
              }}
            >
              <span>@{peer.handle}</span>
              <Copy size={13} />
            </button>
          )}
          <div className="nc-drawer-profile-meta">
            {conv.type === 'saved'
              ? '仅自己可见'
              : conv.type === 'group'
                ? `${conv.memberIds.length} 人`
                : conv.type === 'channel'
                  ? `${conv.memberIds.length} 位订阅者`
                  : peer?.bio || formatLastSeen(peer?.lastSeenAt)}
          </div>
        </div>

        <SurfaceCard className="nc-section-card" padding="sm">
          <ToggleSwitch
            label="置顶对话"
            checked={!!myConvState?.isPinned}
            onChange={() => onTogglePin()}
          />
          <ToggleSwitch
            label="静音通知"
            checked={!!myConvState?.isMuted}
            onChange={() => onToggleMute()}
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, marginTop: 4, borderTop: '0.5px solid var(--separator)' }}>
            <span className="nc-drawer-row-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
              <Timer size={14} /> 阅后即焚
            </span>
            <select
              className="nc-native-select"
              aria-label="阅后即焚"
              value={String(conv.disappearingTtlSeconds)}
              onChange={(e) => onChangeDisappearing(Number(e.target.value) as DisappearingTtl)}
            >
              <option value="0">关闭</option>
              <option value="60">1 分钟</option>
              <option value="86400">24 小时</option>
              <option value="604800">7 天</option>
            </select>
          </div>
        </SurfaceCard>

        {groupLike && (
          <SurfaceCard className="nc-section-card nc-announce-card" padding="md">
            <div className="nc-announce-head">
              <span className="nc-announce-label">
                <Megaphone size={14} /> {conv.type === 'channel' ? '频道公告' : '群公告'}
              </span>
              {canEditAnnouncement && !editingAnnouncement && (
                <button
                  type="button"
                  className="nc-text-btn"
                  onClick={() => {
                    setAnnouncementDraft(announcementText);
                    setEditingAnnouncement(true);
                    setAdminError('');
                  }}
                >
                  编辑
                </button>
              )}
            </div>

            {editingAnnouncement ? (
              <>
                <textarea
                  className="nc-announce-editor"
                  value={announcementDraft}
                  maxLength={500}
                  placeholder="填写公告内容"
                  onChange={(e) => setAnnouncementDraft(e.target.value)}
                />
                <div className="nc-announce-meta">
                  <span>{announcementDraft.trim().length}/500</span>
                  <div className="nc-announce-actions" style={{ display: 'flex', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={savingAnnouncement}
                      onClick={() => {
                        setEditingAnnouncement(false);
                        setAnnouncementDraft(announcementText);
                      }}
                    >
                      取消
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={savingAnnouncement}
                      onClick={handleSaveAnnouncement}
                    >
                      {savingAnnouncement ? '保存中…' : '发布'}
                    </Button>
                  </div>
                </div>
              </>
            ) : announcementText ? (
              <div className="nc-announce-body">{announcementText}</div>
            ) : (
              <div className="nc-announce-empty">暂无公告</div>
            )}
          </SurfaceCard>
        )}

        {groupLike && (
          <SurfaceCard className="nc-section-card" padding="md">
            <div className="nc-row-between">
              <span className="nc-section-title">邀请链接</span>
              <Button
                size="sm"
                variant="secondary"
                icon={<Link2 />}
                disabled={creatingInvite}
                onClick={handleCreateInvite}
              >
                {creatingInvite ? '生成中…' : inviteUrl ? '重新生成' : '生成'}
              </Button>
            </div>
            {inviteUrl ? (
              <>
                <div className="nc-invite-url">{inviteUrl}</div>
                <div className="nc-invite-actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Copy />}
                    onClick={handleCopyInvite}
                  >
                    复制链接
                  </Button>
                </div>
              </>
            ) : (
              <div className="nc-announce-empty">生成后可复制给好友加入</div>
            )}
          </SurfaceCard>
        )}

        {adminError && <div className="nc-group-error">{adminError}</div>}

        {groupLike && (
          <SurfaceCard className="nc-section-card" padding="md">
            <div className="nc-row-between">
              <span className="nc-section-title">
                {conv.type === 'channel' ? '订阅者' : '成员'} ({conv.memberIds.length})
              </span>
              {conv.type === 'group' && nonMembers.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<UserPlus />}
                  onClick={() => setAddingMember((s) => !s)}
                >
                  添加
                </Button>
              )}
            </div>

            {conv.type === 'group' && addingMember && nonMembers.length > 0 && (
              <div className="nc-add-member-list">
                {nonMembers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    className="nc-ctx-item"
                    onClick={() => {
                      onAddGroupMember(u);
                      setAddingMember(false);
                    }}
                  >
                    <Avatar name={u.displayName} photoURL={u.photoURL} seed={u.uid} size={28} />
                    <span>{u.displayName}</span>
                    <span className="nc-add-member-handle">@{u.handle}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="nc-member-list">
              {sortedMemberIds.map((uid) => {
                const u = usersById[uid];
                const role = resolveRole(uid, conv, membersMap);
                const canManage = isOwner && uid !== currentUser.uid && role !== 'owner';
                return (
                  <div key={uid} className="nc-member-row">
                    <Avatar
                      name={u?.displayName || '成员'}
                      photoURL={u?.photoURL}
                      seed={uid}
                      size={32}
                    />
                    <div className="nc-member-main">
                      <div className="nc-member-name">
                        <span>
                          {u?.displayName || '成员'} {uid === currentUser.uid ? '（我）' : ''}
                        </span>
                        <span className={`nc-role-badge ${role}`}>{roleLabel(role, conv.type)}</span>
                      </div>
                      {u && <div className="nc-member-handle">@{u.handle}</div>}
                    </div>
                    {canManage && (
                      <div className="nc-member-actions">
                        {role === 'admin' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={roleBusyUid === uid}
                            onClick={() => handleSetRole(uid, 'member')}
                          >
                            取消管理
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Shield />}
                            disabled={roleBusyUid === uid}
                            onClick={() => handleSetRole(uid, 'admin')}
                          >
                            设为管理
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SurfaceCard>
        )}

        <SurfaceCard className="nc-section-card" padding="md">
          <div className="nc-section-title" style={{ marginBottom: 8 }}>图片 ({imageThumbs.length})</div>
          {imageThumbs.length === 0 ? (
            <div className="nc-drawer-empty">暂无图片</div>
          ) : (
            <div className="nc-media-grid">
              {imageThumbs.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className="nc-media-thumb"
                  onClick={() => onOpenImage(img.url, img.fileName)}
                >
                  <img src={img.url} alt={img.fileName} />
                </button>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </aside>
  );
}
