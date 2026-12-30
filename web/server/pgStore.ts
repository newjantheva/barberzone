import { readFileSync } from "node:fs";
import pg from "pg";
import { Taken, type Store } from "../shared/store";
import type { Booking, Chair, GoogleLink, Photo, Review, Service, Shop, User } from "../shared/types";

// Field name in the app, column in the database.
const SHOP_COLUMNS = {
  id: "id", slug: "slug", name: "name", description: "description", address: "address", zip: "zip", city: "city",
  phone: "phone", cvr: "cvr", instagram: "instagram", facebook: "facebook", tiktok: "tiktok", posts: "posts", mobilepay: "mobilepay", card: "card", cash: "cash",
  dropIn: "drop_in", closedHolidays: "closed_holidays", cancelHours: "cancel_hours", published: "published",
} satisfies Record<keyof Shop, string>;
const SHOP_FIELDS = Object.keys(SHOP_COLUMNS) as (keyof Shop)[];
const SHOP = SHOP_FIELDS.map((f) => `${SHOP_COLUMNS[f]} as "${f}"`).join(", ");
const shopValues = (s: Shop) => SHOP_FIELDS.map((f) => s[f]);
const GOOGLE = `shop_id as "shopId", state, access, location, title, maps_url as "mapsUrl", review_url as "reviewUrl",
  show_reviews as "showReviews", reviews, (extract(epoch from fetched_at) * 1000)::float8 as "fetchedAt"`;
