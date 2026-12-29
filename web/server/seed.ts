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
await addDemoData({ store: pgStore(pool), now: Date.now, hashPassword, checkPassword, siteUrl: env.siteUrl });
await pool.end();
console.log(`Demo shops added. Log in as ${DEMO_LOGIN.email} / ${DEMO_LOGIN.password}`);
