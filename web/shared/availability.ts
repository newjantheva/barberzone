import type { Hours } from "./types";
import { MINUTE, at, weekday } from "./time";

export const STEP = 15;
/** How far ahead customers can book. */
export const HORIZON_DAYS = 60;

export type Interval = { startsAt: number; endsAt: number };

/** Start times on one day where a cut of `minutes` fits in one chair. */
export function freeSlots(o: {
  hours: Hours;
  date: string;
  minutes: number;
  busy: Interval[];
  now: number;
}): number[] {
  const open = o.hours[weekday(o.date)];
  if (!open) return [];
  const slots: number[] = [];
  for (let m = open.from; m + o.minutes <= open.to; m += STEP) {
    const start = at(o.date, m);
    const end = start + o.minutes * MINUTE;
    if (start <= o.now) continue;
    if (o.busy.some((b) => b.startsAt < end && b.endsAt > start)) continue;
    slots.push(start);
  }
  return slots;
}
