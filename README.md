# Sjakkvenner

Online sjakk med kontoer, venneliste, invitasjoner, automatisk partifinner, chat, klokker, trening mot bot og ELO-topplister.

## Kjør lokalt
1. Installer Node.js 20 eller nyere.
2. Kjør `npm install`.
3. Opprett en PostgreSQL-database.
4. Sett miljøvariablene `DATABASE_URL` og `JWT_SECRET`.
5. Kjør `npm start` og åpne port 3000.

## Render
- Root Directory: mappen der `package.json` ligger (i denne ZIP-filen er filene i rotmappen).
- Build Command: `npm install`
- Start Command: `npm start`
- Environment: `DATABASE_URL` = Internal Database URL fra Render PostgreSQL, `JWT_SECRET` = en lang tilfeldig hemmelig verdi, `NODE_ENV` = `production`.
- Ikke del `DATABASE_URL` eller `JWT_SECRET` offentlig.

## Funksjoner
- Konto, innlogging, venner, invitasjoner og privat chat.
- Automatisk partifinner og spillchat.
- Tidskontroller for bullet, blitz, hurtigsjakk og vanlig sjakk.
- Valg av bonde-forvandling: dronning, tårn, løper eller springer.
- Premove: velg brikke mens motstanderen tenker, og velg ønsket målrute.
- Trening mot en enkel bot med tre nivåer.
- ELO-rating per spillmodus og toppliste med opptil 50 spillere.

ELO opprettes ved 1200 etter første rangerte parti. Bottrening påvirker ikke ELO.
