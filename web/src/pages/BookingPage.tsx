import { Link, useParams } from "react-router";
import { dateOf, longDate, timeOf } from "../../shared/time";
import { api } from "../api";
import { Confirm, Loading, Problem, capital, kr, useLoad, useTitle } from "../ui";

export function BookingPage() {
  const token = useParams().token!;
  const { data: b, error, reload } = useLoad(() => api.getBooking({ token }), token);
  useTitle("Din tid");
  if (error) return <div className="narrow"><Problem error={error} retry={reload} /></div>;
  if (!b) return <div className="narrow"><Loading /></div>;
  const { shop } = b;
  return (
    <div className="narrow">
      <h1>{b.status === "cancelled" ? "Tiden er aflyst" : b.canCancel ? "Din tid er booket" : "Din tid"}</h1>
      <p className="ticket">
        {capital(longDate(dateOf(b.startsAt)))}
        <strong>{timeOf(b.startsAt)}</strong>
        {b.serviceName}{b.chairName && ` hos ${b.chairName}`}, {kr(b.price)}
      </p>
      <p>
        <Link to={`/${shop.slug}`}>{shop.name}</Link>
        <br />
        {shop.address}, {shop.city}
        <br />
        <a href={`tel:${shop.phone.replace(/ /g, "")}`}>{shop.phone}</a>
      </p>
      {b.canCancel && (
        <>
          <p>Gem denne side, så kan du altid finde tiden igen. Vil du flytte tiden, så aflys den og book en ny.</p>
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
      )}
      {b.status === "cancelled" && <p><Link to={`/${shop.slug}`}>Book en ny tid</Link></p>}
    </div>
  );
}
