import { describe, expect, it } from "vitest";
import { parsePost, postFrame } from "../shared/channels";
import { GoogleAccessLost } from "../shared/google";
import { facebookName, instagramName, tiktokName } from "../shared/handles";
import { googleClient, hoursFromGoogle } from "../server/google";

describe("Google client", () => {
  function setup(answers: Record<string, unknown>) {
    const calls: { method: string; url: string; body: string; auth: string | null }[] = [];
    const client = googleClient({
      clientId: "id", clientSecret: "hemmelig", redirectUri: "https://bz.dk/barber/google", secret: "x".repeat(32),
      fetch: (async (url: string, init: RequestInit = {}) => {
        calls.push({ method: init.method ?? "GET", url, body: String(init.body ?? ""), auth: new Headers(init.headers).get("authorization") });
        const found = Object.entries(answers).find(([k]) => `${init.method} ${url}`.includes(k));
        if (!found) return new Response("{}", { status: 404 });
        const status = (found[1] as { error?: string }).error ? 400 : 200;
        return new Response(JSON.stringify(found[1]), { status });
      }) as typeof fetch,
    });
    return { client, calls };
  }
  const signIn = { "oauth2.googleapis.com/token": { access_token: "kort", refresh_token: "lang", scope: "openid https://www.googleapis.com/auth/business.manage" } };

  it("asks for lasting access and never stores it in the clear", async () => {
    const { client } = setup(signIn);
    const url = new URL(client.consentUrl("abc"));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ state: "abc", access_type: "offline", redirect_uri: "https://bz.dk/barber/google" });
    const access = await client.exchange("kode");
    expect(Buffer.from(access, "base64").toString()).not.toContain("lang");
    expect(await client.exchange("kode")).not.toBe(access);
  });

  it("refuses when the owner unticked the permission or withdrew it", async () => {
    await expect(setup({ "oauth2.googleapis.com/token": { access_token: "a", refresh_token: "b", scope: "openid" } }).client.exchange("k")).rejects.toBeInstanceOf(GoogleAccessLost);
    const access = await setup(signIn).client.exchange("k");
    await expect(setup({ "oauth2.googleapis.com/token": { error: "invalid_grant" } }).client.locations(access)).rejects.toBeInstanceOf(GoogleAccessLost);
  });

  it("reads profiles and hours", async () => {
    const { client, calls } = setup({
      ...signIn,
      "/accounts?": { accounts: [{ name: "accounts/1" }] },
      "/accounts/1/locations": { locations: [{ name: "locations/2", title: "Shop", storefrontAddress: { addressLines: ["Gade 1"], postalCode: "8000", locality: "Aarhus" }, regularHours: { periods: [{ openDay: "MONDAY", openTime: { hours: 9 }, closeDay: "MONDAY", closeTime: { hours: 17, minutes: 30 } }] } }] },
    });
    const [shop] = await client.locations(await client.exchange("k"));
    expect(shop).toMatchObject({ name: "accounts/1/locations/2", address: "Gade 1, 8000 Aarhus" });
    expect(shop!.hours![0]).toEqual({ from: 540, to: 1050 });
    expect(calls.at(-1)!.auth).toBe("Bearer kort");
  });

  it("joins split days and closes at midnight", () => {
    const day = (openDay: string, open: number, closeDay: string, close: number) => ({ openDay, openTime: { hours: open }, closeDay, closeTime: { hours: close } });
    const hours = hoursFromGoogle([day("TUESDAY", 13, "TUESDAY", 18), day("TUESDAY", 9, "TUESDAY", 12), day("FRIDAY", 20, "SATURDAY", 2)]);
    expect(hours).toEqual([null, { from: 540, to: 1080 }, null, null, { from: 1200, to: 1440 }, null, null]);
  });

  it("sends hours without wiping the shop's own special days", async () => {
    const own = { startDate: { year: 2027, month: 7, day: 5 }, closed: true };
    const { client, calls } = setup({ ...signIn, "GET https://mybusinessbusinessinformation.googleapis.com/v1/locations/2": { specialHours: { specialHourPeriods: [own, { startDate: { year: 2027, month: 1, day: 1 } }] } }, "PATCH ": {} });
    await client.setHours(await client.exchange("k"), "accounts/1/locations/2", [{ from: 540, to: 1050 }, null, null, null, null, null, null], ["2027-01-01"]);
    const patch = calls.at(-1)!;
    expect(patch.url).toContain("/v1/locations/2?updateMask=regularHours,specialHours");
    expect(JSON.parse(patch.body)).toEqual({
      regularHours: { periods: [{ openDay: "MONDAY", openTime: { hours: 9, minutes: 0 }, closeDay: "MONDAY", closeTime: { hours: 17, minutes: 30 } }] },
      specialHours: { specialHourPeriods: [own, { startDate: { year: 2027, month: 1, day: 1 }, closed: true }] },
    });
  });
});

describe("social profiles", () => {
  it("keeps the name from whatever is pasted", () => {
    for (const x of ["@min.barber", "min.barber", "https://www.instagram.com/min.barber/?hl=da"]) expect(instagramName.parse(x)).toBe("min.barber");
    expect(tiktokName.parse("https://www.tiktok.com/@minbarber?lang=da")).toBe("minbarber");
    expect(facebookName.parse("https://www.facebook.com/profile.php?id=1000&x=1")).toBe("profile.php?id=1000");
    expect(() => instagramName.parse("javascript:alert(1)")).toThrow();
  });

  it("reads posts and refuses everything else", () => {
    expect(postFrame(parsePost("https://www.instagram.com/reel/AbC_123-x/?igsh=1")!)).toBe("https://www.instagram.com/p/AbC_123-x/embed/");
    expect(parsePost("https://www.tiktok.com/@barber/video/7080213458555737986?x=1")).toEqual({ network: "tiktok", id: "7080213458555737986" });
    for (const x of ["https://evil.dk/https://www.instagram.com/p/AbC123/", "https://vm.tiktok.com/abc/", ""]) expect(parsePost(x)).toBeNull();
  });
});
