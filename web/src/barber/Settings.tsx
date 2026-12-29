import { useState } from "react";
import { Link } from "react-router";
import { api, isDemo } from "../api";
import { Area, Confirm, Field, Form, useTitle } from "../ui";
import { useMine } from "./BarberLayout";

export function Settings() {
  useTitle("Shop");
  const { shop, email, reload } = useMine();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${isDemo ? "https://dit-domæne.dk" : location.origin}/${shop.slug}`;
  return (
    <div className="settings">
      <h2>Shop</h2>
      {shop.published && (
        <div className="share">
          <p>Del linket på Instagram eller din hjemmeside, så booker kunderne direkte hos dig.</p>
          <p><Link to={`/${shop.slug}`}>{link}</Link></p>
          <button onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => {})}>{copied ? "Kopieret" : "Kopiér link"}</button>
        </div>
      )}
      <Form
        submit="Gem ændringer"
        extra={saved && <span role="status">Gemt</span>}
        onSubmit={async (v) => {
          setSaved(false);
          await api.saveShop({ name: v.name!, description: v.description, address: v.address!, city: v.city!, phone: v.phone! });
          await reload();
          setSaved(true);
        }}
      >
        <Field label="Shoppens navn" name="name" required maxLength={80} defaultValue={shop.name} />
        <Area label="Om shoppen (valgfri)" name="description" maxLength={500} defaultValue={shop.description} />
        <Field label="Adresse" name="address" required maxLength={120} defaultValue={shop.address} />
        <Field label="By" name="city" required maxLength={60} defaultValue={shop.city} />
        <Field label="Telefon" name="phone" type="tel" required defaultValue={shop.phone} />
      </Form>
      <p>Du logger ind med {email}.</p>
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
