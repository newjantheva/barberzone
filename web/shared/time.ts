// All times are stored as epoch milliseconds. Opening hours are wall-clock
// minutes in Danish time, so they survive the switch to and from summer time.
export const ZONE = "Europe/Copenhagen";
export const MINUTE = 60_000;

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function wallClock(ms: number) {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
    asUtc: Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!),
  };
}

const offset = (ms: number) => wallClock(ms).asUtc - Math.floor(ms / 1000) * 1000;

/** The Danish calendar date (YYYY-MM-DD) at a point in time. */
export const dateOf = (ms: number) => wallClock(ms).date;

/** Minutes since midnight, Danish time. */
export const minutesOf = (ms: number) => wallClock(ms).minutes;

/** A Danish date plus minutes since midnight, as epoch milliseconds. */
export function at(date: string, minutes: number): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + minutes * MINUTE;
  return wall - offset(wall - offset(wall));
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Monday is 0, Sunday is 6. */
export const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

export const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}.${String(minutes % 60).padStart(2, "0")}`;

export const timeOf = (ms: number) => clock(minutesOf(ms));

export const DAYS = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"] as const;
const MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];

/** "onsdag 30. december" */
export const longDate = (date: string) =>
  `${DAYS[weekday(date)]} ${Number(date.slice(8))}. ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** "i dag", "i morgen" or the long date. */
export function friendlyDate(date: string, today: string): string {
  if (date === today) return "i dag";
  if (date === addDays(today, 1)) return "i morgen";
  return longDate(date);
}
