import app from "./app";
import { logger } from "./lib/logger";
import { startGroupFloorScheduler } from "./lib/group-floor-scheduler";
import { pool } from "@workspace/db";
import { portalMode } from "./lib/portal";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

await pool.query(
  "CREATE TABLE IF NOT EXISTS shahm_state (id integer PRIMARY KEY, data jsonb NOT NULL)",
);

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  if (portalMode === "staff") startGroupFloorScheduler();
});
