import React from 'react';
import { FolderUp, Users } from 'lucide-react';
import { getInitials } from '../lib/utils';

const TG_GRADIENTS = [
  'linear-gradient(135deg, #FF885E 0%, #FF516A 100%)',
  'linear-gradient(135deg, #FBBF24 0%, #F97316 100%)',
  'linear-gradient(135deg, #60A5FA 0%, #4F46E5 100%)',
  'linear-gradient(135deg, #4ADE80 0%, #16A34A 100%)',
  'linear-gradient(135deg, #2DD4BF 0%, #0D9488 100%)',
  'linear-gradient(135deg, #38BDF8 0%, #0284C7 100%)',
  'linear-gradient(135deg, #C084FC 0%, #9333EA 100%)',
];

function getAvatarGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return TG_GRADIENTS[hash % TG_GRADIENTS.length];
}

interface AvatarProps {
  name: string;
  photoURL?: string;
  seed: string;
  size?: number;
  variant?: 'user' | 'saved' | 'group';
  online?: boolean;
}

export function Avatar({
  name,
  photoURL,
  seed,
  size = 44,
  variant = 'user',
  online = false,
}: AvatarProps) {
  const bg =
    variant === 'saved'
      ? 'linear-gradient(135deg, #38BDF8 0%, #0284C7 100%)'
      : variant === 'group'
        ? getAvatarGradient(`grp_${seed}`)
        : getAvatarGradient(seed);

  return (
    <span className="nc-avatar-wrap">
      <span
        className="nc-avatar"
        style={{
          width: size,
          height: size,
          background: bg,
          fontSize: Math.round(size * 0.37),
        }}
      >
        {variant === 'saved' ? (
          <FolderUp size={Math.round(size * 0.46)} strokeWidth={2.1} />
        ) : photoURL ? (
          <img src={photoURL} alt={name} referrerPolicy="no-referrer" />
        ) : variant === 'group' ? (
          <Users size={Math.round(size * 0.45)} strokeWidth={2} />
        ) : (
          getInitials(name)
        )}
      </span>
      {online && <span className="nc-online-dot" aria-label="在线" />}
    </span>
  );
}
