import React, { useEffect, useMemo, useState } from 'react';
import { BellOff, Copy, Link2, Megaphone, Pin, Shield, Timer, UserPlus, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { Switch } from '@/components/liquid-glass/controls/Switch';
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
  theme = 'light',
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
    <aside className="nc-drawer">
      <div className="nc-topbar">
        <span className="nc-drawer-title">信息</span>
        <GlassButton
          size="lg"
          surface="liquid"
          className="w-12 !px-0"
          onClick={onClose}
          aria-label="关闭"
        >
          <X />
        </GlassButton>
      </div>

      <div className="nc-drawer-scroll">
        <div className="nc-drawer-profile">
          <Avatar
            name={title}
            photoURL={peer?.photoURL}
            seed={peerUid || conv.id}
            size={76}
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

        <GlassCard surface="liquid" className="nc-section-card">
          <div className="nc-row-between">
            <span className="nc-drawer-row-label">
              <Pin size={15} /> 置顶
            </span>
            <Switch
              label=""
              size="lg"
              theme={theme}
              color={theme === 'dark' ? '#2f95ff' : '#007aff'}
              checked={!!myConvState?.isPinned}
              onChange={() => onTogglePin()}
            />
          </div>
          <div className="nc-row-between">
            <span className="nc-drawer-row-label">
              <BellOff size={15} /> 静音
            </span>
            <Switch
              label=""
              size="lg"
              theme={theme}
              color={theme === 'dark' ? '#2f95ff' : '#007aff'}
              checked={!!myConvState?.isMuted}
              onChange={() => onToggleMute()}
            />
          </div>
          <div className="nc-drawer-select">
            <GlassSelect
              surface="liquid"
              label={
                <span className="nc-drawer-row-label">
                  <Timer size={14} /> 阅后即焚
                </span>
              }
              value={String(conv.disappearingTtlSeconds)}
              onValueChange={(val) => {
                if (val !== null) onChangeDisappearing(Number(val) as DisappearingTtl);
              }}
              options={[
                { value: '0', label: '关闭' },
                { value: '60', label: '1 分钟' },
                { value: '86400', label: '24 小时' },
                { value: '604800', label: '7 天' },
              ]}
              className="w-full"
            />
          </div>
        </GlassCard>

        {groupLike && (
          <GlassCard surface="liquid" className="nc-section-card nc-announce-card">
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
                  <div className="nc-announce-actions">
                    <GlassButton
                      size="lg"
                      surface="liquid"
                      disabled={savingAnnouncement}
                      onClick={() => {
                        setEditingAnnouncement(false);
                        setAnnouncementDraft(announcementText);
                      }}
                    >
                      取消
                    </GlassButton>
                    <GlassButton
                      size="lg"
                      surface="liquid"
                      material="tinted"
                      className="bg-[#007aff] text-white dark:bg-[#2f95ff]"
                      disabled={savingAnnouncement}
                      onClick={handleSaveAnnouncement}
                    >
                      {savingAnnouncement ? '保存中...' : '发布'}
                    </GlassButton>
                  </div>
                </div>
              </>
            ) : announcementText ? (
              <div className="nc-announce-body">{announcementText}</div>
            ) : (
              <div className="nc-announce-empty">暂无公告</div>
            )}
          </GlassCard>
        )}

        {groupLike && (
          <GlassCard surface="liquid" className="nc-section-card">
            <div className="nc-row-between">
              <span className="nc-section-title">邀请链接</span>
              <GlassButton
                size="lg"
                surface="liquid"
                icon={<Link2 />}
                iconPosition="start"
                disabled={creatingInvite}
                onClick={handleCreateInvite}
              >
                {creatingInvite ? '生成中...' : inviteUrl ? '重新生成' : '生成'}
              </GlassButton>
            </div>
            {inviteUrl ? (
              <>
                <div className="nc-invite-url">{inviteUrl}</div>
                <div className="nc-invite-actions">
                  <GlassButton
                    size="lg"
                    surface="liquid"
                    icon={<Copy />}
                    iconPosition="start"
                    onClick={handleCopyInvite}
                  >
                    复制链接
                  </GlassButton>
                </div>
              </>
            ) : (
              <div className="nc-announce-empty">生成后可复制给好友加入</div>
            )}
          </GlassCard>
        )}

        {adminError && <div className="nc-group-error">{adminError}</div>}

        {groupLike && (
          <GlassCard surface="liquid" className="nc-section-card">
            <div className="nc-row-between">
              <span className="nc-section-title">
                {conv.type === 'channel' ? '订阅者' : '成员'} ({conv.memberIds.length})
              </span>
              {conv.type === 'group' && nonMembers.length > 0 && (
                <GlassButton
                  size="lg"
                  surface="liquid"
                  icon={<UserPlus />}
                  iconPosition="start"
                  onClick={() => setAddingMember((s) => !s)}
                >
                  添加
                </GlassButton>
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
                          <GlassButton
                            size="lg"
                            surface="liquid"
                            disabled={roleBusyUid === uid}
                            onClick={() => handleSetRole(uid, 'member')}
                          >
                            取消管理
                          </GlassButton>
                        ) : (
                          <GlassButton
                            size="lg"
                            surface="liquid"
                            icon={<Shield />}
                            iconPosition="start"
                            disabled={roleBusyUid === uid}
                            onClick={() => handleSetRole(uid, 'admin')}
                          >
                            设为管理
                          </GlassButton>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </GlassCard>
        )}

        <GlassCard surface="liquid" className="nc-section-card">
          <div className="nc-section-title">图片 ({imageThumbs.length})</div>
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
        </GlassCard>
      </div>
    </aside>
  );
}
