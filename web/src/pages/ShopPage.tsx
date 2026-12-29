import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { HORIZON_DAYS } from "../../shared/availability";
import { DAYS, addDays, dateOf, friendlyDate, timeOf, weekday } from "../../shared/time";
import { api } from "../api";
import { Area, ErrorText, Field, Form, Loading, Problem, capital, duration, kr, useLoad, useTitle } from "../ui";

const SPAN = 14;

export function ShopPage() {
  const slug = useParams().slug!;
  const { data, error, reload } = useLoad(() => api.getShop({ slug }), slug);
  useTitle(data?.shop.name ?? "");
  if (error) return <div className="narrow"><Problem error={error} retry={reload} /></div>;
  if (!data) return <div className="narrow"><Loading /></div>;
  const { shop } = data;
  return (
    <div className="narrow">
      <h1>{shop.name}</h1>
      <p className="lead">
        {shop.address}, {shop.city}
        <br />
        <a href={`tel:${shop.phone.replace(/ /g, "")}`}>{shop.phone}</a>
      </p>
      {shop.description && <p>{shop.description}</p>}
      <Booker key={shop.id} {...data} />
    </div>
  );
}

function Booker({ shop, services, chairs }: Awaited<ReturnType<typeof api.getShop>>) {
  const navigate = useNavigate();
  const today = dateOf(Date.now());
  const [serviceId, setServiceId] = useState("");
  const [chairId, setChairId] = useState<string | null>(null);
  const [from, setFrom] = useState(today);
  const [picked, setPicked] = useState("");
  const [startsAt, setStartsAt] = useState<number | null>(null);
  const service = services.find((s) => s.id === serviceId);

  const slots = useLoad(
    async () => (serviceId ? api.getSlots({ slug: shop.slug, serviceId, chairId, from, days: SPAN }) : null),
    `${serviceId} ${chairId} ${from}`,
  );
  const days = slots.data;
  // Keep the chosen day when it still has times; otherwise take the first that has.
  const day = days?.find((d) => d.date === picked && d.starts.length) ?? days?.find((d) => d.starts.length);
  const chosen = startsAt !== null && day?.starts.includes(startsAt) ? startsAt : null;

  return (
    <>
      <fieldset className="step">
        <legend>Vælg klipning</legend>
        <div className="cuts">
          {services.map((s) => (
            <label key={s.id}>
              <input type="radio" name="service" checked={s.id === serviceId} onChange={() => setServiceId(s.id)} />
              <span>
                <strong>{s.name}</strong>
                {s.description && <small>{s.description}</small>}
              </span>
              <span className="price">{kr(s.price)}<small>{duration(s.minutes)}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      {service && chairs.length > 1 && (
        <fieldset className="step">
          <legend>Vælg stol</legend>
          <div className="chips">
            {[{ id: null, name: "Første ledige" }, ...chairs].map((c) => (
              <label key={c.id}>
                <input type="radio" name="chair" checked={c.id === chairId} onChange={() => setChairId(c.id)} />
                <span>{c.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {service && (
        <fieldset className="step">
          <legend>Vælg tid</legend>
          {slots.error ? (
            <Problem error={slots.error} retry={slots.reload} />
          ) : !days ? (
            <Loading />
          ) : (
            <>
              <div className="days">
                {days.map((d) => (
                  <button key={d.date} type="button" aria-pressed={d === day} disabled={!d.starts.length} onClick={() => setPicked(d.date)}>
                    {DAYS[weekday(d.date)]!.slice(0, 3)}
                    <strong>{Number(d.date.slice(8))}</strong>
                  </button>
                ))}
              </div>
              {day ? (
                <>
                  <h3>{capital(friendlyDate(day.date, today))}</h3>
                  <div className="times">
                    {day.starts.map((t) => (
                      <label key={t}>
                        <input type="radio" name="time" checked={t === chosen} onChange={() => setStartsAt(t)} />
                        <span>{timeOf(t)}</span>
                      </label>
                    ))}
                  </div>
                </>
              ) : (
                <p>Ingen ledige tider i de to uger.</p>
              )}
              <div className="actions">
                {from > today && <button type="button" onClick={() => setFrom(addDays(from, -SPAN))}>Tidligere datoer</button>}
                {addDays(from, SPAN) <= addDays(today, HORIZON_DAYS) && (
                  <button type="button" onClick={() => setFrom(addDays(from, SPAN))}>Senere datoer</button>
                )}
              </div>
            </>
          )}
        </fieldset>
      )}

      {service && day && chosen !== null && (
        <section className="step">
          <h2>Dine oplysninger</h2>
          <p className="summary">
            {service.name}, {friendlyDate(day.date, today)} kl. {timeOf(chosen)}. {kr(service.price)}, som du betaler i shoppen.
          </p>
          <Form
            submit="Book tiden"
            onSubmit={async (v) => {
              try {
                const { token } = await api.book({
                  slug: shop.slug, serviceId, chairId, startsAt: chosen,
                  name: v.name!, phone: v.phone!, email: v.email!, note: v.note,
                });
                await navigate(`/tid/${token}`);
              } catch (e) {
                await slots.reload();
                throw e;
              }
            }}
          >
            <Field label="Navn" name="name" autoComplete="name" required maxLength={80} />
            <Field label="Telefon" name="phone" type="tel" autoComplete="tel" required />
            <Field label="E-mail" name="email" type="email" autoComplete="email" required hint="Her sender vi din bekræftelse og et link til at aflyse." />
            <Area label="Besked til barberen (valgfri)" name="note" maxLength={300} />
            <small>{shop.name} ser dine oplysninger og bruger dem til din tid.</small>
          </Form>
        </section>
      )}
      {service && days && startsAt !== null && chosen === null && day && (
        <ErrorText>Tiden kl. {timeOf(startsAt)} er ikke ledig her. Vælg en anden.</ErrorText>
      )}
    </>
  );
}
