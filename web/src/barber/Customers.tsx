import { useState } from "react";
import { showPhone } from "../../shared/phone";
import { dateOf, friendlyDate } from "../../shared/time";
import { api } from "../api";
import { Avatar, Loading, Problem, capital, kr, useLoad, useTitle } from "../ui";

export function Customers() {
  useTitle("Kunder");
  const { data, error, reload } = useLoad(() => api.getCustomers({}), "");
  const [query, setQuery] = useState("");
  const today = dateOf(Date.now());
  const q = query.toLowerCase().trim();
  const shown = data?.filter((c) => c.name.toLowerCase().includes(q) || (/\d/.test(q) && c.phone.includes(q.replace(/\s/g, ""))));
  return (
    <>
      <div className="title-bar">
        <h2>Kunder</h2>
        {data && <input type="search" aria-label="Søg i kunder" placeholder="Navn eller telefon" value={query} onChange={(e) => setQuery(e.target.value)} />}
      </div>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.length === 0 && <p>Kunderne dukker op her, når de booker, eller når du skriver dem ind med telefonnummer.</p>}
      {data && data.length > 0 && shown?.length === 0 && <p>Ingen kunder passer på “{query}”.</p>}
      <ul className="rows">
        {shown?.slice(0, 200).map((c, n) => (
          <li key={c.phone || c.email}>
            <Avatar name={c.name} tone={n} />
            <span>
              <strong>{c.name}</strong>
              <small>{c.phone ? <a href={`tel:${c.phone}`}>{showPhone(c.phone)}</a> : c.email}</small>
              <small>
                {c.next ? `Næste tid ${friendlyDate(dateOf(c.next), today)}` : c.last ? `Sidst ${friendlyDate(dateOf(c.last), today)}` : ""}
              </small>
            </span>
            <span className="price">
              {c.visits} besøg
              <small>{kr(c.spent)}</small>
              {c.noShows > 0 && <small className="warn">{capital(`udeblev ${c.noShows} ${c.noShows === 1 ? "gang" : "gange"}`)}</small>}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
