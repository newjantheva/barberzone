# BarberZone

Find en ledig stol, vælg en klipning og book tiden. Barbere opretter selv deres shop.

- **`web/`** er web appen. Det er her, der arbejdes videre.
- **`barbers_app/`** er den oprindelige Flutter-app fra 2023-24. Den kan ikke bygges og er kun bevaret som reference.

## Kør appen

Med Docker:

```sh
cd web
docker compose up --build
docker compose exec app node dist/server/seed.js   # valgfrit: tre eksempelshops
```

Åbn http://localhost:3000. Mails havner i http://localhost:8025 og bliver ikke sendt rigtigt.
Demo-login som barber: `demo@barberzone.test` / `demo-barber-1`.

Til udvikling (kræver Node 22):

```sh
cd web
npm install
cp .env.example .env
docker compose up -d db mail
npm run dev                                        # http://localhost:5173
```

## Hvad den kan

**Kunder** (uden konto)

- Søger på by, postnummer, shop eller klipning, og ser hver stols ledige tider.
- Vælger en eller flere klipninger, barber og tid.
- Får bekræftelse på mail og påmindelse dagen før, på mail og sms.
- Flytter, aflyser og booker det samme igen med et link. Kan anmelde, når de har været der.

**Barbere**

- Overblik som startside: hvem der sidder i stolen, ledige huller i dag, ugen, nye bookinger og anmeldelser.
- Kalender med drop-in-kunder, lukket tid, udeblevne og dagens omsætning.
- Kundekartotek og tal for de sidste 30 dage.
- Klipninger, stole, arbejdstider og egne billeder.
- Kanaler: bookinglinks til Google, Facebook, Instagram og TikTok, udvalgte opslag, og hvor kunderne kommer fra.
- MobilePay-nummer, CVR, afbudsfrist og automatisk lukket på danske helligdage.

## Sådan hænger koden sammen

| Mappe | Indhold |
| --- | --- |
| `web/shared` | Alle handlinger og regler (`api.ts`), ledige tider, dansk tid og helligdage, mails, påmindelser (`jobs.ts`) |
| `web/server` | HTTP, PostgreSQL (`schema.sql`, `pgStore.ts`), adgangskoder |
| `web/src` | Siderne i React |

Dobbeltbooking forhindres af databasen selv med en `exclude`-regel i `schema.sql`. Skemaet køres ved hver opstart.

Integrationer og planen for dem står i [docs/integrationer.md](docs/integrationer.md).

## Test

```sh
npm run typecheck
npm test                                           # TEST_DATABASE_URL tester også mod PostgreSQL. Databasen tømmes!
npm run build && npm run test:e2e                  # hele flowet i en browser, på telefon og computer
npm run preview:build                              # én HTML-fil med demodata, uden server
```

## Før den går live

- Sæt `SITE_URL` til din https-adresse, og angiv `DATABASE_URL`, `SMTP_URL` og `MAIL_FROM`. Se `.env.example`.
- Skriv en privatlivspolitik. Kundernes navne og kontaktoplysninger fjernes 24 måneder efter besøget (`KEEP_CUSTOMERS_MONTHS`).
- Vil du sende sms, så opret en konto hos GatewayAPI, og sæt `GATEWAYAPI_TOKEN`. Hver besked koster penge.
- Sæt backup op på databasen.
