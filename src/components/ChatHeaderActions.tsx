import type { JSX } from 'react';
import { Info, Phone, Search, Video } from 'lucide-react';
import { IconButton } from './ui';
import type { Conversation } from '../types/chat';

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
    <div className="nc-header-actions">
      {membersLabel && (
        <span style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 6 }} title={membersLabel}>
          {membersLabel}
        </span>
      )}

      {showCalls && onVoiceCall && (
        <IconButton
          aria-label="语音通话"
          title="语音通话"
          onClick={onVoiceCall}
        >
          <Phone />
        </IconButton>
      )}
      {showCalls && onVideoCall && (
        <IconButton
          aria-label="视频通话"
          title="视频通话"
          onClick={onVideoCall}
        >
          <Video />
        </IconButton>
      )}

      <IconButton
        aria-label="搜索"
        title="搜索"
        active={searchOpen}
        aria-pressed={searchOpen}
        onClick={onSearch}
      >
        <Search />
      </IconButton>
      <IconButton
        aria-label="信息"
        title="信息"
        active={infoOpen}
        aria-pressed={infoOpen}
        onClick={onInfo}
      >
        <Info />
      </IconButton>
    </div>
  );
}
