import type { Context } from "./api";
import { FORGET_AFTER, GoogleAccessLost, REFRESH_AFTER } from "./google";
import * as mails from "./mails";
import { MINUTE } from "./time";

type JobContext = Pick<Context, "store" | "now" | "sendMail" | "sendSms" | "google">;

/** Run every few minutes. Safe to run in several processes: each reminder is claimed once. */
export async function runJobs(c: JobContext, keepMonths: number) {
  const now = c.now();
  for (const booking of await c.store.claimReminders(now, now + 1440 * MINUTE)) {
    const shop = await c.store.shopById(booking.shopId);
    if (!shop) continue;
    if (booking.customerEmail) c.sendMail(mails.reminder(booking, shop));
    if (booking.customerPhone) c.sendSms(booking.customerPhone, mails.reminderSms(booking, shop));
  }
  for (const link of await c.store.staleGoogleLinks(now - REFRESH_AFTER)) {
    try {
      if (!c.google) throw new Error("Google is not set up");
      const reviews = await c.google.reviews(link.access, link.location);
      await c.store.saveGoogleLink({ ...link, reviews, fetchedAt: now });
    } catch (e) {
      if (!(e instanceof GoogleAccessLost) && c.google) console.error("Google reviews could not be fetched", e);
      if (link.reviews && now - link.fetchedAt > FORGET_AFTER) await c.store.saveGoogleLink({ ...link, reviews: null });
    }
  }
  if (keepMonths > 0) await c.store.forgetCustomers(now - keepMonths * 30.44 * 1440 * MINUTE);
}
