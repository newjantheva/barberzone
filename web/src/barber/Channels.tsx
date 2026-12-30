import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { MAX_POSTS, SOURCE_NAMES, type SOURCES } from "../../shared/channels";
import { shopHours } from "../../shared/google";
import type { Hours } from "../../shared/types";
import { api, isDemo } from "../api";
import { Confirm, ErrorText, Field, Form, Loading, Problem, Star, Toggle, capital, decimal, useAction, useLoad, useTitle } from "../ui";
import { useMine } from "./BarberLayout";
import { summary } from "./Chairs";

const GUIDES: Record<(typeof SOURCES)[number], string> = {
  google: "Åbn din virksomhedsprofil på Google, vælg Booking, og indsæt linket.",
  facebook: "Gå til din side, tryk på knappen under forsidebilledet, vælg Book nu, og indsæt linket.",
  instagram: "Rediger din profil, vælg Links, og tilføj linket. Nævn det i dine opslag.",
  tiktok: "Rediger din profil, og sæt linket ind under Website. TikTok viser kun feltet for nogle konti.",
};

export function Channels() {
  useTitle("Kanaler");
  const { shop, reload } = useMine();
  const [saved, setSaved] = useState(false);
  const site = isDemo ? "https://dit-domæne.dk" : location.origin;
  return (
    <div className="settings">
      <GoogleProfile />

      <section>
        <h2>Dine bookinglinks</h2>
        <p className="soft">Brug det rigtige link hvert sted, så kan du under Tal se, hvor kunderne kommer fra.</p>
        <ul className="links">
          {(Object.keys(GUIDES) as (keyof typeof GUIDES)[]).map((s) => (
            <li key={s}>
              <div><h3>{SOURCE_NAMES[s]}</h3><p className="soft">{GUIDES[s]}</p></div>
              <Copy text={`${site}/${shop.slug}?kilde=${s}`} name={SOURCE_NAMES[s]} />
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Vis dine profiler</h2>
        <Form
          submit="Gem"
          extra={saved && <span role="status">Gemt</span>}
          onSubmit={async (v) => {
            setSaved(false);
            await api.saveChannels({ instagram: v.instagram!, facebook: v.facebook!, tiktok: v.tiktok!, posts: Array.from({ length: MAX_POSTS }, (_, n) => v[`post${n}`] ?? "") });
            await reload();
            setSaved(true);
          }}
        >
          <Field label="Instagram" name="instagram" autoCapitalize="none" defaultValue={shop.instagram} placeholder="minbarber" />
          <Field label="Facebook-side" name="facebook" autoCapitalize="none" defaultValue={shop.facebook} placeholder="minbarber" />
          <Field label="TikTok" name="tiktok" autoCapitalize="none" defaultValue={shop.tiktok} placeholder="minbarber" />
          <h3>Udvalgte opslag</h3>
          <p className="soft">Indsæt linket til et Instagram-opslag eller en TikTok-video. De bliver vist på din side.</p>
          {Array.from({ length: Math.min(MAX_POSTS, shop.posts.length + 2) }, (_, n) => (
            <Field key={`${n} ${shop.posts[n] ?? ""}`} label={`Opslag ${n + 1}`} name={`post${n}`} type="url" defaultValue={shop.posts[n]} />
          ))}
        </Form>
      </section>
    </div>
  );
}

function Copy({ text, name }: { text: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button aria-label={`Kopiér link til ${name}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
      {copied ? "Kopieret" : "Kopiér link"}
    </button>
  );
}

const show = (hours: Hours | null) => (hours ? capital(summary(hours)) : "Ingen åbningstider");

function GoogleProfile() {
  const { chairs, reload: reloadShop } = useMine();
  const { data, error, reload } = useLoad(() => api.getGoogle({}), "");
  const action = useAction();
  const [done, setDone] = useState("");
  const act = (what: () => Promise<unknown>, message: string) => void action.run(async () => {
    setDone("");
    await what();
    await Promise.all([reload(), reloadShop()]);
    setDone(message);
  });
  const connect = () => void action.run(async () => {
    const { url, state } = await api.startGoogle({});
    if (!isDemo) return location.assign(url);
    await api.finishGoogle({ code: "demo", state });
    await reload();
  });

  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.available) return null;
  const linked = data.connected && !data.lost && data.title;
  return (
    <section>
      <h2>Google-profil</h2>
      {isDemo && <p className="soft">I demoen er Google efterlignet med opdigtede tal.</p>}
      {!data.connected || data.lost ? (
        <>
          <p>{data.lost ? "Vi har ikke længere adgang til din Google-profil. Forbind den igen." : "Forbind din virksomhedsprofil, så holder du åbningstider, bookinglink og anmeldelser ét sted. Vi ændrer kun noget, når du trykker på det."}</p>
          <div className="actions"><button className="primary" disabled={action.busy} onClick={connect}>Forbind Google</button></div>
        </>
      ) : !linked ? (
        <>
          <p>{data.choices.length ? "Hvilken profil hører til shoppen?" : "Kontoen har ingen virksomhedsprofil. Afbryd, og forbind med den konto, der ejer profilen."}</p>
          <div className="actions">
            {data.choices.map((c) => <button key={c.name} disabled={action.busy} onClick={() => act(() => api.chooseGoogle({ location: c.name }), "Forbundet")}>{c.title}, {c.address}</button>)}
          </div>
        </>
      ) : (
        <>
          <p>Forbundet med <strong>{data.title}</strong>.{data.reviews && <> <Star /> {decimal(data.reviews.average)} fra {data.reviews.count} anmeldelser på Google.</>}</p>
          <div className="compare">
            <h3>{data.same ? "Åbningstiderne er ens" : "Åbningstiderne er forskellige"}</h3>
            {!data.same && (
              <>
                <dl>
                  <dt>Google</dt><dd>{show(data.hours)}</dd>
                  <dt>BarberZone</dt><dd>{show(shopHours(chairs))}</dd>
                </dl>
                <div className="actions">
                  <button disabled={action.busy} onClick={() => act(() => api.exportGoogleHours({}), "Åbningstider og helligdage er sendt til Google")}>Send vores til Google</button>
                  {data.hours && (
                    <Confirm
                      label="Hent Googles tider"
                      question={`Alle ${chairs.length === 1 ? "dine" : "stoles"} arbejdstider bliver erstattet af Googles.`}
                      yes="Ja, erstat dem"
                      no="Behold vores"
                      onYes={async () => act(() => api.importGoogleHours({}), "Arbejdstiderne er hentet fra Google")}
                    />
                  )}
                </div>
              </>
            )}
          </div>
          <div className="actions">
            <button disabled={action.busy} onClick={() => act(() => api.addGoogleBooking({}), "Bookinglinket er sat på Google")}>Sæt bookinglink på Google</button>
          </div>
          <Toggle label="Vis Google-anmeldelserne på min side" checked={data.showReviews} disabled={action.busy} onChange={(e) => {
            const on = e.target.checked;
            act(() => api.showGoogleReviews({ show: on }), on ? "Anmeldelserne bliver vist" : "Anmeldelserne er skjult");
          }} />
        </>
      )}
      <p role="status">{done}</p>
      <ErrorText>{action.error}</ErrorText>
      {data.connected && (
        <Confirm label="Afbryd Google" question="Vi sletter vores adgang og de hentede anmeldelser. Din Google-profil bliver ikke ændret." yes="Ja, afbryd" no="Behold forbindelsen"
          onYes={async () => act(() => api.disconnectGoogle({}), "Google er afbrudt")} />
      )}
    </section>
  );
}

/** Where Google sends the owner back to. */
export function GoogleReturn() {
  useTitle("Forbinder Google");
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const started = useRef(false);
  useEffect(() => {
    // A code works once, so never send it twice.
    if (started.current) return;
    started.current = true;
    const code = params.get("code");
    const state = params.get("state");
    if (!code || !state) return setError("Du gav ikke BarberZone adgang, så intet er ændret.");
    api.finishGoogle({ code, state }).then(() => navigate("/barber/kanaler", { replace: true }), (e: Error) => setError(e.message));
  }, [params, navigate]);
  if (!error) return <Loading />;
  return <><ErrorText>{error}</ErrorText><p><Link to="/barber/kanaler">Tilbage til Kanaler</Link></p></>;
}
