import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { type Google, GoogleAccessLost, type GoogleLocation } from "../shared/google";
import type { Hours } from "../shared/types";

// Google Business Profile APIs. They need an approved Google Cloud project; see docs/integrationer.md.
// https://developers.google.com/my-business/content/overview

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

type Time = { hours?: number; minutes?: number };
type Day = { year: number; month: number; day: number };
type Period = { openDay: string; openTime?: Time; closeDay: string; closeTime?: Time };
type Special = { startDate: Day; closed?: boolean };
type Location = {
  name: string;
  title?: string;
  storefrontAddress?: { addressLines?: string[]; postalCode?: string; locality?: string };
  regularHours?: { periods?: Period[] };
  specialHours?: { specialHourPeriods?: Special[] };
  metadata?: { mapsUri?: string; newReviewUri?: string };
};
type Review = { reviewId: string; reviewer?: { displayName?: string; isAnonymous?: boolean }; starRating: string; comment?: string; createTime: string };

const SCOPE = "https://www.googleapis.com/auth/business.manage";
const quarter = (t: Time = {}) => Math.round(((t.hours ?? 0) * 60 + (t.minutes ?? 0)) / 15) * 15;
const time = (minutes: number): Time => ({ hours: Math.floor(minutes / 60), minutes: minutes % 60 });

/** Google can split a day, for a lunch break; we keep one span and leave breaks to the calendar. */
export function hoursFromGoogle(periods: Period[]): Hours {
  return DAYS.map((day) => {
    const own = periods.filter((p) => p.openDay === day);
    if (!own.length) return null;
    const from = Math.min(...own.map((p) => quarter(p.openTime)));
    const to = Math.max(...own.map((p) => (p.closeDay === day ? quarter(p.closeTime) : 1440)));
    return from < to ? { from, to } : null;
  });
}

export function googleClient(o: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Encrypts the lasting access before it reaches the database. */
  secret: string;
  /** Replaced in tests. */
  fetch?: typeof fetch;
}): Google {
  const send = o.fetch ?? fetch;
  const key = createHash("sha256").update(o.secret).digest();

  const seal = (text: string) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  };
  const unseal = (sealed: string) => {
    const b = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    decipher.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([decipher.update(b.subarray(28)), decipher.final()]).toString("utf8");
  };

  async function token(fields: Record<string, string>) {
    const r = await send("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, ...fields }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error?: string };
    if (body.error === "invalid_grant") throw new GoogleAccessLost();
    if (!r.ok || !body.access_token) throw new Error(`Google sign-in failed: ${r.status} ${body.error ?? ""}`);
    return body;
  }

  /** One short-lived token for all the calls in an action. */
  async function caller(access: string) {
    const { access_token } = await token({ grant_type: "refresh_token", refresh_token: unseal(access) });
    return async <T>(method: string, url: string, body?: unknown): Promise<T> => {
      const r = await send(url, {
        method,
        headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      if (r.status === 401) throw new GoogleAccessLost();
      if (r.ok) return (await r.json()) as T;
      throw Object.assign(new Error(`Google refused ${method} ${new URL(url).pathname}: ${r.status} ${(await r.text()).slice(0, 300)}`), { status: r.status });
    };
  }

  const info = "https://mybusinessbusinessinformation.googleapis.com/v1";
  /** Newer APIs name a location without its account. */
  const short = (location: string) => location.slice(location.indexOf("locations/"));

  return {
    consentUrl: (state) =>
      `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: o.clientId,
        redirect_uri: o.redirectUri,
        response_type: "code",
        scope: SCOPE,
        access_type: "offline",
        prompt: "consent",
        state,
      })}`,

    async exchange(code) {
      const { refresh_token, scope } = await token({ grant_type: "authorization_code", code, redirect_uri: o.redirectUri });
      if (!refresh_token || !scope?.split(" ").includes(SCOPE)) throw new GoogleAccessLost();
      return seal(refresh_token);
    },

    async locations(access) {
      const call = await caller(access);
      const { accounts = [] } = await call<{ accounts?: { name: string }[] }>("GET", "https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20");
      const mask = "name,title,storefrontAddress,regularHours,metadata";
      const lists = await Promise.all(
        accounts.map(async (account): Promise<GoogleLocation[]> => {
          const { locations = [] } = await call<{ locations?: Location[] }>("GET", `${info}/${account.name}/locations?pageSize=100&readMask=${mask}`);
          return locations.map((l) => ({
            name: `${account.name}/${l.name}`,
            title: l.title ?? "",
            address: [l.storefrontAddress?.addressLines?.join(" "), `${l.storefrontAddress?.postalCode ?? ""} ${l.storefrontAddress?.locality ?? ""}`.trim()].filter(Boolean).join(", "),
            hours: l.regularHours?.periods?.length ? hoursFromGoogle(l.regularHours.periods) : null,
            mapsUrl: l.metadata?.mapsUri ?? "",
            reviewUrl: l.metadata?.newReviewUri ?? "",
          }));
        }),
      );
      return lists.flat();
    },

    async setHours(access, location, hours, closed) {
      const call = await caller(access);
      const url = `${info}/${short(location)}`;
      const now = await call<Location>("GET", `${url}?readMask=specialHours`);
      const iso = (d: Day) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
      const others = (now.specialHours?.specialHourPeriods ?? []).filter((p) => !closed.includes(iso(p.startDate)));
      const days = closed.map((d) => ({ startDate: { year: +d.slice(0, 4), month: +d.slice(5, 7), day: +d.slice(8) }, closed: true }));
      await call("PATCH", `${url}?updateMask=regularHours,specialHours`, {
        regularHours: { periods: hours.flatMap((h, n) => (h ? [{ openDay: DAYS[n], openTime: time(h.from), closeDay: DAYS[n], closeTime: time(h.to) }] : [])) },
        specialHours: { specialHourPeriods: [...others, ...days] },
      });
    },

    async setBookingLink(access, location, uri) {
      const call = await caller(access);
      const url = `https://mybusinessplaceactions.googleapis.com/v1/${short(location)}/placeActionLinks`;
      const { placeActionLinks = [] } = await call<{ placeActionLinks?: { uri: string; placeActionType: string }[] }>("GET", url);
      if (placeActionLinks.some((l) => l.uri === uri && l.placeActionType === "APPOINTMENT")) return;
      await call("POST", url, { uri, placeActionType: "APPOINTMENT" });
    },

    async reviews(access, location) {
      const call = await caller(access);
      const r = await call<{ reviews?: Review[]; averageRating?: number; totalReviewCount?: number }>(
        "GET",
        `https://mybusiness.googleapis.com/v4/${location}/reviews?pageSize=10&orderBy=${encodeURIComponent("updateTime desc")}`,
      );
      return {
        average: r.averageRating ?? 0,
        count: r.totalReviewCount ?? 0,
        list: (r.reviews ?? []).map((x) => ({
          id: x.reviewId,
          name: x.reviewer?.isAnonymous ? "Anonym" : x.reviewer?.displayName ?? "Anonym",
          rating: STARS[x.starRating] ?? 0,
          text: x.comment ?? "",
          createdAt: Date.parse(x.createTime),
        })),
      };
    },

    async revoke(access) {
      await send("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: unseal(access) }), signal: AbortSignal.timeout(15_000) });
    },
  };
}
