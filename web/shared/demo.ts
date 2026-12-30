import { type Context, perform } from "./api";
import { DEMO_LOGIN } from "./demoLogin";
import { holidayName } from "./holidays";
import { addDays, at, dateOf, weekday } from "./time";
import type { Hours } from "./types";

const h = (from: number, to: number) => ({ from: from * 60, to: to * 60 });
const week = (from: number, to: number, saturday: boolean): Hours => [
  ...Array.from({ length: 5 }, () => h(from, to)),
  saturday ? h(10, 15) : null,
  null,
];

type DemoShop = {
  login: { email: string; password: string };
  name: string;
  address: string;
  zip: string;
  city: string;
  description: string;
  more: { mobilepay: string; cancelHours: number; dropIn: boolean; instagram: string };
  chairs: { name: string; hours: Hours }[];
  cuts: [name: string, minutes: number, price: number, description: string][];
  /** The number of bookings to try for in each chair a day. */
  load: number;
  reviews: [rating: number, text: string][];
};

// Invented shops. The cuts come from the original BarberZone app.
const SHOPS: DemoShop[] = [
  {
    login: DEMO_LOGIN,
    name: "Kniv & Kam",
    address: "Eksempelgade 12",
    zip: "8000",
    city: "Aarhus",
    more: { mobilepay: "00000", cancelHours: 3, dropIn: true, instagram: "eksempel" },
    description: "Fades, skæg og varm barbering. Kom som du er, kaffen er på kanden.",
    chairs: [
      { name: "Malik", hours: week(9, 21, true) },
      { name: "Jonas", hours: week(10, 21, true) },
      { name: "Sofie", hours: week(9, 17, false) },
    ],
    cuts: [
      ["Maskinklip", 30, 180, "Én længde eller to, rettet til i nakken."],
      ["Signaturklip", 45, 280, "Fade eller saks, vask og styling."],
      ["Skægtrim", 30, 150, "Form, kanter og olie."],
      ["Varm barbering", 30, 220, "Varmt håndklæde og kniv."],
      ["Shape up", 15, 100, "Kanter ved pande, tindinger og nakke."],
      ["Børneklip", 30, 160, "Til og med 12 år."],
    ],
    load: 9,
    reviews: [[5, "Skarpeste fade, jeg har fået. Tiden passede på minuttet."], [5, "Rolig stemning og styr på skægget."], [4, "God klipning. Lidt svært at finde parkering."], [5, ""], [5, "Min søn på 7 sad helt stille. Det siger alt."]],
  },
  {
    login: { email: "demo2@barberzone.test", password: "demo-barber-2" },
    name: "Havnens Barber",
    address: "Prøvekajen 3",
    zip: "8000",
    city: "Aarhus",
    more: { mobilepay: "00000", cancelHours: 24, dropIn: false, instagram: "" },
    description: "To stole ved vandet.",
    chairs: [
      { name: "Emil", hours: week(8, 22, true) },
      { name: "Yusuf", hours: week(12, 22, true) },
    ],
    cuts: [
      ["Herreklip", 30, 230, ""],
      ["Klip og skæg", 60, 360, ""],
      ["Skægtrim", 15, 130, ""],
    ],
    load: 6,
    reviews: [[5, "Hurtigt, pænt og åbent sent."], [4, "Fin klipning."], [4, ""]],
  },
  {
    login: { email: "demo3@barberzone.test", password: "demo-barber-3" },
    name: "Salon Nord",
    address: "Testtorvet 7",
    zip: "8660",
    city: "Skanderborg",
    more: { mobilepay: "", cancelHours: 0, dropIn: true, instagram: "" },
    description: "Klassisk barber for hele familien.",
    chairs: [{ name: "Peter", hours: week(9, 17, false) }],
    cuts: [
      ["Herreklip", 30, 210, ""],
      ["Børneklip", 30, 150, ""],
    ],
    load: 5,
    reviews: [],
  },
];

const FIRST = ["Anders", "Nikolaj", "Ali", "Mathias", "Oliver", "Thomas", "Hassan", "Frederik", "Lukas", "Mikkel", "Noah", "Kasper", "Emil", "Yasin", "Magnus", "Rasmus", "Omar", "Victor", "Jonathan", "Simon", "Adam", "Tobias", "Elias", "Malthe", "William", "Bilal", "Sebastian", "August", "Marcus", "Jakob"];
const NAMES = ["A.", "H.", "K."].flatMap((initial) => FIRST.map((first) => `${first} ${initial}`));

