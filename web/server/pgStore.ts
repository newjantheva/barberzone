import { readFileSync } from "node:fs";
import pg from "pg";
import { Taken, type Store } from "../shared/store";
import type { Booking, Chair, Service, Shop, User } from "../shared/types";

const SHOP = "id, slug, name, description, address, city, phone, published";
const USER = 'id, shop_id as "shopId", email, password_hash as "passwordHash"';
const SERVICE = 'id, shop_id as "shopId", name, description, minutes, price';
const CHAIR = 'id, shop_id as "shopId", name, hours';
const BOOKING = `id, shop_id as "shopId", chair_id as "chairId", kind, service_name as "serviceName", price,
  (extract(epoch from starts_at) * 1000)::float8 as "startsAt", (extract(epoch from ends_at) * 1000)::float8 as "endsAt",
  customer_name as "customerName", customer_phone as "customerPhone", customer_email as "customerEmail", note, status`;

const CONSTRAINTS: Record<string, "email" | "slug" | "time"> = {
  users_email_key: "email",
  shops_slug_key: "slug",
  bookings_no_overlap: "time",
};

function translate(e: unknown): never {
  const what = e instanceof pg.DatabaseError && e.constraint ? CONSTRAINTS[e.constraint] : undefined;
  throw what ? new Taken(what) : e;
}

export async function migrate(pool: pg.Pool) {
  await pool.query(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
}

export function pgStore(pool: pg.Pool): Store {
  const many = async <T>(sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows as T[];
  const one = async <T>(sql: string, values: unknown[] = []) => (await many<T>(sql, values))[0] ?? null;
  const run = async (sql: string, values: unknown[] = []) => void (await pool.query(sql, values));
  const time = (ms: number) => new Date(ms);

  return {
    async createShop(s, u, c) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query(
          "insert into shops (id, slug, name, description, address, city, phone, published) values ($1,$2,$3,$4,$5,$6,$7,$8)",
          [s.id, s.slug, s.name, s.description, s.address, s.city, s.phone, s.published],
        );
        await client.query("insert into users (id, shop_id, email, password_hash) values ($1,$2,$3,$4)", [u.id, u.shopId, u.email, u.passwordHash]);
        await client.query("insert into chairs (id, shop_id, name, hours) values ($1,$2,$3,$4)", [c.id, c.shopId, c.name, JSON.stringify(c.hours)]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        translate(e);
      } finally {
        client.release();
      }
    },
    updateShop: (s) =>
      run("update shops set name=$2, description=$3, address=$4, city=$5, phone=$6, published=$7 where id=$1", [
        s.id, s.name, s.description, s.address, s.city, s.phone, s.published,
      ]),
    shopById: (id) => one<Shop>(`select ${SHOP} from shops where id=$1`, [id]),
    shopBySlug: (slug) => one<Shop>(`select ${SHOP} from shops where slug=$1`, [slug]),
    publishedShops: (query) =>
      many<Shop>(
        `select ${SHOP} from shops where published and strpos(lower(name || ' ' || address || ' ' || city), lower($1)) > 0 order by name limit 200`,
        [query],
      ),

    userByEmail: (email) => one<User>(`select ${USER} from users where email=$1`, [email]),
    setPassword: (id, hash) => run("update users set password_hash=$2 where id=$1", [id, hash]),
    async createSession(hash, userId, expiresAt) {
      await run("delete from sessions where expires_at < now()");
      await run("insert into sessions values ($1,$2,$3)", [hash, userId, time(expiresAt)]);
    },
    userBySession: (hash, now) =>
      one<User>(`select ${USER} from users where id = (select user_id from sessions where token_hash=$1 and expires_at > $2)`, [hash, time(now)]),
    deleteSession: (hash) => run("delete from sessions where token_hash=$1", [hash]),
    deleteSessionsOf: (userId) => run("delete from sessions where user_id=$1", [userId]),
    async createReset(hash, userId, expiresAt) {
      await run("delete from password_resets where expires_at < now()");
      await run("insert into password_resets values ($1,$2,$3)", [hash, userId, time(expiresAt)]);
    },
    async consumeReset(hash, now) {
      const row = await one<{ userId: string; valid: boolean }>(
        'delete from password_resets where token_hash=$1 returning user_id as "userId", expires_at > $2 as valid',
        [hash, time(now)],
      );
      return row?.valid ? row.userId : null;
    },

    services: (ids) => many<Service>(`select ${SERVICE} from services where active and shop_id = any($1) order by created_at`, [ids]),
    saveService: (s) =>
      run(
        `insert into services (id, shop_id, name, description, minutes, price) values ($1,$2,$3,$4,$5,$6)
         on conflict (id) do update set name=$3, description=$4, minutes=$5, price=$6 where services.shop_id=$2`,
        [s.id, s.shopId, s.name, s.description, s.minutes, s.price],
      ),
    removeService: (shopId, id) => run("update services set active=false where shop_id=$1 and id=$2", [shopId, id]),

    chairs: (ids) => many<Chair>(`select ${CHAIR} from chairs where active and shop_id = any($1) order by created_at`, [ids]),
    saveChair: (c) =>
      run(
        `insert into chairs (id, shop_id, name, hours) values ($1,$2,$3,$4)
         on conflict (id) do update set name=$3, hours=$4 where chairs.shop_id=$2`,
        [c.id, c.shopId, c.name, JSON.stringify(c.hours)],
      ),
    removeChair: (shopId, id) => run("update chairs set active=false where shop_id=$1 and id=$2", [shopId, id]),

    bookings: (ids, from, to) =>
      many<Booking>(
        `select ${BOOKING} from bookings where shop_id = any($1) and status <> 'cancelled' and starts_at < $3 and ends_at > $2 order by starts_at`,
        [ids, time(from), time(to)],
      ),
    addBooking: (b, tokenHash) =>
      run(
        `insert into bookings (id, shop_id, chair_id, kind, service_name, price, starts_at, ends_at,
           customer_name, customer_phone, customer_email, note, status, token_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          b.id, b.shopId, b.chairId, b.kind, b.serviceName, b.price, time(b.startsAt), time(b.endsAt),
          b.customerName, b.customerPhone, b.customerEmail, b.note, b.status, tokenHash,
        ],
      ).catch(translate),
    bookingByToken: (hash) => one<Booking>(`select ${BOOKING} from bookings where token_hash=$1`, [hash]),
    setStatus: (shopId, id, from, to) =>
      one<Booking>(`update bookings set status=$4 where shop_id=$1 and id=$2 and status=$3 returning ${BOOKING}`, [shopId, id, from, to]).catch(translate),
    async hasUpcoming(chairId, now) {
      const sql = "select 1 from bookings where chair_id=$1 and kind='booking' and status='booked' and ends_at > $2 limit 1";
      return (await one(sql, [chairId, time(now)])) !== null;
    },
  };
}
