/*
 * Weiterleitung für das Feuerwehr-Portal (Cloudflare Worker): NINA-Warnungen und DWD-Vorhersage
 *
 * Zweck: warnung.bund.de (NINA) und app-prod-ws.warnwetter.de (DWD-App) geben ihre Daten nicht für
 * Webseiten frei (keine CORS-Freigabe), daher sperrt der Browser den Abruf. Dieser Worker holt die
 * Daten serverseitig und gibt sie mit Freigabe (Access-Control-Allow-Origin: *) an das Portal weiter.
 *
 * Erlaubte Pfade (alles andere wird mit 403 abgelehnt – keine offene Weiterleitung):
 *   /api31/...   -> https://warnung.bund.de/api31/...          (NINA, ohne Abfrageparameter)
 *   /v30/...     -> https://app-prod-ws.warnwetter.de/v30/...   (DWD-App, z. B. ?stationIds=10515,K2247)
 *   /opendata/travelwarning[/{id}] -> https://www.auswaertiges-amt.de/opendata/...  (Reisewarnungen)
 *   /hwrlp/api/v1/config|index     -> https://www.hochwasser.rlp.de/api/v1/...      (Hochwasser RLP;
 *                                     bei /index werden die Messreihen entfernt: ca. 3 MB -> ca. 60 KB)
 *   /hwrlp/api/v1/measurement-site/{nr} -> https://www.hochwasser.rlp.de/api/v1/... (ein Pegel mit Vorhersage)
 *   /adsb/v2/point/{lat}/{lon}/{nm} -> https://api.adsb.lol/v2/point/...         (Luftfahrzeuge, ADS-B, ODbL)
 *   /awc/api/data/metar|taf?ids=…  -> https://aviationweather.gov/api/data/...    (Flugwetter METAR/TAF)
 *   /presseportal/rss/dienststelle_{nr}.rss2 -> https://www.presseportal.de/rss/... (Pressemeldungen Polizei,
 *                                     Feuerwehr, Verwaltung)
 *
 * Sicherheit: nur GET/HEAD, keine Zugangsdaten, keine Speicherung; die Daten sind öffentlich.
 * Zwischenspeicher: NINA 60 Sekunden, DWD-Vorhersage und Hochwasser RLP 5 Minuten, Reisewarnungen 30 Minuten,
 *                   ADS-B 3 Minuten, Flugwetter und Presseportal 5 Minuten.
 *
 * Aufruf aus dem Portal:
 *   https://<name>.<konto>.workers.dev/api31/dashboard/071110000000.json
 *   https://<name>.<konto>.workers.dev/v30/stationOverviewExtended?stationIds=10515
 */
const ZIELE = [
  { pfad: /^\/api31\/[A-Za-z0-9._\/-]+$/, ziel: 'https://warnung.bund.de', abfrage: false, cache: 60 },
  { pfad: /^\/v30\/[A-Za-z0-9._\/-]+$/,   ziel: 'https://app-prod-ws.warnwetter.de', abfrage: true, cache: 300 },
  { pfad: /^\/opendata\/travelwarning(\/[0-9]+)?$/, ziel: 'https://www.auswaertiges-amt.de', abfrage: false, cache: 1800 },
  // Hochwassermeldedienst Rheinland-Pfalz: /hwrlp/api/v1/config bzw. /index -> www.hochwasser.rlp.de/api/v1/...
  { pfad: /^\/hwrlp\/api\/v1\/(config|index)$/, ziel: 'https://www.hochwasser.rlp.de', abfrage: false, cache: 300, praefix: '/hwrlp', kuerzen: true },
  // ... einzelner Pegel mit Messreihe und Vorhersage (ca. 70 KB)
  { pfad: /^\/hwrlp\/api\/v1\/measurement-site\/[0-9]{7,8}$/, ziel: 'https://www.hochwasser.rlp.de', abfrage: false, cache: 300, praefix: '/hwrlp' },
  // Luftverkehr: Flugzeuge im Umkreis (adsb.lol, Radius in Seemeilen, höchstens 250) und Flugwetter (NOAA Aviation Weather Center)
  { pfad: /^\/adsb\/v2\/point\/-?[0-9.]{1,10}\/-?[0-9.]{1,10}\/[0-9]{1,3}$/, adsb: true, abfrage: false },
  { pfad: /^\/awc\/api\/data\/(metar|taf)$/, ziel: 'https://aviationweather.gov', abfrage: true, cache: 300, praefix: '/awc' },
  // Presseportal (news aktuell): RSS-Feeds einzelner Dienststellen
  { pfad: /^\/presseportal\/rss\/dienststelle_[0-9]{1,8}\.rss2$/, ziel: 'https://www.presseportal.de', abfrage: false, cache: 300, praefix: '/presseportal' }
];

