import { type FormEvent, useCallback, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { isSource, parsePost, postFrame, postLink, SOURCE_NAMES } from "../../shared/channels";
import { showPhone } from "../../shared/phone";
import { DAYS, addDays, clock, dateOf, friendlyDate, timeOf, weekday } from "../../shared/time";
import { api, isDemo, photoUrl } from "../api";
import { Area, Avatar, Cover, ErrorText, Field, Icon, Loading, Problem, Star, Stars, TimePicker, capital, decimal, duration, kr, useAction, useLoad, useTitle } from "../ui";

type Data = Awaited<ReturnType<typeof api.getShop>>;

export const mapLink = (s: { name: string; address: string; zip: string; city: string }) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name}, ${s.address}, ${s.zip} ${s.city}`)}`;

export function ShopPage() {
  const slug = useParams().slug!;
  const { data, error, reload } = useLoad(() => api.getShop({ slug }), slug);
  useTitle(data?.shop.name ?? "");
  if (error) return <div className="narrow"><Problem error={error} retry={reload} /></div>;
  if (!data) return <div className="narrow"><Loading /></div>;
  return <Shop key={data.shop.id} {...data} />;
}

const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

function Shop({ shop, services, chairs, photos, rating, reviews, google }: Data) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const today = dateOf(Date.now());
  const source = params.get("kilde");
  // A link can carry a time from the front page, or an earlier visit to book again.
  const [serviceIds, setServiceIds] = useState(() => (params.get("klip") ?? "").split(",").filter((x) => services.some((s) => s.id === x)));
  const [chairId, setChairId] = useState(() => chairs.find((c) => c.id === params.get("stol"))?.id ?? null);
  const [startsAt, setStartsAt] = useState<number | null>(() => Number(params.get("tid")) || null);
  const [attempt, setAttempt] = useState(0);
  const { busy, error, run } = useAction();

  const chosen = services.filter((s) => serviceIds.includes(s.id));
  const ids = chosen.map((s) => s.id);
  const minutes = chosen.reduce((n, s) => n + s.minutes, 0);
  const price = chosen.reduce((n, s) => n + s.price, 0);
  const ready = chosen.length > 0 && startsAt !== null;
  const work = photos.filter((p) => p.kind === "work");
  const chairPhoto = (id: string) => photos.find((p) => p.kind === "chair" && p.chairId === id)?.id;
  const onTime = useCallback((t: number | null) => setStartsAt(t), []);

  const book = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready) return;
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void run(async () => {
      try {
        const { token } = await api.book({ slug: shop.slug, serviceIds: ids, chairId, startsAt, name: v.name!, phone: v.phone!, email: v.email!, note: v.note, source: isSource(source) ? source : "" });
        await navigate(`/tid/${token}`);
      } catch (problem) {
        setAttempt((n) => n + 1);
        throw problem;
      }
    });
  };

  return (
    <>
      <div className="shop-top">
        <Cover photo={photos.find((p) => p.kind === "cover")?.id ?? null} name={shop.name} />
        <div>
          <h1>{shop.name}</h1>
          <p>
            {rating && <span className="score"><Star />{decimal(rating.average)} <button className="quiet" onClick={() => goTo("anmeldelser")}>{rating.count} {rating.count === 1 ? "anmeldelse" : "anmeldelser"}</button></span>}
            <span>{shop.address}, {shop.zip} {shop.city}</span>
          </p>
          <div className="actions">
            <a className="button" href={`tel:${shop.phone}`}><Icon name="phone" />{showPhone(shop.phone)}</a>
            <a className="button" href={mapLink(shop)} target="_blank" rel="noreferrer"><Icon name="pin" />Find vej</a>
          </div>
        </div>
      </div>

      <div className="booking">
        <div>
          {shop.description && <p className="lead">{shop.description}</p>}
          {work.length > 0 && (
            <div className="gallery" tabIndex={0} role="group" aria-label="Klip fra shoppen">
              {work.map((p, n) => <img key={p.id} src={photoUrl(p.id)} alt={`Klip ${n + 1} fra ${shop.name}`} />)}
            </div>
          )}

          <fieldset className="step" id="klip">
            <legend>Vælg klipning</legend>
            <div className="cuts">
              {services.map((s) => (
                <label key={s.id}>
                  <input type="checkbox" checked={serviceIds.includes(s.id)} onChange={(e) => setServiceIds(e.target.checked ? [...serviceIds, s.id].slice(-4) : serviceIds.filter((x) => x !== s.id))} />
                  <span className="tick"><Icon name="check" /></span>
                  <span><strong>{s.name}</strong>{s.description && <small>{s.description}</small>}</span>
                  <span className="price">{kr(s.price)}<small>{duration(s.minutes)}</small></span>
                </label>
              ))}
            </div>
          </fieldset>

          {chairs.length > 1 && (
            <fieldset className="step">
              <legend>Vælg barber</legend>
              <div className="people">
                <label>
                  <input type="radio" name="chair" checked={chairId === null} onChange={() => setChairId(null)} />
                  <span><span className="avatar any"><Icon name="shuffle" /></span><strong>Første ledige</strong><small>Lige meget hvem</small></span>
                </label>
                {chairs.map((c, n) => (
                  <label key={c.id}>
                    <input type="radio" name="chair" checked={chairId === c.id} onChange={() => setChairId(c.id)} />
                    <span>
                      <Avatar name={c.name} photo={chairPhoto(c.id)} tone={n} />
                      <strong>{c.name}</strong>
                      <small>{c.nextFree ? `Ledig ${soon(c.nextFree, today)}` : "Optaget"}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset className="step" id="tid">
            <legend>Vælg tid</legend>
            {chosen.length ? (
              <TimePicker
                id={`${ids.join()} ${chairId} ${attempt}`}
                first={params.get("fra") ?? undefined}
                value={startsAt}
                onChange={onTime}
                load={(from, days) => api.getSlots({ slug: shop.slug, serviceIds: ids, chairId, from, days })}
              />
            ) : (
              <p className="soft">Vælg en klipning, så viser vi de tider, der er plads til.</p>
            )}
          </fieldset>

          {ready && (
            <form className="step form" id="book" onSubmit={book}>
              <h2>Dine oplysninger</h2>
              <Field label="Navn" name="name" autoComplete="name" required maxLength={80} />
              <div className="pair">
                <Field label="Telefon" name="phone" type="tel" autoComplete="tel" required />
                <Field label="E-mail" name="email" type="email" autoComplete="email" required />
              </div>
              <Area label="Besked til barberen (valgfri)" name="note" maxLength={300} />
              <small>
                Du får en bekræftelse og en påmindelse dagen før.
                {shop.cancelHours > 0 && ` Du kan flytte eller aflyse indtil ${shop.cancelHours} timer før.`} {shop.name} bruger kun dine oplysninger til din tid.
              </small>
            </form>
          )}

          {shop.posts.length > 0 && <Posts posts={shop.posts} />}
          <Reviews reviews={reviews} chairs={chairs} />
          {google && <GoogleReviews google={google} />}
          <About shop={shop} chairs={chairs} />
        </div>

        <aside className="order" aria-live="polite">
          <div>
            <p className="order-what">{chosen.length ? chosen.map((s) => s.name).join(" + ") : "Din tid"}</p>
            <p className="soft">
              {startsAt !== null && chosen.length > 0 ? `${capital(friendlyDate(dateOf(startsAt), today))} kl. ${timeOf(startsAt)}, ${kr(price)}` : chosen.length ? `${duration(minutes)}, ${kr(price)}` : "Ikke valgt endnu"}
            </p>
            <ErrorText>{error}</ErrorText>
          </div>
          {ready ? (
            <button className="primary" form="book" disabled={busy}>Book tiden</button>
          ) : (
            <button className="primary" onClick={() => goTo(chosen.length ? "tid" : "klip")}>{chosen.length ? "Vælg tid" : "Vælg klipning"}</button>
          )}
        </aside>
      </div>
    </>
  );
}

function soon(ms: number, today: string): string {
  const day = dateOf(ms);
  return day <= addDays(today, 1) ? friendlyDate(day, today) : `${DAYS[weekday(day)]!.slice(0, 3)} ${Number(day.slice(8))}.`;
}

function Reviews({ reviews, chairs }: Pick<Data, "reviews" | "chairs">) {
  if (!reviews.length) return null;
  return (
    <section className="step" id="anmeldelser">
      <h2>Anmeldelser</h2>
      <p className="soft">Kun kunder, der har booket og haft en tid her, kan anmelde.</p>
      <ul className="reviews">
        {reviews.map((r) => {
          const chair = chairs.find((c) => c.id === r.chairId);
          return (
            <li key={r.id}>
              <Stars rating={r.rating} />
              {r.text && <p>{r.text}</p>}
              <small>{r.name}{chair && `, klippet af ${chair.name}`}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Nothing is fetched from the networks, and no cookies are set, until the visitor asks to see a post. */
function Posts({ posts }: { posts: string[] }) {
  const [shown, setShown] = useState<string[]>([]);
  return (
    <section className="step">
      <h2>Fra vores profiler</h2>
      <p className="soft">Når du viser et opslag, kan Instagram eller TikTok sætte cookies.</p>
      <ul className="posts">
        {posts.map((address) => {
          const post = parsePost(address);
          if (!post) return null;
          const name = SOURCE_NAMES[post.network];
          return (
            <li key={address} className={post.network}>
              {shown.includes(address) ? (
                <iframe src={postFrame(post)} title={`Opslag fra ${name}`} allow="fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
              ) : isDemo ? (
                <a href={postLink(post)} target="_blank" rel="noreferrer"><Icon name="play" />Åbn på {name}</a>
              ) : (
                <button onClick={() => setShown([...shown, address])}><Icon name="play" />Vis fra {name}</button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function GoogleReviews({ google }: { google: NonNullable<Data["google"]> }) {
  return (
    <section className="step">
      <h2>Anmeldelser på Google</h2>
      <p>
        <span className="score"><Star />{decimal(google.average)}</span> af 5 fra {google.count} anmeldelser på <a href={google.mapsUrl} target="_blank" rel="noreferrer" translate="no">Google Maps</a>
      </p>
      <p className="soft">De nyeste først. Google kontrollerer ikke, om anmelderen har været i shoppen.</p>
      <ul className="reviews">
        {google.list.map((r) => (
          <li key={r.id}>
            <Stars rating={r.rating} />
            {r.text && <p>{r.text}</p>}
            <small>{r.name}, <span translate="no">Google Maps</span></small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function About({ shop, chairs }: Pick<Data, "shop" | "chairs">) {
  const today = weekday(dateOf(Date.now()));
  const social = [
    ["Instagram", shop.instagram && `https://www.instagram.com/${shop.instagram}/`],
    ["Facebook", shop.facebook && `https://www.facebook.com/${shop.facebook}`],
    ["TikTok", shop.tiktok && `https://www.tiktok.com/@${shop.tiktok}`],
  ].filter((s): s is [string, string] => Boolean(s[1]));
  const pay = [shop.mobilepay && "MobilePay", shop.card && "kort", shop.cash && "kontanter"].filter(Boolean);
  return (
    <section className="step">
      <h2>Praktisk</h2>
      <div className="facts">
        <table>
          <tbody>
            {DAYS.map((d, n) => {
              const open = chairs.flatMap((c) => c.hours[n] ?? []);
              return (
                <tr key={d} className={n === today ? "today" : undefined}>
                  <th scope="row">{capital(d)}</th>
                  <td>{open.length ? `${clock(Math.min(...open.map((h) => h.from)))}–${clock(Math.max(...open.map((h) => h.to)))}` : "Lukket"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <dl>
          {shop.closedHolidays && <><dt>Helligdage</dt><dd>Lukket</dd></>}
          <dt>Drop-in</dt><dd>{shop.dropIn ? "Du kan også bare komme forbi" : "Kun med tid"}</dd>
          {pay.length > 0 && <><dt>Betaling</dt><dd>{capital(pay.join(", "))}</dd></>}
          {shop.cancelHours > 0 && <><dt>Afbud</dt><dd>Senest {shop.cancelHours} timer før</dd></>}
          {social.length > 0 && (
            <>
              <dt>Følg os</dt>
              <dd className="social">{social.map(([name, url]) => <a key={name} href={url} target="_blank" rel="noreferrer">{name}</a>)}</dd>
            </>
          )}
          {shop.cvr && <><dt>CVR</dt><dd>{shop.cvr}</dd></>}
        </dl>
      </div>
    </section>
  );
}
