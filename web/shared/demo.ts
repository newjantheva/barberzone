import { type Context, perform } from "./api";
import { DEMO_LOGIN } from "./demoLogin";
import { addDays, dateOf, weekday } from "./time";
import type { Hours } from "./types";

const h = (from: number, to: number) => ({ from: from * 60, to: to * 60 });
const week = (from: number, to: number, saturday: boolean): Hours => [
  ...Array.from({ length: 5 }, () => h(from, to)),
  saturday ? h(10, 15) : null,
  null,
];

// Invented shops. The cuts come from the original BarberZone app.
const SHOPS = [
  {
    login: DEMO_LOGIN,
    name: "Kniv & Kam",
    address: "Eksempelgade 12",
    city: "Aarhus",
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
  },
  {
    login: { email: "demo2@barberzone.test", password: "demo-barber-2" },
    name: "Havnens Barber",
    address: "Prøvekajen 3",
    city: "Aarhus",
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
  },
  {
    login: { email: "demo3@barberzone.test", password: "demo-barber-3" },
    name: "Salon Nord",
    address: "Testtorvet 7",
    city: "Skanderborg",
    description: "Klassisk barber for hele familien.",
    chairs: [{ name: "Peter", hours: week(9, 17, false) }],
    cuts: [
      ["Herreklip", 30, 210, ""],
      ["Børneklip", 30, 150, ""],
    ],
    load: 5,
  },
] as const;

const NAMES = ["Anders B.", "Nikolaj", "Ali", "Mathias", "Oliver", "Thomas K.", "Hassan", "Frederik", "Lukas", "Mikkel", "Noah", "Kasper"];

/** Fills an empty store with example shops and a believable week of bookings. */
export async function addDemoData(base: Omit<Context, "session" | "setSession" | "sendMail">) {
  // A fixed sequence, so the demo looks the same every time.
  let seed = 7;
  const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;

  for (const s of SHOPS) {
    let session: string | null = null;
    const call = <T>(name: string, input: unknown) =>
      perform(name, { ...base, session, setSession: (t) => (session = t), sendMail: () => {} }, input) as Promise<T>;
    type Mine = { services: { id: string }[]; chairs: { id: string; hours: Hours }[] };

    await call("signUp", { ...s.login, name: s.chairs[0].name, shopName: s.name, address: s.address, city: s.city, phone: "00 00 00 00" });
    await call("saveShop", { name: s.name, description: s.description, address: s.address, city: s.city, phone: "00 00 00 00" });
    const first = (await call<Mine>("myShop", {})).chairs[0]!.id;
    for (const [n, chair] of s.chairs.entries()) await call("saveChair", { ...chair, id: n === 0 ? first : null });
    for (const [name, minutes, price, description] of s.cuts) await call("saveService", { id: null, name, minutes, price, description });
    await call("setPublished", { published: true });

    const { services, chairs } = await call<Mine>("myShop", {});
    for (let d = 0; d < 7; d++) {
      const date = addDays(dateOf(base.now()), d);
      for (const chair of chairs) {
        const day = chair.hours[weekday(date)];
        if (!day) continue;
        const lunch = { chairId: chair.id, date, start: 12 * 60 + 30, end: 13 * 60, note: "Frokost" };
        if (day.from < 12 * 60) await call("blockTime", lunch);
        for (let n = 0; n < s.load - d; n++) {
          const start = day.from + random((day.to - day.from) / 15 - 4) * 15;
          const serviceId = services[random(services.length)]!.id;
          // Overlaps are refused, just as for a real booking; skip those.
          await call("addWalkIn", { chairId: chair.id, serviceId, date, start, name: NAMES[random(NAMES.length)] }).catch(() => {});
        }
      }
    }
  }
}
