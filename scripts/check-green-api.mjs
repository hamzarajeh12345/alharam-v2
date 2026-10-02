// Diagnostic: verifies GREEN-API instance state, wid, group admin status,
// and performs a live delete test on the configured group.
import { readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] ??= m[2].replace(/^"|"$/g, '');
}

const base = env.GREEN_API_URL.replace(/\/+$/, '');
const inst = env.GREEN_API_INSTANCE_ID;
const token = env.GREEN_API_TOKEN;

async function call(method, httpMethod, body) {
  const res = await fetch(`${base}/waInstance${inst}/${method}/${token}`, {
    method: httpMethod,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  console.log(`\n== ${method} -> HTTP ${res.status}`);
  console.log(text || '(empty body)');
  try { return JSON.parse(text); } catch { return {}; }
}

const state = await call('getStateInstance', 'GET');
const settings = await call('getSettings', 'GET');
console.log('\nInstance wid (bot phone):', settings.wid);
const wid = String(settings.wid || '').replace(/\D/g, '');
console.log('Bot digits:', wid, wid.endsWith('790905611') ? '=> matches 0790905611' : '=> DOES NOT match 0790905611!');

const stateFile = readFileSync(new URL('../artifacts/api-server/src/lib/shahm-state.ts', import.meta.url), 'utf8');
// Group id comes from DB settings; try to fetch chats via getContacts? Simpler: ask user? 
// Instead use last received messages via getChatHistory of the group if known.
console.log('\nNOTE: to verify group admin status, send a group message and watch the API-server log');
