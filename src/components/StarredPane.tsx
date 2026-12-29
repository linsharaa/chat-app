import React, { useMemo } from 'react';
import type { JSX } from 'react';
import { ArrowLeft, Star } from 'lucide-react';
import { formatSidebarTime } from '../lib/utils';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import type { Conversation, StarredMessage, UserProfile } from '../types/chat';
import '../styles/starred.css';

function conversationTitle(
  conv: Conversation | undefined,
  currentUid?: string,
  usersById?: Record<string, UserProfile>
): string {
  if (!conv) return '未知对话';
  if (conv.type === 'saved') return '文件助手';
  if (conv.type === 'group') return conv.title || '群聊';
  if (conv.type === 'channel') return conv.title || '频道';
  const peerUid = currentUid ? conv.memberIds.find((id) => id !== currentUid) : undefined;
  return (peerUid && usersById?.[peerUid]?.displayName) || conv.title || '私聊';
}

export function StarredPane(props: {
  stars: StarredMessage[];
  conversations: Conversation[];
  currentUid?: string;
  usersById?: Record<string, UserProfile>;
  onOpen: (conversationId: string, messageId: string) => void;
  onClose?: () => void;
}): JSX.Element {
  const { stars, conversations, currentUid, usersById, onOpen, onClose } = props;

  const convById = useMemo(() => {
    const map = new Map<string, Conversation>();
    for (const conv of conversations) map.set(conv.id, conv);
    return map;
  }, [conversations]);

  const items = useMemo(
    () => [...stars].sort((a, b) => (b.starredAt || 0) - (a.starredAt || 0)),
    [stars]
  );

  return (
    <section className="nc-starred-pane" aria-label="收藏消息">
      <header className="nc-starred-header">
        {onClose && (
          <GlassButton
            type="button"
            size="lg"
            surface="liquid"
            className="nc-starred-back w-12 !px-0"
            onClick={onClose}
            aria-label="返回"
          >
            <ArrowLeft />
          </GlassButton>
        )}
        <span className="nc-starred-header-icon" aria-hidden="true">
          <Star size={16} fill="currentColor" />
        </span>
        <h2 className="nc-starred-title">收藏</h2>
        <span className="nc-starred-count">{items.length}</span>
      </header>

      <div className="nc-starred-list nc-pane-scroll">
        {items.length === 0 ? (
          <GlassCard surface="liquid" className="nc-starred-empty rounded-[24px]">
            <span className="nc-starred-empty-icon" aria-hidden="true">
              <Star size={26} />
            </span>
            <p>暂无收藏消息</p>
            <span>在消息上长按或右键，选择「收藏」</span>
          </GlassCard>
        ) : (
          items.map((star) => {
            const title = conversationTitle(convById.get(star.conversationId), currentUid, usersById);
            const preview = star.preview?.trim() || '消息';
            return (
              <GlassCard
                key={`${star.conversationId}:${star.messageId}`}
                surface="liquid"
                className="nc-starred-row rounded-[20px]"
                role="button"
                tabIndex={0}
                onClick={() => onOpen(star.conversationId, star.messageId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(star.conversationId, star.messageId);
                  }
                }}
              >
                <span className="nc-starred-icon" aria-hidden="true">
                  <Star size={16} fill="currentColor" />
                </span>
                <span className="nc-starred-body">
                  <span className="nc-starred-top">
                    <span className="nc-starred-conv">{title}</span>
                    <span className="nc-starred-time">{formatSidebarTime(star.starredAt)}</span>
                  </span>
                  <span className="nc-starred-preview">{preview}</span>
                </span>
              </GlassCard>
            );
          })
        )}
      </div>
    </section>
  );
}
