import type { Google } from "./google";

const HOUR = 3_600_000;

/** Stands in for Google in the clickable demo. Everything is made up. */
export function demoGoogle(now: () => number): Google {
  let hours = [540, 540, 540, 540, 540, 600, null].map((from, n) => (from === null ? null : { from, to: n === 5 ? 840 : 1080 }));
  return {
    consentUrl: () => "",
    exchange: async () => "demo",
    locations: async () => [
      { name: "accounts/1/locations/1", title: "Kniv & Kam", address: "Eksempelgade 12, 8000 Aarhus", hours, mapsUrl: "https://www.google.com/maps", reviewUrl: "https://www.google.com/maps" },
    ],
    setHours: async (_access, _location, next) => void (hours = next.map((h) => h && { ...h })),
    setBookingLink: async () => {},
    reviews: async () => ({
      average: 4.7,
      count: 38,
      list: [
        { id: "1", name: "Eksempel A.", rating: 5, text: "Fast barber i to år. Altid ens og altid til tiden.", createdAt: now() - 50 * HOUR },
        { id: "2", name: "Eksempel B.", rating: 4, text: "God fade, lidt ventetid om lørdagen.", createdAt: now() - 200 * HOUR },
        { id: "3", name: "Eksempel C.", rating: 5, text: "", createdAt: now() - 400 * HOUR },
      ],
    }),
    revoke: async () => {},
  };
}
