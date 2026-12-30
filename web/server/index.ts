import { existsSync, readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import nodemailer from "nodemailer";
import pg from "pg";
import type { Mail } from "../shared/api";
import { runJobs } from "../shared/jobs";
import { createApp } from "./app";
import { env } from "./env";
import { checkPassword, hashPassword } from "./password";
import { googleClient } from "./google";
import { migrate, pgStore } from "./pgStore";
import { smsSender } from "./sms";

const pool = new pg.Pool({ connectionString: env.databaseUrl });
pool.on("error", (e) => console.error("Database connection lost", e));
await migrate(pool);

const smtp = env.smtpUrl ? nodemailer.createTransport(env.smtpUrl) : null;
if (!smtp) console.warn("SMTP_URL is not set: no mails will be sent.");

const { google } = env;
if (google.clientId && (!google.clientSecret || google.secret.length < 32)) {
  throw new Error("GOOGLE_CLIENT_ID also needs GOOGLE_CLIENT_SECRET and a TOKEN_SECRET of at least 32 characters.");
}

const messages = {
  store: pgStore(pool),
  now: Date.now,
  sendMail: (mail: Mail) => {
    smtp?.sendMail({ ...mail, from: env.mailFrom }).catch((e: unknown) => console.error("A mail could not be sent", e));
  },
  google: google.clientId ? googleClient({ ...google, redirectUri: `${env.siteUrl}/barber/google` }) : null,
  sendSms: smsSender(env.smsToken, env.smsUrl),
};

const app = createApp({
  ...messages,
  hashPassword,
  checkPassword,
  siteUrl: env.siteUrl,
  trustProxy: env.trustProxy,
});

const jobs = () => runJobs(messages, env.keepMonths).catch((e: unknown) => console.error("Reminders failed", e));
void jobs();
const timer = setInterval(jobs, 5 * 60_000);

// In development Vite serves the pages; in production we do.
if (existsSync("dist/web/index.html")) {
  const page = readFileSync("dist/web/index.html", "utf8");
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("*", serveStatic({ root: "dist/web", index: "none" }));
  app.get("*", (c) => c.html(page));
}

const server = serve({ fetch: app.fetch, port: env.port }, (i) => console.log(`BarberZone: ${env.siteUrl} (port ${i.port})`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => void pool.end().then(() => process.exit(0)));
  });
}
