import { useEffect } from "react";
import { Link } from "react-router";
import { DAYS, dateOf, friendlyDate, longDate, minutesOf, timeOf, weekday } from "../../shared/time";
import { api } from "../api";
import { Avatar, Loading, Problem, Stars, capital, kr, useLoad, useTitle } from "../ui";
import { useMine } from "./BarberLayout";

type Data = Awaited<ReturnType<typeof api.getOverview>>;
type Seat = Data["chairs"][number];

const inCalendar = (b: { id: string; startsAt: number }) => `/barber/kalender?dato=${dateOf(b.startsAt)}&tid=${b.id}`;

const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} t.`, (m || !h) && `${m} min.`].filter(Boolean).join(" ");
};

export function Overview() {
  useTitle("Overblik");
  const { chairs, photos } = useMine();
  const { data, error, reload } = useLoad(() => api.getOverview({}), "");
  useEffect(() => {
    const timer = setInterval(() => void reload(), 30_000);
    return () => clearInterval(timer);
  }, [reload]);
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />;

  const now = Date.now();
  const today = dateOf(now);
  const nameOf = (id: string) => chairs.find((c) => c.id === id)?.name ?? "";
  const toneOf = (id: string) => Math.max(0, chairs.findIndex((c) => c.id === id));
  const gaps = data.chairs.flatMap((c) => c.gaps);
  const free = gaps.reduce((n, g) => n + (g.endsAt - g.startsAt) / 60_000, 0);
  const { day } = data;

  return (
    <>
      <div className="day-bar">
        <h2>{capital(longDate(today))}</h2>
        {data.closed && <p>{data.closed}, lukket for booking</p>}
      </div>

      <ul className="board">
        {data.chairs.map((c) => (
          <li key={c.id}>
            <Avatar name={nameOf(c.id)} photo={photos.find((p) => p.chairId === c.id)?.id} tone={toneOf(c.id)} />
            <div>
              <h3>{nameOf(c.id)}</h3>
              <SeatNow seat={c} now={now} />
              {c.next && (
                <p className="soft">
                  Næste kl. {timeOf(c.next.startsAt)}: <Link to={inCalendar(c.next)}>{c.next.customerName}</Link>, {c.next.serviceName}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <dl className="figures three">
        <div><dt>Tider i dag</dt><dd><strong>{day.count}</strong><small>{day.done} klaret{day.noShows > 0 && `, ${day.noShows} udeblevet`}</small></dd></div>
        <div><dt>Omsætning i dag</dt><dd><strong>{kr(day.expected)}</strong><small>{kr(day.earned)} indtil nu</small></dd></div>
        <div><dt>Ledigt resten af dagen</dt><dd><strong>{hours(free)}</strong><small>{gaps.length === 1 ? "1 hul" : `${gaps.length} huller`}</small></dd></div>
      </dl>

      <div className="charts pairs">
        <section>
          <h3>Ledige huller i dag</h3>
          {gaps.length ? (
            <>
              <p className="soft">Tryk på et hul for at skrive en kunde ind.</p>
              <ul className="gaps">
                {data.chairs.filter((c) => c.gaps.length).map((c) => (
                  <li key={c.id}>
                    <span><span className={`dot tone${toneOf(c.id) % 6}`} />{nameOf(c.id)}</span>
                    <div>
                      {c.gaps.map((g) => (
                        <Link key={g.startsAt} className="button" to={`/barber/kalender?dato=${today}&stol=${c.id}&start=${minutesOf(g.startsAt)}`}>
                          {timeOf(g.startsAt)}–{timeOf(g.endsAt)}
                        </Link>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>Der er ikke flere ledige huller i dag.</p>
          )}
        </section>

        <section>
          <h3>De næste 7 dage</h3>
          <ul className="bars week">
            {data.week.map((d) => (
              <li key={d.date}>
                <Link to={`/barber/kalender?dato=${d.date}`}>{d.date === today ? "I dag" : `${capital(DAYS[weekday(d.date)]!.slice(0, 3))} ${Number(d.date.slice(8))}.`}</Link>
                {d.percent === null ? <span className="soft">{d.closed ?? "Lukket"}</span> : <span className="bar"><i style={{ width: `${d.percent}%` }} /></span>}
                <strong>{d.percent === null && d.count === 0 ? "" : d.count === 1 ? "1 tid" : `${d.count} tider`}</strong>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3>Seneste onlinebookinger</h3>
          {data.recent.length ? (
            <ul className="feed">
              {data.recent.map((b) => (
                <li key={b.id}>
                  <Avatar name={b.customerName} tone={toneOf(b.chairId)} />
                  <span>
                    <Link to={inCalendar(b)}>{b.customerName}</Link>
                    <small>{b.serviceName} hos {nameOf(b.chairId)}</small>
                    <small>{capital(friendlyDate(dateOf(b.startsAt), today))} kl. {timeOf(b.startsAt)}</small>
                  </span>
                  <small>{ago(now - b.createdAt)}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p>Ingen har booket online den sidste uge. Del dit link under <Link to="/barber/shop">Shop</Link>.</p>
          )}
        </section>

        <section>
          <h3>Seneste anmeldelser</h3>
          {data.reviews.length ? (
            <ul className="feed">
              {data.reviews.map((r) => (
                <li key={r.id}>
                  <span>
                    <Stars rating={r.rating} />
                    {r.text && <span>{r.text}</span>}
                    <small>{r.name}{nameOf(r.chairId) && `, klippet af ${nameOf(r.chairId)}`}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>Ingen endnu. Kunderne kan anmelde på linket i deres bekræftelse, når de har været der.</p>
          )}
        </section>
      </div>
    </>
  );
}

function SeatNow({ seat, now }: { seat: Seat; now: number }) {
  const { current, open } = seat;
  if (current) {
    return (
      <p>
        {current.kind === "block" ? current.note || "Lukket" : <><Link to={inCalendar(current)}>{current.customerName}</Link>, {current.serviceName}</>}
        {` til kl. ${timeOf(current.endsAt)}`}
      </p>
    );
  }
  if (!open) return <p className="soft">Har fri i dag</p>;
  if (now < open.startsAt) return <p className="soft">Møder kl. {timeOf(open.startsAt)}</p>;
  if (now >= open.endsAt) return <p className="soft">Har fri nu</p>;
  return <p className="free-now">Stolen er ledig nu</p>;
}

function ago(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 2) return "Lige nu";
  if (minutes < 60) return `${minutes} min. siden`;
  const h = Math.round(minutes / 60);
  if (h < 24) return h === 1 ? "1 time siden" : `${h} timer siden`;
  const d = Math.round(h / 24);
  return d === 1 ? "1 dag siden" : `${d} dage siden`;
}
