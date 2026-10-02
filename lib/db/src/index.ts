import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

function getDatabaseConnectionString(connectionString: string): string {
  const url = new URL(connectionString);
  // Some Neon projects expose a pooled hostname even when the pooler is disabled.
  // In that case the -pooler host does not resolve; the direct endpoint remains valid.
  if (url.hostname.includes("-pooler.")) {
    url.hostname = url.hostname.replace("-pooler.", ".");
  }
  return url.toString();
}

export const pool = new Pool({
  connectionString: getDatabaseConnectionString(process.env.DATABASE_URL),
});
export const db = drizzle(pool, { schema });

export * from "./schema";
