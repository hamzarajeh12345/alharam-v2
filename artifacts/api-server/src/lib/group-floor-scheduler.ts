import { logger } from "./logger";
import { chargeGroupFloorFee, getState } from "./haram-state";

const TIME_ZONE = "Asia/Amman";
const THURSDAY = 4;

export function dueGroupFloorWeek(now: Date): string | null {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(values.weekday);
  const hour = Number(values.hour);
  const minute = Number(values.minute);
  const isDue = weekday !== THURSDAY || (hour === 23 && minute >= 59);
  if (!isDue) return null;

  const localDate = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
  const daysSinceThursday = (weekday - THURSDAY + 7) % 7;
  return new Date(localDate - daysSinceThursday * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export function startGroupFloorScheduler(): void {
  const checkAndCharge = async () => {
    const weekKey = dueGroupFloorWeek(new Date());
    if (!weekKey) return;
    try {
      const state = await getState();
      const weekday = new Intl.DateTimeFormat("en-US", {
        timeZone: TIME_ZONE,
        weekday: "short",
      }).format(new Date());
      if (!state.settings.lastGroupFloorChargeWeek && ["Mon", "Tue", "Wed"].includes(weekday)) {
        return;
      }
      const latest = Date.parse(`${weekKey}T00:00:00.000Z`);
      const previous = state.settings.lastGroupFloorChargeWeek
        ? Date.parse(`${state.settings.lastGroupFloorChargeWeek}T00:00:00.000Z`)
        : latest - 7 * 24 * 60 * 60 * 1000;
      for (let timestamp = previous + 7 * 24 * 60 * 60 * 1000; timestamp <= latest; timestamp += 7 * 24 * 60 * 60 * 1000) {
        const dueWeekKey = new Date(timestamp).toISOString().slice(0, 10);
        const charged = await chargeGroupFloorFee(dueWeekKey);
        if (charged) logger.info({ weekKey: dueWeekKey }, "Charged weekly group floor fee");
      }
    } catch (err) {
      logger.error({ err, weekKey }, "Failed to charge weekly group floor fee");
    }
  };

  void checkAndCharge();
  const timer = setInterval(() => void checkAndCharge(), 30_000);
  timer.unref();
}
