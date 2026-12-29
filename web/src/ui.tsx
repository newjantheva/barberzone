import { type ComponentProps, type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { clock } from "../shared/time";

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
