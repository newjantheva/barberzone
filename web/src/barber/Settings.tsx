import { useState } from "react";
import { Link } from "react-router";
import { MAX_WORK_PHOTOS } from "../../shared/limits";
import { showPhone } from "../../shared/phone";
import { api, isDemo, photoUrl } from "../api";
import { Area, Confirm, Cover, ErrorText, Field, Form, Select, Toggle, useAction, useTitle } from "../ui";
import { useMine } from "./BarberLayout";
import { PhotoButton } from "./photo";

export function Settings() {
  useTitle("Shop");
  const { shop, email, photos, reload } = useMine();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const remove = useAction();
  const link = `${isDemo ? "https://dit-domæne.dk" : location.origin}/${shop.slug}`;
  const cover = photos.find((p) => p.kind === "cover");
  const work = photos.filter((p) => p.kind === "work");
  const drop = (id: string) => void remove.run(async () => {
    await api.removePhoto({ id });
    await reload();
  });
  return (
    <div className="settings">
      {shop.published && (
        <div className="share">
          <p>Del linket på Instagram eller din hjemmeside, så booker kunderne direkte hos dig.</p>
          <p><Link to={`/${shop.slug}`}>{link}</Link></p>
          <button onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => {})}>{copied ? "Kopieret" : "Kopiér link"}</button>
        </div>
      )}

      <section>
        <h2>Billeder</h2>
        <p className="soft">Vis dine egne klip. Spørg kunden først, hvis man kan se, hvem det er.</p>
        <Cover photo={cover?.id ?? null} name={shop.name} />
        <div className="actions">
          <PhotoButton kind="cover" onDone={reload}>{cover ? "Skift forsidebillede" : "Vælg forsidebillede"}</PhotoButton>
          {cover && <button className="quiet" onClick={() => drop(cover.id)}>Fjern</button>}
        </div>
        <div className="work">
          {work.map((p, n) => (
            <div key={p.id}>
              <img src={photoUrl(p.id)} alt={`Klip ${n + 1}`} />
              <button className="quiet" onClick={() => drop(p.id)} aria-label={`Fjern klip ${n + 1}`}>Fjern</button>
            </div>
          ))}
        </div>
        <ErrorText>{remove.error}</ErrorText>
        {work.length < MAX_WORK_PHOTOS && <PhotoButton kind="work" onDone={reload}>Tilføj et klip</PhotoButton>}
      </section>

      <section>
        <h2>Oplysninger</h2>
        <Form
          submit="Gem ændringer"
          extra={saved && <span role="status">Gemt</span>}
          onSubmit={async (v) => {
            setSaved(false);
            await api.saveShop({
              name: v.name!, description: v.description, address: v.address!, zip: v.zip!, city: v.city!, phone: v.phone!,
              cvr: v.cvr!, instagram: v.instagram!, mobilepay: v.mobilepay!, cancelHours: Number(v.cancelHours),
              card: "card" in v, cash: "cash" in v, dropIn: "dropIn" in v, closedHolidays: "closedHolidays" in v,
            });
            await reload();
            setSaved(true);
          }}
        >
          <Field label="Shoppens navn" name="name" required maxLength={80} defaultValue={shop.name} />
          <Area label="Om shoppen (valgfri)" name="description" maxLength={500} defaultValue={shop.description} />
          <Field label="Adresse" name="address" required maxLength={120} defaultValue={shop.address} />
          <div className="pair zip">
            <Field label="Postnr." name="zip" inputMode="numeric" required maxLength={4} defaultValue={shop.zip} />
            <Field label="By" name="city" required maxLength={60} defaultValue={shop.city} />
          </div>
          <Field label="Telefon" name="phone" type="tel" required defaultValue={showPhone(shop.phone)} />
          <div className="pair">
            <Field label="CVR-nummer" name="cvr" inputMode="numeric" defaultValue={shop.cvr} hint="Kunderne kan se det." />
            <Field label="Instagram" name="instagram" autoCapitalize="none" defaultValue={shop.instagram} placeholder="minbarber" />
          </div>
          <h3>Betaling</h3>
          <Field label="MobilePay-nummer" name="mobilepay" inputMode="numeric" defaultValue={shop.mobilepay} hint="Står på kundens booking. Betalingen sker stadig hos dig i shoppen." />
          <div className="toggles">
            <Toggle label="Vi tager kort" name="card" defaultChecked={shop.card} />
            <Toggle label="Vi tager kontanter" name="cash" defaultChecked={shop.cash} />
          </div>
          <h3>Booking</h3>
          <Select label="Kunder kan flytte og aflyse" name="cancelHours" defaultValue={shop.cancelHours}>
            {[0, 1, 2, 3, 6, 12, 24, 48].map((h) => <option key={h} value={h}>{h === 0 ? "Helt frem til tiden" : `Indtil ${h} ${h === 1 ? "time" : "timer"} før`}</option>)}
          </Select>
          <div className="toggles">
            <Toggle label="Drop-in er velkommen" name="dropIn" defaultChecked={shop.dropIn} />
            <Toggle label="Lukket på helligdage" name="closedHolidays" defaultChecked={shop.closedHolidays} />
          </div>
        </Form>
      </section>
      <p className="soft">Du logger ind med {email}. Der sender vi også besked om nye, flyttede og aflyste tider.</p>
      {shop.published && (
        <Confirm
          label="Luk for booking"
          question="Shoppen forsvinder fra BarberZone, indtil du åbner igen. Tider, der allerede er booket, bliver stående."
          yes="Ja, luk for booking"
          no="Behold åben"
          onYes={async () => {
            await api.setPublished({ published: false });
            await reload();
          }}
        />
      )}
    </div>
  );
}
