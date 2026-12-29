import { z } from "zod";
import { HORIZON_DAYS, freeSlots } from "./availability";
import * as mails from "./mails";
import { Taken, type Store } from "./store";
import { MINUTE, addDays, at, dateOf, friendlyDate, timeOf, weekday } from "./time";
import type { Booking, Chair, Hours, Service, Shop, User } from "./types";

// Every action in the app, with its input rules. The server exposes each one as
// POST /api/<name>; the clickable demo calls them directly in the browser.

export class ApiError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type Mail = { to: string; subject: string; text: string };

export type Context = {
  store: Store;
  now: () => number;
  /** The visitor's session token, if any. */
  session: string | null;
  setSession: (token: string | null) => void;
  /** Hands a mail over. Must not throw: a booking stands even if the mail fails. */
  sendMail: (mail: Mail) => void;
  hashPassword: (password: string) => Promise<string>;
  checkPassword: (password: string, hash: string) => Promise<boolean>;
  /** Where the site lives, for links in mails. */
  siteUrl: string;
};

type OwnerContext = Context & { user: User; shop: Shop };

const SESSION_DAYS = 60;

const text = (label: string, max: number) =>
  z.string().trim().min(1, `Skriv ${label}.`).max(max, `Skriv højst ${max} tegn i ${label}.`);
const optional = (max: number) => z.string().trim().max(max, `Skriv højst ${max} tegn.`).default("");
const email = z.string().trim().toLowerCase().max(200).pipe(z.email("Skriv en gyldig e-mail."));
const phone = z
  .string()
  .trim()
  .regex(/^\+?[\d ]{8,20}$/, "Skriv et gyldigt telefonnummer med mindst 8 cifre.");
const password = z.string().min(10, "Adgangskoden skal være på mindst 10 tegn.").max(200, "Adgangskoden er for lang.");
const id = z.uuid("Vælg fra listen.");
const date = z.iso.date("Vælg en dato.");
const quarter = z.number().int().min(0).max(1440).multipleOf(15);
const hours = z
  .array(z.object({ from: quarter, to: quarter }).refine((h) => h.from < h.to, "Lukketid skal ligge efter åbningstid.").nullable())
  .length(7);

const none = z.object({}).default({});

const open = <S extends z.ZodType, R>(input: S, run: (c: Context, i: z.output<S>) => Promise<R>) => ({ input, run });

const owner = <S extends z.ZodType, R>(input: S, run: (c: OwnerContext, i: z.output<S>) => Promise<R>) => ({
  input,
  run: async (c: Context, i: z.output<S>): Promise<R> => {
    const user = c.session ? await c.store.userBySession(await sha256(c.session), c.now()) : null;
    const shop = user && (await c.store.shopById(user.shopId));
    if (!user || !shop) throw new ApiError("Du skal logge ind først.", 401);
    return run({ ...c, user, shop }, i);
  },
});

