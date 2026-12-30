import type { Mail } from "./api";
import { showPhone } from "./phone";
import { dateOf, longDate, timeOf } from "./time";
import type { Booking, Shop } from "./types";

const pay = (shop: Shop) => (shop.mobilepay ? `Du betaler i shoppen, fx med MobilePay til ${shop.mobilepay}.` : "Du betaler i shoppen.");
const deadline = (shop: Shop) => (shop.cancelHours ? ` Det kan du gøre indtil ${shop.cancelHours} timer før.` : "");
const place = (shop: Shop) => `${shop.name}, ${shop.address}, ${shop.zip} ${shop.city}`;
const when = (b: Booking) => `${longDate(dateOf(b.startsAt))} kl. ${timeOf(b.startsAt)}`;

export const confirmed = (b: Booking, shop: Shop, chair: string, link: string): Mail => ({
  to: b.customerEmail,
  subject: `Din tid hos ${shop.name}, ${when(b)}`,
  text: `Hej ${b.customerName}

Din tid er booket.

${b.serviceName} hos ${chair}
${when(b)}
${place(shop)}
Pris: ${b.price} kr. ${pay(shop)}

Se, flyt eller aflys tiden her.${deadline(shop)}
${link}

Efter besøget kan du anmelde klipningen på det samme link.

Ring til shoppen på ${showPhone(shop.phone)}, hvis du bliver forsinket.`,
});

export const cancelledByShop = (b: Booking, shop: Shop, link: string): Mail => ({
  to: b.customerEmail,
  subject: `${shop.name} har aflyst din tid ${when(b)}`,
  text: `Hej ${b.customerName}

${shop.name} har desværre måttet aflyse din tid ${when(b)}.

Find en ny tid her:
${link}

Du kan også ringe til shoppen på ${showPhone(shop.phone)}.`,
});

// The shop sees the freed time in its own calendar; the customer gets the receipt.
export const cancelledByCustomer = (b: Booking, shop: Shop): Mail => ({
  to: b.customerEmail,
  subject: `Du har aflyst din tid hos ${shop.name}`,
  text: `Hej ${b.customerName}

Din tid ${when(b)} hos ${shop.name} er aflyst. Du skal ikke gøre mere.`,
});

/** Google asks apps to tell the owner about every change to the profile. */
export const googleChanged = (to: string, shop: Shop, what: string): Mail => ({
  to,
  subject: `Din Google-profil er ændret fra BarberZone`,
  text: `Hej

${what} på Google-profilen for ${shop.name} er opdateret fra BarberZone, fordi du trykkede på knappen under Kanaler.

Var det ikke dig, så skift din adgangskode til BarberZone, og ret profilen hos Google.`,
});

export const resetPassword = (to: string, link: string): Mail => ({
  to,
  subject: "Vælg en ny adgangskode til BarberZone",
  text: `Hej

Vælg en ny adgangskode her. Linket virker i en time og kan kun bruges én gang:
${link}

Har du ikke bedt om det, kan du slette denne mail. Din adgangskode er ikke ændret.`,
});

export const moved = (b: Booking, shop: Shop): Mail => ({
  to: b.customerEmail,
  subject: `Din nye tid hos ${shop.name}, ${when(b)}`,
  text: `Hej ${b.customerName}

Din tid er flyttet til ${when(b)}.

${b.serviceName}
${place(shop)}

Linket fra din bekræftelse virker stadig.`,
});

// The link can't be repeated: only its fingerprint is stored.
export const reminder = (b: Booking, shop: Shop): Mail => ({
  to: b.customerEmail,
  subject: `Husk din tid hos ${shop.name}, ${when(b)}`,
  text: `Hej ${b.customerName}

Du har en tid ${when(b)}.

${b.serviceName}
${place(shop)}

Kan du ikke komme, så brug linket i din bekræftelse, eller ring til shoppen på ${showPhone(shop.phone)}.`,
});

export const reminderSms = (b: Booking, shop: Shop) =>
  `Husk din tid hos ${shop.name} ${when(b)}, ${shop.address}. Kan du ikke komme, så ring på ${showPhone(shop.phone)}.`;

export const cancelledSms = (b: Booking, shop: Shop) =>
  `${shop.name} har desværre måttet aflyse din tid ${when(b)}. Ring på ${showPhone(shop.phone)} for en ny.`;

const customer = (b: Booking) => `${b.customerName}, ${showPhone(b.customerPhone)}\n${b.serviceName}\n${when(b)}`;

export const toShop = (to: string, what: "Ny tid" | "Flyttet tid" | "Aflyst tid", b: Booking, siteUrl: string): Mail => ({
  to,
  subject: `${what}: ${b.customerName}, ${when(b)}`,
  text: `${customer(b)}${b.note ? `\n\nBesked: ${b.note}` : ""}

Se kalenderen: ${siteUrl}/barber/kalender`,
});
