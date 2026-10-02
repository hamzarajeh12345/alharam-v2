// Live test: send a message in the group as the bot, then delete it, printing raw responses.
import { readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] ??= m[2].replace(/^"|"$/g, '');
}

const base = env.GREEN_API_URL.replace(/\/+$/, '');
const inst = env.GREEN_API_INSTANCE_ID;
const token = env.GREEN_API_TOKEN;
const gid = process.argv[2] || '120363412580373210@g.us';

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

const sent = await call('sendMessage', 'POST', {
  chatId: gid,
  message: '[TEST] رسالة اختبار حذف - ستنحذف تلقائياً',
});
const idMessage = sent.idMessage;
if (!idMessage) {
  console.log('Could not get idMessage, aborting delete test');
  process.exit(1);
}
console.log('Sent message id:', idMessage);
await new Promise((r) => setTimeout(r, 3000));

// Test 1: delete own message with onlySenderDelete:false
await call('deleteMessage', 'POST', { chatId: gid, idMessage, onlySenderDelete: false });
await new Promise((r) => setTimeout(r, 3000));

// Check the message state via getChatHistory to see if it was actually deleted
const history = await call('getChatHistory', 'POST', { chatId: gid, count: 5 });
const msgs = Array.isArray(history) ? history : [];
const stillThere = msgs.find((m) => (m.idMessage || m.id) === idMessage);
console.log('\nMessage still in history?', stillThere ? 'YES — deletion did NOT take effect' : 'NO — deleted OK');
if (stillThere) console.log(JSON.stringify(stillThere, null, 2));
