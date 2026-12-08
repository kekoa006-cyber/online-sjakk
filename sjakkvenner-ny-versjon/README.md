# Sjakkvenner – ny versjon

Denne versjonen har:
- Kontoer med brukernavn og passord
- Innlogging og utlogging
- Venneforespørsler og venneliste
- Pålogget-status
- Invitasjon til direkte spill uten romkode
- Mobilvennlig brett med myk brikkeanimasjon og markering av mulige trekk
- Sjakkregler via chess.js på serveren

## Viktig før publisering

Denne versjonen bruker PostgreSQL for å lagre kontoer og vennskap. Render må ha en PostgreSQL-database koblet til webtjenesten.

### 1. GitHub
Last opp innholdet i denne mappen til roten av GitHub-repoet. Ikke legg filene inni enda en undermappe.
`package.json`, `server.js`, `README.md` og mappen `public` skal ligge direkte i repo-roten.

### 2. Render PostgreSQL
- Render Dashboard → New + → PostgreSQL
- Opprett databasen.
- Kopier **Internal Database URL**.
- Åpne webtjenesten → Environment.
- Legg til `DATABASE_URL` med Internal Database URL som verdi.
- Legg til `JWT_SECRET` med en lang, tilfeldig hemmelig streng (minst 32 tilfeldige tegn).
- Sett `NODE_ENV` til `production`.
- Save Changes.

### 3. Render Web Service
- Root Directory: la feltet stå tomt (filene ligger i repo-roten).
- Build Command: `npm install`
- Start Command: `npm start`
- Deploy latest commit.

## Begrensninger i denne første utgaven
- Spilltilstand ligger i serverminnet og aktive partier avsluttes hvis serveren starter på nytt.
- Klokke, rating, chat, profilbilder og passord-reset er ikke med ennå.
- Bruk bare et passord du ikke bruker andre steder.
- Ikke del passord med venner.
