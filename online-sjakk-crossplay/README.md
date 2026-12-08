# Online Sjakk – crossplay

Dette er en enkel nettleserbasert sjakkprototype for Windows, Edge, iPhone og Android.

## Innhold
- `server.js` – Node.js-server med Socket.IO og serverkontroll av lovlige trekk.
- `package.json` – avhengigheter og startkommando.
- `public/index.html` – responsivt sjakkbrett og brukergrensesnitt.

## Test lokalt
1. Installer Node.js (versjon 18 eller nyere) fra https://nodejs.org/
2. Åpne terminal/PowerShell i denne mappen.
3. Kjør `npm install`
4. Kjør `npm start`
5. Åpne http://localhost:3000

## Publisering med Render
1. Last opp innholdet i denne mappen til et GitHub-repository.
2. På Render velger du **New → Web Service** og kobler til repositoryet.
3. Build Command: `npm install`
4. Start Command: `npm start`
5. Deploy. Render setter PORT automatisk.

## Slik spiller dere
1. Åpne nettsiden.
2. Skriv inn navn og velg Rapid eller Bullet.
3. Trykk «Opprett nytt rom».
4. Send romkoden til vennen din.
5. Vennen åpner samme nettadresse, skriver inn koden og trykker «Bli med».

## Viktige begrensninger i denne første versjonen
- Rom og partier lagres bare i serverens minne. De forsvinner hvis serveren starter på nytt.
- Hvis en spiller kobler fra under et parti, settes partiet på pause; koble til på nytt ved å opprette et nytt rom.
- Klokkene er serverstyrte, men UI viser en lokal jevn nedtelling mellom serveroppdateringer.
- Det er ingen kontoer, rangering, chat eller permanent spillhistorikk.
- Nettleseren henter chess.js fra jsDelivr CDN, så klienten trenger internettilgang.
- Ikke bruk dette som en sikker turneringsserver uten videre testing og ekstra tiltak mot juks/misbruk.
