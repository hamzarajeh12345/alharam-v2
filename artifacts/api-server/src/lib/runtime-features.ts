function isEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export const inventoryBotEnabled = isEnabled(process.env.INVENTORY_BOT_ENABLED);
export const groupFloorSchedulerEnabled =
  process.env.GROUP_FLOOR_SCHEDULER_ENABLED?.trim().toLowerCase() !== "false";
