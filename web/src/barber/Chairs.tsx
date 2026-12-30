import { useState } from "react";
import { DAYS, clock } from "../../shared/time";
import type { Chair, Hours } from "../../shared/types";
import { api } from "../api";
import { Avatar, Confirm, Dialog, Field, Form, capital, quarters, useTitle } from "../ui";
import { useMine } from "./BarberLayout";
import { PhotoButton } from "./photo";

const DEFAULT_DAY = { from: 540, to: 1020 };

/** "man til fre 9.00–17.00, lør 10.00–15.00" */
export function summary(hours: Hours): string {
  const groups: { first: number; last: number; text: string }[] = [];
  hours.forEach((h, n) => {
    if (!h) return;
    const text = `${clock(h.from)}–${clock(h.to)}`;
    const previous = groups.at(-1);
    if (previous?.last === n - 1 && previous.text === text) previous.last = n;
    else groups.push({ first: n, last: n, text });
  });
  const day = (n: number) => DAYS[n]!.slice(0, 3);
  return groups.map((g) => `${day(g.first)}${g.last > g.first ? ` til ${day(g.last)}` : ""} ${g.text}`).join(", ") || "Ingen arbejdstider";
}

export function Chairs() {
  useTitle("Stole");
  const { chairs, photos, reload } = useMine();
  const photoOf = (id: string) => photos.find((p) => p.kind === "chair" && p.chairId === id)?.id;
  const [draft, setDraft] = useState<Omit<Chair, "id" | "shopId"> & { id: string | null } | null>(null);
  const close = () => setDraft(null);
  return (
    <>
      <div className="title-bar">
        <h2>Stole</h2>
        <button className="primary" onClick={() => setDraft({ id: null, name: "", hours: chairs[0]!.hours })}>Tilføj stol</button>
      </div>
      <p>Én stol for hver barber, der klipper samtidig. Kunderne ser navnet.</p>
      <ul className="rows">
        {chairs.map((c, n) => (
          <li key={c.id}>
            <Avatar name={c.name} photo={photoOf(c.id)} tone={n} />
            <span><strong>{c.name}</strong><small>{capital(summary(c.hours))}</small></span>
            <button onClick={() => setDraft(c)} aria-label={`Ret ${c.name}`}>Ret</button>
          </li>
        ))}
      </ul>
      {draft && (
        <Dialog title={draft.id ? `Ret ${draft.name}` : "Tilføj stol"} onClose={close}>
          {draft.id && <PhotoButton kind="chair" chairId={draft.id} onDone={reload}>{photoOf(draft.id) ? "Skift billede" : "Tilføj billede"}</PhotoButton>}
          <Form
            submit="Gem stolen"
            onSubmit={async (v) => {
              const hours = DAYS.map((_, n) => (v[`open${n}`] ? { from: Number(v[`from${n}`]), to: Number(v[`to${n}`]) } : null));
              await api.saveChair({ id: draft.id, name: v.name!, hours });
              await reload();
              close();
            }}
          >
            <Field label="Barberens navn" name="name" required maxLength={60} defaultValue={draft.name} />
            <fieldset className="hours">
              <legend>Arbejdstider</legend>
              {DAYS.map((d, n) => <Day key={d} n={n} day={d} hours={draft.hours[n] ?? null} />)}
            </fieldset>
            <small>Nye arbejdstider ændrer ikke de tider, der allerede er booket. Luk enkelte dage i kalenderen.</small>
          </Form>
          {draft.id && chairs.length > 1 && (
            <Confirm
              label="Fjern stolen"
              question="Stolen forsvinder fra kalenderen, og kunderne kan ikke længere vælge den."
              yes="Ja, fjern den"
              no="Behold den"
              onYes={async () => {
                await api.removeChair({ id: draft.id! });
                await reload();
                close();
              }}
            />
          )}
        </Dialog>
      )}
    </>
  );
}

function Day({ n, day, hours }: { n: number; day: string; hours: Hours[number] }) {
  const [open, setOpen] = useState(hours !== null);
  const h = hours ?? DEFAULT_DAY;
  return (
    <div>
      <label><input type="checkbox" name={`open${n}`} checked={open} onChange={(e) => setOpen(e.target.checked)} />{capital(day)}</label>
      {open ? (
        <span>
          <select name={`from${n}`} defaultValue={h.from} aria-label={`${capital(day)} fra`}>{quarters}</select>
          <select name={`to${n}`} defaultValue={h.to} aria-label={`${capital(day)} til`}>{quarters}</select>
        </span>
      ) : (
        <span>Lukket</span>
      )}
    </div>
  );
}
