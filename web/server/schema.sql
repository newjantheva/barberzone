-- Applied at every start. Every statement must be safe to run again.
create extension if not exists btree_gist;

create table if not exists shops (
  id uuid primary key,
  slug text not null constraint shops_slug_key unique,
  name text not null,
  description text not null default '',
  address text not null,
  city text not null,
  phone text not null,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key,
  shop_id uuid not null references shops on delete cascade,
  email text not null constraint users_email_key unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- Tokens are stored hashed: a leaked database gives no one access.
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);

create table if not exists password_resets (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);

create table if not exists services (
  id uuid primary key,
  shop_id uuid not null references shops on delete cascade,
  name text not null,
  description text not null default '',
  minutes int not null check (minutes > 0),
  price int not null check (price >= 0),
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists services_shop on services (shop_id);

create table if not exists chairs (
  id uuid primary key,
  shop_id uuid not null references shops on delete cascade,
  name text not null,
  hours jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists chairs_shop on chairs (shop_id);

create table if not exists bookings (
  id uuid primary key,
  shop_id uuid not null references shops on delete cascade,
  chair_id uuid not null references chairs on delete cascade,
  kind text not null check (kind in ('booking', 'block')),
  -- Copied from the service, so a later price change doesn't rewrite history.
  service_name text not null,
  price int not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  customer_name text not null,
  customer_phone text not null,
  customer_email text not null,
  note text not null,
  status text not null check (status in ('booked', 'cancelled', 'no_show')),
  token_hash text unique,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  -- The database itself refuses two bookings in the same chair at the same time.
  constraint bookings_no_overlap exclude using gist (
    chair_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status = 'booked')
);
create index if not exists bookings_shop_time on bookings (shop_id, starts_at);

-- Added after the first version.
alter table shops
  add column if not exists zip text not null default '',
  add column if not exists cvr text not null default '',
  add column if not exists instagram text not null default '',
  add column if not exists mobilepay text not null default '',
  add column if not exists card boolean not null default true,
  add column if not exists cash boolean not null default true,
  add column if not exists drop_in boolean not null default false,
  add column if not exists closed_holidays boolean not null default true,
  add column if not exists cancel_hours int not null default 0;

alter table bookings
  add column if not exists service_ids uuid[] not null default '{}',
  add column if not exists reminded boolean not null default true;
create index if not exists bookings_reminders on bookings (starts_at) where not reminded and status = 'booked';

create table if not exists reviews (
  id uuid primary key,
  shop_id uuid not null references shops on delete cascade,
  booking_id uuid not null unique references bookings on delete cascade,
  chair_id uuid not null references chairs on delete cascade,
  name text not null,
  rating int not null check (rating between 1 and 5),
  text text not null,
  created_at timestamptz not null
);
create index if not exists reviews_shop on reviews (shop_id, created_at desc);

create table if not exists photos (
  id uuid primary key,
  shop_id uuid not null references shops on delete cascade,
  chair_id uuid references chairs on delete cascade,
  kind text not null check (kind in ('cover', 'work', 'chair')),
  type text not null,
  data bytea not null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists photos_shop on photos (shop_id);

alter table shops
  add column if not exists facebook text not null default '',
  add column if not exists tiktok text not null default '',
  add column if not exists posts text[] not null default '{}';

alter table bookings add column if not exists source text not null default '';

create table if not exists google_links (
  shop_id uuid primary key references shops on delete cascade,
  state text not null,
  -- Encrypted by the app; see server/google.ts.
  access text not null,
  location text not null,
  title text not null,
  maps_url text not null,
  review_url text not null,
  show_reviews boolean not null,
  reviews jsonb,
  fetched_at timestamptz not null
);
