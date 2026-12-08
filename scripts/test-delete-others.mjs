// Safely test deleting a specific other user's message as the group admin.
// Usage: node scripts/test-delete-others.mjs <idMessage>
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../package.json', import.meta.url));
const { Client } = require(fileURLToPath(new URL('../node_modules/.pnpm/pg@8.23.0/node_modules/pg', import.meta.url)));
const env = {};
for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] ??= match[2].replace(/^"|"$/g, '');
}

const targetId = process.argv[2];
if (!targetId) {
  console.error('Usage: node scripts/test-delete-others.mjs <idMessage>');
  process.exit(2);
}

const client = new Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
let gid;
try {
  await client.connect();
  const result = await client.query("SELECT data->'settings'->>'groupId' AS gid FROM haram_state WHERE id = 1");
  gid = result.rows[0]?.gid;
} finally {
  await client.end();
}
if (!gid) throw new Error('No configured groupId found in haram_state.');

const base = env.GREEN_API_URL?.replace(/\/+$/, '');
const inst = env.GREEN_API_INSTANCE_ID;
const token = env.GREEN_API_TOKEN;
if (!base || !inst || !token) throw new Error('GREEN-API credentials are not configured.');

async function call(method, httpMethod, body) {
  const response = await fetch(`${base}/waInstance${inst}/${method}/${token}`, {
    method: httpMethod,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error(`${method} returned invalid JSON (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(`${method} failed with HTTP ${response.status}: ${raw}`);
  console.log(`== ${method} -> HTTP ${response.status}`);
  console.log(raw || '(empty body)');
  return data;
}

const settings = await call('getSettings', 'GET');
const group = await call('getGroupData', 'POST', { groupId: gid });
const digits = (value) => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const botNumber = digits(settings.wid);
const admins = Array.isArray(group.groupAdmins) ? group.groupAdmins : [];
const botIsAdmin = admins.some((entry) => digits(typeof entry === 'object' ? entry.id ?? entry.phoneNumber : entry) === botNumber) ||
  (Array.isArray(group.participants) && group.participants.some((participant) => {
    const participantId = participant?.phoneNumber || participant?.id;
    return digits(participantId) === botNumber && (participant.isAdmin === true || participant.isSuperAdmin === true);
  }));
if (!botNumber || !botIsAdmin) throw new Error('Deletion blocked: could not verify that the GREEN-API account is a group admin.');
console.log(`Verified configured group ${gid}; bot is an admin.`);

const history = await call('getChatHistory', 'POST', { chatId: gid, count: 100 });
if (!Array.isArray(history)) throw new Error('Deletion blocked: getChatHistory did not return a message list.');
const target = history.find((message) => message.idMessage === targetId);
if (!target) throw new Error('Deletion blocked: target idMessage is not present in this group history.');
if (target.type !== 'incoming') throw new Error('Deletion blocked: target is not another user’s incoming message.');
if (target.isDeleted) throw new Error('Deletion blocked: target is already deleted.');

console.log(`Verified incoming message from ${target.senderName || target.sender || 'another member'}: ${targetId}`);
const deleted = await call('deleteMessage', 'POST', { chatId: gid, idMessage: targetId, onlySenderDelete: false });
if (deleted.result === false) throw new Error('GREEN-API declined the deletion.');
await new Promise((resolve) => setTimeout(resolve, 3000));

const after = await call('getChatHistory', 'POST', { chatId: gid, count: 100 });
const entry = Array.isArray(after) ? after.find((message) => message.idMessage === targetId) : undefined;
if (entry?.isDeleted) {
  console.log('Result: DELETED OK (isDeleted:true)');
} else if (!entry) {
  console.log('Result: target is absent from the latest history response; deletion was requested, but status could not be confirmed.');
} else {
  throw new Error('Deletion was requested, but the message is still not marked deleted.');
}