/** Fills an empty store with example shops and a believable month of bookings. */
export async function addDemoData(
  base: Omit<Context, "session" | "setSession" | "sendMail" | "sendSms">,
  photos: { cover: string; work: string[] },
) {
  // A fixed sequence, so the demo looks the same every time.
  let seed = 7;
  const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;

  for (const s of SHOPS) {
    let session: string | null = null;
    const call = <T>(name: string, input: unknown, minutesAgo = 0) =>
      perform(name, { ...base, now: () => base.now() - minutesAgo * 60_000, session, setSession: (t) => (session = t), sendMail: () => {}, sendSms: () => {} }, input) as Promise<T>;
    type Mine = { shop: { id: string; slug: string }; services: { id: string }[]; chairs: { id: string; hours: Hours }[] };

    const place = { address: s.address, zip: s.zip, city: s.city, phone: "00 00 00 00" };
    await call("signUp", { ...s.login, ...place, name: s.chairs[0]!.name, shopName: s.name });
    await call("saveShop", { ...place, ...s.more, name: s.name, description: s.description, cvr: "00000000", card: true, cash: true, closedHolidays: true });
    await call("saveChannels", { instagram: s.more.instagram, facebook: s.more.instagram, tiktok: s.more.instagram, posts: [] });
    if (s.login === DEMO_LOGIN) {
      await call("addPhoto", { kind: "cover", chairId: null, data: photos.cover });
      for (const data of photos.work) await call("addPhoto", { kind: "work", chairId: null, data });
    }
    const first = (await call<Mine>("myShop", {})).chairs[0]!.id;
    for (const [n, chair] of s.chairs.entries()) await call("saveChair", { ...chair, id: n === 0 ? first : null });
    for (const [name, minutes, price, description] of s.cuts) await call("saveService", { id: null, name, minutes, price, description });
    await call("setPublished", { published: true });

    const { shop, services, chairs } = await call<Mine>("myShop", {});
    const today = dateOf(base.now());
    for (let d = -59; d < 7; d++) {
      const date = addDays(today, d);
      if (holidayName(date)) continue;
      for (const chair of chairs) {
        const day = chair.hours[weekday(date)];
        if (!day) continue;
        if (day.from < 12 * 60) await call("blockTime", { chairId: chair.id, date, start: 12 * 60 + 30, end: 13 * 60, note: "Frokost" });
        for (let n = 0; n < s.load + random(3) - Math.max(0, d); n++) {
          const start = day.from + random((day.to - day.from) / 15 - 4) * 15;
          const serviceId = services[random(services.length)]!.id;
          const who = random(NAMES.length);
          // Overlaps are refused, just as for a real booking; skip those.
          await call("addWalkIn", { chairId: chair.id, serviceId, date, start, name: NAMES[who], phone: `000000${10 + who}` }).catch(() => {});
        }
      }
    }

    // A few customers who booked online lately.
    for (const [n, minutesAgo] of [1500, 380, 95, 12].entries()) {
      const serviceIds = [services[n % services.length]!.id];
      const days = await call<{ starts: number[] }[]>("getSlots", { slug: shop.slug, serviceIds, chairId: null, from: addDays(today, 1), days: 14 });
      const starts = days.filter((d) => d.starts.length)[n % 3]?.starts ?? [];
      const name = NAMES[random(NAMES.length)]!;
      if (starts.length) {
        await call("book", { slug: shop.slug, serviceIds, chairId: null, startsAt: starts[random(starts.length)], name, phone: `000001${10 + n}`, email: "kunde@example.com", source: ["google", "instagram", "", "google"][n] }, minutesAgo);
      }
    }

    const { shopId } = (await base.store.chairs([shop.id]))[0]!;
    const past = (await base.store.bookings([shopId], at(addDays(today, -59), 0), at(today, 0))).filter((b) => b.kind === "booking");
    for (const [n, b] of past.entries()) if (n % 23 === 7) await base.store.setStatus(shopId, b.id, "booked", "no_show");
    const came = past.filter((_, n) => n % 23 !== 7);
    for (const [n, [rating, text]] of s.reviews.entries()) {
      const b = came[came.length - 1 - n * 5]!;
      await base.store.addReview({
        id: crypto.randomUUID(), shopId, bookingId: b.id, chairId: b.chairId, name: b.customerName.split(" ")[0]!, rating, text, createdAt: b.endsAt + 3_600_000,
      });
    }
  }
}
