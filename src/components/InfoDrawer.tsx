import React, { useEffect, useState } from 'react';
import { BellOff, Copy, Pin, Timer, UserPlus, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { fetchMediaDataUrl } from '../lib/media';
import { formatLastSeen } from '../lib/utils';
import type {
  ChatMessage,
  Conversation,
  DisappearingTtl,
  UserConvState,
  UserProfile,
} from '../types/chat';

interface InfoDrawerProps {
  conv: Conversation;
  myConvState?: UserConvState;
  currentUser: UserProfile;
  usersById: Record<string, UserProfile>;
  messages: ChatMessage[];
  theme?: 'light' | 'dark';
  onClose: () => void;
  onTogglePin: () => void;
  onToggleMute: () => void;
  onChangeDisappearing: (ttl: DisappearingTtl) => void;
  onAddGroupMember: (user: UserProfile) => void;
  onOpenImage: (url: string, fileName: string) => void;
  onNotify: (msg: string) => void;
}

export function InfoDrawer({
  conv,
  myConvState,
  currentUser,
  usersById,
  messages,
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

  const peerUid =
    conv.type === 'direct' ? conv.memberIds.find((id) => id !== currentUser.uid) : undefined;
  const peer = peerUid ? usersById[peerUid] : undefined;

  const title =
    conv.type === 'saved'
      ? '文件助手'
      : conv.type === 'group'
        ? conv.title || '群聊'
        : peer?.displayName || '联系人';

  const mediaMessages = messages.filter((m) => !m.deletedAt && m.type === 'image' && m.mediaId);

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

  const nonMembers = Object.values(usersById).filter((u) => !conv.memberIds.includes(u.uid));

  return (
    <aside className="nc-drawer">
      <div className="nc-topbar">
        <span style={{ fontWeight: 600, fontSize: 15 }}>信息</span>
        <GlassButton size="sm" className="w-8 !px-0" onClick={onClose} aria-label="关闭">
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
            variant={conv.type === 'saved' ? 'saved' : conv.type === 'group' ? 'group' : 'user'}
          />
          <div style={{ fontSize: 17, fontWeight: 600, marginTop: 4 }}>{title}</div>
          {peer && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(`@${peer.handle}`);
                onNotify(`已复制 @${peer.handle}`);
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--accent)',
                fontSize: 13.5,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span>@{peer.handle}</span>
              <Copy size={13} />
            </button>
          )}
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            {conv.type === 'saved'
              ? '仅自己可见'
              : conv.type === 'group'
                ? `${conv.memberIds.length} 人`
                : peer?.bio || formatLastSeen(peer?.lastSeenAt)}
          </div>
        </div>

        <div className="nc-section-card">
          <div className="nc-row-between">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Pin size={15} /> 置顶
            </span>
            <Switch
              label=""
              size="md"
              theme={theme}
              color={theme === 'dark' ? '#2f95ff' : '#007aff'}
              checked={!!myConvState?.isPinned}
              onChange={() => onTogglePin()}
            />
          </div>
          <div className="nc-row-between">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <BellOff size={15} /> 静音
            </span>
            <Switch
              label=""
              size="md"
              theme={theme}
              color={theme === 'dark' ? '#2f95ff' : '#007aff'}
              checked={!!myConvState?.isMuted}
              onChange={() => onToggleMute()}
            />
          </div>
          <div style={{ paddingTop: 4 }}>
            <GlassSelect
              label={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
        </div>

        {conv.type === 'group' && (
          <div className="nc-section-card">
            <div className="nc-row-between">
              <span className="nc-section-title">成员 ({conv.memberIds.length})</span>
              {nonMembers.length > 0 && (
                <GlassButton
                  size="sm"
                  icon={<UserPlus />}
                  iconPosition="start"
                  onClick={() => setAddingMember((s) => !s)}
                >
                  添加
                </GlassButton>
              )}
            </div>

            {addingMember && nonMembers.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>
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
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>
                      @{u.handle}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {conv.memberIds.map((uid) => {
                const u = usersById[uid];
                return (
                  <div key={uid} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Avatar
                      name={u?.displayName || '成员'}
                      photoURL={u?.photoURL}
                      seed={uid}
                      size={32}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 500 }}>
                        {u?.displayName || '成员'} {uid === currentUser.uid ? '（我）' : ''}
                      </div>
                      {u && (
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>@{u.handle}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="nc-section-card">
          <div className="nc-section-title">图片 ({imageThumbs.length})</div>
          {imageThumbs.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>暂无图片</div>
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
        </div>
      </div>
    </aside>
  );
}
