# Integrationer: hvad giver mening

Undersøgt 30. december 2026. Regler og priser ændrer sig, så tjek kilderne, før du ansøger.

| Kanal | Beslutning | Status |
| --- | --- | --- |
| Google-virksomhedsprofil | Kobles på med ejerens samtykke: åbningstider begge veje, bookinglink, anmeldelser | Bygget. Venter på Googles godkendelse |
| Facebook | Link på profilen og "Book nu"-knap, som barberen selv sætter | Klar |
| Instagram | Link, og udvalgte opslag vist på shoppens side | Klar. Automatisk hentning udskudt |
| TikTok | Som Instagram | Klar. Automatisk hentning udskudt |
| Kassesystem | SumUp eller Zettle først, når pilotbutikker har valgt | Ikke bygget |

## Google

Vi bruger **Business Profile API**, ikke Places API. Places API må i EØS kun bruges til en lukket liste af formål, og
anmeldelser på en bookingportal står ikke på den.
([tilladte formål](https://cloud.google.com/terms/maps-platform/eea-places-api-permitted-uses))

Regler, koden overholder ([politik](https://developers.google.com/my-business/content/policies)):

- Data gemmes højst 30 dage. Anmeldelser hentes dagligt og vises ikke efter 29 dage uden ny hentning.
- Googles anmeldelser blandes aldrig med vores egne, og gennemsnittene lægges ikke sammen.
- Profilen ændres kun, når ejeren trykker på en knap. Ejeren får en mail om ændringen.

Politikken siger ikke direkte, om anmeldelserne må vises offentligt på en anden side. Spørg om det i ansøgningen. Får du
nej, så fjern `showGoogleReviews`; resten virker uden.

### Sådan slår du det til

1. Hav en verificeret Google-virksomhedsprofil, der har været aktiv i 60 dage, med en hjemmeside på. Det må være en
   kundes. ([krav](https://developers.google.com/my-business/content/prereqs))
2. Opret et Google Cloud-projekt, og søg om "Application for Basic API Access". Kvoten går fra 0 til 300, når du er godkendt.
3. Slå disse til: My Business Account Management, Business Information, Place Actions og Google My Business (v4, anmeldelser).
4. Lav et OAuth-klient-id af typen webapplikation med redirect-adressen `<SITE_URL>/barber/google`.
5. Udfyld samtykkesiden med scope `https://www.googleapis.com/auth/business.manage`, og få appen verificeret af Google.
6. Sæt `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` og `TOKEN_SECRET`. Så dukker Google op under Kanaler.

Koden er kun prøvet mod en efterligning. Prøv den på én rigtig profil, før kunderne får den.

## Facebook

Sidens anbefalinger kan læses, men de er ja/nej uden stjerner og kræver app review og virksomhedsverifikation hos Meta.
Vent, til en kunde spørger.

## Instagram

Nye apps skal bruge "Instagram API with Unified Login", som kræver app review for hver tilladelse.
([kom i gang](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started))
Indtil da indsætter barberen links til opslag. De hentes først, når den besøgende trykker, så der ikke sættes cookies før.

## TikTok

Display API kan hente de seneste videoer, men kræver godkendelse af Login Kit og Display API.
([kom i gang](https://developers.tiktok.com/doc/display-api-get-started/)) Samme løsning som Instagram indtil da.

## Kassesystemer

BarberZone skal ikke selv være kasse. Tre niveauer, i den rækkefølge:

1. **Dagens klip som fil** til regnskab og afstemning. Virker med alle kasser.
2. **Beløbet sendes til terminalen.** SumUp Solo kan styres fra en server, og svaret kommer tilbage automatisk.
3. **Salget hentes fra kassen** og kobles til bookingen, fx fra Zettle, så Tal viser rigtig omsætning.

Flatpay har ingen offentlig udviklerdokumentation; det kræver en partneraftale.
