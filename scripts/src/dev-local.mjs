// Local Windows dev launcher: postgres + API server + both frontends.
// Usage: node scripts/dev-local.mjs [postgres-bin-dir]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import url from "node:url";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const args = process.argv.slice(2);
const pgBin =
  args[0] ||
  process.env.PG_BIN ||
  [
    "C:/Program Files/PostgreSQL/17/bin",
    "C:/Program Files/PostgreSQL/16/bin",
    "C:/Program Files/PostgreSQL/15/bin",
    "C:/Program Files/PostgreSQL/14/bin",
  ].find((dir) => fs.existsSync(path.join(dir, "pg_ctl.exe"))) ||
  "";

if (!pgBin) {
  console.error(
    "pg_ctl.exe not found. Pass the PostgreSQL bin dir, e.g.\n" +
      "  node scripts/dev-local.mjs \"C:/Program Files/PostgreSQL/16/bin\"\n" +
      "or set PG_BIN.",
  );
  process.exit(1);
}

const PG_PORT = 5433;
const PG_USER = "haram";
const PG_PASSWORD = "haram";
const PG_DB = "haram";
const DATA_DIR = path.join(root, ".local-pg");

const waitForPort = (port, timeoutMs = 30000) =>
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
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });

function run(bin, args, opts = {}) {
  const result = spawnSync(bin, args, {
    shell: false,
    stdio: opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    env: { ...process.env, PGPASSWORD: opts.password ?? "" },
    encoding: "utf8",
  });
  if (!opts.capture && result.status !== 0) process.exit(result.status ?? 1);
  return result;
}

const pg = (args, opts = {}) => run(path.join(pgBin, args[0]), args.slice(1), opts);

// 1) start or init postgres
if (fs.existsSync(path.join(DATA_DIR, "PG_VERSION"))) {
  pg(["pg_ctl", "-D", DATA_DIR, "-o", `-p ${PG_PORT}`, "start"]);
} else {
  console.log("Initializing local postgres data dir:", DATA_DIR);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  pg(["initdb", "-D", DATA_DIR, "-U", PG_USER, "-A", "md5", `--pwfile=${nullFileName()}`]);
  pg(["pg_ctl", "-D", DATA_DIR, "-o", `-p ${PG_PORT}`, "start"]);
}

function nullFileName() {
  const file = path.join(DATA_DIR, "..", ".pwfile");
  fs.writeFileSync(file, `${PG_PASSWORD}\n`, "utf8");
  return file;
}

await waitForPort(PG_PORT);

// 2) ensure role + database
pg(["psql", "-h", "127.0.0.1", "-p", String(PG_PORT), "-U", PG_USER, "-d", "postgres", "-c",
  `CREATE DATABASE ${PG_DB};`], { password: PG_PASSWORD });

process.env.DATABASE_URL = `postgres://${PG_USER}:${PG_PASSWORD}@127.0.0.1:${PG_PORT}/${PG_DB}`;
process.env.ADMIN_KEY = process.env.ADMIN_KEY || "hamza1998@@";
process.env.PORT = process.env.PORT || "5000";
process.env.BASE_PATH = process.env.BASE_PATH || "/";
process.env.PORTAL_MODE = "staff";

// 3) api server
const server = spawn("node", [path.join(root, "artifacts/api-server/dist/index.mjs")], {
  stdio: "inherit",
  shell: true,
  env: process.env,
  cwd: root,
});
await waitForPort(Number(process.env.PORT));

console.log(`\nAPI + staff portal ready at http://localhost:${process.env.PORT}/`);
console.log(`Admin key: ${process.env.ADMIN_KEY}\n`);

const keepAlive = setInterval(() => {}, 1 << 30);
const cleanup = () => {
  clearInterval(keepAlive);
  try { pg(["pg_ctl", "-D", DATA_DIR, "stop", "-m", "fast"]); } catch {}
  server.kill();
  process.exit(0);
};
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
