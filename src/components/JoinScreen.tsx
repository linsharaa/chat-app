import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { PrivacyPolicy } from './PrivacyPolicy';

interface JoinScreenProps {
  theme: 'light' | 'dark';
  busy: boolean;
  error: string | null;
  onToggleTheme: () => void;
  onJoin: (displayName: string, handle: string) => Promise<void>;
}

export function JoinScreen({ theme, busy, error, onToggleTheme, onJoin }: JoinScreenProps) {
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = displayName.trim();
    if (!name || busy) return;
    await onJoin(name, handle.trim().replace(/^@/, ''));
  };

  return (
    <div className="nc-join-screen nc-lg-stage">
      <div className="nc-lg-orbs" aria-hidden="true">
        <span className="nc-lg-orb nc-lg-orb-1" />
        <span className="nc-lg-orb nc-lg-orb-2" />
        <span className="nc-lg-orb nc-lg-orb-3" />
      </div>
      <div className="nc-lg-grid" aria-hidden="true" />

      <div className="nc-join-theme-glass">
        <GlassButton
          size="md"
          surface="liquid"
          onClick={onToggleTheme}
          aria-label="切换主题"
          title={theme === 'dark' ? '浅色' : '深色'}
          className="w-10 !px-0"
        >
          {theme === 'dark' ? <Sun /> : <Moon />}
        </GlassButton>
      </div>

      <GlassCard surface="liquid" className="nc-join-card relative z-10 flex flex-col items-center gap-4 text-center">
        <img src="/icon.svg" alt="" width={72} height={72} className="nc-join-logo" />
        <h1>聊天</h1>
        <p>输入昵称即可进入，马上和朋友实时对话。</p>

        <form className="nc-join-fields" onSubmit={submit}>
          <label className="nc-join-field">
            <span>昵称</span>
            <GlassInput
              size="lg"
              value={displayName}
              onValueChange={setDisplayName}
              placeholder="例如：小林"
              maxLength={60}
              autoComplete="nickname"
              clearLabel="清除昵称"
              className="w-full"
            />
          </label>

          <label className="nc-join-field">
            <span>用户名（可选）</span>
            <GlassInput
              size="lg"
              value={handle}
              onValueChange={setHandle}
              placeholder="用于 @ 查找，如 xiaolin"
              maxLength={24}
              autoComplete="username"
              clearLabel="清除用户名"
              className="w-full"
            />
          </label>

          {error && (
            <div className="nc-join-error" role="alert">
              {error}
            </div>
          )}

          <GlassButton
            type="submit"
            size="lg"
            material="tinted"
            className="w-full bg-[#0a66e8] text-white"
            disabled={busy || !displayName.trim()}
          >
            {busy ? '正在进入…' : '进入聊天'}
          </GlassButton>
        </form>
        <button type="button" className="nc-privacy-link" onClick={() => setPrivacyOpen(true)}>
          隐私政策
        </button>
      </GlassCard>
      {privacyOpen && <PrivacyPolicy onClose={() => setPrivacyOpen(false)} />}
    </div>
  );
}
