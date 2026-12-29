import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['server.js'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '8080', CHAT_DEV: '1', HOST: '127.0.0.1' },
});

const vite = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite'], {
  stdio: 'inherit',
  env: process.env,
});

function shutdown() {
  server.kill('SIGTERM');
  vite.kill('SIGTERM');
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.on('exit', (code) => {
  if (code && code !== 0) {
    vite.kill('SIGTERM');
    process.exit(code);
  }
});

vite.on('exit', (code) => {
  server.kill('SIGTERM');
  process.exit(code ?? 0);
});
