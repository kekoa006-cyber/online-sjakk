# Sjakkvenner

Nettbasert sjakk med kontoer, venneliste, venneinvitasjoner, automatisk partifinner og chat.

## Funksjoner
- Registrering og innlogging med passordhashing.
- Venneforespørsler og invitasjoner til direkte partier.
- Partifinner: spillere som søker på samme tidskontroll matches automatisk.
- Tidskontroller: Bullet 1/2 min, Blitz 3/5 min, hurtigsjakk 10/15 min og vanlig sjakk uten klokke.
- Serveren validerer sjakktrekk og styrer klokkene.
- Chat i aktive partier.
- Privat chat mellom venner. Vennemeldinger lagres i PostgreSQL.

## Render-oppsett
1. Opprett en PostgreSQL-database i Render.
2. På Web Service -> Environment legg inn:
   - `DATABASE_URL`: Internal Database URL fra PostgreSQL-databasen.
   - `JWT_SECRET`: en lang, tilfeldig hemmelig verdi (minst 32 tegn).
   - `NODE_ENV`: `production`
3. Sett Root Directory til `sjakkvenner-ny-versjon` hvis filene ligger i den mappen i GitHub.
4. Build Command: `npm install`
5. Start Command: `npm start`

Ikke del `DATABASE_URL` eller `JWT_SECRET` med andre. Hvis databasepassordet har blitt delt, roter det i Render og oppdater `DATABASE_URL`.

## Begrensninger i denne versjonen
- Partier og kø er i serverminnet. Hvis Render starter serveren på nytt, avbrytes aktive partier og køen tømmes.
- Chat mellom venner lagres i databasen. Spillchat er bare tilgjengelig mens partiet er aktivt og lagres ikke.
- Ingen rangering, turneringer, meldingsblokkering eller rapportering ennå.
- Tidskontrollene er faste; det finnes ikke tilleggstid per trekk.

Dette er en videreutviklingsprototype, ikke en full kopi av Chess.com.
