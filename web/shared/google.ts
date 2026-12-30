import type { GoogleReviews, Hours } from "./types";

export type GoogleLocation = {
  /** accounts/{id}/locations/{id} */
  name: string;
  title: string;
  address: string;
  /** Null when the profile has no opening hours. */
  hours: Hours | null;
  mapsUrl: string;
  reviewUrl: string;
};

/**
 * A shop's own Google Business Profile, used with the owner's consent. The real one is
 * server/google.ts; the demo and the tests have their own. `access` is opaque and safe to store.
 */
export interface Google {
  consentUrl(state: string): string;
  /** Swaps the code from Google's consent page for lasting access. */
  exchange(code: string): Promise<string>;
  locations(access: string): Promise<GoogleLocation[]>;
  /** Leaves special days that aren't in `closed` as they are. */
  setHours(access: string, location: string, hours: Hours, closed: string[]): Promise<void>;
  setBookingLink(access: string, location: string, url: string): Promise<void>;
  reviews(access: string, location: string): Promise<GoogleReviews>;
  revoke(access: string): Promise<void>;
}

/** The owner has withdrawn access, or it has run out. */
export class GoogleAccessLost extends Error {}

// Google lets apps keep a copy for 30 days at most.
const DAY = 86_400_000;
export const REFRESH_AFTER = DAY;
export const FORGET_AFTER = 29 * DAY;

/** Shows the same as the chairs together: from the first in to the last out. */
export function shopHours(chairs: { hours: Hours }[]): Hours {
  return Array.from({ length: 7 }, (_, day) => {
    const open = chairs.flatMap((c) => c.hours[day] ?? []);
    return open.length ? { from: Math.min(...open.map((h) => h.from)), to: Math.max(...open.map((h) => h.to)) } : null;
  });
}

export const sameHours = (a: Hours, b: Hours) => a.every((h, n) => h?.from === b[n]?.from && h?.to === b[n]?.to);
