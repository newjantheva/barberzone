import { type MouseEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { MINUTE, addDays, clock, dateOf, friendlyDate, minutesOf, timeOf, weekday } from "../../shared/time";
import type { Booking } from "../../shared/types";
import { holidayName } from "../../shared/holidays";
import { showPhone } from "../../shared/phone";
import { api } from "../api";
import { Area, Avatar, Confirm, Dialog, ErrorText, Field, Form, Loading, Problem, Select, capital, duration, kr, quarters, useAction, useLoad, useTitle } from "../ui";
import { useMine } from "./BarberLayout";

const PX = 1.6; // per minute
type Draft = { chairId: string; start: number };

export function Calendar() {
  useTitle("Kalender");
  const { shop, chairs: all, services, photos } = useMine();
  // The start page links to a day, a booking or a gap to fill. Used once, then cleared.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.size) setParams({}, { replace: true });
  }, [params, setParams]);
  const [only, setOnly] = useState<string | null>(null);
  const chairs = all.some((c) => c.id === only) ? all.filter((c) => c.id === only) : all;
  const [now, setNow] = useState(Date.now);
  const today = dateOf(now);
  const [date, setDate] = useState(() => (/^\d{4}-\d\d-\d\d$/.test(params.get("dato") ?? "") ? params.get("dato")! : today));
  const [draft, setDraft] = useState<Draft | null>(() => {
    const chair = all.find((c) => c.id === params.get("stol"));
    return chair ? { chairId: chair.id, start: Math.min(Number(params.get("start")) || 0, 1425) } : null;
  });
  const [openId, setOpenId] = useState<string | null>(params.get("tid"));
  const { data, error, reload } = useLoad(async () => ({ date, list: await api.getDay({ date }) }), date);

  // New bookings turn up by themselves.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      void reload();
    }, 30_000);
    return () => clearInterval(timer);
  }, [reload]);

  const bookings = data?.date === date ? data.list : null;
  const holiday = holidayName(date);
  const shut = holiday !== null && shop.closedHolidays;
  const hours = shut ? [] : chairs.flatMap((c) => c.hours[weekday(date)] ?? []);
  const first = Math.min(...hours.map((h) => h.from), ...(bookings ?? []).map((b) => minutesOf(b.startsAt)), 24 * 60 - 60);
  const last = Math.max(...hours.map((h) => h.to), ...(bookings ?? []).map((b) => minutesOf(b.startsAt) + (b.endsAt - b.startsAt) / MINUTE), 0);
  const from = hours.length || bookings?.length ? Math.floor(first / 60) * 60 : 9 * 60;
  const to = Math.min(24 * 60, hours.length || bookings?.length ? Math.ceil(last / 60) * 60 : 17 * 60);
  const top = (minutes: number) => (minutes - from) * PX;
  // Wall-clock minutes for placing things, so the grid holds when the clock changes.
  const place = (b: Booking) => ({ top: top(minutesOf(b.startsAt)), height: ((b.endsAt - b.startsAt) / MINUTE) * PX - 2 });
  const open = bookings?.find((b) => b.id === openId);
  const cuts = bookings?.filter((b) => b.kind === "booking" && b.status === "booked" && chairs.some((c) => c.id === b.chairId)) ?? [];
  const revenue = cuts.reduce((n, b) => n + b.price, 0);

  const pick = (chairId: string) => (e: MouseEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    const minutes = from + (e.clientY - e.currentTarget.getBoundingClientRect().top) / PX;
    setDraft({ chairId, start: Math.max(0, Math.floor(minutes / 15) * 15) });
  };

  return (
    <>
      <div className="day-bar">
        <h2>{capital(friendlyDate(date, today))}</h2>
        <p>{bookings && `${cuts.length === 1 ? "1 tid" : `${cuts.length} tider`}, ${kr(revenue)}`}{holiday && `. ${holiday}${shut ? ", lukket for booking" : ""}`}</p>
        <div className="actions">
          <button onClick={() => setDate(addDays(date, -1))}>Forrige</button>
          <button onClick={() => setDate(today)} disabled={date === today}>I dag</button>
          <button onClick={() => setDate(addDays(date, 1))}>Næste</button>
          <input type="date" aria-label="Gå til dato" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button className="primary" onClick={() => setDraft({ chairId: chairs[0]!.id, start: date === today ? Math.min(Math.ceil(minutesOf(now) / 15) * 15, 1425) : from })}>
            Tilføj tid
          </button>
        </div>
      </div>
      {all.length > 1 && (
        <div className="chips scroll" role="radiogroup" aria-label="Vis stole">
          {[null, ...all].map((c) => (
            <label key={c?.id ?? "alle"}>
              <input type="radio" name="only" checked={(c?.id ?? null) === (chairs.length === all.length ? null : only)} onChange={() => setOnly(c?.id ?? null)} />
              <span>{c && <Avatar name={c.name} photo={photos.find((p) => p.chairId === c.id)?.id} tone={all.indexOf(c)} />}{c?.name ?? "Alle stole"}</span>
            </label>
          ))}
        </div>
      )}
      {error && <Problem error={error} retry={reload} />}
      {!bookings && !error && <Loading />}
      {bookings && (
        <div className="calendar">
          <div className="grid" style={{ gridTemplateColumns: `3rem repeat(${chairs.length}, minmax(8.5rem, 1fr))` }}>
            <span className="corner" />
            {chairs.map((c) => <h3 key={c.id}>{c.name}</h3>)}
            <div className="ruler" style={{ height: top(to) }}>
              {Array.from({ length: (to - from) / 60 }, (_, n) => <span key={n} style={{ top: n * 60 * PX }}>{clock(from + n * 60)}</span>)}
            </div>
            {chairs.map((c) => {
              const day = shut ? null : c.hours[weekday(date)];
              return (
                <div key={c.id} className="column" style={{ height: top(to), backgroundSize: `100% ${60 * PX}px` }} onClick={pick(c.id)}>
                  {day && <div className="open" style={{ top: top(day.from), height: (day.to - day.from) * PX }} />}
                  {date === today && minutesOf(now) >= from && minutesOf(now) <= to && <div className="now" style={{ top: top(minutesOf(now)) }} />}
                  {bookings.filter((b) => b.chairId === c.id).map((b) => (
                    <button key={b.id} className={`slot tone${all.indexOf(c) % 6} ${b.kind} ${b.status} ${b.endsAt - b.startsAt <= 15 * MINUTE ? "short" : ""}`} style={place(b)} onClick={() => setOpenId(b.id)}>
                      <span>{timeOf(b.startsAt)}</span>{" "}
                      <strong>{b.kind === "block" ? b.note || "Lukket" : b.customerName}</strong>
                      {b.kind === "booking" && <small>{b.status === "no_show" ? "Udeblev" : b.serviceName}</small>}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="hint">Tryk på en ledig plads for at skrive en kunde ind eller lukke tiden.</p>
      {draft && <AddDialog draft={draft} date={date} onClose={() => setDraft(null)} onDone={reload} canBook={services.length > 0} />}
      {open && <Details booking={open} now={now} onClose={() => setOpenId(null)} onDone={reload} />}
    </>
  );
}

function AddDialog(p: { draft: Draft; date: string; canBook: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const { chairs, services } = useMine();
  const [kind, setKind] = useState<"booking" | "block">(p.canBook ? "booking" : "block");
  const [start, setStart] = useState(p.draft.start);
  const [end, setEnd] = useState(Math.min(p.draft.start + 30, 1440));
  return (
    <Dialog title={`Tilføj tid ${friendlyDate(p.date, dateOf(Date.now()))}`} onClose={p.onClose}>
      <div className="chips" role="radiogroup" aria-label="Hvad vil du tilføje?">
        {([["booking", "Kunde"], ["block", "Luk tiden"]] as const).map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="kind" checked={kind === value} disabled={value === "booking" && !p.canBook} onChange={() => setKind(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <Form
        submit={kind === "booking" ? "Gem kunden" : "Luk tiden"}
        onSubmit={async (v) => {
          const shared = { chairId: v.chairId!, date: p.date, start, note: v.note };
          if (kind === "booking") await api.addWalkIn({ ...shared, serviceId: v.serviceId!, name: v.name!, phone: v.phone });
          else await api.blockTime({ ...shared, end });
          await p.onDone();
          p.onClose();
        }}
      >
        <Select label="Stol" name="chairId" defaultValue={p.draft.chairId}>
          {chairs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <div className="pair">
          <Select label="Start" value={start} onChange={(e) => {
            const next = Number(e.target.value);
            setStart(next);
            if (end <= next) setEnd(Math.min(next + 30, 1440));
          }}>{quarters.slice(0, -1)}</Select>
          {kind === "block" && <Select label="Slut" value={end} onChange={(e) => setEnd(Number(e.target.value))}>{quarters.slice(start / 15 + 1)}</Select>}
        </div>
        {kind === "booking" ? (
          <>
            <Select label="Klipning" name="serviceId">
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}, {duration(s.minutes)}</option>)}
            </Select>
            <Field label="Kundens navn" name="name" required maxLength={80} autoComplete="off" />
            <Field label="Telefon (valgfri)" name="phone" type="tel" maxLength={20} autoComplete="off" hint="Så samler vi kundens besøg under Kunder." />
            <Area label="Note (valgfri)" name="note" maxLength={300} />
          </>
        ) : (
          <Field label="Hvorfor? (valgfri)" name="note" maxLength={80} placeholder="Frokost" hint="Kunderne ser det ikke." />
        )}
      </Form>
    </Dialog>
  );
}

function Details({ booking: b, now, onClose, onDone }: { booking: Booking; now: number; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const change = async (to: Booking["status"]) => {
    await api.setStatus({ id: b.id, from: b.status as "booked" | "no_show", to });
    onClose();
    await onDone();
  };
  const block = b.kind === "block";
  return (
    <Dialog title={block ? b.note || "Lukket" : b.customerName} onClose={onClose}>
      <p>
        {timeOf(b.startsAt)} til {timeOf(b.endsAt)}
        {!block && <><br />{b.serviceName}, {kr(b.price)}</>}
      </p>
      {(b.customerPhone || b.customerEmail) && (
        <p>
          {b.customerPhone && <a href={`tel:${b.customerPhone}`}>{showPhone(b.customerPhone)}</a>}
          {b.customerPhone && b.customerEmail && <br />}
          {b.customerEmail && <a href={`mailto:${b.customerEmail}`}>{b.customerEmail}</a>}
        </p>
      )}
      {!block && b.note && <p className="quote">{b.note}</p>}
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        {!block && b.status === "booked" && b.startsAt <= now && (
          <button disabled={busy} onClick={() => void run(() => change("no_show"))}>Kunden udeblev</button>
        )}
        {b.status === "no_show" && <button disabled={busy} onClick={() => void run(() => change("booked"))}>Kunden kom alligevel</button>}
        {block ? (
          <button disabled={busy} onClick={() => void run(() => change("cancelled"))}>Åbn tiden igen</button>
        ) : (
          b.status === "booked" && b.endsAt > now && (
            <Confirm
              label="Aflys tiden"
              question={b.customerEmail ? "Kunden får besked om, at tiden er aflyst." : "Giv selv kunden besked. Der er ingen e-mail på tiden."}
              yes="Ja, aflys tiden"
              no="Behold tiden"
              onYes={() => change("cancelled")}
            />
          )
        )}
      </div>
    </Dialog>
  );
}
