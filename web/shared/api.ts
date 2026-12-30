import { z } from "zod";
import { HORIZON_DAYS, freeSlots, gapsIn } from "./availability";
import { MAX_POSTS, SOURCES, SOURCE_NAMES, isSource, parsePost, postLink } from "./channels";
import { type Google, GoogleAccessLost, FORGET_AFTER, sameHours, shopHours } from "./google";
import { facebookName, instagramName, tiktokName } from "./handles";
import { holidayName } from "./holidays";
import { MAX_WORK_PHOTOS } from "./limits";
import * as mails from "./mails";
import { parsePhone } from "./phone";
import { Taken, type Store } from "./store";
import { MINUTE, addDays, at, dateOf, friendlyDate, timeOf, weekday } from "./time";
import type { Booking, Chair, GoogleLink, Hours, Photo, Service, Shop, User } from "./types";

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
  /** Same promise as sendMail. Does nothing when no SMS provider is set up. */
  sendSms: (phone: string, text: string) => void;
  hashPassword: (password: string) => Promise<string>;
  checkPassword: (password: string, hash: string) => Promise<boolean>;
  /** Where the site lives, for links in mails. */
  siteUrl: string;
  /** Missing until the app has its own approval from Google. */
  google?: Google | null;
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
  .max(30)
  .transform((value, c) => {
    const parsed = parsePhone(value);
    if (parsed) return parsed;
    c.addIssue("Skriv et telefonnummer med 8 cifre. Er det udenlandsk, så begynd med + og landekoden.");
    return z.NEVER;
  });
