import React, { useState } from 'react';
import { Button, TextInput } from './ui';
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
    <div className="nc-join-screen">
      <div className="nc-join-card">
        <img src="/icon.svg" alt="" width={56} height={56} className="nc-join-logo" />
        <h1>聊天</h1>
        <p className="nc-join-sub">输入昵称即可开始对话</p>

        <form className="nc-join-fields" onSubmit={submit}>
          <label className="nc-join-field">
            <span>昵称</span>
            <TextInput
              size="lg"
              value={displayName}
              onValueChange={setDisplayName}
              placeholder="例如：小林"
              maxLength={60}
              autoComplete="nickname"
              clearLabel="清除昵称"
              autoFocus
            />
          </label>

          <label className="nc-join-field">
            <span>用户名（可选）</span>
            <TextInput
              size="lg"
              value={handle}
              onValueChange={setHandle}
              placeholder="用于 @ 查找，如 xiaolin"
              maxLength={24}
              autoComplete="username"
              clearLabel="清除用户名"
            />
          </label>

          {error && (
            <div className="nc-join-error" role="alert">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            disabled={busy || !displayName.trim()}
          >
            {busy ? '正在进入…' : '进入聊天'}
          </Button>
        </form>

        <div className="nc-join-footer">
          <button type="button" className="nc-join-text-link" onClick={() => setPrivacyOpen(true)}>
            隐私政策
          </button>
          <span aria-hidden="true" style={{ color: 'var(--border)', fontSize: 12 }}>·</span>
          <button type="button" className="nc-join-text-link" onClick={onToggleTheme}>
            {theme === 'dark' ? '浅色模式' : '深色模式'}
          </button>
        </div>
      </div>

      {privacyOpen && <PrivacyPolicy onClose={() => setPrivacyOpen(false)} />}
    </div>
  );
}
