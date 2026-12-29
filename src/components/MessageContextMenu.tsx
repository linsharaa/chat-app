import React, { useEffect, useRef } from 'react';
import { Copy, Forward, Pencil, Pin, PinOff, Reply, Star, StarOff, Trash2 } from 'lucide-react';
import { QUICK_REACTIONS, type ChatMessage } from '../types/chat';
import '../styles/starred.css';

interface ContextMenuProps {
  x: number;
  y: number;
  message: ChatMessage;
  isOwn: boolean;
  isPinned: boolean;
  isStarred?: boolean;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onCopy: () => void;
  onEdit: () => void;
  onForward: () => void;
  onTogglePin: () => void;
  onToggleStar?: () => void;
  onDelete: () => void;
}

export function MessageContextMenu({
  x,
  y,
  message,
  isOwn,
  isPinned,
  isStarred = false,
  onClose,
  onReact,
  onReply,
  onCopy,
  onEdit,
  onForward,
  onTogglePin,
  onToggleStar,
  onDelete,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Clamp coordinates cleanly inside viewport
  const menuWidth = 224;
  const menuHeight = onToggleStar ? 332 : 290;
  const left = Math.min(x, window.innerWidth - menuWidth - 12);
  const top = Math.min(y, window.innerHeight - menuHeight - 12);

  return (
    <div className="nc-ctx-backdrop" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div
        ref={menuRef}
        className="nc-ctx-menu"
        style={{ left: Math.max(12, left), top: Math.max(12, top) }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nc-ctx-reactions">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="nc-ctx-emoji"
              onClick={() => {
                onReact(emoji);
                onClose();
              }}
            >
              {emoji}
            </button>
          ))}
        </div>

        <button type="button" className="nc-ctx-item" onClick={() => { onReply(); onClose(); }}>
          <Reply size={15} />
          <span>回复</span>
        </button>

        {message.content && (
          <button type="button" className="nc-ctx-item" onClick={() => { onCopy(); onClose(); }}>
            <Copy size={15} />
            <span>复制</span>
          </button>
        )}

        {isOwn && message.type === 'text' && (
          <button type="button" className="nc-ctx-item" onClick={() => { onEdit(); onClose(); }}>
            <Pencil size={15} />
            <span>编辑</span>
          </button>
        )}

        <button type="button" className="nc-ctx-item" onClick={() => { onForward(); onClose(); }}>
          <Forward size={15} />
          <span>转发</span>
        </button>

        <button type="button" className="nc-ctx-item" onClick={() => { onTogglePin(); onClose(); }}>
          {isPinned ? <PinOff size={15} /> : <Pin size={15} />}
          <span>{isPinned ? '取消置顶' : '置顶'}</span>
        </button>

        {onToggleStar && (
          <button
            type="button"
            className={`nc-ctx-item${isStarred ? ' starred' : ''}`}
            onClick={() => {
              onToggleStar();
              onClose();
            }}
          >
            {isStarred ? <StarOff size={15} /> : <Star size={15} />}
            <span>{isStarred ? '取消收藏' : '收藏'}</span>
          </button>
        )}

        {isOwn && (
          <button type="button" className="nc-ctx-item danger" onClick={() => { onDelete(); onClose(); }}>
            <Trash2 size={15} />
            <span>撤回</span>
          </button>
        )}
      </div>
    </div>
  );
}
