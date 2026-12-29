import React, { useEffect, useState } from 'react';
import {
  Ban,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Forward,
  MoreHorizontal,
  Reply,
  Timer,
} from 'lucide-react';
import { fetchMediaDataUrl } from '../lib/media';
import { RichMessageText } from '../lib/markdown';
import { formatBytes, formatClock, getAvatarColor } from '../lib/utils';
import { Avatar } from './Avatar';
import { VoiceBubble } from './VoiceBubble';
import type { ChatMessage, UserProfile } from '../types/chat';

interface MessageBubbleProps {
  message: ChatMessage;
  isOwn: boolean;
  isGroup: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  senderProfile?: UserProfile;
  receiptState: 'pending' | 'sent' | 'delivered' | 'read' | 'none';
  highlighted: boolean;
  searchQuery?: string;
  recalledText?: string;
  onReedit?: (text: string) => void;
  onQuickReply: (msg: ChatMessage) => void;
  onOpenContextMenu: (e: React.MouseEvent, msg: ChatMessage) => void;
  onJumpToMessage: (msgId: string) => void;
  onToggleReaction: (msg: ChatMessage, emoji: string) => void;
  onOpenImage: (url: string, fileName: string) => void;
  currentUid: string;
}

export function MessageBubble({
  message,
  isOwn,
  isGroup,
  isFirstInGroup,
  isLastInGroup,
  senderProfile,
  receiptState,
  highlighted,
  searchQuery,
  recalledText,
  onReedit,
  onQuickReply,
  onOpenContextMenu,
  onJumpToMessage,
  onToggleReaction,
  onOpenImage,
  currentUid,
}: MessageBubbleProps) {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!message.mediaId || message.deletedAt || message.type === 'voice') return;
    fetchMediaDataUrl(message.conversationId, message.mediaId)
      .then((url) => {
        if (active) setMediaUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [message.conversationId, message.mediaId, message.deletedAt, message.type]);

  if (message.type === 'system') {
    return <div className="nc-system-pill">{message.content}</div>;
  }

  const isDeleted = !!message.deletedAt;
  const isImageOnly = !isDeleted && message.type === 'image' && !message.content;
  const reactionEntries = Object.entries(message.reactions || {}).filter(
    ([, uids]) => Array.isArray(uids) && uids.length > 0
  );

  const renderCheck = () => {
    if (!isOwn || receiptState === 'none') return null;
    if (receiptState === 'pending') {
      return <Clock size={12} className="nc-check-default" aria-label="发送中" />;
    }
    if (receiptState === 'sent') {
      return <Check size={14} className="nc-check-default" aria-label="已发送" />;
    }
    if (receiptState === 'delivered') {
      return <CheckCheck size={14} className="nc-check-default" aria-label="已送达" />;
    }
    return <CheckCheck size={14} className="nc-check-read" aria-label="已读" />;
  };

  const hasWideMeta = !!message.editedAt || message.isSilent || !!message.expiresAt;

  return (
    <div
      id={`msg-${message.id}`}
      className={`nc-msg-row ${isOwn ? 'out' : 'in'} ${isFirstInGroup ? 'new-group' : ''} ${
        isLastInGroup ? 'has-tail' : ''
      } ${highlighted ? 'highlighted' : ''}`}
    >
      {isGroup && !isOwn && (
        <div className="nc-msg-avatar-slot">
          {isLastInGroup && (
            <Avatar
              name={senderProfile?.displayName || '成员'}
              photoURL={senderProfile?.photoURL}
              seed={message.senderId}
              size={30}
            />
          )}
        </div>
      )}

      <div className="nc-msg-stack">
        <div
          className={`nc-bubble ${isImageOnly ? 'media-only' : ''}`}
          onDoubleClick={(e) => {
            if (isDeleted) return;
            if ((e.target as HTMLElement).closest('a,button,img,code')) return;
            onQuickReply(message);
          }}
          onContextMenu={(e) => {
            if (isDeleted) return;
            e.preventDefault();
            onOpenContextMenu(e, message);
          }}
        >
          {isLastInGroup && (
            <svg className="nc-tail" viewBox="0 0 9 16" aria-hidden="true">
              {isOwn ? (
                <path fill="currentColor" d="M0 0v16h8.5C4.2 14.3 1.4 9.5 0 0z" />
              ) : (
                <path fill="currentColor" d="M9 0v16H.5C4.8 14.3 7.6 9.5 9 0z" />
              )}
            </svg>
          )}

          {isGroup && !isOwn && isFirstInGroup && (
            <div className="nc-sender-name" style={{ color: getAvatarColor(message.senderId) }}>
              {senderProfile?.displayName || '群成员'}
            </div>
          )}

          {!isDeleted && message.forwardedFrom && (
            <div className="nc-forwarded-tag">
              <Forward size={12} />
              <span>转发自 {message.forwardedFrom}</span>
            </div>
          )}

          {!isDeleted && message.replyTo && (
            <div
              className="nc-quote-box"
              onClick={() => onJumpToMessage(message.replyTo!.messageId)}
              style={{ borderLeftColor: getAvatarColor(message.replyTo.senderId) }}
            >
              <div
                className="nc-quote-author"
                style={{ color: getAvatarColor(message.replyTo.senderId) }}
              >
                {message.replyTo.senderName}
              </div>
              <div className="nc-quote-text">{message.replyTo.preview}</div>
            </div>
          )}

          {isDeleted ? (
            <div className="nc-deleted-text">
              <Ban size={13} />
              <span>已撤回</span>
              {isOwn && recalledText && onReedit && (
                <button
                  type="button"
                  className="nc-reedit-btn"
                  onClick={() => onReedit(recalledText)}
                >
                  编辑
                </button>
              )}
              <span className="nc-meta-spacer" />
            </div>
          ) : (
            <>
              {message.type === 'image' && (
                <div
                  className="nc-img-wrap"
                  onClick={() =>
                    mediaUrl && onOpenImage(mediaUrl, message.mediaMeta?.fileName || 'image.webp')
                  }
                >
                  {mediaUrl ? (
                    <img src={mediaUrl} alt={message.content || '图片'} />
                  ) : (
                    <div
                      style={{
                        height: 180,
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 12.5,
                        color: 'var(--text-muted)',
                      }}
                    >
                      加载中...
                    </div>
                  )}
                </div>
              )}

              {message.type === 'file' && (
                <a
                  className="nc-file-card"
                  href={mediaUrl || undefined}
                  download={message.mediaMeta?.fileName || 'file'}
                  onClick={(e) => {
                    if (!mediaUrl) e.preventDefault();
                  }}
                >
                  <span className="nc-file-icon">
                    <FileText size={19} />
                  </span>
                  <span className="nc-file-info">
                    <div className="nc-file-name">{message.mediaMeta?.fileName || '附件'}</div>
                    <div className="nc-file-size">
                      {formatBytes(message.mediaMeta?.sizeBytes || 0)}
                    </div>
                  </span>
                </a>
              )}

              {message.type === 'voice' && (
                <VoiceBubble
                  convId={message.conversationId}
                  mediaId={message.mediaId}
                  durationSec={message.mediaMeta?.durationSec || 1}
                  waveform={message.mediaMeta?.waveform}
                />
              )}

              {message.content && (
                <div className={`nc-bubble-text ${message.type === 'image' ? 'nc-img-caption' : ''}`}>
                  <RichMessageText text={message.content} highlightQuery={searchQuery} />
                  <span className={`nc-meta-spacer ${hasWideMeta ? 'wide' : ''}`} />
                </div>
              )}

              {!message.content && message.type === 'file' && <div style={{ height: 14 }} />}
            </>
          )}

          <span className={`nc-bubble-meta ${isImageOnly ? 'on-image' : ''}`}>
            {!isDeleted && message.expiresAt && <Timer size={11} aria-label="阅后即焚" />}
            {!isDeleted && message.isSilent && <BellOff size={11} aria-label="静音" />}
            {!isDeleted && message.editedAt && <span>已编辑</span>}
            <span>{formatClock(message.createdAt)}</span>
            {renderCheck()}
          </span>
        </div>

        {!isDeleted && reactionEntries.length > 0 && (
          <div className="nc-reactions-row">
            {reactionEntries.map(([emoji, uids]) => {
              const mine = uids.includes(currentUid);
              return (
                <button
                  key={emoji}
                  type="button"
                  className={`nc-reaction-chip ${mine ? 'mine' : ''}`}
                  onClick={() => onToggleReaction(message, emoji)}
                >
                  <span>{emoji}</span>
                  {uids.length > 1 && <span>{uids.length}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!isDeleted && (
        <div className="nc-quick-actions" aria-label="快捷操作">
          <button
            type="button"
            className="nc-qa-btn"
            title="赞"
            onClick={() => onToggleReaction(message, '👍')}
          >
            👍
          </button>
          <button
            type="button"
            className="nc-qa-btn"
            title="喜欢"
            onClick={() => onToggleReaction(message, '❤️')}
          >
            ❤️
          </button>
          <button
            type="button"
            className="nc-qa-btn"
            title="回复"
            onClick={() => onQuickReply(message)}
          >
            <Reply size={14} />
          </button>
          <button
            type="button"
            className="nc-qa-btn"
            title="更多"
            onClick={(e) => onOpenContextMenu(e, message)}
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
