/*
 * ep-dashboard-luft.js – Lagefeld-Dashboard Luftverkehr (dashboard-luft.html)
 *
 * - Luftfahrzeuge im Umkreis von Koblenz live (ADS-B/MLAT über adsb.lol, ODbL) mit Hubschraubern,
 *   Rettungshubschraubern („Christoph“, Rufzeichen CHX…), Tieffliegern und Notfall-Transpondercodes
 * - Live-Karte von adsb.lol als iframe (dashboard-luft.html), unabhängig vom Worker. Kacheln, Liste und
 *   Höhenverteilung (Attribut data-lf-daten) erscheinen nur, solange der Worker Positionen liefert.
 * - Flugwetter METAR/TAF der umliegenden Flugplätze (NOAA Aviation Weather Center)
 * - Drohnen-Geozonen (DFS dipul, WMS) als Kartenebene
 * - Flugplätze und Hubschrauberlandeplätze aus OpenStreetMap (Daten_OSM.js, sonst live über Overpass)
 *
 * adsb.lol und aviationweather.gov geben ihre Daten nicht für Webseiten frei (kein CORS) – der Abruf
 * läuft über den eigenen Cloudflare-Worker (werkzeuge/nina-proxy/worker.js, Routen /adsb und /awc).
 * Grenzen: Nicht jedes Luftfahrzeug sendet ADS-B; militärische und manche Rettungs-/Polizeiflüge fehlen.
 */
var EP_DB_LUFT = {
    proxy: ['https://nina-proxy.sascha-cottin.workers.dev'],
    mitte: { name: 'Koblenz', lat: 50.3569, lon: 7.5890 },
    radiusNm: 30,                 // Umkreis in Seemeilen (30 NM ≈ 56 km)
    tiefflugFt: 2000,             // darunter (barometrische Höhe) gilt ein Luftfahrzeug als „tief“
    aktualisieren: 60,            // Sekunden für die Flugzeugpositionen (nur solange die Seite sichtbar ist); kürzer bringt
                                  // nichts: der Worker speichert 60 s, adsb.lol erlaubt nur 500 Abrufe pro Tag
    haltbar: 300,                 // Sekunden, die die letzten Positionen bei einem Abruffehler stehen bleiben
    // Flugwetter: ICAO-Kennungen (EDRK Koblenz-Winningen meldet kein METAR)
    metar: ['EDFH', 'EDDK', 'ETSB', 'EDDF'],
    // Rettungshubschrauber am Rufzeichen erkennen
    rettung: /^(CHX|CHRISTOPH|RESQ|ADAC|DRF|HEMS)/i,
    overpass: ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
    flugplatzUmkreisKm: 60,
    dwdFilter: /GEWITTER|STURM|ORKAN|NEBEL|HAGEL|GLATTEIS|SCHNEE|UNWETTER/i,
    ninaFilter: function (m) { return /flug|luft|drohne|absturz|hubschrauber/i.test(m.titel || ''); }
};

