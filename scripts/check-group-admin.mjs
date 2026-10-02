// Diagnostic: reads groupId from shahm_state and verifies bot admin status.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
const require2 = createRequire(new URL('../package.json', import.meta.url));
const { Client } = require2(fileURLToPath(new URL('../node_modules/.pnpm/pg@8.23.0/node_modules/pg', import.meta.url)));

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
  try { return JSON.parse(text); } catch { return { raw: text, status: res.status }; }
}

const client = new Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const r = await client.query("SELECT data->'settings'->>'groupId' AS gid FROM shahm_state WHERE id = 1");
await client.end();
const gid = r.rows[0]?.gid;
console.log('Configured groupId:', gid);
if (!gid) {
  console.log('No group configured in state!');
  process.exit(0);
}

const data = await call('getGroupData', 'POST', { groupId: gid });
console.log('\ngetGroupData result:');
console.log(JSON.stringify(data, null, 2));
const admins = Array.isArray(data.groupAdmins) ? data.groupAdmins : [];
console.log('\nBot wid: 962790905611@c.us');
console.log('Admins:', admins);
const isAdmin = admins.some((a) => String(typeof a === 'object' ? a.id : a).includes('790905611'));
console.log(isAdmin ? '\n=> Bot IS a group admin. Deletion should work.' : '\n=> Bot is NOT an admin! Promote it in WhatsApp.');
