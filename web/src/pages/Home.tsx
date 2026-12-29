import { useState } from "react";
import { Link } from "react-router";
import { dateOf, friendlyDate, timeOf } from "../../shared/time";
import { api } from "../api";
import hero from "../hero.webp";
import { Loading, Problem, capital, kr, useLoad, useTitle } from "../ui";

type Listing = Awaited<ReturnType<typeof api.listShops>>[number];

export function Home() {
  useTitle("");
  const [query, setQuery] = useState("");
  const { data, error, reload } = useLoad(() => api.listShops({ query }), query);
  return (
    <>
      <section className="hero" style={{ backgroundImage: `url(${hero})` }}>
        <div>
          <h1>Bestil en fade i nærheden</h1>
          <form role="search" onSubmit={(e) => {
            e.preventDefault();
            setQuery(String(new FormData(e.currentTarget).get("q")).trim());
          }}>
            <input name="q" type="search" aria-label="By eller shop" placeholder="By eller shop" maxLength={80} />
            <button className="primary">Find en stol</button>
          </form>
        </div>
      </section>
      <section className="wide">
        <h2>{query ? `Ledige stole for “${query}”` : "Næste ledige stol"}</h2>
        {data?.length ? (
          <>
            <p className="key"><span className="swatch" />Ledig tid i stolen</p>
            <ul className="shops">{data.map((s) => <ShopRow key={s.slug} shop={s} />)}</ul>
          </>
        ) : error ? (
          <Problem error={error} retry={reload} />
        ) : !data ? (
          <Loading />
        ) : query ? (
          <p>Ingen shops passer på “{query}”. Prøv en by i stedet.</p>
        ) : (
          <p>Der er ingen shops endnu. <Link to="/barber/opret">Opret den første</Link></p>
        )}
      </section>
    </>
  );
}

function ShopRow({ shop }: { shop: Listing }) {
  const today = dateOf(Date.now());
  return (
    <li>
      <Link to={`/${shop.slug}`}>
        <div className="who">
          <h3>{shop.name}</h3>
          <p>{shop.address}, {shop.city}</p>
          {shop.fromPrice !== null && <p>Fra {kr(shop.fromPrice)}</p>}
        </div>
        <Strips shop={shop} />
        <p className="next">
          {shop.nextFree === null ? (
            "Ingen ledige tider de næste to uger"
          ) : (
            <>
              {capital(friendlyDate(dateOf(shop.nextFree), today))}
              <strong>{timeOf(shop.nextFree)}</strong>
            </>
          )}
        </p>
      </Link>
    </li>
  );
}

/** Each chair's day as a bar: blue is free, grey is taken or gone. */
function Strips({ shop }: { shop: Listing }) {
  const open = shop.chairs.flatMap((c) => (c.open ? [c.open] : []));
  if (!open.length) return <div />;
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
