import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

const e = process.env;

export const env = {
  port: Number(e.PORT ?? 3000),
  databaseUrl: e.DATABASE_URL ?? "postgres://barberzone:barberzone@localhost:5432/barberzone",
  /** The public address, without a trailing slash. Used in mails and to reject other sites. */
  siteUrl: (e.SITE_URL ?? "http://localhost:5173").replace(/\/+$/, ""),
  smtpUrl: e.SMTP_URL ?? "",
  mailFrom: e.MAIL_FROM ?? "BarberZone <no-reply@localhost>",
  /** API key from gatewayapi.com. Empty: no SMS. */
  smsToken: e.GATEWAYAPI_TOKEN ?? "",
  smsUrl: e.GATEWAYAPI_URL ?? "https://messaging.gatewayapi.com",
  /** How long customers' names and contact details are kept after a visit. 0 keeps them. */
  keepMonths: Number(e.KEEP_CUSTOMERS_MONTHS ?? 24),
  /** Google Business Profile. Needs Google's approval, see docs/integrationer.md. All three, or none. */
  google: {
    clientId: e.GOOGLE_CLIENT_ID ?? "",
    clientSecret: e.GOOGLE_CLIENT_SECRET ?? "",
    /** At least 32 random characters. Changing it means every shop must connect again. */
    secret: e.TOKEN_SECRET ?? "",
  },
  trustProxy: e.TRUST_PROXY === "true",
};
