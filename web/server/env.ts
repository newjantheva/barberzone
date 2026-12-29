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
  trustProxy: e.TRUST_PROXY === "true",
};
