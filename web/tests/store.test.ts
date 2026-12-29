import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Api, type Mail, perform } from "../shared/api";
import { memoryStore } from "../shared/memoryStore";
import type { Store } from "../shared/store";
import { addDays, at } from "../shared/time";
import { migrate, pgStore } from "../server/pgStore";

// The same behaviour is checked against memory (the demo) and PostgreSQL (the real thing).
// PostgreSQL needs TEST_DATABASE_URL, a database whose content may be deleted.
const url = process.env.TEST_DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url }) : null;
if (pool) beforeAll(() => migrate(pool));
afterAll(() => pool?.end());

const MONDAY = "2027-03-01";
const signUp = { name: "Ali", shopName: "Den Blå Barber", address: "Gade 1", city: "Aarhus", phone: "12345678", email: "ali@example.com", password: "langt-kodeord" };
const guest = { name: "Kunde", phone: "87654321", email: "kunde@example.com" };

function suite(makeStore: () => Promise<Store>) {
  let store: Store;
  let mails: Mail[];
  let now: number;

  function visitor(): Api {
    let session: string | null = null;
    return new Proxy({} as Api, {
      get: (_, name: string) => (input: unknown) =>
        perform(name, {
          store, now: () => now, session,
          setSession: (t) => (session = t),
          sendMail: (m) => mails.push(m),
          hashPassword: async (p) => `hash:${p}`,
          checkPassword: async (p, h) => h === `hash:${p}`,
          siteUrl: "http://site",
        }, input),
    });
  }

  async function openShop(chairs = 1) {
    const barber = visitor();
    await barber.signUp(signUp);
    await barber.saveService({ id: null, name: "Klip", minutes: 30, price: 200 });
    const first = (await barber.myShop({})).chairs[0]!;
    for (let n = 1; n < chairs; n++) await barber.saveChair({ id: null, name: `Stol ${n + 1}`, hours: first.hours });
    await barber.setPublished({ published: true });
    const mine = await barber.myShop({});
    return { barber, slug: mine.shop.slug, serviceId: mine.services[0]!.id, chairs: mine.chairs };
  }

  beforeEach(async () => {
    store = await makeStore();
    mails = [];
    now = at(MONDAY, 8 * 60);
  });

  it("keeps a new shop hidden until it has a cut and is opened", async () => {
    const barber = visitor();
    await barber.signUp(signUp);
    expect((await barber.myShop({})).shop.slug).toBe("den-blaa-barber");
    await expect(barber.setPublished({ published: true })).rejects.toThrow("mindst én klipning");
    expect(await visitor().listShops({})).toEqual([]);
    await expect(visitor().getShop({ slug: "den-blaa-barber" })).rejects.toThrow("kan ikke finde");
  });

  it("books, mails a link, shows and cancels a time", async () => {
    const { barber, slug, serviceId, chairs } = await openShop();
    const customer = visitor();
    const slots = { slug, serviceId, chairId: null, from: MONDAY, days: 1 };
    const [day] = await customer.getSlots(slots);
    expect(day!.starts).toHaveLength(31); // 09.00 to 16.30
    const startsAt = day!.starts[0]!;
    const { token } = await customer.book({ slug, serviceId, chairId: chairs[0]!.id, startsAt, ...guest });

    expect(mails[0]!.text).toContain(`http://site/tid/${token}`);
    expect((await customer.getSlots(slots))[0]!.starts).not.toContain(startsAt);
    expect(await customer.getBooking({ token })).toMatchObject({ serviceName: "Klip", chairName: "Ali", startsAt, canCancel: true });
    expect(await barber.getDay({ date: MONDAY })).toMatchObject([{ customerName: "Kunde", startsAt }]);
    expect(await barber.getDay({ date: addDays(MONDAY, 1) })).toEqual([]);

    await customer.cancelBooking({ token });
    await customer.cancelBooking({ token });
    expect(mails).toHaveLength(2);
    expect((await customer.getSlots(slots))[0]!.starts).toContain(startsAt);
  });

  it("lets only one of many simultaneous customers have a chair", async () => {
    const { slug, serviceId } = await openShop(2);
    const startsAt = at(MONDAY, 10 * 60);
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => visitor().book({ slug, serviceId, chairId: null, startsAt, ...guest })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("refuses times that are past, closed, off the grid or too far ahead", async () => {
    const { slug, serviceId } = await openShop();
    for (const startsAt of [at(MONDAY, 7 * 60), at(MONDAY, 16 * 60 + 45), at(MONDAY, 9 * 60 + 7), at(addDays(MONDAY, 6), 600), at(addDays(MONDAY, 63), 600)]) {
      await expect(visitor().book({ slug, serviceId, chairId: null, startsAt, ...guest })).rejects.toThrow("blevet taget");
    }
  });

  it("shows when chairs are busy but never by whom", async () => {
    const { slug, serviceId } = await openShop();
    await visitor().book({ slug, serviceId, chairId: null, startsAt: at(MONDAY, 540), ...guest });
    const list = await visitor().listShops({ query: "aarhus" });
    expect(list[0]!.nextFree).toBe(at(MONDAY, 570));
    expect(JSON.stringify(list)).not.toContain("Kunde");
    expect(await visitor().listShops({ query: "Odense" })).toEqual([]);
    expect(await visitor().listShops({ query: "%" })).toEqual([]);
  });

  it("handles walk-ins, blocks, no-shows and cancellations by the shop", async () => {
    const { barber, slug, serviceId, chairs } = await openShop();
    const chairId = chairs[0]!.id;
    await barber.addWalkIn({ chairId, serviceId, date: MONDAY, start: 600, name: "Bo" });
    await expect(barber.blockTime({ chairId, date: MONDAY, start: 615, end: 660 })).rejects.toThrow("Stolen er optaget");
    await barber.blockTime({ chairId, date: MONDAY, start: 720, end: 750, note: "Frokost" });
    await visitor().book({ slug, serviceId, chairId, startsAt: at(MONDAY, 840), ...guest });

    const day = await barber.getDay({ date: MONDAY });
    expect(day.map((b) => b.kind)).toEqual(["booking", "block", "booking"]);
    await barber.setStatus({ id: day[2]!.id, from: "booked", to: "cancelled" });
    expect(mails.at(-1)).toMatchObject({ to: guest.email, subject: expect.stringContaining("har aflyst") });

    await barber.setStatus({ id: day[0]!.id, from: "booked", to: "no_show" });
    await barber.blockTime({ chairId, date: MONDAY, start: 600, end: 630 });
    await expect(barber.setStatus({ id: day[0]!.id, from: "no_show", to: "booked" })).rejects.toThrow("noget andet");
  });

  it("keeps shops apart", async () => {
    const a = await openShop();
    const b = visitor();
    await b.signUp({ ...signUp, email: "bo@example.com" });
    expect((await b.myShop({})).shop.slug).toMatch(/^den-blaa-barber-.{4}$/);
    const mine = (await b.myShop({})).chairs[0]!;
    await expect(b.saveService({ id: a.serviceId, name: "Hack", minutes: 30, price: 1 })).rejects.toThrow("findes ikke");
    await expect(b.saveChair({ id: a.chairs[0]!.id, name: "Hack", hours: mine.hours })).rejects.toThrow("findes ikke");
    await expect(b.addWalkIn({ chairId: a.chairs[0]!.id, serviceId: a.serviceId, date: MONDAY, start: 600, name: "x" })).rejects.toThrow("findes ikke");
    await a.barber.addWalkIn({ chairId: a.chairs[0]!.id, serviceId: a.serviceId, date: MONDAY, start: 600, name: "Bo" });
    const [booking] = await a.barber.getDay({ date: MONDAY });
    await expect(b.setStatus({ id: booking!.id, from: "booked", to: "cancelled" })).rejects.toThrow("ændret");
    expect(await b.getDay({ date: MONDAY })).toEqual([]);
  });

  it("protects chairs with upcoming times and the last cut", async () => {
    const { barber, serviceId, chairs } = await openShop(2);
    await barber.addWalkIn({ chairId: chairs[0]!.id, serviceId, date: MONDAY, start: 600, name: "Bo" });
    await expect(barber.removeChair({ id: chairs[0]!.id })).rejects.toThrow("kommende tider");
    await barber.removeChair({ id: chairs[1]!.id });
    await expect(barber.removeChair({ id: chairs[0]!.id })).rejects.toThrow("mindst én stol");
    await expect(barber.removeService({ id: serviceId })).rejects.toThrow("Luk for booking");
  });

  it("logs in, out and resets the password once", async () => {
    await visitor().signUp(signUp);
    await expect(visitor().signUp(signUp)).rejects.toThrow("allerede en konto");
    const v = visitor();
    await expect(v.myShop({})).rejects.toThrow("logge ind");
    await expect(v.logIn({ email: signUp.email, password: "forkert" })).rejects.toThrow("forkert");
    await v.logIn({ email: " ALI@example.com ", password: signUp.password });
    await v.myShop({});

    await visitor().requestReset({ email: "ukendt@example.com" });
    expect(mails).toHaveLength(0);
    await visitor().requestReset({ email: signUp.email });
    const token = mails[0]!.text.match(/ny-adgangskode\/(\S+)/)![1]!;
    const fresh = visitor();
    await fresh.resetPassword({ token, password: "et-nyt-kodeord" });
    await fresh.myShop({});
    await expect(v.myShop({})).rejects.toThrow("logge ind");
    await expect(visitor().resetPassword({ token, password: "et-nyt-kodeord" })).rejects.toThrow("udløbet");
    await fresh.logOut({});
    await expect(fresh.myShop({})).rejects.toThrow("logge ind");
  });
}

describe("memory", () => suite(async () => memoryStore()));

describe.skipIf(!pool)("PostgreSQL", () =>
  suite(async () => {
    await pool!.query("truncate shops cascade");
    return pgStore(pool!);
  }));
