# Weiterleitung einrichten (Cloudflare Worker): NINA, DWD, Reisewarnungen, Hochwasser, Luftverkehr, Presseportal

Damit die Warnlage (`warnungen.html`), „Warnlage kompakt“ im Lagebild und die DWD-Vorhersage (`wetter.html`) live laden.

**Worker aktualisieren** (z. B. nach einer neuen Fassung von `worker.js`): Dashboard → Workers & Pages → `nina-proxy` → Code bearbeiten → alles ersetzen → Bereitstellen.
Kosten: keine (Free-Tarif: 100.000 Abrufe pro Tag). Dauer: ca. 10 Minuten.

## 1. Konto anlegen
1. https://dash.cloudflare.com/sign-up öffnen, mit E-Mail und Passwort registrieren, E-Mail bestätigen.
   (Keine Zahlungsdaten, keine eigene Domain nötig.)

## 2. Worker erstellen
1. Im Dashboard links **Compute (Workers)** → **Workers & Pages** öffnen.
2. **Erstellen** (Create) → **Hello World**-Vorlage wählen bzw. „Start with Hello World!“.
3. Namen vergeben, z. B. `nina-proxy` → **Bereitstellen** (Deploy).
   Beim allerersten Worker fragt Cloudflare nach einer Subdomain für Ihr Konto (z. B. `feuerwehr-ko`).
   Die Adresse lautet dann: `https://nina-proxy.feuerwehr-ko.workers.dev`
4. Auf **Code bearbeiten** (Edit code) klicken.
5. Den gesamten Inhalt im Editor löschen und den Inhalt der Datei **`worker.js`** (in diesem Ordner) einfügen.
6. Rechts oben **Bereitstellen** (Deploy) klicken.

## 3. Testen
Im Browser aufrufen (eigene Adresse einsetzen):
- `https://nina-proxy.<konto>.workers.dev/` → zeigt „NINA-Weiterleitung Feuerwehr-Portal: bereit“
- `https://nina-proxy.<konto>.workers.dev/api31/dashboard/071110000000.json` → zeigt Warnungen für Koblenz (oft `[]` = keine Warnung)

Beide Tests am besten auch auf dem Rechner/im Netz machen, in dem das Portal genutzt wird.
Erscheint dort eine Sperrseite, blockiert die Firewall `*.workers.dev` – dann bitte bei der IT eine Freigabe anfragen.

## 4. Im Portal eintragen
Die Adresse **mit `/api31` am Ende** jeweils als **erste** Zeile in die Liste `api` eintragen:

`ep-warnungen.js`
```js
    api: [
        'https://nina-proxy.<konto>.workers.dev/api31',
        'https://warnung.bund.de/api31',
        'https://nina.api.proxy.bund.dev/api31'
    ],
```

`ep-lagebild.js` (Abschnitt `nina:`)
```js
        api: ['https://nina-proxy.<konto>.workers.dev/api31', 'https://warnung.bund.de/api31', 'https://nina.api.proxy.bund.dev/api31'],
```

Alternativ die Adresse an Claude weitergeben, der trägt sie ein und testet.

`ep-wetter.js` (Abschnitt `vorhersage:`)
```js
        api: ['https://nina-proxy.<konto>.workers.dev/v30', 'https://app-prod-ws.warnwetter.de/v30', 'https://dwd.api.proxy.bund.dev/v30'],
```
Test: `https://nina-proxy.<konto>.workers.dev/v30/stationOverviewExtended?stationIds=10515` zeigt die Vorhersage für Koblenz.

`ep-reisewarnungen.js`
```js
    api: ['https://nina-proxy.<konto>.workers.dev/opendata', 'https://www.auswaertiges-amt.de/opendata'],
```
Test: `https://nina-proxy.<konto>.workers.dev/opendata/travelwarning` zeigt die Länderliste des Auswärtigen Amts.

`ep-lagebild.js` (Abschnitt `hochwasserRlp:`)
```js
        api: ['https://nina-proxy.<konto>.workers.dev/hwrlp/api/v1'],
```
Test: `https://nina-proxy.<konto>.workers.dev/hwrlp/api/v1/index` zeigt die Hochwasserlage Rheinland-Pfalz (ca. 60 KB).
Test: `https://nina-proxy.<konto>.workers.dev/hwrlp/api/v1/measurement-site/26900400` zeigt den Pegel Cochem mit Vorhersage (für „Wasserstandsvorhersage Rhein und Mosel“ im Lagebild; Fassung ab 24.12.2026).

### Luftverkehr und Pressemeldungen (seit 03.12.2026)
Diese Routen sind in `worker.js` enthalten; nach dem Einfügen der neuen Fassung (siehe oben „Worker aktualisieren“) laden:
- `dashboard-luft.html` (Luftfahrzeuge, Flugwetter) – eingetragen in `ep-dashboard-luft.js` (`proxy:`)
- die Polizeimeldungen auf `nachrichten.html` und im Dashboard – eingetragen in `ep-regional.js` (`proxy:`)

Tests:
- `https://nina-proxy.<konto>.workers.dev/adsb/v2/point/50.36/7.59/30` → Luftfahrzeuge um Koblenz (JSON, `ac: […]`)
- `https://nina-proxy.<konto>.workers.dev/awc/api/data/metar?ids=EDDK,EDFH&format=json` → Flugwetter Köln/Bonn und Hahn
- `https://nina-proxy.<konto>.workers.dev/presseportal/rss/dienststelle_117715.rss2` → Pressemeldungen Polizeipräsidium Koblenz (RSS)

## Hinweise
- Der Worker leitet nur `/api31/…` an `warnung.bund.de`, `/v30/…` an `app-prod-ws.warnwetter.de` `/opendata/travelwarning…` an `www.auswaertiges-amt.de` `/hwrlp/api/v1/config|index|measurement-site/<nr>` an `www.hochwasser.rlp.de`, `/adsb/v2/point/…` an `api.adsb.lol`, `/awc/api/data/metar|taf` an `aviationweather.gov` und `/presseportal/rss/dienststelle_<nr>.rss2` an `www.presseportal.de` weiter – keine offene Weiterleitung.
- Flugzeugpositionen werden 3 Minuten, Flugwetter und Pressemeldungen 5 Minuten zwischengespeichert.
- adsb.lol erlaubt nur 500 Abrufe pro Tag und IP-Adresse (danach HTTP 429); die Adressen von Cloudflare teilen sich viele Nutzer. Nach einem Fehler fragt der Worker 3 Minuten lang nicht mehr und gibt bis zu 10 Minuten lang die letzten Daten aus („ältere Daten“). Ohne Daten blendet `dashboard-luft.html` die Auswertung aus; die eingebettete Live-Karte lädt direkt bei adsb.lol und ist davon unabhängig. adsb.fi lehnt Abrufe von Cloudflare ab (HTTP 403).
- Reisewarnungen werden 30 Minuten zwischengespeichert.
- Die Vorhersage wird 5 Minuten zwischengespeichert.
- Die Daten werden 60 Sekunden zwischengespeichert; Warnungen sind also höchstens 1 Minute älter als bei NINA.
- Abschalten: Worker im Cloudflare-Dashboard löschen und die Zeile in beiden Dateien wieder entfernen.