const USER = 'id, shop_id as "shopId", email, password_hash as "passwordHash"';
const SERVICE = 'id, shop_id as "shopId", name, description, minutes, price';
const CHAIR = 'id, shop_id as "shopId", name, hours';
const BOOKING = `id, shop_id as "shopId", chair_id as "chairId", kind, service_ids as "serviceIds", service_name as "serviceName", price,
  (extract(epoch from starts_at) * 1000)::float8 as "startsAt", (extract(epoch from ends_at) * 1000)::float8 as "endsAt",
  customer_name as "customerName", customer_phone as "customerPhone", customer_email as "customerEmail", note, status, reminded, source,
  (extract(epoch from created_at) * 1000)::float8 as "createdAt"`;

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

  /**
   * One change to a shop's calendar at a time. The exclusion rule in schema.sql is what stops double
   * booking, but on its own, simultaneous attempts can deadlock and make customers wait for seconds.
   */
  async function inTurn<T>(shopId: string, sql: string, values: unknown[]): Promise<T | null> {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [shopId]);
      const { rows } = await client.query(sql, values);
      await client.query("commit");
      return (rows[0] as T) ?? null;
    } catch (e) {
      await client.query("rollback");
      return translate(e);
    } finally {
      client.release();
    }
  }

  return {
    async createShop(s, u, c) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query(
          `insert into shops (${Object.values(SHOP_COLUMNS).join(", ")}) values (${SHOP_FIELDS.map((_, n) => `$${n + 1}`).join(", ")})`,
          shopValues(s),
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
      run(`update shops set ${SHOP_FIELDS.map((f, n) => `${SHOP_COLUMNS[f]}=$${n + 1}`).join(", ")} where id=$1`, shopValues(s)),
    shopById: (id) => one<Shop>(`select ${SHOP} from shops where id=$1`, [id]),
    shopBySlug: (slug) => one<Shop>(`select ${SHOP} from shops where slug=$1`, [slug]),
    publishedShops: (query) =>
      many<Shop>(
        `select ${SHOP} from shops where published and strpos(lower(concat_ws(' ', name, address, zip, city,
           (select string_agg(v.name, ' ') from services v where v.shop_id = shops.id and v.active))), lower($1)) > 0
         order by name limit 200`,
        [query],
      ),

    async ownerEmail(shopId) {
      return (await one<{ email: string }>("select email from users where shop_id=$1 order by created_at limit 1", [shopId]))?.email ?? null;
    },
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
    async addBooking(b, tokenHash) {
      await inTurn(
        b.shopId,
        `insert into bookings (id, shop_id, chair_id, kind, service_name, price, starts_at, ends_at,
           customer_name, customer_phone, customer_email, note, status, token_hash, service_ids, reminded, created_at, source)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          b.id, b.shopId, b.chairId, b.kind, b.serviceName, b.price, time(b.startsAt), time(b.endsAt),
          b.customerName, b.customerPhone, b.customerEmail, b.note, b.status, tokenHash, b.serviceIds, b.reminded, time(b.createdAt), b.source,
        ],
      );
    },
    bookingByToken: (hash) => one<Booking>(`select ${BOOKING} from bookings where token_hash=$1`, [hash]),
    setStatus: (shopId, id, from, to) =>
      inTurn<Booking>(shopId, `update bookings set status=$4 where shop_id=$1 and id=$2 and status=$3 returning ${BOOKING}`, [shopId, id, from, to]),
    moveBooking: (shopId, id, startsAt, endsAt, reminded) =>
      inTurn<Booking>(
        shopId,
        `update bookings set starts_at=$3, ends_at=$4, reminded=$5 where shop_id=$1 and id=$2 and status='booked' returning ${BOOKING}`,
        [shopId, id, time(startsAt), time(endsAt), reminded],
      ),
    claimReminders: (now, until) =>
      many<Booking>(
        `update bookings set reminded=true where not reminded and status='booked' and starts_at > $1 and starts_at <= $2 returning ${BOOKING}`,
        [time(now), time(until)],
      ),
    forgetCustomers: (before) =>
      run(
        `update bookings set customer_name='Slettet', customer_phone='', customer_email='', note=''
         where kind='booking' and ends_at < $1 and customer_name <> 'Slettet'`,
        [time(before)],
      ),
    async hasUpcoming(chairId, now) {
      const sql = "select 1 from bookings where chair_id=$1 and kind='booking' and status='booked' and ends_at > $2 limit 1";
      return (await one(sql, [chairId, time(now)])) !== null;
    },

    reviews: (ids) =>
      many<Review>(
        `select id, shop_id as "shopId", booking_id as "bookingId", chair_id as "chairId", name, rating, text,
           (extract(epoch from created_at) * 1000)::float8 as "createdAt"
         from reviews where shop_id = any($1) order by created_at desc`,
        [ids],
      ),
    async addReview(r) {
      const result = await pool.query(
        `insert into reviews (id, shop_id, booking_id, chair_id, name, rating, text, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (booking_id) do nothing`,
        [r.id, r.shopId, r.bookingId, r.chairId, r.name, r.rating, r.text, time(r.createdAt)],
      );
      return result.rowCount === 1;
    },

    googleLink: (shopId) => one<GoogleLink>(`select ${GOOGLE} from google_links where shop_id=$1`, [shopId]),
    saveGoogleLink: (l) =>
      run(
        `insert into google_links (shop_id, state, access, location, title, maps_url, review_url, show_reviews, reviews, fetched_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         on conflict (shop_id) do update set state=$2, access=$3, location=$4, title=$5, maps_url=$6, review_url=$7,
           show_reviews=$8, reviews=$9, fetched_at=$10`,
        [l.shopId, l.state, l.access, l.location, l.title, l.mapsUrl, l.reviewUrl, l.showReviews, l.reviews && JSON.stringify(l.reviews), time(l.fetchedAt)],
      ),
    deleteGoogleLink: (shopId) => run("delete from google_links where shop_id=$1", [shopId]),
    staleGoogleLinks: (before) => many<GoogleLink>(`select ${GOOGLE} from google_links where location <> '' and fetched_at < $1 limit 100`, [time(before)]),

    photos: (ids) =>
      many<Photo>('select id, shop_id as "shopId", kind, chair_id as "chairId" from photos where shop_id = any($1) order by created_at', [ids]),
    addPhoto: (p, data, type) =>
      run("insert into photos (id, shop_id, chair_id, kind, type, data) values ($1,$2,$3,$4,$5,$6)", [p.id, p.shopId, p.chairId, p.kind, type, Buffer.from(data)]),
    removePhoto: (shopId, id) => run("delete from photos where shop_id=$1 and id=$2", [shopId, id]),
    photoData: (id) => one<{ data: Uint8Array; type: string }>("select data, type from photos where id=$1", [id]),
  };
}
