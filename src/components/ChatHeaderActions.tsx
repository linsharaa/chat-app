import React, { type JSX } from 'react';
import { Info, Phone, Search, Video } from 'lucide-react';
import { GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group';
import type { Conversation } from '../types/chat';
import '../styles/header.css';

function memberCountLabel(convType: Conversation['type'], memberCount?: number): string | null {
  if (convType !== 'group' && convType !== 'channel') return null;
  if (typeof memberCount === 'number' && Number.isFinite(memberCount)) {
    const n = Math.max(0, Math.floor(memberCount));
    return convType === 'channel' ? `${n} 位订阅者` : `${n} 人`;
  }
  return convType === 'channel' ? '频道' : '群聊';
}

export function ChatHeaderActions(props: {
  convType: Conversation['type'];
  onSearch: () => void;
  onInfo: () => void;
  onVoiceCall?: () => void;
  onVideoCall?: () => void;
  searchOpen?: boolean;
  infoOpen?: boolean;
  memberCount?: number;
}): JSX.Element {
  const {
    convType,
    onSearch,
    onInfo,
    onVoiceCall,
    onVideoCall,
    searchOpen = false,
    infoOpen = false,
    memberCount,
  } = props;

  const showCalls = convType === 'direct' || convType === 'group';
  const membersLabel = memberCountLabel(convType, memberCount);

  return (
    <div className="nc-header-actions nc-chat-header-actions">
      {membersLabel && (
        <span className="nc-chat-header-members" title={membersLabel}>
          {membersLabel}
        </span>
      )}

      {showCalls && (
        <GlassButtonGroup size="lg" surface="liquid" aria-label="通话">
          <GlassButtonGroupItem
            aria-label="语音通话"
            title="语音通话"
            className="px-0 nc-chat-header-action"
            disabled={!onVoiceCall}
            onClick={() => onVoiceCall?.()}
          >
            <Phone />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="视频通话"
            title="视频通话"
            className="px-0 nc-chat-header-action"
            disabled={!onVideoCall}
            onClick={() => onVideoCall?.()}
          >
            <Video />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      )}

      <GlassButtonGroup size="lg" surface="liquid" aria-label="对话操作">
        <GlassButtonGroupItem
          aria-label="搜索"
          title="搜索"
          aria-pressed={searchOpen}
          className={`px-0 nc-chat-header-action${searchOpen ? ' is-active' : ''}`}
          onClick={onSearch}
        >
          <Search />
        </GlassButtonGroupItem>
        <GlassButtonGroupItem
          aria-label="信息"
          title="信息"
          aria-pressed={infoOpen}
          className={`px-0 nc-chat-header-action${infoOpen ? ' is-active' : ''}`}
          onClick={onInfo}
        >
          <Info />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
    </div>
  );
}
