import { Link } from "react-router";
import { DAYS } from "../../shared/time";
import { api } from "../api";
import { Loading, Problem, capital, kr, useLoad, useTitle } from "../ui";

export function Stats() {
  useTitle("Tal");
  const { data, error, reload } = useLoad(() => api.getStats({}), "");
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const { recent, before } = data;
  const average = (s: typeof recent) => (s.customers ? Math.round(s.revenue / s.customers) : 0);
  const days = data.weekdays.flatMap((percent, n) => (percent === null ? [] : [{ name: capital(DAYS[n]!), percent }]));
  const quiet = days.length > 1 ? days.reduce((a, b) => (b.percent < a.percent ? b : a)) : null;
  const most = Math.max(1, ...data.services.map((s) => s.count));
  return (
    <>
      <h2>Sidste 30 dage</h2>
      <dl className="figures">
        <Figure label="Omsætning" now={recent.revenue} before={before.revenue} show={kr} />
        <Figure label="Kunder" now={recent.customers} before={before.customers} show={String} />
        <Figure label="Snit pr. kunde" now={average(recent)} before={average(before)} show={kr} />
        <Figure label="Udeblevet" now={recent.noShows} before={before.noShows} show={String} />
      </dl>
      <p className="soft">Regnet ud fra prisen på de klipninger, der er skrevet i kalenderen.</p>
      <div className="charts">
        <section>
          <h3>Så fyldte var stolene</h3>
          {quiet && recent.customers > 0 && <p className="soft">Der er bedst plads om {quiet.name.toLowerCase()}en.</p>}
          <Bars rows={days.map((d) => ({ name: d.name, part: d.percent, text: `${d.percent} %` }))} />
        </section>
        <section>
          <h3>Mest bookede klipninger</h3>
          {data.services.length ? (
            <Bars rows={data.services.map((s) => ({ name: s.name, part: (s.count / most) * 100, text: String(s.count) }))} />
          ) : (
            <p>Ingen klipninger endnu.</p>
          )}
        </section>
        <section>
          <h3>Hvor onlinekunderne kom fra</h3>
          {data.sources.length ? (
            <Bars rows={data.sources.map((s) => ({ name: s.name, part: (s.count / data.sources[0]!.count) * 100, text: String(s.count) }))} />
          ) : (
            <p>Ingen endnu. Hent dine links under <Link to="/barber/kanaler">Kanaler</Link>.</p>
          )}
        </section>
      </div>
    </>
  );
}

function Figure(p: { label: string; now: number; before: number; show: (n: number) => string }) {
  const change = p.before ? Math.round(((p.now - p.before) / p.before) * 100) : null;
  return (
    <div>
      <dt>{p.label}</dt>
      <dd>
        <strong>{p.show(p.now)}</strong>
        <small>{change === null ? "Ingen tal fra måneden før" : change === 0 ? "Som måneden før" : `${Math.abs(change)} % ${change > 0 ? "mere" : "mindre"} end måneden før`}</small>
      </dd>
    </div>
  );
}

const Bars = ({ rows }: { rows: { name: string; part: number; text: string }[] }) => (
  <ul className="bars">
    {rows.map((r) => (
      <li key={r.name}><span>{r.name}</span><span className="bar"><i style={{ width: `${r.part}%` }} /></span><strong>{r.text}</strong></li>
    ))}
  </ul>
);
