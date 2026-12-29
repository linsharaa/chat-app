import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = displayName.trim();
    if (!name || busy) return;
    await onJoin(name, handle.trim().replace(/^@/, ''));
  };

  return (
    <div className="nc-join-screen">
      <button
        type="button"
        className="nc-join-theme"
        onClick={onToggleTheme}
        aria-label="切换主题"
        title={theme === 'dark' ? '浅色' : '深色'}
      >
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <form className="nc-join-card" onSubmit={submit}>
        <img src="/icon.svg" alt="" width={72} height={72} className="nc-join-logo" />
        <h1>聊天</h1>
        <p>输入昵称即可进入，马上和朋友实时对话。</p>

        <label className="nc-join-field">
          <span>昵称</span>
          <input
            autoFocus
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="例如：小林"
            maxLength={60}
            autoComplete="nickname"
          />
        </label>

        <label className="nc-join-field">
          <span>用户名（可选）</span>
          <input
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="用于 @ 查找，如 xiaolin"
            maxLength={24}
            autoComplete="username"
          />
        </label>

        {error && (
          <div className="nc-join-error" role="alert">
            {error}
          </div>
        )}

        <button type="submit" className="nc-join-submit" disabled={busy || !displayName.trim()}>
          {busy ? '正在进入…' : '进入聊天'}
        </button>
      </form>
    </div>
  );
}
