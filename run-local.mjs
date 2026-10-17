// Local dev launcher: starts API server and passenger portal (Vite) detached.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

// Load .env
for (const line of readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) process.env[m[1]] ??= m[2].replace(/^"|"$/g, '');
}
process.env.NODE_ENV ??= 'development';

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

function run(name, cwd, args) {
  const child = spawn(pnpm, args, { cwd, env: process.env, shell: true, detached: true, stdio: 'ignore' });
  child.unref();
  console.log(`[run-local] started ${name} (pid ${child.pid}) -> cwd=${cwd}`);
}

// API server: build then start (port from .env, currently 3000)
run('api-server', path.join(root, 'artifacts', 'api-server'), ['run', 'dev']);

// Passenger portal Vite dev server on PORT 5001
const viteEnv = { ...process.env, PORT: '5001' };
const vite = spawn(pnpm, ['run', 'dev'], {
  cwd: path.join(root, 'artifacts', 'shahm-passenger'),
  env: viteEnv,
  shell: true,
  detached: true,
  stdio: 'ignore',
});
vite.unref();
console.log('[run-local] started shahm-passenger (vite) on port 5001');
console.log('API server ready when you see "Server listening" in its window/log.');
console.log('Open the app at: http://localhost:5001/');