const zip = z.string().trim().regex(/^\d{4}$/, "Skriv et postnummer med 4 cifre.");
const picked = z.array(z.uuid()).min(1, "Vælg en klipning.").max(4, "Vælg højst fire ting på én gang.");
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
    const [reviews, photos] = await Promise.all([c.store.reviews(ids), c.store.photos(ids)]);
    const list = shops.map((shop) => {
      const own = services.filter((s) => s.shopId === shop.id);
      const seats = chairs.filter((x) => x.shopId === shop.id);
      const shortest = Math.min(...own.map((s) => s.minutes));
      const upcoming = firstFree(c, shop, seats, shortest, bookings);
      const nextFree = upcoming[0] ?? null;
      // The day shown is the first with a free chair, so an evening visitor sees tomorrow.
      const day = nextFree === null ? today : dateOf(nextFree);
      return {
        slug: shop.slug,
        name: shop.name,
        address: shop.address,
        zip: shop.zip,
        city: shop.city,
        dropIn: shop.dropIn,
        mobilepay: Boolean(shop.mobilepay),
        cover: photos.find((p) => p.shopId === shop.id && p.kind === "cover")?.id ?? null,
        rating: ratingOf(reviews.filter((r) => r.shopId === shop.id)),
        fromPrice: own.length ? Math.min(...own.map((s) => s.price)) : null,
        nextFree,
        upcoming,
        date: day,
        // Only when a chair is busy, never by whom.
        chairs: seats.map((chair) => {
          const hours = hoursOn(shop, chair, day)[weekday(day)];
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
    const today = dateOf(c.now());
    const ids = [shop.id];
    const [services, chairs, bookings, reviews, photos] = await Promise.all([
      c.store.services(ids),
      c.store.chairs(ids),
      c.store.bookings(ids, at(today, 0), at(addDays(today, 15), 0)),
      c.store.reviews(ids),
      c.store.photos(ids),
    ]);
    const shortest = Math.min(...services.map((s) => s.minutes));
    return {
      shop,
      services,
      chairs: chairs.map((chair) => ({ ...chair, nextFree: firstFree(c, shop, [chair], shortest, bookings)[0] ?? null })),
      photos,
      google: await publicGoogle(c, shop.id),
      rating: ratingOf(reviews),
      reviews: reviews.slice(0, 30).map(({ id, name, rating, text, createdAt, chairId }) => ({ id, name, rating, text, createdAt, chairId })),
    };
  }),

  /** Free start times for a cut, day by day. Without a chair: any chair will do. */
  getSlots: open(
    z.object({ slug: z.string().max(100), serviceIds: picked, chairId: id.nullable(), from: date, days: z.number().int().min(1).max(14) }),
    async (c, i) => {
      const shop = await visibleShop(c, i.slug);
      const service = await findServices(c, shop.id, i.serviceIds);
      const seats = await findChairs(c, shop.id, i.chairId);
      const busy = await c.store.bookings([shop.id], at(i.from, 0), at(addDays(i.from, i.days), 0));
      return Array.from({ length: i.days }, (_, d) => {
        const day = addDays(i.from, d);
        const starts = new Set(seats.flatMap((chair) => slotsFor(c, shop, chair, day, service.minutes, busy)));
        return { date: day, starts: [...starts].sort((a, b) => a - b), closed: closedFor(shop, day) };
      });
    },
  ),

  book: open(
    z.object({
      slug: z.string().max(100),
      serviceIds: picked,
      chairId: id.nullable(),
      startsAt: z.number().int(),
      name: text("dit navn", 80),
      phone,
      email,
      note: optional(300),
      source: z.enum(["", ...SOURCES]).default(""),
    }),
    async (c, i) => {
      const shop = await visibleShop(c, i.slug);
      const service = await findServices(c, shop.id, i.serviceIds);
      const seats = await findChairs(c, shop.id, i.chairId);
      const day = dateOf(i.startsAt);
      const busy = await c.store.bookings([shop.id], at(day, 0), at(addDays(day, 1), 0));
      const load = (chair: Chair) => busy.filter((b) => b.chairId === chair.id).length;
      const free = seats
        .filter((chair) => slotsFor(c, shop, chair, day, service.minutes, busy).includes(i.startsAt))
        .sort((a, b) => load(a) - load(b));

      const token = randomToken();
      for (const chair of free) {
        const booking = newBooking(c, shop.id, chair.id, i.startsAt, i.startsAt + service.minutes * MINUTE, {
          serviceIds: i.serviceIds,
          serviceName: service.name,
          price: service.price,
          reminded: alreadySoon(c, i.startsAt),
          customerName: i.name,
          customerPhone: i.phone,
          customerEmail: i.email,
          note: i.note,
          source: i.source,
        });
        try {
          await c.store.addBooking(booking, await sha256(token));
        } catch (e) {
          // Somebody else took this chair a moment ago; try the next one.
          if (e instanceof Taken) continue;
          throw e;
        }
        c.sendMail(mails.confirmed(booking, shop, chair.name, `${c.siteUrl}/tid/${token}`));
        await tellShop(c, "Ny tid", booking);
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
    const reviewed = (await c.store.reviews([shop.id])).some((r) => r.bookingId === booking.id);
    return {
      serviceName: booking.serviceName,
      price: booking.price,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      status: booking.status,
      serviceIds: booking.serviceIds,
      chairId: chair?.id ?? null,
      chairName: chair?.name ?? "",
      shop,
      canChange: canChange(c, shop, booking),
      upcoming: booking.status === "booked" && booking.startsAt > c.now(),
      canReview: booking.status === "booked" && booking.endsAt < c.now() && !reviewed,
      reviewed,
    };
  }),

  cancelBooking: open(z.object({ token: z.string().max(100) }), async (c, i) => {
    const booking = await c.store.bookingByToken(await sha256(i.token));
    const shop = booking && (await c.store.shopById(booking.shopId));
    if (!booking || !shop) throw new ApiError("Vi kan ikke finde den tid.", 404);
    if (booking.status === "cancelled") return {};
    if (!canChange(c, shop, booking)) throw new ApiError("Det er for sent at aflyse her. Ring til shoppen.");
    const done = await c.store.setStatus(booking.shopId, booking.id, "booked", "cancelled");
    if (done) {
      c.sendMail(mails.cancelledByCustomer(done, shop));
      await tellShop(c, "Aflyst tid", done);
    }
    return {};
  }),

  /** Free times in the same chair for a booking that is to be moved. */
  getMoveSlots: open(z.object({ token: z.string().max(100), from: date, days: z.number().int().min(1).max(14) }), async (c, i) => {
    const { booking, shop, chair } = await movable(c, i.token);
    const minutes = (booking.endsAt - booking.startsAt) / MINUTE;
    const others = (await c.store.bookings([shop.id], at(i.from, 0), at(addDays(i.from, i.days), 0))).filter((b) => b.id !== booking.id);
    return Array.from({ length: i.days }, (_, d) => {
      const day = addDays(i.from, d);
      const starts = slotsFor(c, shop, chair, day, minutes, others).filter((s) => s !== booking.startsAt);
      return { date: day, starts, closed: closedFor(shop, day) };
    });
  }),

  moveBooking: open(z.object({ token: z.string().max(100), startsAt: z.number().int() }), async (c, i) => {
    const { booking, shop, chair } = await movable(c, i.token);
    const day = dateOf(i.startsAt);
    const length = booking.endsAt - booking.startsAt;
    const others = (await c.store.bookings([shop.id], at(day, 0), at(addDays(day, 1), 0))).filter((b) => b.id !== booking.id);
    const taken = new ApiError("Tiden er lige blevet taget. Vælg en anden.", 409);
    if (!slotsFor(c, shop, chair, day, length / MINUTE, others).includes(i.startsAt)) throw taken;
    try {
      const done = await c.store.moveBooking(shop.id, booking.id, i.startsAt, i.startsAt + length, alreadySoon(c, i.startsAt));
      if (!done) throw new ApiError("Tiden er aflyst og kan ikke flyttes.", 409);
      c.sendMail(mails.moved(done, shop));
      await tellShop(c, "Flyttet tid", done);
    } catch (e) {
      throw e instanceof Taken ? taken : e;
    }
    return {};
  }),

  /** Only someone who has been in the chair can review it. */
  addReview: open(
    z.object({ token: z.string().max(100), rating: z.number("Vælg antal stjerner.").int().min(1, "Vælg antal stjerner.").max(5), text: optional(500) }),
    async (c, i) => {
      const booking = await c.store.bookingByToken(await sha256(i.token));
      if (!booking || booking.status !== "booked" || booking.endsAt > c.now()) throw new ApiError("Du kan anmelde, når du har været i stolen.");
      const added = await c.store.addReview({
        id: crypto.randomUUID(),
        shopId: booking.shopId,
        bookingId: booking.id,
        chairId: booking.chairId,
        name: booking.customerName.split(" ")[0]!,
        rating: i.rating,
        text: i.text,
        createdAt: c.now(),
      });
      if (!added) throw new ApiError("Du har allerede anmeldt den her tid.");
      return {};
    },
  ),

  // ---- Account ----

  signUp: open(
    z.object({
      name: text("dit navn", 60),
      shopName: text("shoppens navn", 80),
      address: text("adressen", 120),
      zip,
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
        zip: i.zip,
        city: i.city,
        phone: i.phone,
        cvr: "",
        instagram: "",
        facebook: "",
        tiktok: "",
        posts: [],
        mobilepay: "",
        card: true,
        cash: true,
        dropIn: false,
        closedHolidays: true,
        cancelHours: 0,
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
    const photos = await c.store.photos([c.shop.id]);
    return { shop: c.shop, email: c.user.email, services, chairs, photos };
  }),

  saveShop: owner(
    z.object({
      name: text("shoppens navn", 80),
      description: optional(500),
      address: text("adressen", 120),
      zip,
      city: text("byen", 60),
      phone,
      cvr: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^(\d{8})?$/, "Et CVR-nummer har 8 cifre.")),
      mobilepay: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^(\d{4,8})?$/, "Skriv dit MobilePay-nummer med cifre.")),
      card: z.boolean(),
      cash: z.boolean(),
      dropIn: z.boolean(),
      closedHolidays: z.boolean(),
      cancelHours: z.number().int().min(0).max(72),
    }),
    async (c, i) => {
      await c.store.updateShop({ ...c.shop, ...i });
      return {};
    },
  ),

  saveChannels: owner(
    z.object({
      instagram: instagramName,
      facebook: facebookName,
      tiktok: tiktokName,
      posts: z.array(z.string().max(300)).max(MAX_POSTS, `Vis højst ${MAX_POSTS} opslag.`),
    }),
    async (c, i) => {
      const posts = i.posts.filter((p) => p.trim()).map((p) => {
        const post = parsePost(p);
        if (!post) throw new ApiError("Et af linkene er ikke et opslag. Åbn opslaget på Instagram eller TikTok i en browser, og kopiér adressen.");
        return post.network === "tiktok" ? p.trim().replace(/[?#].*$/, "") : postLink(post);
      });
      await c.store.updateShop({ ...c.shop, ...i, posts: [...new Set(posts)] });
      return {};
    },
  ),

  // ---- Google Business Profile ----

  /** What the barber sees under Channels. Asks Google for the current hours. */
  getGoogle: owner(none, async (c) => {
    const link = await c.store.googleLink(c.shop.id);
    const base = { available: Boolean(c.google), connected: Boolean(link?.access), lost: false, title: link?.title ?? "", showReviews: link?.showReviews ?? false };
    const none = { choices: [], hours: null, same: false, reviews: null, reviewUrl: "" };
    if (!c.google || !link?.access) return { ...base, ...none };
    try {
      const all = await c.google.locations(link.access);
      const mine = all.find((l) => l.name === link.location);
      return {
        ...base,
        choices: mine ? [] : all.map(({ name, title, address }) => ({ name, title, address })),
        hours: mine?.hours ?? null,
        same: Boolean(mine?.hours && sameHours(mine.hours, shopHours(await c.store.chairs([c.shop.id])))),
        reviews: link.reviews && { average: link.reviews.average, count: link.reviews.count },
        reviewUrl: link.reviewUrl,
      };
    } catch (e) {
      if (!(e instanceof GoogleAccessLost)) throw googleTrouble(e);
      return { ...base, ...none, lost: true };
    }
  }),

  startGoogle: owner(none, async (c) => {
    if (!c.google) throw new ApiError("Google er ikke slået til endnu.");
    const state = randomToken();
    const old = await c.store.googleLink(c.shop.id);
    await c.store.saveGoogleLink({ ...(old ?? emptyGoogleLink(c.shop.id)), state });
    return { url: c.google.consentUrl(state), state };
  }),

  /** The owner is back from Google. `state` proves that this shop asked. */
  finishGoogle: owner(z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(100) }), async (c, i) => {
    const link = await c.store.googleLink(c.shop.id);
    if (!c.google || !link?.state || link.state !== i.state) throw new ApiError("Forbindelsen til Google blev afbrudt. Prøv igen.");
    const access = await askGoogle(c.google.exchange(i.code));
    const fresh = { ...emptyGoogleLink(c.shop.id), access };
    await c.store.saveGoogleLink(fresh);
    const all = await askGoogle(c.google.locations(access));
    if (!all.length) throw new ApiError("Google-kontoen har ingen virksomhedsprofil. Log ind med den konto, der ejer profilen.");
    if (all.length === 1) await useLocation(c, c.google, fresh, all[0]!.name);
    return {};
  }),

  chooseGoogle: owner(z.object({ location: z.string().max(200) }), async (c, i) => {
    const { google, link } = await needGoogle(c, false);
    await useLocation(c, google, link, i.location);
    return {};
  }),

  /** Google's hours become every chair's hours. */
  importGoogleHours: owner(none, async (c) => {
    const { google, link } = await needGoogle(c);
    const hours = (await askGoogle(google.locations(link.access))).find((l) => l.name === link.location)?.hours;
    if (!hours) throw new ApiError("Der er ingen åbningstider på Google-profilen.");
    for (const chair of await c.store.chairs([c.shop.id])) await c.store.saveChair({ ...chair, hours });
    return {};
  }),

  /** Our hours, and the public holidays a year ahead, go to Google. Only when the owner asks. */
  exportGoogleHours: owner(none, async (c) => {
    const { google, link } = await needGoogle(c);
    const hours = shopHours(await c.store.chairs([c.shop.id]));
    if (!hours.some(Boolean)) throw new ApiError("Giv mindst én stol arbejdstider først.");
    const today = dateOf(c.now());
    const closed = Array.from({ length: 365 }, (_, d) => addDays(today, d)).filter((d) => closedFor(c.shop, d) && hours[weekday(d)]);
    await askGoogle(google.setHours(link.access, link.location, hours, closed));
    c.sendMail(mails.googleChanged(c.user.email, c.shop, "Åbningstiderne"));
    return {};
  }),

  addGoogleBooking: owner(none, async (c) => {
    const { google, link } = await needGoogle(c);
    if (!c.shop.published) throw new ApiError("Åbn for booking, før du sætter linket på Google.");
    await askGoogle(google.setBookingLink(link.access, link.location, `${c.siteUrl}/${c.shop.slug}?kilde=google`));
    c.sendMail(mails.googleChanged(c.user.email, c.shop, "Bookinglinket"));
    return {};
  }),

  showGoogleReviews: owner(z.object({ show: z.boolean() }), async (c, i) => {
    const { link } = await needGoogle(c);
    await c.store.saveGoogleLink({ ...link, showReviews: i.show });
    return {};
  }),

  disconnectGoogle: owner(none, async (c) => {
    const link = await c.store.googleLink(c.shop.id);
    // Our copy goes even if Google can't be reached.
    if (link?.access) await c.google?.revoke(link.access).catch(() => {});
    await c.store.deleteGoogleLink(c.shop.id);
    return {};
  }),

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

  addPhoto: owner(
    z.object({ kind: z.enum(["cover", "work", "chair"]), chairId: id.nullable(), data: z.string().max(1_400_000, "Billedet er for stort.") }),
    async (c, i) => {
      const chairId = i.kind === "chair" ? (await findChairs(c, c.shop.id, i.chairId ?? ""))[0]!.id : null;
      const bytes = fromBase64(i.data);
      const type = imageType(bytes);
      if (!type) throw new ApiError("Vælg et billede i JPG, PNG eller WebP.");
      const same = (await c.store.photos([c.shop.id])).filter((p) => p.kind === i.kind && p.chairId === chairId);
      if (i.kind === "work" && same.length >= MAX_WORK_PHOTOS) throw new ApiError(`Du kan vise ${MAX_WORK_PHOTOS} klip. Fjern et først.`);
      const photo: Photo = { id: crypto.randomUUID(), shopId: c.shop.id, kind: i.kind, chairId };
      await c.store.addPhoto(photo, bytes, type);
      if (i.kind !== "work") for (const old of same) await c.store.removePhoto(c.shop.id, old.id);
      return {};
    },
  ),

  removePhoto: owner(z.object({ id }), async (c, i) => {
    await c.store.removePhoto(c.shop.id, i.id);
    return {};
  }),

  /** Everyone who has been, or is coming, in the last two years. The same phone number is the same person. */
  getCustomers: owner(none, async (c) => {
    const now = c.now();
    const all = await c.store.bookings([c.shop.id], now - 730 * 1440 * MINUTE, now + (HORIZON_DAYS + 1) * 1440 * MINUTE);
    const people = new Map<string, { name: string; phone: string; email: string; visits: number; noShows: number; spent: number; last: number | null; next: number | null }>();
    for (const b of all) {
      const key = b.customerPhone || b.customerEmail;
      if (b.kind !== "booking" || !key) continue;
      const p = people.get(key) ?? { name: "", phone: "", email: "", visits: 0, noShows: 0, spent: 0, last: null, next: null };
      people.set(key, p);
      p.name = b.customerName;
      p.phone = b.customerPhone;
      p.email = b.customerEmail || p.email;
      if (b.status === "no_show") p.noShows++;
      else if (b.startsAt > now) p.next ??= b.startsAt;
      else {
        p.visits++;
        p.spent += b.price;
        p.last = b.startsAt;
      }
    }
    return [...people.values()].sort((a, b) => (b.last ?? b.next ?? 0) - (a.last ?? a.next ?? 0));
  }),

  /** The barber's start page: who is in the chair, what is left of today, and what is new. */
  getOverview: owner(none, async (c) => {
    const now = c.now();
    const today = dateOf(now);
    const [chairs, all, reviews] = await Promise.all([
      c.store.chairs([c.shop.id]),
      c.store.bookings([c.shop.id], at(today, 0), at(addDays(today, HORIZON_DAYS + 1), 0)),
      c.store.reviews([c.shop.id]),
    ]);
    const active = all.filter((b) => b.status === "booked" && chairs.some((x) => x.id === b.chairId));
    const cutsOn = (day: string) => active.filter((b) => b.kind === "booking" && dateOf(b.startsAt) === day);
    const mine = cutsOn(today);
    const done = mine.filter((b) => b.endsAt <= now);
    const total = (list: Booking[]) => list.reduce((n, b) => n + b.price, 0);
    return {
      closed: closedFor(c.shop, today),
      chairs: chairs.map((chair) => {
        const own = active.filter((b) => b.chairId === chair.id && dateOf(b.startsAt) === today);
        const h = hoursOn(c.shop, chair, today)[weekday(today)];
        const open = h ? { startsAt: at(today, h.from), endsAt: at(today, h.to) } : null;
        return {
          id: chair.id,
          open,
          current: own.find((b) => b.startsAt <= now && b.endsAt > now) ?? null,
          next: own.find((b) => b.kind === "booking" && b.startsAt > now) ?? null,
          gaps: open ? gapsIn(open, own, now) : [],
        };
      }),
      day: {
        count: mine.length,
        done: done.length,
        expected: total(mine),
        earned: total(done),
        noShows: all.filter((b) => b.status === "no_show" && dateOf(b.startsAt) === today).length,
      },
      week: Array.from({ length: 7 }, (_, d) => {
        const date = addDays(today, d);
        const minutes = (kind: Booking["kind"]) =>
          active.filter((b) => b.kind === kind && dateOf(b.startsAt) === date).reduce((n, b) => n + (b.endsAt - b.startsAt) / MINUTE, 0);
        const open = chairs.reduce((n, chair) => {
          const h = hoursOn(c.shop, chair, date)[weekday(date)];
          return n + (h ? h.to - h.from : 0);
        }, 0);
        const room = open - minutes("block");
        return {
          date,
          count: cutsOn(date).length,
          percent: open ? (room > 0 ? Math.min(100, Math.round((minutes("booking") / room) * 100)) : 100) : null,
          closed: closedFor(c.shop, date),
        };
      }),
      // Only online bookings leave an e-mail; the barber knows the walk-ins.
      recent: active
        .filter((b) => b.customerEmail && b.createdAt > now - 7 * 1440 * MINUTE)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 5),
      reviews: reviews.slice(0, 3),
    };
  }),

  /** The last 30 days against the 30 before. */
  getStats: owner(none, async (c) => {
    const now = c.now();
    const today = dateOf(now);
    const [chairs, all] = await Promise.all([
      c.store.chairs([c.shop.id]),
      c.store.bookings([c.shop.id], at(addDays(today, -59), 0), now),
    ]);
    const middle = at(addDays(today, -29), 0);
    const sum = (list: Booking[]) => {
      const cuts = list.filter((b) => b.kind === "booking");
      const came = cuts.filter((b) => b.status === "booked");
      return { revenue: came.reduce((n, b) => n + b.price, 0), customers: came.length, noShows: cuts.length - came.length };
    };
    const recent = all.filter((b) => b.startsAt >= middle);
    const names = new Map<string, number>();
    for (const b of recent) if (b.kind === "booking" && b.status === "booked") names.set(b.serviceName, (names.get(b.serviceName) ?? 0) + 1);

    // How full the chairs were, weekday by weekday.
    const open = Array<number>(7).fill(0);
    const used = Array<number>(7).fill(0);
    for (let d = 1; d < 30; d++) {
      const day = addDays(today, -d);
      for (const chair of chairs) {
        const h = hoursOn(c.shop, chair, day)[weekday(day)];
        if (h) open[weekday(day)]! += h.to - h.from;
      }
    }
    for (const b of recent) {
      const day = dateOf(b.startsAt);
      if (day === today || !chairs.some((x) => x.id === b.chairId)) continue;
      const minutes = (b.endsAt - b.startsAt) / MINUTE;
      if (b.kind === "block") open[weekday(day)]! -= minutes;
      else if (b.status === "booked") used[weekday(day)]! += minutes;
    }
    return {
      recent: sum(recent),
      before: sum(all.filter((b) => b.startsAt < middle)),
      services: [...names].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      sources: sourcesOf(recent),
      weekdays: open.map((minutes, n) => (minutes > 0 ? Math.min(100, Math.round((used[n]! / minutes) * 100)) : null)),
    };
  }),

  getDay: owner(z.object({ date }), async (c, i) => c.store.bookings([c.shop.id], at(i.date, 0), at(addDays(i.date, 1), 0))),

  /** A walk-in or a phone booking. The barber may book outside opening hours. */
  addWalkIn: owner(
    z.object({ chairId: id, serviceId: id, date, start: quarter, name: text("kundens navn", 80), phone: z.union([z.literal(""), phone]).default(""), note: optional(300) }),
    async (c, i) => {
      await findChairs(c, c.shop.id, i.chairId);
      const service = await findService(c, c.shop.id, i.serviceId);
      const start = at(i.date, i.start);
      await addOrExplain(
        c,
        newBooking(c, c.shop.id, i.chairId, start, start + service.minutes * MINUTE, {
          serviceIds: [service.id],
          serviceName: service.name,
          price: service.price,
          reminded: !i.phone || alreadySoon(c, start),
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
      await addOrExplain(c, newBooking(c, c.shop.id, i.chairId, at(i.date, i.start), at(i.date, i.end), { kind: "block", note: i.note }));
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
      if (i.to === "cancelled" && done.kind === "booking" && done.startsAt > c.now()) {
        if (done.customerEmail) c.sendMail(mails.cancelledByShop(done, c.shop, `${c.siteUrl}/${c.shop.slug}`));
        if (done.customerPhone) c.sendSms(done.customerPhone, mails.cancelledSms(done, c.shop));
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
const RESERVED = new Set(["barber", "tid", "api", "assets", "foto", "privatliv"]);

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

/** Several cuts in one visit: the time and the price are added up. */
async function findServices(c: Context, shopId: string, ids: string[]) {
  const all = await c.store.services([shopId]);
  const chosen = [...new Set(ids)].map((x) => all.find((s) => s.id === x));
  if (chosen.some((s) => !s)) throw new ApiError("En af klipningerne findes ikke længere. Vælg igen.", 404);
  return {
    name: chosen.map((s) => s!.name).join(" + "),
    minutes: chosen.reduce((n, s) => n + s!.minutes, 0),
    price: chosen.reduce((n, s) => n + s!.price, 0),
  };
}

async function findChairs(c: Context, shopId: string, chairId: string | null): Promise<Chair[]> {
  const chairs = await c.store.chairs([shopId]);
  if (chairId === null) return chairs;
  const chair = chairs.find((x) => x.id === chairId);
  if (!chair) throw new ApiError("Den stol findes ikke længere. Vælg en anden.", 404);
  return [chair];
}

const closedFor = (shop: Shop, day: string) => (shop.closedHolidays ? holidayName(day) : null);

const hoursOn = (shop: Shop, chair: Chair, day: string): Hours => (closedFor(shop, day) ? [] : chair.hours);

/** Up to three start times on the first day with room, within two weeks. */
function firstFree(c: Context, shop: Shop, chairs: Chair[], minutes: number, bookings: Booking[]): number[] {
  const today = dateOf(c.now());
  if (!Number.isFinite(minutes)) return [];
  for (let d = 0; d < 14; d++) {
    const starts = new Set(chairs.flatMap((chair) => slotsFor(c, shop, chair, addDays(today, d), minutes, bookings)));
    if (starts.size) return [...starts].sort((a, b) => a - b).slice(0, 3);
  }
  return [];
}

function ratingOf(reviews: { rating: number }[]) {
  if (!reviews.length) return null;
  return { count: reviews.length, average: reviews.reduce((n, r) => n + r.rating, 0) / reviews.length };
}

const canChange = (c: Context, shop: Shop, b: Booking) =>
  b.status === "booked" && b.startsAt - shop.cancelHours * 60 * MINUTE > c.now();

/** A time within a day needs no reminder: the customer has just booked it. */
const alreadySoon = (c: Context, startsAt: number) => startsAt <= c.now() + 1440 * MINUTE;

async function movable(c: Context, token: string) {
  const booking = await c.store.bookingByToken(await sha256(token));
  const shop = booking && (await c.store.shopById(booking.shopId));
  if (!booking || !shop) throw new ApiError("Vi kan ikke finde den tid.", 404);
  if (!canChange(c, shop, booking)) throw new ApiError("Det er for sent at flytte tiden her. Ring til shoppen.");
  return { booking, shop, chair: (await findChairs(c, shop.id, booking.chairId))[0]! };
}

async function tellShop(c: Context, what: Parameters<typeof mails.toShop>[1], booking: Booking) {
  const to = await c.store.ownerEmail(booking.shopId);
  if (to) c.sendMail(mails.toShop(to, what, booking, c.siteUrl));
}

function slotsFor(c: Context, shop: Shop, chair: Chair, day: string, minutes: number, bookings: Booking[]): number[] {
  if (day > addDays(dateOf(c.now()), HORIZON_DAYS)) return [];
  const busy = bookings.filter((b) => b.chairId === chair.id && b.status === "booked");
  return freeSlots({ hours: hoursOn(shop, chair, day), date: day, minutes, busy, now: c.now() });
}

function newBooking(c: Context, shopId: string, chairId: string, startsAt: number, endsAt: number, rest: Partial<Booking>): Booking {
  return {
    id: crypto.randomUUID(),
    shopId,
    chairId,
    startsAt,
    endsAt,
    kind: "booking",
    serviceIds: [],
    serviceName: "",
    price: 0,
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    note: "",
    status: "booked",
    source: "",
    reminded: true,
    createdAt: c.now(),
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

function fromBase64(data: string): Uint8Array {
  try {
    return Uint8Array.from(atob(data), (x) => x.charCodeAt(0));
  } catch {
    throw new ApiError("Billedet kunne ikke læses. Prøv et andet.");
  }
}

/** Goes by the content, never by what the sender calls it. */
function imageType(b: Uint8Array): string | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (text(1, 4) === "PNG") return "image/png";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  return null;
}

const emptyGoogleLink = (shopId: string): GoogleLink => ({
  shopId, state: "", access: "", location: "", title: "", mapsUrl: "", reviewUrl: "", showReviews: false, reviews: null, fetchedAt: 0,
});

function googleTrouble(e: unknown): ApiError {
  if (e instanceof GoogleAccessLost) return new ApiError("Vi har ikke længere adgang til din Google-profil. Forbind den igen.", 409);
  console.error("Google", e);
  return new ApiError("Google svarer ikke lige nu. Prøv igen om lidt.", 502);
}

const askGoogle = <T>(answer: Promise<T>): Promise<T> =>
  answer.catch((e: unknown) => {
    throw googleTrouble(e);
  });

async function needGoogle(c: OwnerContext, located = true) {
  const link = await c.store.googleLink(c.shop.id);
  if (!c.google || !link?.access || (located && !link.location)) throw new ApiError("Forbind din Google-profil først.");
  return { google: c.google, link };
}

async function useLocation(c: Context, google: Google, link: GoogleLink, location: string) {
  const mine = (await askGoogle(google.locations(link.access))).find((l) => l.name === location);
  if (!mine) throw new ApiError("Den profil findes ikke længere. Vælg en anden.");
  // The profile is worth having without the reviews; the daily job tries again.
  const reviews = await google.reviews(link.access, location).catch(() => null);
  await c.store.saveGoogleLink({
    ...link, location, title: mine.title, mapsUrl: mine.mapsUrl, reviewUrl: mine.reviewUrl, reviews, fetchedAt: reviews ? c.now() : 0,
  });
}

/** Google's reviews stand apart from ours: never mixed, averaged together or kept too long. */
async function publicGoogle(c: Context, shopId: string) {
  const link = await c.store.googleLink(shopId);
  if (!link?.showReviews || !link.reviews?.count || c.now() - link.fetchedAt > FORGET_AFTER) return null;
  return { ...link.reviews, list: link.reviews.list.slice(0, 5), mapsUrl: link.mapsUrl, reviewUrl: link.reviewUrl };
}

function sourcesOf(bookings: Booking[]) {
  const online = bookings.filter((b) => b.kind === "booking" && b.customerEmail);
  const names = new Map<string, number>();
  for (const b of online) {
    const name = isSource(b.source) ? SOURCE_NAMES[b.source] : "BarberZone og direkte";
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  return [...names].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}
