import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import { addDemoData } from "../shared/demo";
import { DEMO_LOGIN } from "../shared/demoLogin";
import { env } from "./env";
import { checkPassword, hashPassword } from "./password";
import { migrate, pgStore } from "./pgStore";

// Example shops for trying the app. The login is public, so never run it in production.
if (env.siteUrl.startsWith("https://")) throw new Error("Refusing to add demo data to a live site.");

const pool = new pg.Pool({ connectionString: env.databaseUrl });
await migrate(pool);
const folder = [new URL("./demo/", import.meta.url), new URL("../src/demo/", import.meta.url)].find((u) => existsSync(u))!;
const photo = (name: string) => readFileSync(new URL(`${name}.jpg`, folder)).toString("base64");
await addDemoData(
  { store: pgStore(pool), now: Date.now, hashPassword, checkPassword, siteUrl: env.siteUrl },
  { cover: photo("cover"), work: ["work1", "work2", "work3"].map(photo) },
);
await pool.end();
console.log(`Demo shops added. Log in as ${DEMO_LOGIN.email} / ${DEMO_LOGIN.password}`);