export const actions = {
  // ---- For customers ----

  listShops: open(z.object({ query: z.string().trim().max(80).default("") }), async (c, i) => {
    const now = c.now();
    const today = dateOf(now);
    const shops = await c.store.publishedShops(i.query);
    const ids = shops.map((s) => s.id);
    const [services, chairs, bookings] = await Promise.all([
      c.store.services(ids),
      c.store.chairs(ids),
      c.store.bookings(ids, at(today, 0), at(addDays(today, 15), 0)),
    ]);
    const list = shops.map((shop) => {
      const own = services.filter((s) => s.shopId === shop.id);
      const seats = chairs.filter((x) => x.shopId === shop.id);
      const shortest = Math.min(...own.map((s) => s.minutes));
      let nextFree: number | null = null;
      for (let d = 0; d < 14 && nextFree === null; d++) {
        const starts = seats.flatMap((chair) =>
          freeSlots({
            hours: chair.hours,
            date: addDays(today, d),
            minutes: shortest,
            busy: bookings.filter((b) => b.chairId === chair.id && b.status === "booked"),
            now,
          }),
        );
        if (starts.length) nextFree = Math.min(...starts);
      }
      // The day shown is the first with a free chair, so an evening visitor sees tomorrow.
      const day = nextFree === null ? today : dateOf(nextFree);
      return {
        slug: shop.slug,
        name: shop.name,
        address: shop.address,
        city: shop.city,
        fromPrice: own.length ? Math.min(...own.map((s) => s.price)) : null,
        nextFree,
        date: day,
        // Only when a chair is busy, never by whom.
        chairs: seats.map((chair) => {
          const hours = chair.hours[weekday(day)];
          return {
            id: chair.id,
            name: chair.name,
            open: hours ? { startsAt: at(day, hours.from), endsAt: at(day, hours.to) } : null,
            busy: bookings
              .filter((b) => b.chairId === chair.id && b.status === "booked" && dateOf(b.startsAt) === day)
              .map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt })),
          };
        }),
      };
    });
    return list.sort((a, b) => (a.nextFree ?? Infinity) - (b.nextFree ?? Infinity));
  }),

  getShop: open(z.object({ slug: z.string().max(100) }), async (c, i) => {
    const shop = await visibleShop(c, i.slug);
    const [services, chairs] = await Promise.all([c.store.services([shop.id]), c.store.chairs([shop.id])]);
    return { shop, services, chairs };
  }),

  /** Free start times for a cut, day by day. Without a chair: any chair will do. */
  getSlots: open(
    z.object({ slug: z.string().max(100), serviceId: id, chairId: id.nullable(), from: date, days: z.number().int().min(1).max(14) }),
    async (c, i) => {
      const shop = await visibleShop(c, i.slug);
      const service = await findService(c, shop.id, i.serviceId);
      const seats = await findChairs(c, shop.id, i.chairId);
      const busy = await c.store.bookings([shop.id], at(i.from, 0), at(addDays(i.from, i.days), 0));
      return Array.from({ length: i.days }, (_, d) => {
        const day = addDays(i.from, d);
        const starts = new Set(seats.flatMap((chair) => slotsFor(c, chair, day, service.minutes, busy)));
        return { date: day, starts: [...starts].sort((a, b) => a - b) };
      });
    },
  ),

  book: open(
    z.object({
      slug: z.string().max(100),
      serviceId: id,
      chairId: id.nullable(),
      startsAt: z.number().int(),
      name: text("dit navn", 80),
      phone,
      email,
      note: optional(300),
    }),
    async (c, i) => {
      const shop = await visibleShop(c, i.slug);
      const service = await findService(c, shop.id, i.serviceId);
      const seats = await findChairs(c, shop.id, i.chairId);
      const day = dateOf(i.startsAt);
      const busy = await c.store.bookings([shop.id], at(day, 0), at(addDays(day, 1), 0));
      const load = (chair: Chair) => busy.filter((b) => b.chairId === chair.id).length;
      const free = seats
        .filter((chair) => slotsFor(c, chair, day, service.minutes, busy).includes(i.startsAt))
        .sort((a, b) => load(a) - load(b));

      const token = randomToken();
      for (const chair of free) {
        const booking = newBooking(shop.id, chair.id, i.startsAt, i.startsAt + service.minutes * MINUTE, {
          serviceName: service.name,
          price: service.price,
          customerName: i.name,
          customerPhone: i.phone,
          customerEmail: i.email,
          note: i.note,
        });
        try {
          await c.store.addBooking(booking, await sha256(token));
        } catch (e) {
          // Somebody else took this chair a moment ago; try the next one.
          if (e instanceof Taken) continue;
          throw e;
        }
        c.sendMail(mails.confirmed(booking, shop, chair.name, `${c.siteUrl}/tid/${token}`));
        return { token };
      }
      throw new ApiError("Tiden er lige blevet taget. Vælg en anden.", 409);
    },
  ),

  getBooking: open(z.object({ token: z.string().max(100) }), async (c, i) => {
    const booking = await c.store.bookingByToken(await sha256(i.token));
    const shop = booking && (await c.store.shopById(booking.shopId));
    if (!booking || !shop) throw new ApiError("Vi kan ikke finde den tid. Tjek, at du har hele linket med.", 404);
    const chair = (await c.store.chairs([shop.id])).find((x) => x.id === booking.chairId);
    return {
      serviceName: booking.serviceName,
      price: booking.price,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      status: booking.status,
      chairName: chair?.name ?? "",
      shop,
      canCancel: booking.status === "booked" && booking.startsAt > c.now(),
    };
  }),

  cancelBooking: open(z.object({ token: z.string().max(100) }), async (c, i) => {
    const booking = await c.store.bookingByToken(await sha256(i.token));
    if (!booking) throw new ApiError("Vi kan ikke finde den tid.", 404);
    if (booking.startsAt <= c.now()) throw new ApiError("Tiden er allerede begyndt og kan ikke aflyses her.");
    const done = await c.store.setStatus(booking.shopId, booking.id, "booked", "cancelled");
    const shop = await c.store.shopById(booking.shopId);
    if (done && shop) c.sendMail(mails.cancelledByCustomer(done, shop));
    return {};
  }),

  // ---- Account ----

  signUp: open(
    z.object({
      name: text("dit navn", 60),
      shopName: text("shoppens navn", 80),
      address: text("adressen", 120),
      city: text("byen", 60),
      phone,
      email,
      password,
    }),
    async (c, i) => {
      const shop: Shop = {
        id: crypto.randomUUID(),
        slug: slugify(i.shopName),
        name: i.shopName,
        description: "",
        address: i.address,
        city: i.city,
        phone: i.phone,
        published: false,
      };
      const user: User = {
        id: crypto.randomUUID(),
        shopId: shop.id,
        email: i.email,
        passwordHash: await c.hashPassword(i.password),
      };
      const chair: Chair = { id: crypto.randomUUID(), shopId: shop.id, name: i.name, hours: defaultHours() };
      for (let attempt = 0; ; attempt++) {
        try {
          await c.store.createShop(shop, user, chair);
          break;
        } catch (e) {
          if (!(e instanceof Taken) || attempt > 4) throw e;
          if (e.what === "email") throw new ApiError("Der findes allerede en konto med den e-mail. Log ind i stedet.", 409);
          shop.slug = `${slugify(i.shopName)}-${randomToken().slice(0, 4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
        }
      }
      await startSession(c, user.id);
      return {};
    },
  ),

  logIn: open(z.object({ email, password: z.string().max(200) }), async (c, i) => {
    const user = await c.store.userByEmail(i.email);
    // Check against something even when the account doesn't exist, so timing gives nothing away.
    const ok = await c.checkPassword(i.password, user?.passwordHash ?? "");
    if (!user || !ok) throw new ApiError("E-mail eller adgangskode er forkert.", 401);
    await startSession(c, user.id);
    return {};
  }),

  logOut: open(none, async (c) => {
    if (c.session) await c.store.deleteSession(await sha256(c.session));
    c.setSession(null);
    return {};
  }),

  requestReset: open(z.object({ email }), async (c, i) => {
    const user = await c.store.userByEmail(i.email);
    if (user) {
      const token = randomToken();
      await c.store.createReset(await sha256(token), user.id, c.now() + 60 * MINUTE);
      c.sendMail(mails.resetPassword(user.email, `${c.siteUrl}/barber/ny-adgangskode/${token}`));
    }
    return {};
  }),

  resetPassword: open(z.object({ token: z.string().max(100), password }), async (c, i) => {
    const userId = await c.store.consumeReset(await sha256(i.token), c.now());
    if (!userId) throw new ApiError("Linket er udløbet eller brugt. Bed om et nyt.");
    await c.store.setPassword(userId, await c.hashPassword(i.password));
    await c.store.deleteSessionsOf(userId);
    await startSession(c, userId);
    return {};
  }),

  // ---- For barbers ----

  myShop: owner(none, async (c) => {
    const [services, chairs] = await Promise.all([c.store.services([c.shop.id]), c.store.chairs([c.shop.id])]);
    return { shop: c.shop, email: c.user.email, services, chairs };
  }),

  saveShop: owner(
    z.object({
      name: text("shoppens navn", 80),
      description: optional(500),
      address: text("adressen", 120),
      city: text("byen", 60),
      phone,
    }),
    async (c, i) => {
      await c.store.updateShop({ ...c.shop, ...i });
      return {};
    },
  ),

  setPublished: owner(z.object({ published: z.boolean() }), async (c, i) => {
    if (i.published) {
      const [services, chairs] = await Promise.all([c.store.services([c.shop.id]), c.store.chairs([c.shop.id])]);
      if (!services.length) throw new ApiError("Tilføj mindst én klipning, før du åbner for booking.");
      if (!chairs.some((x) => x.hours.some(Boolean))) throw new ApiError("Mindst én stol skal have arbejdstider, før du åbner for booking.");
    }
    await c.store.updateShop({ ...c.shop, published: i.published });
    return {};
  }),

  saveService: owner(
    z.object({
      id: id.nullable(),
      name: text("et navn", 60),
      description: optional(200),
      minutes: z.number("Vælg en varighed.").int().min(15).max(240).multipleOf(15, "Varigheden skal gå op i 15 minutter."),
      price: z.number("Skriv en pris.").int("Skriv prisen i hele kroner.").min(0, "Prisen kan ikke være negativ.").max(10_000, "Prisen er for høj."),
    }),
    async (c, i) => {
      if (i.id) await findService(c, c.shop.id, i.id);
      await c.store.saveService({ ...i, id: i.id ?? crypto.randomUUID(), shopId: c.shop.id });
      return {};
    },
  ),

  removeService: owner(z.object({ id }), async (c, i) => {
    const services = await c.store.services([c.shop.id]);
    if (c.shop.published && services.length === 1) throw new ApiError("Luk for booking, før du fjerner din sidste klipning.");
    await c.store.removeService(c.shop.id, i.id);
    return {};
  }),

  saveChair: owner(z.object({ id: id.nullable(), name: text("et navn", 60), hours }), async (c, i) => {
    if (i.id) await findChairs(c, c.shop.id, i.id);
    await c.store.saveChair({ ...i, id: i.id ?? crypto.randomUUID(), shopId: c.shop.id });
    return {};
  }),

  removeChair: owner(z.object({ id }), async (c, i) => {
    const chairs = await c.store.chairs([c.shop.id]);
    if (chairs.length === 1) throw new ApiError("Shoppen skal have mindst én stol.");
    if (await c.store.hasUpcoming(i.id, c.now())) throw new ApiError("Der er kommende tider i stolen. Aflys dem først.");
    await c.store.removeChair(c.shop.id, i.id);
    return {};
  }),

  getDay: owner(z.object({ date }), async (c, i) => c.store.bookings([c.shop.id], at(i.date, 0), at(addDays(i.date, 1), 0))),

  /** A walk-in or a phone booking. The barber may book outside opening hours. */
  addWalkIn: owner(
    z.object({ chairId: id, serviceId: id, date, start: quarter, name: text("kundens navn", 80), phone: optional(20), note: optional(300) }),
    async (c, i) => {
      await findChairs(c, c.shop.id, i.chairId);
      const service = await findService(c, c.shop.id, i.serviceId);
      const start = at(i.date, i.start);
      await addOrExplain(
        c,
        newBooking(c.shop.id, i.chairId, start, start + service.minutes * MINUTE, {
          serviceName: service.name,
          price: service.price,
          customerName: i.name,
          customerPhone: i.phone,
          note: i.note,
        }),
      );
      return {};
    },
  ),

  /** Close a chair for part of a day: lunch, an errand, a day off. */
  blockTime: owner(
    z
      .object({ chairId: id, date, start: quarter, end: quarter, note: optional(80) })
      .refine((b) => b.start < b.end, { message: "Slut skal ligge efter start.", path: ["end"] }),
    async (c, i) => {
      await findChairs(c, c.shop.id, i.chairId);
      await addOrExplain(c, newBooking(c.shop.id, i.chairId, at(i.date, i.start), at(i.date, i.end), { kind: "block", note: i.note }));
      return {};
    },
  ),

  setStatus: owner(
    z.object({ id, from: z.enum(["booked", "no_show"]), to: z.enum(["booked", "no_show", "cancelled"]) }),
    async (c, i) => {
      let done: Booking | null;
      try {
        done = await c.store.setStatus(c.shop.id, i.id, i.from, i.to);
      } catch (e) {
        if (e instanceof Taken) throw new ApiError("Der ligger allerede noget andet på den tid.", 409);
        throw e;
      }
      if (!done) throw new ApiError("Tiden er blevet ændret i mellemtiden. Opdater siden.", 409);
      if (i.to === "cancelled" && done.customerEmail && done.startsAt > c.now()) {
        c.sendMail(mails.cancelledByShop(done, c.shop, `${c.siteUrl}/${c.shop.slug}`));
      }
      return {};
    },
  ),
};

export type Actions = typeof actions;
export type ActionName = keyof Actions;
export type Api = {
  [K in ActionName]: (input: z.input<Actions[K]["input"]>) => ReturnType<Actions[K]["run"]>;
};

export async function perform(name: string, context: Context, input: unknown): Promise<unknown> {
  if (!Object.hasOwn(actions, name)) throw new ApiError("Findes ikke.", 404);
  const action = actions[name as ActionName];
  const parsed = action.input.safeParse(input);
  if (!parsed.success) throw new ApiError(parsed.error.issues[0]?.message ?? "Tjek felterne.");
  return action.run(context as never, parsed.data as never);
}

// ---- Helpers ----

/** Slugs that would collide with the app's own pages. */
const RESERVED = new Set(["barber", "tid", "api", "assets", "privatliv"]);

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return !slug || RESERVED.has(slug) ? `shop-${slug || "ny"}` : slug;
}

function defaultHours(): Hours {
  const day = { from: 9 * 60, to: 17 * 60 };
  return [day, day, day, day, day, null, null].map((d) => d && { ...d });
}

async function visibleShop(c: Context, slug: string): Promise<Shop> {
  const shop = await c.store.shopBySlug(slug);
  if (!shop?.published) throw new ApiError("Vi kan ikke finde den shop. Måske har den lukket for booking.", 404);
  return shop;
}

async function findService(c: Context, shopId: string, serviceId: string): Promise<Service> {
  const service = (await c.store.services([shopId])).find((s) => s.id === serviceId);
  if (!service) throw new ApiError("Den klipning findes ikke længere. Vælg en anden.", 404);
  return service;
}

async function findChairs(c: Context, shopId: string, chairId: string | null): Promise<Chair[]> {
  const chairs = await c.store.chairs([shopId]);
  if (chairId === null) return chairs;
  const chair = chairs.find((x) => x.id === chairId);
  if (!chair) throw new ApiError("Den stol findes ikke længere. Vælg en anden.", 404);
  return [chair];
}

function slotsFor(c: Context, chair: Chair, day: string, minutes: number, bookings: Booking[]): number[] {
  if (day > addDays(dateOf(c.now()), HORIZON_DAYS)) return [];
  const busy = bookings.filter((b) => b.chairId === chair.id && b.status === "booked");
  return freeSlots({ hours: chair.hours, date: day, minutes, busy, now: c.now() });
}

function newBooking(shopId: string, chairId: string, startsAt: number, endsAt: number, rest: Partial<Booking>): Booking {
  return {
    id: crypto.randomUUID(),
    shopId,
    chairId,
    startsAt,
    endsAt,
    kind: "booking",
    serviceName: "",
    price: 0,
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    note: "",
    status: "booked",
    ...rest,
  };
}

async function addOrExplain(c: OwnerContext, booking: Booking) {
  try {
    await c.store.addBooking(booking, null);
  } catch (e) {
    if (!(e instanceof Taken)) throw e;
    const day = friendlyDate(dateOf(booking.startsAt), dateOf(c.now()));
    throw new ApiError(`Stolen er optaget ${day} mellem ${timeOf(booking.startsAt)} og ${timeOf(booking.endsAt)}.`, 409);
  }
}

async function startSession(c: Context, userId: string) {
  const token = randomToken();
  await c.store.createSession(await sha256(token), userId, c.now() + SESSION_DAYS * 1440 * MINUTE);
  c.setSession(token);
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
