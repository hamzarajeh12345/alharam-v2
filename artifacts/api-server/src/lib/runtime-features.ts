function isEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export const inventoryBotEnabled = isEnabled(process.env.INVENTORY_BOT_ENABLED);
export const groupFloorSchedulerEnabled =
  process.env.GROUP_FLOOR_SCHEDULER_ENABLED?.trim().toLowerCase() !== "false";
/** Rule 4 sweep of replies that break the inventory rules (default on). */
export const replySweepEnabled =
  process.env.REPLY_SWEEP_ENABLED?.trim().toLowerCase() !== "false";
