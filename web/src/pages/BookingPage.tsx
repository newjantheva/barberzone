import { useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { showPhone } from "../../shared/phone";
import { addDays, dateOf, longDate, timeOf } from "../../shared/time";
import { api, isDemo } from "../api";
import { Area, Confirm, Dialog, ErrorText, Form, Icon, Loading, Problem, Star, TimePicker, capital, kr, useAction, useLoad, useTitle } from "../ui";
import { mapLink } from "./ShopPage";

type Data = Awaited<ReturnType<typeof api.getBooking>>;

export function BookingPage() {
  const token = useParams().token!;
  const { data: b, error, reload } = useLoad(() => api.getBooking({ token }), token);
  const [moving, setMoving] = useState(false);
  useTitle("Din tid");
  if (error) return <div className="narrow"><Problem error={error} retry={reload} /></div>;
  if (!b) return <div className="narrow"><Loading /></div>;
  const { shop } = b;
  const again = new URLSearchParams({ klip: b.serviceIds.join(), stol: b.chairId ?? "", fra: addDays(dateOf(b.startsAt), 28) });
  return (
    <div className="narrow">
      <h1>{b.status === "cancelled" ? "Tiden er aflyst" : b.upcoming ? "Din tid er booket" : "Tak for besøget"}</h1>
      <div className={b.status === "cancelled" ? "ticket off" : "ticket"}>
        <div>
          <p>{capital(longDate(dateOf(b.startsAt)))}</p>
          <p className="big">{timeOf(b.startsAt)}</p>
          <p>{b.serviceName}{b.chairName && ` hos ${b.chairName}`}</p>
        </div>
        <div>
          <p><strong><Link to={`/${shop.slug}`}>{shop.name}</Link></strong><br />{shop.address}, {shop.zip} {shop.city}</p>
          <p><strong>{kr(b.price)}</strong><br />{shop.mobilepay ? `MobilePay ${shop.mobilepay} i shoppen` : "Betales i shoppen"}</p>
        </div>
      </div>

      {b.upcoming && (
        <div className="actions">
          {b.canChange && <button className="primary" onClick={() => setMoving(true)}>Flyt tiden</button>}
          {!isDemo && <a className="button" download="barberzone.ics" href={calendarFile(b)}><Icon name="calendar" />Føj til kalender</a>}
          <a className="button" href={mapLink(shop)} target="_blank" rel="noreferrer"><Icon name="pin" />Find vej</a>
          <a className="button" href={`tel:${shop.phone}`}><Icon name="phone" />{showPhone(shop.phone)}</a>
        </div>
      )}
      {b.canReview && <ReviewForm token={token} onDone={reload} />}
      {b.reviewed && <p>Tak for din anmeldelse.</p>}
      {b.status === "cancelled" ? (
        <p><Link className="button primary" to={`/${shop.slug}`}>Book en ny tid</Link></p>
      ) : (
        b.serviceIds.length > 0 && (
          <div className="again">
            <div><h2>Hold klippet skarpt</h2><p>Book det samme igen om fire uger.</p></div>
            <Link className="button" to={`/${shop.slug}?${again}`}>Book igen</Link>
          </div>
        )
      )}
      {b.canChange ? (
        <>
          <p className="soft">
            Gem denne side, så kan du altid finde tiden igen.
            {shop.cancelHours > 0 && ` Du kan flytte eller aflyse indtil ${shop.cancelHours} timer før.`}
          </p>
          <Confirm
            label="Aflys tiden"
            question="Er du sikker? Tiden bliver straks ledig for andre."
            yes="Ja, aflys tiden"
            no="Behold tiden"
            onYes={async () => {
              await api.cancelBooking({ token });
              await reload();
            }}
          />
        </>
      ) : (
        b.upcoming && <p>Det er for sent at flytte eller aflyse her. Ring til shoppen, hvis du ikke kan komme.</p>
      )}
      {moving && <MoveDialog token={token} onClose={() => setMoving(false)} onDone={reload} />}
    </div>
  );
}

function MoveDialog({ token, onClose, onDone }: { token: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [startsAt, setStartsAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { busy, error, run } = useAction();
  const onTime = useCallback((t: number | null) => setStartsAt(t), []);
  return (
    <Dialog title="Flyt tiden" onClose={onClose}>
      <div><TimePicker id={`flyt ${attempt}`} value={startsAt} onChange={onTime} load={(from, days) => api.getMoveSlots({ token, from, days })} /></div>
      <ErrorText>{error}</ErrorText>
      <button className="primary" disabled={busy || startsAt === null} onClick={() => void run(async () => {
        try {
          await api.moveBooking({ token, startsAt: startsAt! });
        } catch (e) {
          setAttempt((n) => n + 1);
          throw e;
        }
        await onDone();
        onClose();
      })}>{startsAt ? `Flyt til ${longDate(dateOf(startsAt))} kl. ${timeOf(startsAt)}` : "Vælg en ny tid"}</button>
    </Dialog>
  );
}

function ReviewForm({ token, onDone }: { token: string; onDone: () => Promise<void> }) {
  const [rating, setRating] = useState(0);
  return (
    <section className="step">
      <h2>Hvordan blev klippet?</h2>
      <Form submit="Send anmeldelse" onSubmit={async (v) => {
        await api.addReview({ token, rating, text: v.text });
        await onDone();
      }}>
        <div className="rate" role="radiogroup" aria-label="Antal stjerner">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n}>
              <input type="radio" name="rating" checked={rating === n} onChange={() => setRating(n)} aria-label={`${n} ud af 5`} />
              <Star on={n <= rating} />
            </label>
          ))}
        </div>
        <Area label="Fortæl kort hvorfor (valgfri)" name="text" maxLength={500} />
        <small>Dit fornavn bliver vist sammen med anmeldelsen.</small>
      </Form>
    </section>
  );
}

function calendarFile(b: Data): string {
  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
  const escape = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BarberZone//DA", "BEGIN:VEVENT",
    `UID:${b.startsAt}-${b.shop.id}@barberzone`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(b.startsAt)}`, `DTEND:${stamp(b.endsAt)}`,
    `SUMMARY:${escape(`${b.serviceName}, ${b.shop.name}`)}`, `LOCATION:${escape(`${b.shop.address}, ${b.shop.zip} ${b.shop.city}`)}`,
    "END:VEVENT", "END:VCALENDAR",
  ];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
}
