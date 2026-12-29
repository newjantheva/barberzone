import { useState } from "react";
import type { Service } from "../../shared/types";
import { api } from "../api";
import { Confirm, Dialog, Field, Form, Select, duration, kr, useTitle } from "../ui";
import { useMine } from "./BarberLayout";

type Draft = Partial<Service>;

// Suggestions for a new shop; the barber sets the price.
const COMMON: Draft[] = [
  { name: "Maskinklip", minutes: 30 },
  { name: "Signaturklip", minutes: 30 },
  { name: "Skægtrim", minutes: 30 },
  { name: "Varm barbering", minutes: 30 },
  { name: "Shape up", minutes: 15 },
  { name: "Børneklip", minutes: 30 },
];

export function Services() {
  useTitle("Klipninger");
  const { services, reload } = useMine();
  const [draft, setDraft] = useState<Draft | null>(null);
  const missing = COMMON.filter((c) => !services.some((s) => s.name === c.name));
  const close = () => setDraft(null);
  return (
    <>
      <div className="title-bar">
        <h2>Klipninger</h2>
        <button className="primary" onClick={() => setDraft({})}>Tilføj klipning</button>
      </div>
      <ul className="rows">
        {services.map((s) => (
          <li key={s.id}>
            <span>
              <strong>{s.name}</strong>
              {s.description && <small>{s.description}</small>}
            </span>
            <span className="price">{kr(s.price)}<small>{duration(s.minutes)}</small></span>
            <button onClick={() => setDraft(s)} aria-label={`Ret ${s.name}`}>Ret</button>
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <>
          <h3>{services.length ? "Almindelige klipninger, du ikke har" : "Start med en af de almindelige"}</h3>
          <div className="actions">{missing.map((c) => <button key={c.name} onClick={() => setDraft(c)}>{c.name}</button>)}</div>
        </>
      )}
      {draft && (
        <Dialog title={draft.id ? "Ret klipning" : "Tilføj klipning"} onClose={close}>
          <Form
            submit="Gem klipningen"
            onSubmit={async (v) => {
              await api.saveService({ id: draft.id ?? null, name: v.name!, description: v.description, minutes: Number(v.minutes), price: Number(v.price) });
              await reload();
              close();
            }}
          >
            <Field label="Navn" name="name" required maxLength={60} defaultValue={draft.name} />
            <div className="pair">
              <Field label="Pris i kr." name="price" type="number" inputMode="numeric" min={0} max={10000} step={1} required defaultValue={draft.price} />
              <Select label="Varighed" name="minutes" defaultValue={draft.minutes ?? 30}>
                {Array.from({ length: 16 }, (_, n) => (n + 1) * 15).map((m) => <option key={m} value={m}>{duration(m)}</option>)}
              </Select>
            </div>
            <Field label="Beskrivelse (valgfri)" name="description" maxLength={200} defaultValue={draft.description} />
          </Form>
          {draft.id && (
            <Confirm
              label="Fjern klipningen"
              question="Kunderne kan ikke længere vælge den. Tider, der allerede er booket, bliver stående."
              yes="Ja, fjern den"
              no="Behold den"
              onYes={async () => {
                await api.removeService({ id: draft.id! });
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
