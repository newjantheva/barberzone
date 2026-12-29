import { addDays } from "./time";

/** Danish public holidays. Store bededag has not been one since 2024. */
export function holidayName(date: string): string | null {
  const year = Number(date.slice(0, 4));
  const fixed: Record<string, string> = { "01-01": "Nytårsdag", "12-25": "Juledag", "12-26": "2. juledag" };
  const name = fixed[date.slice(5)];
  if (name) return name;
  const easter = easterSunday(year);
  const moving: [number, string][] = [
    [-3, "Skærtorsdag"],
    [-2, "Langfredag"],
    [0, "Påskedag"],
    [1, "2. påskedag"],
    [39, "Kristi himmelfartsdag"],
    [49, "Pinsedag"],
    [50, "2. pinsedag"],
  ];
  return moving.find(([days]) => addDays(easter, days) === date)?.[1] ?? null;
}

// The anonymous Gregorian algorithm.
function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return `${year}-${String(Math.floor(f / 31)).padStart(2, "0")}-${String((f % 31) + 1).padStart(2, "0")}`;
}
