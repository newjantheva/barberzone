import { type ComponentProps, type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { clock, addDays, dateOf, DAYS, friendlyDate, timeOf, weekday } from "../shared/time";
import { HORIZON_DAYS } from "../shared/availability";
import { photoUrl } from "./api";

export const kr = (price: number) => `${price.toLocaleString("da-DK")} kr.`;
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const duration = (minutes: number) => `${minutes} min.`;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Noget gik galt. Prøv igen.");

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} | BarberZone` : "BarberZone";
  }, [title]);
}

/** Loads data and reloads when `key` changes. Old data stays on screen meanwhile. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data?: T; error?: Error }>({});
  const latest = useRef(load);
  latest.current = load;
  const round = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++round.current;
    try {
      const data = await latest.current();
      if (mine === round.current) setState({ data });
    } catch (e) {
      if (mine === round.current) setState((s) => ({ ...s, error: e instanceof Error ? e : new Error(messageOf(e)) }));
    }
  }, []);
  useEffect(() => {
    void reload();
    return () => void round.current++;
  }, [key, reload]);
  return { ...state, reload };
}

/** Runs one action at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

export function Form(p: {
  onSubmit: (values: Record<string, string>) => Promise<unknown>;
  submit: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)]));
    void run(() => p.onSubmit(values));
  };
  return (
    <form onSubmit={submit} className="form">
      {p.children}
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button className="primary" disabled={busy}>
          {p.submit}
        </button>
        {p.extra}
      </div>
    </form>
  );
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint ? `${id}h` : undefined} {...input} />
      {hint && <small id={`${id}h`}>{hint}</small>}
    </div>
  );
}

export function Area({ label, ...input }: { label: string } & ComponentProps<"textarea">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={3} {...input} />
    </div>
  );
}

export function Select({ label, children, ...input }: { label: string } & ComponentProps<"select">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} {...input}>
        {children}
      </select>
    </div>
  );
}

/** Quarter-hour options, as minutes since midnight. */
export const quarters = Array.from({ length: 97 }, (_, n) => (
  <option key={n} value={n * 15}>
    {clock(n * 15)}
  </option>
));

export const ErrorText = ({ children }: { children?: ReactNode }) => (children ? <p className="error" role="alert">{children}</p> : null);

export function Problem({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="problem">
      <ErrorText>{error.message}</ErrorText>
      <button onClick={retry}>Prøv igen</button>
    </div>
  );
}

export const Loading = () => <p className="loading" role="status">Henter</p>;

const ICONS = {
  phone: "M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z",
  pin: "M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  calendar: "M4 6h16v14H4zM4 10.5h16M8 3v5M16 3v5",
  home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
  link: "M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1",
  play: "M8 5v14l11-7z",
  scissors: "M8 8.5 20 18M8 15.5 20 6M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0",
  chart: "M5 20v-7M12 20V4M19 20v-11",
  chair: "M7 4v9h10V4M5 13h14M12 13v5M8 21h8",
  shop: "M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5",
  check: "m5 12.5 4.5 4.5L19 7.5",
  shuffle: "M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5",
  camera: "M4 8h4l1.5-3h5L16 8h4v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
};

export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

const STAR = "m12 2.5 2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z";

export const Star = ({ on = true }: { on?: boolean }) => (
  <svg className={on ? "star on" : "star"} viewBox="0 0 24 24" aria-hidden="true"><path d={STAR} /></svg>
);

export const Stars = ({ rating }: { rating: number }) => (
  <span className="stars" role="img" aria-label={`${rating} ud af 5 stjerner`}>
    {[1, 2, 3, 4, 5].map((n) => <Star key={n} on={n <= rating} />)}
  </span>
);

export const decimal = (n: number) => n.toLocaleString("da-DK", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The shop's own picture, or a barber pole in colours that stay the same for that shop. */
export function Cover({ photo, name, children }: { photo: string | null; name: string; children?: ReactNode }) {
  const seed = [...name].reduce((n, x) => (n * 37 + x.charCodeAt(0)) % 997, 7);
  return (
    <div className={photo ? "cover" : `cover pole p${seed % 4}`} style={photo ? { backgroundImage: `url(${photoUrl(photo)})` } : undefined}>
      {children}
    </div>
  );
}

/** `tone` gives each chair in a shop its own colour, here and in the calendar. */
export function Avatar({ name, photo, tone }: { name: string; photo?: string | null; tone: number }) {
  return photo ? (
    <img className="avatar" src={photoUrl(photo)} alt="" />
  ) : (
    <span className={`avatar tone${tone % 6}`} aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
  );
}

type Day = { date: string; starts: number[]; closed: string | null };
const SPAN = 14;

export function TimePicker(p: { load: (from: string, days: number) => Promise<Day[]>; id: string; first?: string; value: number | null; onChange: (start: number | null) => void }) {
  const today = dateOf(Date.now());
  const [from, setFrom] = useState(p.first && p.first > today ? p.first : today);
  const [picked, setPicked] = useState(p.value ? dateOf(p.value) : "");
  const { data: days, error, reload } = useLoad(() => p.load(from, SPAN), `${p.id} ${from}`);
  // Keep the chosen day when it still has times; otherwise take the first that has.
  const day = days?.find((d) => d.date === picked && d.starts.length) ?? days?.find((d) => d.starts.length);
  const { value, onChange } = p;
  useEffect(() => {
    if (days && value !== null && !days.some((d) => d.starts.includes(value))) onChange(null);
  }, [days, value, onChange]);
  if (error) return <Problem error={error} retry={reload} />;
  if (!days) return <Loading />;
  const closed = days.filter((d) => d.closed);
  return (
    <>
      <div className="days">
        {days.map((d) => (
          <button key={d.date} type="button" aria-pressed={d === day} disabled={!d.starts.length} onClick={() => {
            setPicked(d.date);
            onChange(null);
          }}>
            {DAYS[weekday(d.date)]!.slice(0, 3)}
            <strong>{Number(d.date.slice(8))}</strong>
          </button>
        ))}
      </div>
      {closed.length > 0 && <p className="soft">Lukket {closed.map((d) => `${friendlyDate(d.date, today)} (${d.closed})`).join(" og ")}</p>}
      {day ? (
        <>
          <h3>{capital(friendlyDate(day.date, today))}</h3>
          <div className="times">
            {day.starts.map((t) => (
              <label key={t}>
                <input type="radio" name="time" checked={t === value} onChange={() => {
                  setPicked(day.date);
                  onChange(t);
                }} />
                <span>{timeOf(t)}</span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <p>Ingen ledige tider i de to uger.</p>
      )}
      <div className="actions">
        {from > today && <button type="button" onClick={() => setFrom(addDays(from, -SPAN) < today ? today : addDays(from, -SPAN))}>Tidligere datoer</button>}
        {addDays(from, SPAN) <= addDays(today, HORIZON_DAYS) && <button type="button" onClick={() => setFrom(addDays(from, SPAN))}>Senere datoer</button>}
      </div>
    </>
  );
}

export function Toggle({ label, ...input }: { label: string } & ComponentProps<"input">) {
  return <label className="toggle"><input type="checkbox" {...input} /><span>{label}</span></label>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby={id} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="dialog">
        <header>
          <h2 id={id}>{title}</h2>
          <button className="quiet" onClick={() => ref.current?.close()}>
            Luk
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Asks once more, in place, before something that can't be undone. */
export function Confirm(p: { label: string; question: string; yes: string; no: string; onYes: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  if (!asking) return <button type="button" className="danger" onClick={() => setAsking(true)}>{p.label}</button>;
  return (
    <div className="confirm">
      <p>{p.question}</p>
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="button" className="danger" disabled={busy} onClick={() => void run(p.onYes)}>{p.yes}</button>
        <button type="button" onClick={() => setAsking(false)}>{p.no}</button>
      </div>
    </div>
  );
}
