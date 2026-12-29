import type { Mail } from "./api";
import { dateOf, longDate, timeOf } from "./time";
import type { Booking, Shop } from "./types";

const when = (b: Booking) => `${longDate(dateOf(b.startsAt))} kl. ${timeOf(b.startsAt)}`;

export const confirmed = (b: Booking, shop: Shop, chair: string, link: string): Mail => ({
  to: b.customerEmail,
  subject: `Din tid hos ${shop.name}, ${when(b)}`,
  text: `Hej ${b.customerName}

Din tid er booket.

${b.serviceName} hos ${chair}
${when(b)}
${shop.name}, ${shop.address}, ${shop.city}
Pris: ${b.price} kr. Du betaler i shoppen.

Se eller aflys tiden her:
${link}

Ring til shoppen på ${shop.phone}, hvis du bliver forsinket.`,
});

export const cancelledByShop = (b: Booking, shop: Shop, link: string): Mail => ({
  to: b.customerEmail,
  subject: `${shop.name} har aflyst din tid ${when(b)}`,
  text: `Hej ${b.customerName}

${shop.name} har desværre måttet aflyse din tid ${when(b)}.

Find en ny tid her:
${link}

Du kan også ringe til shoppen på ${shop.phone}.`,
});

// The shop sees the freed time in its own calendar; the customer gets the receipt.
export const cancelledByCustomer = (b: Booking, shop: Shop): Mail => ({
  to: b.customerEmail,
  subject: `Du har aflyst din tid hos ${shop.name}`,
  text: `Hej ${b.customerName}

Din tid ${when(b)} hos ${shop.name} er aflyst. Du skal ikke gøre mere.`,
});

export const resetPassword = (to: string, link: string): Mail => ({
  to,
  subject: "Vælg en ny adgangskode til BarberZone",
  text: `Hej

Vælg en ny adgangskode her. Linket virker i en time og kan kun bruges én gang:
${link}

Har du ikke bedt om det, kan du slette denne mail. Din adgangskode er ikke ændret.`,
});
