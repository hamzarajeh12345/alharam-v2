import app from "./app";
import { logger } from "./lib/logger";
import { startGroupFloorScheduler } from "./lib/group-floor-scheduler";
import { pool } from "@workspace/db";
import { portalMode } from "./lib/portal";
import { hashPassword, isPasswordHash } from "./lib/password";
import { updateStateAtomically } from "./lib/haram-state";
import { groupFloorSchedulerEnabled, inventoryBotEnabled, replySweepEnabled } from "./lib/runtime-features";
import { startReplySweepScheduler } from "./lib/inventory-sweep";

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
  "CREATE TABLE IF NOT EXISTS haram_state (id integer PRIMARY KEY, data jsonb NOT NULL)",
);

await updateStateAtomically((state) => {
  const initialCaptainPassword = hashPassword("123456");
  for (const account of state.captains) {
    account.password = initialCaptainPassword;
  }
  for (const account of [...state.accountants, ...state.signupRequests]) {
    if (typeof account.password === "string" && !isPasswordHash(account.password)) {
      account.password = hashPassword(account.password);
    }
  }
});

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  if (portalMode === "staff" && groupFloorSchedulerEnabled) {
    startGroupFloorScheduler();
  }
  if (portalMode === "staff" && inventoryBotEnabled && replySweepEnabled) {
    startReplySweepScheduler();
  }
});
