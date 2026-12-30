import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Api, type Mail, perform } from "../shared/api";
import { demoGoogle } from "../shared/demoGoogle";
import { type Google, GoogleAccessLost } from "../shared/google";
import { memoryStore } from "../shared/memoryStore";
import { runJobs } from "../shared/jobs";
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
const signUp = { name: "Ali", shopName: "Den Blå Barber", address: "Gade 1", zip: "8000", city: "Aarhus", phone: "12345678", email: "ali@example.com", password: "langt-kodeord" };
const guest = { name: "Kunde", phone: "87654321", email: "kunde@example.com" };

function suite(makeStore: () => Promise<Store>) {
  let store: Store;
  let mails: Mail[];
  let sms: string[];
  let now: number;
  let google: Google;

  function visitor(): Api {
    let session: string | null = null;
    return new Proxy({} as Api, {
      get: (_, name: string) => (input: unknown) =>
        perform(name, {
          store, now: () => now, session,
          setSession: (t) => (session = t),
          sendMail: (m) => mails.push(m),
          sendSms: (phone, text) => sms.push(`${phone} ${text}`),
          hashPassword: async (p) => `hash:${p}`,
          checkPassword: async (p, h) => h === `hash:${p}`,
          siteUrl: "http://site",
          google,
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
    sms = [];
    google = demoGoogle(() => now);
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
    const slots = { slug, serviceIds: [serviceId], chairId: null, from: MONDAY, days: 1 };
    const [day] = await customer.getSlots(slots);
    expect(day!.starts).toHaveLength(31); // 09.00 to 16.30
    const startsAt = day!.starts[0]!;
    const { token } = await customer.book({ slug, serviceIds: [serviceId], chairId: chairs[0]!.id, startsAt, ...guest });

    expect(mails[0]!.text).toContain(`http://site/tid/${token}`);
    expect((await customer.getSlots(slots))[0]!.starts).not.toContain(startsAt);
    expect(await customer.getBooking({ token })).toMatchObject({ serviceName: "Klip", chairName: "Ali", startsAt, canChange: true, canReview: false });
    expect(await barber.getDay({ date: MONDAY })).toMatchObject([{ customerName: "Kunde", startsAt }]);
    expect(await barber.getDay({ date: addDays(MONDAY, 1) })).toEqual([]);

    await customer.cancelBooking({ token });
    await customer.cancelBooking({ token });
    // Booked and cancelled, to the customer and the shop
    expect(mails.map((m) => m.to)).toEqual([guest.email, signUp.email, guest.email, signUp.email]);
    expect((await customer.getSlots(slots))[0]!.starts).toContain(startsAt);
  });

  it("lets only one of many simultaneous customers have a chair", async () => {
    const { slug, serviceId } = await openShop(2);
    const startsAt = at(MONDAY, 10 * 60);
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, () => visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt, ...guest })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("refuses times that are past, closed, off the grid or too far ahead", async () => {
    const { slug, serviceId } = await openShop();
    for (const startsAt of [at(MONDAY, 7 * 60), at(MONDAY, 16 * 60 + 45), at(MONDAY, 9 * 60 + 7), at(addDays(MONDAY, 6), 600), at(addDays(MONDAY, 63), 600)]) {
      await expect(visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt, ...guest })).rejects.toThrow("blevet taget");
    }
  });

  it("shows when chairs are busy but never by whom", async () => {
    const { slug, serviceId } = await openShop();
    await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(MONDAY, 540), ...guest });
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
    await visitor().book({ slug, serviceIds: [serviceId], chairId, startsAt: at(MONDAY, 840), ...guest });

    const day = await barber.getDay({ date: MONDAY });
    expect(day.map((b) => b.kind)).toEqual(["booking", "block", "booking"]);
    await barber.setStatus({ id: day[2]!.id, from: "booked", to: "cancelled" });
    expect(mails.at(-1)).toMatchObject({ to: guest.email, subject: expect.stringContaining("har aflyst") });

    await barber.setStatus({ id: day[0]!.id, from: "booked", to: "no_show" });
    await barber.blockTime({ chairId, date: MONDAY, start: 600, end: 630 });
    await expect(barber.setStatus({ id: day[0]!.id, from: "no_show", to: "booked" })).rejects.toThrow("noget andet");
  });

  it("adds up several cuts in one visit", async () => {
    const { barber, slug, serviceId } = await openShop();
    await barber.saveService({ id: null, name: "Skæg", minutes: 45, price: 120 });
    const other = (await barber.myShop({})).services[1]!.id;
    const { token } = await visitor().book({ slug, serviceIds: [serviceId, other], chairId: null, startsAt: at(MONDAY, 600), ...guest });
    expect(await visitor().getBooking({ token })).toMatchObject({ serviceName: "Klip + Skæg", price: 320, endsAt: at(MONDAY, 675), serviceIds: [serviceId, other] });
  });

  it("moves a time, but not onto another", async () => {
    const { slug, serviceId } = await openShop();
    const book = (minutes: number) => visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(MONDAY, minutes), ...guest });
    const { token } = await book(600);
    await book(660);
    await expect(visitor().moveBooking({ token, startsAt: at(MONDAY, 645) })).rejects.toThrow("blevet taget");
    const [day] = await visitor().getMoveSlots({ token, from: MONDAY, days: 1 });
    expect(day!.starts).toContain(at(MONDAY, 615)); // may overlap its own old time
    await visitor().moveBooking({ token, startsAt: at(MONDAY, 615) });
    expect((await visitor().getBooking({ token })).startsAt).toBe(at(MONDAY, 615));
  });

  it("closes on public holidays, unless the shop is open", async () => {
    const { barber, slug, serviceId } = await openShop();
    const ask = async () => (await visitor().getSlots({ slug, serviceIds: [serviceId], chairId: null, from: "2027-03-25", days: 1 }))[0]!;
    expect(await ask()).toMatchObject({ starts: [], closed: "Skærtorsdag" });
    const { shop } = await barber.myShop({});
    await barber.saveShop({ ...shop, closedHolidays: false });
    expect((await ask()).starts).toHaveLength(31);
  });

  it("keeps the shop's deadline for changes", async () => {
    const { barber, slug, serviceId } = await openShop();
    await barber.saveShop({ ...(await barber.myShop({})).shop, cancelHours: 3 });
    const { token } = await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(MONDAY, 720), ...guest });
    now = at(MONDAY, 600);
    expect(await visitor().getBooking({ token })).toMatchObject({ canChange: false, upcoming: true });
    await expect(visitor().cancelBooking({ token })).rejects.toThrow("for sent");
    await expect(visitor().moveBooking({ token, startsAt: at(MONDAY, 780) })).rejects.toThrow("for sent");
  });

  it("takes one review from someone who has been there", async () => {
    const { slug, serviceId } = await openShop();
    const { token } = await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(MONDAY, 600), ...guest });
    await expect(visitor().addReview({ token, rating: 5 })).rejects.toThrow("når du har været");
    now = at(MONDAY, 700);
    await visitor().addReview({ token, rating: 4, text: "Fint" });
    await expect(visitor().addReview({ token, rating: 1 })).rejects.toThrow("allerede");
    expect(await visitor().getShop({ slug })).toMatchObject({ rating: { count: 1, average: 4 }, reviews: [{ name: "Kunde", text: "Fint" }] });
  });

  it("reminds once, a day before, and forgets old customers", async () => {
    const { barber, slug, serviceId } = await openShop();
    const startsAt = at(addDays(MONDAY, 3), 600);
    await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt, ...guest });
    await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(MONDAY, 600), ...guest });
    const jobs = { store, now: () => now, sendMail: (m: Mail) => mails.push(m), sendSms: (p: string, t: string) => sms.push(`${p} ${t}`) };
    await runJobs(jobs, 24);
    expect(sms).toEqual([]);
    now = startsAt - 20 * 3_600_000;
    await Promise.all([runJobs(jobs, 24), runJobs(jobs, 24)]);
    expect(sms).toHaveLength(1);
    expect(sms[0]).toMatch(/^\+4587654321 Husk din tid/);
    now = at(addDays(MONDAY, 400), 600);
    await runJobs(jobs, 12);
    await barber.logIn({ email: signUp.email, password: signUp.password });
    expect((await barber.getDay({ date: MONDAY }))[0]).toMatchObject({ customerName: "Slettet", customerPhone: "", price: 200 });
  });

  it("gathers customers and numbers", async () => {
    const { barber, serviceId, chairs } = await openShop();
    const chairId = chairs[0]!.id;
    for (const [start, phone] of [[540, "11111111"], [600, "+45 11 11 11 11"], [660, "22222222"]] as const) {
      await barber.addWalkIn({ chairId, serviceId, date: MONDAY, start, name: "Bo", phone });
    }
    now = at(MONDAY, 720);
    const last = (await barber.getDay({ date: MONDAY }))[2]!;
    await barber.setStatus({ id: last.id, from: "booked", to: "no_show" });
    expect(await barber.getCustomers({})).toMatchObject([{ phone: "+4511111111", visits: 2, spent: 400 }, { visits: 0, noShows: 1 }]);
    expect(await barber.getStats({})).toMatchObject({ recent: { revenue: 400, customers: 2, noShows: 1 }, services: [{ name: "Klip", count: 2 }] });
  });

  it("gives the barber the day at a glance", async () => {
    const { barber, slug, serviceId, chairs } = await openShop();
    const chairId = chairs[0]!.id;
    const walkIn = (start: number, name: string) => barber.addWalkIn({ chairId, serviceId, date: MONDAY, start, name });
    await walkIn(540, "Første");
    await walkIn(600, "Nu");
    await walkIn(660, "Snart");
    await barber.blockTime({ chairId, date: MONDAY, start: 720, end: 750 });
    await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(addDays(MONDAY, 1), 600), ...guest });
    now = at(MONDAY, 607);
    const view = await barber.getOverview({});
    expect(view).toMatchObject({
      closed: null,
      day: { count: 3, done: 1, expected: 600, earned: 200, noShows: 0 },
      chairs: [{ current: { customerName: "Nu" }, next: { customerName: "Snart" } }],
      recent: [{ customerName: "Kunde" }],
    });
    expect(view.chairs[0]!.gaps).toEqual([[630, 660], [690, 720], [750, 1020]].map(([a, b]) => ({ startsAt: at(MONDAY, a!), endsAt: at(MONDAY, b!) })));
    expect(view.week[0]).toMatchObject({ count: 3, percent: 20 }); // 90 of 450 minutes
    expect(view.week[1]!.count).toBe(1);
    expect(view.week[5]!.percent).toBeNull();
  });

  it("connects Google with the owner's consent and keeps reviews for 30 days at most", async () => {
    const { barber, slug } = await openShop();
    await expect(barber.exportGoogleHours({})).rejects.toThrow("Forbind din Google");
    const { state } = await barber.startGoogle({});
    await expect(barber.finishGoogle({ code: "x", state: "gættet" })).rejects.toThrow("afbrudt");
    await barber.finishGoogle({ code: "x", state });
    await expect(barber.finishGoogle({ code: "x", state })).rejects.toThrow("afbrudt");
    expect(await barber.getGoogle({})).toMatchObject({ connected: true, title: "Kniv & Kam", same: false, reviews: { count: 38 } });

    expect((await visitor().getShop({ slug })).google).toBeNull();
    await barber.showGoogleReviews({ show: true });
    const seen = await visitor().getShop({ slug });
    expect(seen.google).toMatchObject({ average: 4.7 });
    expect(seen.rating).toBeNull(); // never mixed with our own
    expect(JSON.stringify(seen)).not.toContain("accounts/1");

    await barber.exportGoogleHours({});
    expect(mails.at(-1)!.subject).toContain("Google-profil er ændret");
    expect((await barber.getGoogle({})).same).toBe(true);

    google.reviews = async () => { throw new GoogleAccessLost(); };
    const jobs = { store, google, now: () => now, sendMail: () => {}, sendSms: () => {} };
    now += 10 * 86_400_000;
    await runJobs(jobs, 0);
    expect((await visitor().getShop({ slug })).google).not.toBeNull();
    now += 20 * 86_400_000;
    expect((await visitor().getShop({ slug })).google).toBeNull();
    await runJobs(jobs, 0);
    expect((await store.googleLink((await barber.myShop({})).shop.id))!.reviews).toBeNull();
    await barber.disconnectGoogle({});
    expect(await barber.getGoogle({})).toMatchObject({ connected: false });
  });

  it("takes hours from Google and counts where customers come from", async () => {
    const { barber, slug, serviceId } = await openShop(2);
    const { state } = await barber.startGoogle({});
    await barber.finishGoogle({ code: "x", state });
    await barber.importGoogleHours({});
    expect((await barber.myShop({})).chairs.map((x) => x.hours[5])).toEqual([{ from: 600, to: 840 }, { from: 600, to: 840 }]);
    for (const [n, source] of (["google", "google", ""] as const).entries()) {
      await visitor().book({ slug, serviceIds: [serviceId], chairId: null, startsAt: at(MONDAY, 600 + n * 30), ...guest, source });
    }
    now = at(MONDAY, 1100);
    expect((await barber.getStats({})).sources).toEqual([{ name: "Google", count: 2 }, { name: "BarberZone og direkte", count: 1 }]);
    await expect(barber.saveChannels({ instagram: "", facebook: "", tiktok: "", posts: ["https://evil.dk"] })).rejects.toThrow("ikke et opslag");
  });

  it("stores real pictures only, and one cover", async () => {
    const { barber, slug } = await openShop();
    const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 1, 2));
    await expect(barber.addPhoto({ kind: "work", chairId: null, data: btoa("<svg onload=alert(1)>") })).rejects.toThrow("JPG");
    await barber.addPhoto({ kind: "cover", chairId: null, data: jpeg });
    await barber.addPhoto({ kind: "cover", chairId: null, data: jpeg });
    const { photos } = await visitor().getShop({ slug });
    expect(photos).toHaveLength(1);
    expect(await store.photoData(photos[0]!.id)).toMatchObject({ type: "image/jpeg" });
    const thief = visitor();
    await thief.signUp({ ...signUp, email: "tyv@example.com" });
    await thief.removePhoto({ id: photos[0]!.id });
    expect((await visitor().getShop({ slug })).photos).toHaveLength(1);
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
