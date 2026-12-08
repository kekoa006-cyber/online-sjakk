# Sjakkvenner

Nettbasert sjakk med kontoer, venneliste, venneforespørsler, automatisk partifinner, chat, rating og spillerstatistikk.

## Funksjoner i denne versjonen
- Registrering og innlogging med passordhashing.
- Venneforespørsler, venneliste og direkte invitasjoner til partier.
- Automatisk partifinner for samme tidskontroll.
- Bullet 1/2 min, blitz 3/5 min, hurtigsjakk 10/15 min og spill uten klokke.
- Serveren validerer trekk med chess.js og styrer klokkene.
- Spillchat og privat chat mellom venner.
- Gi opp-parti.
- ELO-lignende ratingberegning etter fullførte partier (start-rating 1200, K=24).
- Spillerprofil med rating, seire, tap, remis og antall partier.
- Rangliste med de 50 høyest ratede spillerne.
- Lagrede resultater og PGN for fullførte partier.
- Dagens sjakknøtt med brett, hint og svarfelt.

## Render-oppsett
1. Last opp hele prosjektmappen til GitHub.
2. Opprett en PostgreSQL-database i Render.
3. På Web Service -> Environment legg inn:
   - `DATABASE_URL`: Internal Database URL fra PostgreSQL-databasen.
   - `JWT_SECRET`: en lang, tilfeldig hemmelig verdi (minst 32 tegn).
   - `NODE_ENV`: `production`
4. Sett Root Directory til mappen der `package.json` ligger. Hvis `package.json` ligger direkte i repo-roten, la feltet være tomt.
5. Build Command: `npm install`
6. Start Command: `npm start`

Ikke del `DATABASE_URL` eller `JWT_SECRET` med andre. Hvis databasepassordet har blitt delt, bytt det i Render og oppdater `DATABASE_URL`.

## Viktige begrensninger
- Aktive partier og kø ligger i serverminnet. En omstart av Render avbryter aktive partier og tømmer køen.
- Fullførte partier og spillerstatistikk lagres i PostgreSQL.
- Dette er en videreutviklingsprototype, ikke en full kopi av Chess.com. Turneringer, analyse med Stockfish, åpningstrening, prestasjoner, moderering og rapportering er ikke inkludert ennå.
- Ratingen er en enkel ELO-lignende beregning og er ikke offisiell FIDE-rating.
