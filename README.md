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

**Kunder** (uden konto): søger på by eller shop, ser hver stols ledige tid, vælger klipning, stol og tid, får en
bekræftelse på mail og kan aflyse med et link.

**Barbere**: opretter shop, lægger klipninger ind med pris og varighed, giver hver stol sine arbejdstider, ser dagen i
en kalender, skriver drop-in-kunder ind, lukker tid til fx frokost, aflyser og markerer udeblevne.

## Sådan hænger koden sammen

| Mappe | Indhold |
| --- | --- |
| `web/shared` | Alle handlinger og regler (`api.ts`), ledige tider, dansk tid, mails |
| `web/server` | HTTP, PostgreSQL (`schema.sql`, `pgStore.ts`), adgangskoder |
| `web/src` | Siderne i React |

Dobbeltbooking forhindres af databasen selv med en `exclude`-regel i `schema.sql`. Skemaet køres ved hver opstart.

## Test

```sh
npm run typecheck
npm test                                           # TEST_DATABASE_URL tester også mod PostgreSQL. Databasen tømmes!
npm run build && npm run test:e2e                  # hele flowet i en browser, på telefon og computer
npm run preview:build                              # én HTML-fil med demodata, uden server
```

## Før den går live

- Sæt `SITE_URL` til din https-adresse, og angiv `DATABASE_URL`, `SMTP_URL` og `MAIL_FROM`. Se `.env.example`.
- Skriv en privatlivspolitik, og beslut, hvor længe kundernes oplysninger skal gemmes. Appen sletter dem ikke selv.
- Sæt backup op på databasen.
