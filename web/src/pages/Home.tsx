import { useState } from "react";
import { Link } from "react-router";
import { addDays, dateOf, friendlyDate, timeOf } from "../../shared/time";
import { api } from "../api";
import hero from "../hero.webp";
import { Cover, Loading, Problem, Star, capital, decimal, kr, useLoad, useTitle } from "../ui";

type Listing = Awaited<ReturnType<typeof api.listShops>>[number];

const FILTERS: Record<string, (s: Listing, today: string) => boolean> = {
  "Ledig i dag": (s, today) => s.nextFree !== null && dateOf(s.nextFree) === today,
  "Ledig i morgen": (s, today) => s.nextFree !== null && dateOf(s.nextFree) <= addDays(today, 1),
  "Drop-in": (s) => s.dropIn,
  MobilePay: (s) => s.mobilepay,
};

export function Home() {
  useTitle("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const { data, error, reload } = useLoad(() => api.listShops({ query }), query);
  const today = dateOf(Date.now());
  const shops = data?.filter((s) => filters.every((f) => FILTERS[f]!(s, today)));
  return (
    <>
      <section className="hero" style={{ backgroundImage: `url(${hero})` }}>
        <div>
          <h1>Bestil en fade i nærheden</h1>
          <form role="search" onSubmit={(e) => {
            e.preventDefault();
            setQuery(String(new FormData(e.currentTarget).get("q")).trim());
          }}>
            <input name="q" type="search" aria-label="By, postnummer, shop eller klipning" placeholder="By, postnr. eller klipning" maxLength={80} />
            <button className="primary">Find en stol</button>
          </form>
        </div>
      </section>
      <section className="wide">
        <div className="list-head">
          <h2>{query ? `Ledige stole for “${query}”` : "Næste ledige stol"}</h2>
          <div className="chips scroll">
            {Object.keys(FILTERS).map((f) => (
              <label key={f}>
                <input type="checkbox" checked={filters.includes(f)} onChange={(e) => setFilters(e.target.checked ? [...filters, f] : filters.filter((x) => x !== f))} />
                <span>{f}</span>
              </label>
            ))}
          </div>
        </div>
        {shops?.length ? (
          <>
            <ul className="shops">{shops.map((s) => <ShopCard key={s.slug} shop={s} today={today} />)}</ul>
            <p className="key"><span className="swatch" />Ledig tid i stolen</p>
          </>
        ) : error ? (
          <Problem error={error} retry={reload} />
        ) : !data ? (
          <Loading />
        ) : data.length ? (
          <p>Ingen shops passer til dine valg. <button className="quiet" onClick={() => setFilters([])}>Fjern filtre</button></p>
        ) : query ? (
          <p>Ingen shops passer på “{query}”. Prøv en by i stedet.</p>
        ) : (
          <p>Der er ingen shops endnu. <Link to="/barber/opret">Opret den første</Link></p>
        )}
      </section>
      <section className="pitch">
        <div>
          <h2>Er du barber?</h2>
          <p>Opret din shop, og lad kunderne booke selv. Du får kalender, kundekartotek og påmindelser, så færre udebliver.</p>
          <Link className="button primary" to="/barber/opret">Opret din shop</Link>
        </div>
      </section>
    </>
  );
}

function ShopCard({ shop, today }: { shop: Listing; today: string }) {
  const to = `/${shop.slug}`;
  return (
    <li className="card">
      <Cover photo={shop.cover} name={shop.name}>
        {shop.rating && <span className="pill"><Star />{decimal(shop.rating.average)} ({shop.rating.count})</span>}
        {shop.dropIn && <span className="pill">Drop-in</span>}
      </Cover>
      <div className="card-body">
        <div>
          <h3><Link to={to}>{shop.name}</Link></h3>
          <p className="soft">{shop.address}, {shop.zip} {shop.city}</p>
        </div>
        <Strips shop={shop} />
        <div className="next">
          {shop.nextFree === null ? (
            <p>Ingen ledige tider de næste to uger</p>
          ) : (
            <>
              <p>{capital(friendlyDate(dateOf(shop.nextFree), today))}{shop.fromPrice !== null && <span className="soft">Fra {kr(shop.fromPrice)}</span>}</p>
              <div className="quick">
                {shop.upcoming.map((t) => <Link key={t} to={`${to}?tid=${t}`} aria-label={`Book ${shop.name} kl. ${timeOf(t)}`}>{timeOf(t)}</Link>)}
              </div>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

/** Each chair's day as a bar: blue is free, grey is taken or gone. */
function Strips({ shop }: { shop: Listing }) {
  const open = shop.chairs.flatMap((c) => (c.open ? [c.open] : []));
  if (!open.length) return null;
  const from = Math.min(...open.map((o) => o.startsAt));
  const to = Math.max(...open.map((o) => o.endsAt));
  const place = (a: number, b: number) => ({ left: `${((a - from) / (to - from)) * 100}%`, width: `${((b - a) / (to - from)) * 100}%` });
  const now = Date.now();
  return (
    <div className="strips" aria-hidden="true">
      {shop.chairs.map((c) => c.open && (
        <div key={c.id}>
          <span>{c.name}</span>
          <div className="strip">
            <i className="free" style={place(c.open.startsAt, c.open.endsAt)} />
            {now > c.open.startsAt && <i style={place(c.open.startsAt, Math.min(now, c.open.endsAt))} />}
            {c.busy.map((b) => {
              const a = Math.max(b.startsAt, from);
              const z = Math.min(b.endsAt, to);
              return a < z && <i key={b.startsAt} style={place(a, z)} />;
            })}
          </div>
        </div>
      ))}
      <div className="scale"><span /><div><span>{timeOf(from)}</span><span>{timeOf(to)}</span></div></div>
    </div>
  );
}
