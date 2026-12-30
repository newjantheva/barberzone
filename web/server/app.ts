import { Hono } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import { ApiError, type Context, perform } from "../shared/api";

type Options = Omit<Context, "session" | "setSession"> & {
  /** Set when the app runs behind a proxy that writes X-Forwarded-For. */
  trustProxy: boolean;
};

const COOKIE = "bz_session";

// Attempts per visitor in ten minutes, for what is worth guessing or spamming.
const LIMITS: Record<string, number> = { logIn: 10, signUp: 5, requestReset: 5, resetPassword: 10, book: 10, moveBooking: 20 };
const WINDOW = 10 * 60_000;

export function createApp(options: Options) {
  const app = new Hono();
  const secure = options.siteUrl.startsWith("https://");
  const origin = new URL(options.siteUrl).origin;
  const attempts = new Map<string, { count: number; resetAt: number }>();

  function tooMany(key: string, max: number): boolean {
    const now = Date.now();
    if (attempts.size > 10_000) for (const [k, a] of attempts) if (a.resetAt < now) attempts.delete(k);
    const a = attempts.get(key);
    if (!a || a.resetAt < now) {
      attempts.set(key, { count: 1, resetAt: now + WINDOW });
      return false;
    }
    return ++a.count > max;
  }

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", "data:"],
        frameAncestors: ["'none'"],
        // Posts, loaded only when a visitor asks for one.
        frameSrc: ["https://www.instagram.com", "https://www.tiktok.com"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
      },
      // Booking links hold a secret, so never pass the address on to other sites.
      referrerPolicy: "no-referrer",
    }),
  );

  app.get("/api/health", (c) => c.json({ ok: true }));

  // A photo never changes; a new one gets a new address.
  app.get("/foto/:id", async (c) => {
    const id = c.req.param("id");
    const photo = /^[0-9a-f-]{36}$/.test(id) ? await options.store.photoData(id) : null;
    if (!photo) return c.notFound();
    return c.body(new Uint8Array(photo.data), 200, { "Content-Type": photo.type, "Cache-Control": "public, max-age=31536000, immutable" });
  });

  app.post("/api/:name", bodyLimit({ maxSize: 1_500_000 }), async (c) => {
    const name = c.req.param("name");
    c.header("Cache-Control", "no-store");
    // JSON only, and only from our own pages: other sites can't act as a signed-in barber.
    const from = c.req.header("origin");
    if (!c.req.header("content-type")?.startsWith("application/json") || (from && from !== origin)) {
      return c.json({ error: "Forespørgslen blev afvist." }, 403);
    }
    const max = Object.hasOwn(LIMITS, name) ? LIMITS[name] : undefined;
    if (max) {
      const forwarded = options.trustProxy ? c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() : undefined;
      if (tooMany(`${name} ${forwarded ?? getConnInfo(c).remote.address}`, max)) {
        return c.json({ error: "For mange forsøg. Vent ti minutter, og prøv igen." }, 429);
      }
    }
    try {
      const input: unknown = await c.req.json().catch(() => null);
      const result = await perform(
        name,
        {
          ...options,
          session: getCookie(c, COOKIE) ?? null,
          setSession: (token) =>
            token
              ? setCookie(c, COOKIE, token, { httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: 60 * 86_400 })
              : deleteCookie(c, COOKIE, { path: "/", secure }),
        },
        input,
      );
      return c.json(result as object);
    } catch (e) {
      if (e instanceof ApiError) return c.json({ error: e.message }, e.status as 400);
      console.error(`${name} failed`, e);
      return c.json({ error: "Noget gik galt hos os. Prøv igen om lidt." }, 500);
    }
  });

  return app;
}
