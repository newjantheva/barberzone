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
