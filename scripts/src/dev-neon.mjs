// Local dev launcher backed by a remote Neon database (no local postgres).
// Usage: node scripts/dev-neon.mjs
// Env: DATABASE_URL (neon postgres connection string, postgres://... or postgresql://...)
//      ADMIN_KEY (default: shahm-admin)
//      PORT (default: 5000)
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import url from "node:url";

const here = path.dirname(url.fileURLToPath(import.meta.url));
// here = scripts/src → project root is two levels up.
const root = path.resolve(here, "..", "..");

// Load .env from the project root if present (KEY=VALUE lines, no quotes
// handling beyond trimming) so DATABASE_URL doesn't have to be exported by
// hand on every run.
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].trim().replace(/^"|"$/g, "");
    }
  }
}

const DATABASE_URL = process.env.DATABASE_URL?.trim() || "";
if (!DATABASE_URL || !/^postgres(ql)?:\/\//.test(DATABASE_URL)) {
  console.error(
    "DATABASE_URL is missing or invalid. Pass a Neon connection string, e.g.\n" +
    '  $env:DATABASE_URL = "postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require"\n' +
    "  node scripts/dev-neon.mjs\n" +
    "or set it in .env at the project root.",
  );
  process.exit(1);
}

// Neon requires TLS. node-postgres honours sslmode=require in the URL only in
// newer versions, so force SSL explicitly for remote hosts.
const databaseUrl = new URL(DATABASE_URL);
// Neon may return a pooled hostname while connection pooling is disabled for
// the endpoint. Use its direct hostname so the preflight check can connect.
if (databaseUrl.hostname.includes("-pooler.")) {
  databaseUrl.hostname = databaseUrl.hostname.replace("-pooler.", ".");
}
const host = databaseUrl.hostname;
const isRemote = host !== "127.0.0.1" && host !== "localhost";
const effectiveUrl = isRemote && !/sslmode=/.test(DATABASE_URL)
  ? `${databaseUrl.toString()}${databaseUrl.search ? "&" : "?"}sslmode=require`
  : databaseUrl.toString();

const ADMIN_KEY = process.env.ADMIN_KEY || "hamza1998@@";
const PORT = process.env.PORT || "5000";
process.env.DATABASE_URL = effectiveUrl;
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.PORT = PORT;
process.env.BASE_PATH = process.env.BASE_PATH || "/";
process.env.PORTAL_MODE = "staff";

const waitForPort = (port, timeoutMs = 120000) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    const attempt = () => {
      const socket = net.connect({ port, host: "127.0.0.1" });
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error(`port ${port} timeout`));
        else setTimeout(attempt, 500);
      });
    };
    attempt();
  });

// Verify the database is reachable before starting the server so the user
// sees a clear message instead of a server crash loop.
// `pg` resolves from lib/db (the only workspace package that depends on it).
const pgModule = await import(
  url.pathToFileURL(path.join(root, "lib/db/node_modules/pg/lib/index.js"))
);
const { Client } = pgModule.default ?? pgModule;
try {
  const client = new Client({ connectionString: effectiveUrl });
  await client.connect();
  await client.query("SELECT 1");
  await client.end();
  console.log("Neon database connection OK.");
} catch (err) {
  console.error(`Cannot connect to Neon database: ${err.message}`);
  process.exit(1);
}

// Ensure the state table exists (same DDL the server creates at boot; running
// it here keeps the first run quiet and idempotent).
try {
  const client = new Client({ connectionString: effectiveUrl });
  await client.connect();
  await client.query(
    "CREATE TABLE IF NOT EXISTS shahm_state (id integer PRIMARY KEY, data jsonb NOT NULL)",
  );
  await client.end();
  console.log("shahm_state table ready.");
} catch (err) {
  console.error(`Cannot prepare shahm_state: ${err.message}`);
  process.exit(1);
}

// 1) API server (serves the staff portal build as static files)
const server = spawn(
  "node",
  ["--enable-source-maps", path.join(root, "artifacts/api-server/dist/index.mjs")],
  { stdio: "inherit", shell: true, env: process.env, cwd: root },
);
server.once("exit", (code) => {
  if (code !== 0 && code !== null) {
    console.error(`API server exited with code ${code}.`);
    process.exit(code);
  }
});
await waitForPort(Number(PORT));

console.log(`\nAPI + staff portal ready at http://localhost:${PORT}/`);
console.log(`Admin login key: ${ADMIN_KEY}`);
console.log("Open http://localhost:5000/admin/login and enter the admin key.\n");

const keepAlive = setInterval(() => { }, 1 << 30);
const cleanup = () => {
  clearInterval(keepAlive);
  server.kill();
  process.exit(0);
};
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