(function () {
    'use strict';
    var B = window.epDb = window.epDb || {};
    B.zusatz = B.zusatz || []; B.start = B.start || [];
    var K = EP_DB_LUFT;
    var FK = { VFR: ['#22c55e', 'Sichtflug'], MVFR: ['#38bdf8', 'eingeschränkt'], IFR: ['#ef4444', 'Instrumentenflug'], LIFR: ['#d946ef', 'stark eingeschränkt'] };
    var NOTFALL = { 7500: 'Entführung', 7600: 'Funkausfall', 7700: 'Luftnotfall' };

    function lage() { var m = document.querySelector('main.ep-db'); return m ? m.getAttribute('data-lage') : ''; }
    function proxyFehlt(e) {
        if (e && e.status === 429) return '<div class="ep-db-leer">Zurzeit nicht abrufbar: Das Abruflimit der Datenquelle ist erreicht (HTTP 429). Der Abruf wird automatisch wiederholt.</div>';
        return '<div class="ep-db-leer">Nicht abrufbar (' + B.esc(e && e.message || e) + '). Läuft die Weiterleitung (Cloudflare-Worker) mit den Routen /adsb und /awc? ' +
            'Siehe werkzeuge/nina-proxy/ANLEITUNG.md.</div>';
    }
    function hoehe(a) { return a.alt_baro === 'ground' ? 0 : (typeof a.alt_baro === 'number' ? a.alt_baro : a.alt_geom); }
    function istHeli(a) { return a.category === 'A7' || /^(EC|H1|H6|AS|BK|MD|R44|R22|A109|A139|A169|AW|B06|B407|B429|S76|NH90|EH|UH)/.test(a.t || ''); }
    function rufz(a) { return String(a.flight || '').trim() || a.r || a.hex; }
    function fl(a) { var h = hoehe(a); return h == null ? '–' : h === 0 ? 'am Boden' : h.toLocaleString('de-DE') + ' ft'; }

    // -----------------------------------------------------------------
    // Luftfahrzeuge (ADS-B)
    // -----------------------------------------------------------------
    var ebene = null, timer = null, letzte = 0;   // letzte = Zeitpunkt der angezeigten Positionen (ms)
    // Auswertung (Attribut data-lf-daten) ein- oder ausblenden
    function auswertung(an, text) {
        var m = document.querySelector('main.ep-db');
        if (m) m.className = m.className.replace(/\s*ep-lf-ohne/g, '') + (an ? '' : ' ep-lf-ohne');
        B.$('ep-lfStatus').textContent = text || '';
    }
    function lfAdsb() {
        return B.aus(K.proxy, '/adsb/v2/point/' + K.mitte.lat.toFixed(4) + '/' + K.mitte.lon.toFixed(4) + '/' + K.radiusNm).then(function (d) {
            var ac = (d.ac || []).filter(function (a) { return a.lat != null && a.lon != null && (a.seen_pos == null || a.seen_pos < 60); });
            var heli = ac.filter(istHeli), rett = ac.filter(function (a) { return K.rettung.test(String(a.flight || '').trim()); });
            var tief = ac.filter(function (a) { var h = hoehe(a); return h != null && h > 0 && h < K.tiefflugFt; });
            var not = ac.filter(function (a) { return NOTFALL[a.squawk] || (a.emergency && a.emergency !== 'none'); });
            var unter10 = ac.filter(function (a) { var h = hoehe(a); return h != null && h < 10000; }).length;
            B.kachel('ep-lfAnzahl', { wert: ac.length, stufe: '', info: 'Luftfahrzeuge im Umkreis ' + Math.round(K.radiusNm * 1.852) + ' km<br>' + unter10 + ' unter 10.000 ft (Anflug, Abflug, Regional)' });
            B.kachel('ep-lfHeli', { wert: heli.length, stufe: rett.length ? 'gering' : '', info: 'Hubschrauber' + (rett.length ? '<br><b>Rettung: ' + B.esc(rett.map(rufz).join(', ')) + '</b>' : heli.length ? '<br>' + B.esc(heli.slice(0, 4).map(rufz).join(', ')) : '<br>keiner mit ADS-B') });
            B.kachel('ep-lfTief', { wert: tief.length, stufe: tief.length >= 3 ? 'gering' : '', info: 'unter ' + K.tiefflugFt.toLocaleString('de-DE') + ' ft (barometrisch)<br>' + (B.esc(tief.slice(0, 3).map(rufz).join(', ')) || 'keine') });
            B.kachel('ep-lfNot', { wert: not.length, stufe: not.length ? 'extrem' : 'ok', info: not.length ? not.map(function (a) { return '<b>' + B.esc(rufz(a)) + '</b> ' + B.esc(NOTFALL[a.squawk] || a.emergency) + ' (' + B.esc(a.squawk || '') + ')'; }).join('<br>') : 'Kein Notfall-Code (7500/7600/7700)' });

            // Liste: Hubschrauber, Tiefflieger, Notfälle
            var wichtig = not.concat(rett, heli, tief).filter(function (a, i, l) { return l.indexOf(a) === i; });
            B.$('ep-lfListe').innerHTML = wichtig.length ? '<ul class="ep-db-liste">' + wichtig.map(function (a) {
                var art = NOTFALL[a.squawk] ? ['#a855f7', NOTFALL[a.squawk]] : K.rettung.test(String(a.flight || '')) ? ['#ef4444', 'Rettung'] : istHeli(a) ? ['#f97316', 'Hubschrauber'] : ['#eab308', 'tief'];
                return '<li><span class="ep-db-ab klein" style="border-color:' + art[0] + '">' + B.esc(art[1]) + '</span> <b>' + B.esc(rufz(a)) + '</b>' +
                    (a.t ? ' · ' + B.esc(a.t) : '') + (a.r && a.r !== rufz(a) ? ' · ' + B.esc(a.r) : '') +
                    '<span class="ep-wn-meta"> · ' + fl(a) + (a.gs != null ? ' · ' + Math.round(a.gs * 1.852) + ' km/h' : '') + ' · ' + Math.round(B.km(K.mitte.lat, K.mitte.lon, a.lat, a.lon)) + ' km von ' + B.esc(K.mitte.name) + '</span></li>';
            }).join('') + '</ul>' : '<div class="ep-db-leer ok">Keine Hubschrauber, Tiefflieger oder Notfälle mit ADS-B im Umkreis.</div>';

            // Höhenverteilung
            var stufen = [[0, 2000, 'unter 2.000 ft'], [2000, 10000, '2.000–10.000 ft'], [10000, 25000, '10.000–25.000 ft'], [25000, 99999, 'über 25.000 ft']];
            var max = 1, n = stufen.map(function (s) { var c = ac.filter(function (a) { var h = hoehe(a); return h != null && h >= s[0] && h < s[1]; }).length; if (c > max) max = c; return c; });
            B.$('ep-lfHoehen').innerHTML = '<div class="ep-db-hbalken breit">' + stufen.map(function (s, i) {
                return '<div class="z"><b>' + s[2] + '</b><span class="b">' + (n[i] ? '<i style="width:' + (n[i] / max * 100).toFixed(1) + '%;background:' + ['#eab308', '#38bdf8', '#60a5fa', '#94a3b8'][i] + '">' + n[i] + '</i>' : '') + '</span><span class="s">' + n[i] + '</span></div>';
            }).join('') + '</div>';

            // Karte
            if (B.karte && window.L) {
                if (ebene) ebene.remove();
                ebene = L.layerGroup().addTo(B.karte);
                ac.forEach(function (a) {
                    var h = hoehe(a), farbe = NOTFALL[a.squawk] ? '#d946ef' : K.rettung.test(String(a.flight || '')) ? '#ef4444' : istHeli(a) ? '#f97316' : h != null && h < K.tiefflugFt ? '#eab308' : h != null && h < 10000 ? '#38bdf8' : '#cbd5e1';
                    var sym = istHeli(a)
                        ? '<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" fill="' + farbe + '" stroke="#0f141c" stroke-width="1.5"/><text x="9" y="13" text-anchor="middle" font-size="10" font-weight="800" fill="#0f141c">H</text></svg>'
                        : '<svg width="20" height="20" viewBox="0 0 20 20" style="transform:rotate(' + (a.track || a.true_heading || 0) + 'deg)"><path d="M10 1 L13 15 L10 12.5 L7 15 Z" fill="' + farbe + '" stroke="#0f141c" stroke-width="1"/></svg>';
                    L.marker([a.lat, a.lon], { icon: L.divIcon({ className: 'ep-lf-flz', html: sym, iconSize: [20, 20], iconAnchor: [10, 10] }), keyboard: false })
                        .bindTooltip('<b>' + B.esc(rufz(a)) + '</b> ' + B.esc(a.t || '') + '<br>' + fl(a) + (a.gs != null ? ' · ' + Math.round(a.gs * 1.852) + ' km/h' : '') + (a.squawk ? ' · Squawk ' + B.esc(a.squawk) : ''))
                        .addTo(ebene);
                });
            }
            auswertung(true);
            letzte = d.now ? (d.now < 1e11 ? d.now * 1000 : d.now) : Date.now();   // Sekunden oder Millisekunden
            B.$('ep-lfStand').textContent = 'Positionen ' + B.uhr(letzte) + (d.quelle ? ' · ' + d.quelle : '');
        }).then(null, function (e) {
            // kurzer Ausfall: letzte Positionen mit Uhrzeit stehen lassen
            if (letzte && Date.now() - letzte < K.haltbar * 1000) {
                B.$('ep-lfStand').textContent = 'Positionen ' + B.uhr(letzte) + ' (Abruf gestört: ' + (e && e.message || e) + ')';
                return;
            }
            letzte = 0;
            auswertung(false, '· Auswertung (Kacheln, Liste) zurzeit nicht verfügbar: ' + (e && e.message || e));
            if (ebene) { ebene.remove(); ebene = null; }   // keine veralteten Positionen auf der Karte
            B.$('ep-lfStand').textContent = '';
            B.$('ep-lfHoehen').innerHTML = '<div class="ep-db-leer">Nicht abrufbar.</div>';
            ['ep-lfAnzahl', 'ep-lfHeli', 'ep-lfTief', 'ep-lfNot'].forEach(function (id) { B.fehlerKachel(id, e); });
            B.$('ep-lfListe').innerHTML = proxyFehlt(e);
        });
    }

    // -----------------------------------------------------------------
    // Flugwetter (METAR/TAF)
    // -----------------------------------------------------------------
    function sichtText(v) {
        if (v == null) return '–';
        var s = String(v), plus = /\+/.test(s), m = parseFloat(s) * 1609;
        if (isNaN(m)) return B.esc(s);
        return m >= 9000 || plus ? '≥ 10 km' : m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(m / 50) * 50 + ' m';
    }
    function wolken(cl, roh) {
        var vv = /\sVV(\d{3}|\/\/\/)/.exec(roh || '');
        if (vv) return 'Nebel, Vertikalsicht ' + (/\d/.test(vv[1]) ? (+vv[1] * 100).toLocaleString('de-DE') + ' ft' : 'unbekannt');
        var b = (cl || []).filter(function (c) { return /BKN|OVC|OVX|VV/.test(c.cover); })[0];
        return b ? b.cover + ' ' + (b.base != null ? b.base.toLocaleString('de-DE') + ' ft' : '') : (cl && cl.length ? 'aufgelockert' : 'keine Untergrenze');
    }
    function lfWetter() {
        var ids = K.metar.join(',');
        return Promise.all([
            B.aus(K.proxy, '/awc/api/data/metar?ids=' + ids + '&format=json'),
            B.aus(K.proxy, '/awc/api/data/taf?ids=' + ids + '&format=json').then(null, function () { return []; })
        ]).then(function (r) {
            var metar = r[0] || [], taf = {};
            (r[1] || []).forEach(function (t) { taf[t.icaoId] = t.rawTAF; });
            metar.sort(function (a, b) { return K.metar.indexOf(a.icaoId) - K.metar.indexOf(b.icaoId); });
            var reihenfolge = ['VFR', 'MVFR', 'IFR', 'LIFR'], schlecht = metar.reduce(function (s, m) { return reihenfolge.indexOf(m.fltCat) > reihenfolge.indexOf(s) ? m.fltCat : s; }, 'VFR');
            var nah = metar[0];
            B.kachel('ep-lfWetterKpi', { wert: nah ? '<span class="ep-db-klein">' + B.esc(nah.fltCat || '–') + '</span>' : '–', stufe: { VFR: 'ok', MVFR: 'gering', IFR: 'mittel', LIFR: 'hoch' }[nah && nah.fltCat] || '',
                info: nah ? B.esc(nah.icaoId + ' ' + String(nah.name || '').split(',')[0]) + '<br>Sicht ' + sichtText(nah.visib) + ' · ' + B.esc(wolken(nah.clouds, nah.rawOb)) + (schlecht !== nah.fltCat ? '<br>schlechtester Platz: ' + schlecht : '') : 'keine Meldung' });
            B.$('ep-lfMetar').innerHTML = metar.length ? '<table class="ep-db-tabelle"><thead><tr><th>Platz</th><th>Kat.</th><th>Wind</th><th>Sicht</th><th>Wolken</th><th>°C</th></tr></thead><tbody>' + metar.map(function (m) {
                var f = FK[m.fltCat] || ['#64748b', ''];
                var wind = m.wdir === 'VRB' ? 'umlaufend' : m.wdir != null ? m.wdir + '°' : '';
                wind += m.wspd != null ? ' ' + Math.round(m.wspd * 1.852) + ' km/h' : '';
                if (m.wgst) wind += ', Böen ' + Math.round(m.wgst * 1.852);
                return '<tr><td><b>' + B.esc(m.icaoId) + '</b><br><span class="ep-wn-meta">' + B.esc(String(m.name || '').split(',')[0]) + '</span></td>' +
                    '<td><span class="ep-db-fk" style="background:' + f[0] + '" title="' + B.esc(f[1]) + '">' + B.esc(m.fltCat || '?') + '</span></td>' +
                    '<td>' + B.esc(wind) + '</td><td>' + sichtText(m.visib) + '</td><td>' + B.esc(wolken(m.clouds, m.rawOb)) + '</td><td>' + (m.temp != null ? m.temp : '–') + '</td></tr>' +
                    '<tr><td colspan="6"><code>' + B.esc(m.rawOb || '') + '</code>' + (taf[m.icaoId] ? '<br><code>' + B.esc(taf[m.icaoId]) + '</code>' : '') + '</td></tr>';
            }).join('') + '</tbody></table><div class="ep-db-legende">' + Object.keys(FK).map(function (k) { return '<span><i class="ep-db-farbe" style="background:' + FK[k][0] + '"></i>' + k + ' ' + FK[k][1] + '</span>'; }).join('') + '</div>'
                : '<div class="ep-db-leer">Keine METAR-Meldungen.</div>';
        }).then(null, function (e) { B.fehlerKachel('ep-lfWetterKpi', e); B.$('ep-lfMetar').innerHTML = proxyFehlt(e); });
    }

    // -----------------------------------------------------------------
    // Flugplätze und Hubschrauberlandeplätze (OpenStreetMap)
    // -----------------------------------------------------------------
    var platzEbene = null, plaetze = null;
    function ladePlaetze() {
        if (plaetze) return Promise.resolve(plaetze);
        var O = window.epOsmDaten && window.epOsmDaten.ebenen && window.epOsmDaten.ebenen.lf;
        if (O) return Promise.resolve(plaetze = O.map(function (p) { return { lat: p[0], lon: p[1], t: p[2] || {} }; }));
        var r = K.flugplatzUmkreisKm * 1000;
        var q = '[out:json][timeout:60];nwr["aeroway"~"^(aerodrome|heliport|helipad)$"](around:' + r + ',' + K.mitte.lat + ',' + K.mitte.lon + ');out center tags;';
        return B.aus(K.overpass, '?data=' + encodeURIComponent(q)).then(function (d) {
            return plaetze = (d.elements || []).map(function (x) { return { lat: x.lat || (x.center || {}).lat, lon: x.lon || (x.center || {}).lon, t: x.tags || {} }; }).filter(function (p) { return p.lat != null; });
        });
    }
    function lfPlaetze() {
        return ladePlaetze().then(function (liste) {
            liste.forEach(function (p) { p.km = B.km(K.mitte.lat, K.mitte.lon, p.lat, p.lon); });
            liste = liste.filter(function (p) { return p.km <= K.flugplatzUmkreisKm; }).sort(function (a, b) { return a.km - b.km; });
            var flug = liste.filter(function (p) { return p.t.aeroway === 'aerodrome'; }), heli = liste.filter(function (p) { return p.t.aeroway !== 'aerodrome'; });
            var klinik = heli.filter(function (p) { return /hospital|klinik|krankenhaus/i.test((p.t.name || '') + ' ' + (p.t.operator || '') + ' ' + (p.t['emergency:helipad'] || '')) || p.t.emergency === 'yes'; });
            function name(p) { return p.t.name || (p.t.aeroway === 'aerodrome' ? 'Flugplatz' : 'Hubschrauberlandeplatz') + (p.t.operator ? ' (' + p.t.operator + ')' : ''); }
            function zeile(p) {
                return '<li><span class="ep-db-ab klein" style="border-color:' + (p.t.aeroway === 'aerodrome' ? '#38bdf8' : '#a855f7') + '">' + (p.t.icao || (p.t.aeroway === 'aerodrome' ? 'Flugplatz' : 'H')) + '</span> <b>' + B.esc(name(p)) + '</b>' +
                    '<span class="ep-wn-meta"> · ' + Math.round(p.km) + ' km · <a href="karte.html#15/' + p.lat.toFixed(4) + '/' + p.lon.toFixed(4) + '">Karte</a></span></li>';
            }
            var naechste = klinik[0] || heli[0];
            B.kachel('ep-lfLande', { wert: heli.length, stufe: '', info: 'Hubschrauberlandeplätze im Umkreis ' + K.flugplatzUmkreisKm + ' km<br>' + klinik.length + ' an Kliniken' +
                (naechste ? ' · nächster: ' + B.esc(name(naechste)) + ' (' + Math.round(naechste.km) + ' km)' : '') });
            B.$('ep-lfPlaetze').innerHTML = liste.length ? '<div class="ep-db-klein-text">' + flug.length + ' Flugplätze, ' + heli.length + ' Hubschrauberlandeplätze (' + klinik.length + ' an Kliniken) im Umkreis ' + K.flugplatzUmkreisKm + ' km</div>' +
                '<ul class="ep-db-liste">' + flug.slice(0, 8).map(zeile).join('') + heli.slice(0, 12).map(zeile).join('') + '</ul>' : '<div class="ep-db-leer">Keine Flugplätze gefunden.</div>';
            if (B.karte && window.L && !platzEbene) {
                platzEbene = L.layerGroup().addTo(B.karte);
                liste.forEach(function (p) {
                    L.circleMarker([p.lat, p.lon], { radius: p.t.aeroway === 'aerodrome' ? 6 : 4, color: '#0f141c', weight: 1, fillColor: p.t.aeroway === 'aerodrome' ? '#38bdf8' : '#a855f7', fillOpacity: 0.9 })
                        .bindTooltip(B.esc(name(p))).addTo(platzEbene);
                });
                platzEbene.eachLayer(function (l) { l.bringToBack(); });
            }
        }).then(null, function (e) { B.fehlerKachel('ep-lfLande', e); B.$('ep-lfPlaetze').innerHTML = '<div class="ep-db-leer">OpenStreetMap-Daten nicht abrufbar (' + B.esc(e && e.message || e) + ').</div>'; });
    }

    B.start.push(function () {
        if (lage() !== 'luft') return;
        B.dwdFilter = K.dwdFilter; B.ninaFilter = K.ninaFilter;
        B.dwdText = 'Warnung vor Gewitter/Sturm/Nebel'; B.ninaText = 'Meldung Luftverkehr';
        B.zusatz.push(lfAdsb, lfWetter, lfPlaetze);
        if (B.karte && window.L) L.circle([K.mitte.lat, K.mitte.lon], { radius: K.radiusNm * 1852, color: '#64748b', weight: 1, dashArray: '4 4', fill: false }).addTo(B.karte);
        if (K.aktualisieren > 0) timer = setInterval(function () { if (!document.hidden) lfAdsb(); }, K.aktualisieren * 1000);
    });
})();
