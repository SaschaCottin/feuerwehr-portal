/*
 * sw.js – Offline-Kopie des Feuerwehr-Portals (nur auf https, z. B. GitHub Pages)
 *
 * Strategie: zuerst aus dem Netz (immer aktuell), bei fehlender Verbindung aus der Kopie.
 * Gespeichert werden nur Dateien des Portals selbst; Live-Daten fremder Schnittstellen
 * (Warnungen, Wetter, Pegel …) werden nicht zwischengespeichert.
 * Bei Änderungen an der Dateiliste VERSION hochzählen.
 * Nach Änderungen an CSS/Skripten in den HTML-Seiten die Kennung ?v=… erneuern (erzwingt Neuladen).
 */
var VERSION = 'fw-portal-v19';
var KERN = [
  './', 'index.html', 'dashboard.html', 'ep-dashboard.js', 'dashboard-hochwasser.html', 'dashboard-waldbrand.html', 'dashboard-verkehr.html', 'ep-dashboard-lagen.js',
  'dashboard-bahn.html', 'ep-dashboard-bahn.js', 'dashboard-luft.html', 'ep-dashboard-luft.js', 'gleisplan.html', 'dashboard-nachrichten.html', 'ep-gleisplan.js', 'ep-bahnhoefe.js', 'ep-regional.js', 'warnungen.html', 'wetter.html', 'lagebild.html', 'karte.html', 'hilfen.html', 'nachrichten.html', 'quellen.html', 'ep-quellen.js', 'Daten_Quellen.js',
  'reisewarnungen.html', 'ueberwachung.html', 'ep-ueberwachung.js', 'uebungsplan.html', 'ep-uebungsplan.js', 'Daten_Uebungsplan.js', 'style-sp.css', 'ep-sp-listen.js', 'ep-menue.js', 'ep-warnungen.js', 'ep-wetter.js', 'ep-sonne.js',
  'ep-lagebild.js', 'ep-karte.js', 'ep-hilfen.js', 'ep-nachrichten.js', 'ep-reisewarnungen.js', 'Daten_Gefahrstoffe.js',
  'leaflet.js', 'leaflet.css', 'fw-logo.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    // einzeln laden, damit eine fehlende Datei nicht alles verhindert
    return Promise.all(KERN.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (alle) {
    return Promise.all(alle.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  // beim Server nachfragen, ob es eine neuere Fassung gibt (nicht blind den Browser-Zwischenspeicher nehmen)
  // Gilt auch für die HTML-Seiten, sonst trifft eine alte Seite bis zu 10 Minuten lang auf neue Skripte
  var neu = fetch(r, { cache: 'no-cache' });
  e.respondWith(neu.then(function (antwort) {
    if (antwort && antwort.ok) {
      var kopie = antwort.clone();
      caches.open(VERSION).then(function (c) { c.put(r, kopie); });
    }
    return antwort;
  }).catch(function () {
    return caches.match(r, { ignoreSearch: true }).then(function (t) {
      return t || (r.mode === 'navigate' ? caches.match('index.html') : Response.error());
    });
  }));
});
