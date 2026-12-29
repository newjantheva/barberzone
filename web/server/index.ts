import { existsSync, readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import nodemailer from "nodemailer";
import pg from "pg";
import type { Mail } from "../shared/api";
import { createApp } from "./app";
import { env } from "./env";
import { checkPassword, hashPassword } from "./password";
import { migrate, pgStore } from "./pgStore";

const pool = new pg.Pool({ connectionString: env.databaseUrl });
pool.on("error", (e) => console.error("Database connection lost", e));
await migrate(pool);

const smtp = env.smtpUrl ? nodemailer.createTransport(env.smtpUrl) : null;
if (!smtp) console.warn("SMTP_URL is not set: no mails will be sent.");

const app = createApp({
  store: pgStore(pool),
  now: Date.now,
  hashPassword,
  checkPassword,
  siteUrl: env.siteUrl,
  trustProxy: env.trustProxy,
  sendMail: (mail: Mail) => {
    smtp?.sendMail({ ...mail, from: env.mailFrom }).catch((e: unknown) => console.error(`Mail failed: ${mail.subject}`, e));
  },
});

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
  process.on(signal, () => server.close(() => void pool.end().then(() => process.exit(0))));
}
