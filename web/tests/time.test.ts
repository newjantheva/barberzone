import { describe, expect, it } from "vitest";
import { freeSlots } from "../shared/availability";
import { at, dateOf, friendlyDate, longDate, timeOf, weekday } from "../shared/time";
import { holidayName } from "../shared/holidays";
import { parsePhone, showPhone } from "../shared/phone";
import type { Hours } from "../shared/types";

const iso = (ms: number) => new Date(ms).toISOString();

describe("Danish time", () => {
  it("follows winter and summer time", () => {
    expect(iso(at("2027-01-15", 540))).toBe("2027-01-15T08:00:00.000Z");
    expect(iso(at("2027-07-15", 540))).toBe("2027-07-15T07:00:00.000Z");
  });

  it("is right on the days the clock changes", () => {
    expect(iso(at("2027-03-28", 0))).toBe("2027-03-27T23:00:00.000Z");
    expect(iso(at("2027-03-28", 600))).toBe("2027-03-28T08:00:00.000Z");
    expect(iso(at("2027-10-31", 0))).toBe("2027-10-30T22:00:00.000Z");
    expect(iso(at("2027-10-31", 600))).toBe("2027-10-31T09:00:00.000Z");
  });

  it("reads back dates and times", () => {
    const ms = Date.parse("2026-12-31T23:30:00Z");
    expect(dateOf(ms)).toBe("2027-01-01");
    expect(timeOf(ms)).toBe("00.30");
    expect(weekday("2027-01-01")).toBe(4);
    expect(longDate("2027-01-01")).toBe("fredag 1. januar");
    expect(friendlyDate("2027-01-01", "2026-12-31")).toBe("i morgen");
  });
});

describe("free times", () => {
  const hours: Hours = [{ from: 540, to: 660 }, null, null, null, null, null, null];
  const base = { hours, date: "2027-03-01", minutes: 30, now: 0 };
  const show = (list: number[]) => list.map(timeOf);

  it("leaves room for the whole cut around what is booked", () => {
    const busy = [{ startsAt: at(base.date, 570), endsAt: at(base.date, 615) }];
    expect(show(freeSlots({ ...base, busy }))).toEqual(["09.00", "10.15", "10.30"]);
  });

  it("offers nothing on closed days or in the past", () => {
    expect(freeSlots({ ...base, busy: [], date: "2027-03-02" })).toEqual([]);
    expect(show(freeSlots({ ...base, busy: [], now: at(base.date, 615) }))).toEqual(["10.30"]);
  });
});

describe("Danish details", () => {
  it("knows the public holidays", () => {
    const year = (y: number) => Array.from({ length: 366 }, (_, d) => new Date(Date.UTC(y, 0, 1 + d)).toISOString().slice(0, 10)).filter((d) => d.startsWith(`${y}`) && holidayName(d));
    expect(year(2026)).toEqual(["2026-01-01", "2026-04-02", "2026-04-03", "2026-04-05", "2026-04-06", "2026-05-14", "2026-05-24", "2026-05-25", "2026-12-25", "2026-12-26"]);
    expect(holidayName("2027-03-28")).toBe("Påskedag");
  });

  it("reads phone numbers the way people write them", () => {
    for (const x of ["12345678", "12 34 56 78", "+45 12345678", "0045 12 34 56 78"]) expect(parsePhone(x)).toBe("+4512345678");
    for (const x of ["1234567", "abc", "123456789"]) expect(parsePhone(x)).toBeNull();
    expect(showPhone("+4512345678")).toBe("12 34 56 78");
    expect(showPhone("+46701234567")).toBe("+46701234567");
  });
});