const FREIGABE = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Max-Age': '86400'
};

// Luftfahrzeuge: Quellen der Reihe nach. adsb.lol erlaubt nur 500 Abrufe pro Tag und IP-Adresse (danach HTTP 429),
// adsb.fi lehnt Abrufe von Cloudflare ab (HTTP 403) und ist deshalb nicht eingetragen. Eine Quelle mit Fehler wird eine Zeit lang nicht mehr gefragt.
// cache = Sekunden Zwischenspeicher: bei adsb.lol 180 s, das sind höchstens 480 Abrufe am Tag je Standort.
// Die Ausgangsadressen von Cloudflare teilen sich viele Nutzer, ein 429 kann daher auch von anderen verursacht sein.
const ADSB_QUELLEN = [
  { name: 'adsb.lol', cache: 180, url: (lat, lon, nm) => `https://api.adsb.lol/v2/point/${lat}/${lon}/${nm}` }
];
const ADSB_PAUSE_LIMIT = 180;    // Sekunden Pause nach HTTP 429
const ADSB_PAUSE_FEHLER = 60;    // Sekunden Pause nach anderen Fehlern
const ADSB_ERSATZ = 600;         // Sekunden, die die letzten Daten bei Ausfall aller Quellen noch ausgegeben werden

async function holeAdsb(url, ctx) {
  const cache = caches.default;
  const [lat, lon, nm] = url.pathname.split('/').slice(-3);
  const schluessel = new Request(`${url.origin}/_speicher/adsb/${lat}/${lon}/${nm}`);
  const treffer = await cache.match(schluessel);
  if (treffer) return treffer;

  const ersatz = new Request(schluessel.url + '/letzte');
  let limit = false;
  const verlauf = [];              // Status je Quelle (zur Fehlersuche)
  for (const q of ADSB_QUELLEN) {
    const sperre = new Request(`${url.origin}/_speicher/adsb-pause/${q.name}`);
    const gesperrt = await cache.match(sperre);
    if (gesperrt) {
      const s = await gesperrt.text();
      if (s === '429') limit = true;
      verlauf.push(`${q.name}: ${s} (Pause)`);
      continue;
    }
    let status = 0;
    try {
      const r = await fetch(q.url(lat, lon, nm), {
        headers: { 'Accept': 'application/json', 'User-Agent': 'Feuerwehr-Portal Weiterleitung' },
        signal: AbortSignal.timeout(6000)
      });
      status = r.status;
      if (r.ok) {
        const d = await r.json();
        if (!Array.isArray(d.ac)) throw new Error('unerwartetes Format');
        d.quelle = q.name;
        const antwort = new Response(JSON.stringify(d), {
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=' + q.cache }
        });
        ctx.waitUntil(cache.put(schluessel, antwort.clone()));
        ctx.waitUntil(cache.put(ersatz, new Response(JSON.stringify({ ...d, quelle: q.name + ', ältere Daten' }), {
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=' + ADSB_ERSATZ }
        })));
        return antwort;
      }
    } catch (e) { /* nächste Quelle */ }
    if (status === 429) limit = true;
    verlauf.push(`${q.name}: ${status || 'nicht erreichbar'}`);
    ctx.waitUntil(cache.put(sperre, new Response(String(status), {
      headers: { 'Cache-Control': 'public, max-age=' + (status === 429 ? ADSB_PAUSE_LIMIT : ADSB_PAUSE_FEHLER) }
    })));
  }
  const alt = await cache.match(ersatz);
  if (alt) return new Response(alt.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  return new Response('Keine Quelle für Luftfahrzeuge verfügbar – ' + verlauf.join(', '), {
    status: limit ? 429 : 502, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: FREIGABE });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Nur GET erlaubt', { status: 405, headers: FREIGABE });
    }

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '') {
      return new Response('NINA-Weiterleitung Feuerwehr-Portal: bereit (NINA + DWD + AA + HW-RLP + ADS-B + AWC + Presseportal)', { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...FREIGABE } });
    }

    const regel = ZIELE.find(r => r.pfad.test(url.pathname));
    if (!regel || url.pathname.includes('..')) {
      return new Response('Pfad nicht erlaubt', { status: 403, headers: FREIGABE });
    }
    // Abfrageparameter nur dort, wo nötig, und nur mit harmlosen Zeichen (z. B. stationIds=10515,K2247)
    let abfrage = '';
    if (regel.abfrage && url.search) {
      if (!/^\?[A-Za-z0-9=,&._%-]{1,500}$/.test(url.search)) {
        return new Response('Abfrage nicht erlaubt', { status: 403, headers: FREIGABE });
      }
      abfrage = url.search;
    }
    if (regel.adsb) {
      const a = await holeAdsb(url, ctx);
      const k = new Headers(a.headers);
      for (const [n, v] of Object.entries(FREIGABE)) k.set(n, v);
      return new Response(request.method === 'HEAD' ? null : a.body, { status: a.status, headers: k });
    }
    const zielUrl = regel.ziel + url.pathname.slice((regel.praefix || '').length) + abfrage;

    // Zwischenspeicher je Ziel-Adresse
    const cache = caches.default;
    const schluessel = new Request(zielUrl, { method: 'GET' });
    let antwort = await cache.match(schluessel);

    if (!antwort) {
      let quelle;
      try {
        quelle = await fetch(zielUrl, {
          headers: { 'Accept': regel.praefix === '/presseportal' ? 'application/rss+xml, application/xml' : 'application/json', 'User-Agent': 'Feuerwehr-Portal Weiterleitung' },
          cf: { cacheTtl: regel.cache }
        });
      } catch (e) {
        return new Response('Quelle nicht erreichbar', { status: 502, headers: FREIGABE });
      }
      let inhalt = quelle.body;
      if (regel.kuerzen && quelle.ok) {
        // Hochwasser RLP /index: Messreihen und Vorhersagen entfernen, nur aktuelle Werte behalten
        try {
          const d = await quelle.json();
          const ms = (d && d.measurementSites) || {};
          for (const k of Object.keys(ms)) { delete ms[k].measurements; delete ms[k].predictions; }
          inhalt = JSON.stringify(d);
        } catch (e) {
          return new Response('Antwort nicht lesbar', { status: 502, headers: FREIGABE });
        }
      }
      antwort = new Response(inhalt, {
        status: quelle.status,
        headers: {
          'Content-Type': quelle.headers.get('Content-Type') || 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=' + regel.cache
        }
      });
      if (quelle.ok) ctx.waitUntil(cache.put(schluessel, antwort.clone()));
    }

    const kopf = new Headers(antwort.headers);
    for (const [k, v] of Object.entries(FREIGABE)) kopf.set(k, v);
    return new Response(request.method === 'HEAD' ? null : antwort.body, { status: antwort.status, headers: kopf });
  }
};
