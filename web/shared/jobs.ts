import type { Context } from "./api";
import * as mails from "./mails";
import { MINUTE } from "./time";

type JobContext = Pick<Context, "store" | "now" | "sendMail" | "sendSms">;

/** Run every few minutes. Safe to run in several processes: each reminder is claimed once. */
export async function runJobs(c: JobContext, keepMonths: number) {
  const now = c.now();
  for (const booking of await c.store.claimReminders(now, now + 1440 * MINUTE)) {
    const shop = await c.store.shopById(booking.shopId);
    if (!shop) continue;
    if (booking.customerEmail) c.sendMail(mails.reminder(booking, shop));
    if (booking.customerPhone) c.sendSms(booking.customerPhone, mails.reminderSms(booking, shop));
  }
  if (keepMonths > 0) await c.store.forgetCustomers(now - keepMonths * 30.44 * 1440 * MINUTE);
}
