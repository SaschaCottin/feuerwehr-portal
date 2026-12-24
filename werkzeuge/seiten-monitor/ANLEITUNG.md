# Seitenüberwachung einrichten (Cloudflare Worker `seiten-monitor`)

Damit `ueberwachung.html` Internetseiten dauerhaft prüfen kann, auch wenn das Portal nicht geöffnet ist.
Voraussetzung: das vorhandene Cloudflare-Konto (siehe `werkzeuge/nina-proxy/ANLEITUNG.md`). Der Free-Tarif genügt.
Die Bezeichnungen im Cloudflare-Dashboard können leicht abweichen.

## 1. Datenbank anlegen
1. Dashboard → **Storage & Databases** → **D1 SQL Database** → **Create**.
2. Name: `seiten-monitor` → anlegen. Tabellen sind nicht nötig, der Worker legt sie selbst an.

## 2. Worker anlegen
1. **Workers & Pages** → **Create** → „Hello World“ → Name genau `seiten-monitor` → **Deploy**.
2. **Edit code** → alles löschen → Inhalt von `worker.js` (dieser Ordner) einfügen → **Deploy**.

## 3. Datenbank verbinden
Worker `seiten-monitor` → **Bindings** → **Add binding** → **D1 database**
- Variable name: `DB`
- Datenbank: `seiten-monitor`

## 4. Kennwort hinterlegen
Worker → **Settings** → **Variables and Secrets** → **Add**
- Type: **Secret**
- Name: `KENNWORT`
- Value: eigenes Kennwort, mindestens 12 Zeichen. Nicht in Dateien des Portals eintragen, das Repository ist öffentlich.

## 5. Zeitplan einrichten
Worker → **Settings** → **Trigger Events** (bzw. Triggers) → **Add** → **Cron Triggers** → Cron-Ausdruck:

```
*/5 * * * *
```

Der Worker sieht alle 5 Minuten nach, welche Seiten fällig sind (höchstens 3 je Lauf). Wie oft eine Seite
geprüft wird, stellst du im Portal je Seite ein (Vorgabe: alle 3 Stunden).

## 6. Testen
- `https://seiten-monitor.<konto>.workers.dev/` zeigt „Seitenüberwachung Feuerwehr-Portal: bereit“
- `https://seiten-monitor.<konto>.workers.dev/api/status` zeigt `{"jetzt":…,"seiten":[],"meldungen":[]}`
- `ueberwachung.html` öffnen, Kennwort eingeben, Seite eintragen.

Hat der Worker eine andere Adresse, diese oben in `ep-ueberwachung.js` unter `api` eintragen.

## Hinweise
- Beim Eintragen merkt sich der Worker den jetzigen Stand. Gemeldet wird nur, was danach neu ist.
- Die Liste der Seiten und die Ergebnisse sind öffentlich lesbar. Keine vertraulichen Adressen eintragen.
- Bei Nachrichtenseiten möglichst den RSS-Feed eintragen, das ist am zuverlässigsten.
- Nicht überwachbar sind Seiten mit Anmeldung, Seiten, die automatische Abrufe sperren (z. B. Facebook, Instagram),
  und Seiten, die ihren Inhalt erst im Browser laden. Der Grund steht dann bei der Seite.
- „Textänderungen“ meldet jede Änderung, auch Uhrzeiten oder Zähler auf der Seite.
- Schlägt eine Prüfung fehl, wird sie nach 30 Minuten wiederholt.
- Ergebnisse werden nach 90 Tagen gelöscht. Es sind höchstens 50 Seiten möglich.
- Nach 10 falschen Kennwörtern in 15 Minuten ist der Absender vorübergehend gesperrt.
