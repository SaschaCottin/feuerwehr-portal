/*
 * ep-strecke.js – Streckenkarte des Einsatzportals (strecke.html)
 *
 * Einbindung im <head> von strecke.html NACH ep-bahnhoefe.js (Konfiguration EP_BAHNHOF):
 *     <link rel="stylesheet" href="leaflet.css">
 *     <script src="leaflet.js"></script>
 *     <script src="ep-bahnhoefe.js"></script>
 *     <script src="ep-strecke.js"></script>
 *
 * Funktionen:
 *   - Ganze Strecke in der Karte, mit allen Betriebsstellen und km  (strecke.html?s=3010)
 *   - Koordinate -> Streckenpunkt: nächste Strecke(n), km, Abstand, benachbarte Betriebsstellen
 *     Eingabe als Dezimalgrad (50.3507, 7.5886), Grad/Minuten/Sekunden oder UTM (32U 399587 5578583);
 *     alternativ Klick in die Karte.                                   (strecke.html?p=50.3507,7.5886)
 *   - Strecke + km -> Koordinate                                       (strecke.html?s=3010&km=47,6+88)
 *
 * Daten: Daten_Streckengeometrie.js (Linien der Strecken mit km, aus den Open-Data-Infrastrukturdaten
 * der DB InfraGO) und die Quelle "Strecken" (Betriebsstellen mit km). Die km-Angabe eines Punktes
 * wird zwischen Stützpunkten (Kilometermarken der DB, Lage-km der Betriebsstellen) linear interpoliert.
 */
(function () {
    'use strict';

    var K = window.EP_BAHNHOF || {};
    var B = window.epBahnhof;
    if (!B) { console.error('ep-strecke.js: ep-bahnhoefe.js muss vorher eingebunden sein.'); return; }
    var norm = B.norm, esc = B.esc;

    // =================================================================
    // Geometrie (auch ohne Seite nutzbar: window.epStreckeGeo)
    // =================================================================
    var GRAD = Math.PI / 180;

    // Google-Polyline (Genauigkeit 1e-5) -> [[lat, lon], ...]
    function dekodiere(s) {
        var pts = [], i = 0, lat = 0, lon = 0;
        while (i < s.length) {
            for (var k = 0; k < 2; k++) {
                var b, shift = 0, wert = 0;
                do { b = s.charCodeAt(i++) - 63; wert |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
                var d = (wert & 1) ? ~(wert >> 1) : (wert >> 1);
                if (k === 0) lat += d; else lon += d;
            }
            pts.push([lat / 1e5, lon / 1e5]);
        }
        return pts;
    }

    function abstandM(a, b) {   // Meter, für kurze Distanzen ausreichend genau
        var x = (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * GRAD) * 111320, y = (b[0] - a[0]) * 110574;
        return Math.sqrt(x * x + y * y);
    }

    // Rohdaten {nr: {n, a: [[von, bis, polyline]]}} -> aufbereitet mit Punkten, Längen, Ausdehnung
    function bereite(roh) {
        var netz = {};
        Object.keys(roh).forEach(function (nr) {
            var s = roh[nr];
            netz[nr] = {
                nr: nr, name: s.n,
                abschnitte: s.a.map(function (a) {
                    var pts = dekodiere(a[2]), lang = [0];
                    var box = [90, 180, -90, -180];
                    for (var i = 0; i < pts.length; i++) {
                        if (i) lang.push(lang[i - 1] + abstandM(pts[i - 1], pts[i]));
                        box[0] = Math.min(box[0], pts[i][0]); box[1] = Math.min(box[1], pts[i][1]);
                        box[2] = Math.max(box[2], pts[i][0]); box[3] = Math.max(box[3], pts[i][1]);
                    }
                    // Stützpunkte (Anteil der Länge -> km) aus Kilometermarken und Betriebsstellen
                    var anker = [[0, a[0]]].concat((a[3] || []).map(function (x) { return [x[0] / 1000000, x[1]]; })).concat([[1, a[1]]]);
                    return { von: a[0], bis: a[1], pts: pts, lang: lang, box: box, anker: anker };
                })
            };
        });
        return netz;
    }

    // km in Metern -> "47,6 + 88" (vermessungstechnische Schreibweise)
    function kmText(m) {
        if (m == null || isNaN(m)) return '';
        var neg = m < 0; m = Math.round(Math.abs(m));
        var hm = Math.floor(m / 100), rest = m - hm * 100;
        return (neg ? '-' : '') + Math.floor(hm / 10) + ',' + (hm % 10) + ' + ' + rest;
    }

    // "47,6 + 88", "47,688", "47.688", "47688 m" -> Meter
    function kmWert(t) {
        t = String(t || '').trim().replace(/^km\s*/i, '');
        // "+" kommt aus Adressen (?km=47,6+88) oft als Leerzeichen an
        var m = t.match(/^(-?\d+)(?:[,.](\d))?(?:\s*\+\s*|\s+)(-?\d+)$/);
        if (m) return (parseInt(m[1], 10) * 10 + (m[2] ? parseInt(m[2], 10) : 0) * (m[1].charAt(0) === '-' ? -1 : 1)) * 100 + parseInt(m[3], 10);
        m = t.match(/^(-?\d+)\s*m$/i);
        if (m) return parseInt(m[1], 10);
        var z = parseFloat(t.replace(',', '.'));
        return isNaN(z) ? null : Math.round(z * 1000);
    }

    // UTM (WGS84) -> lat/lon
    function utmZuGrad(zone, ost, nord, sued) {
        var a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
        var e2 = f * (2 - f), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2)), ep2 = e2 / (1 - e2);
        var x = ost - 500000, y = sued ? nord - 10000000 : nord;
        var M = y / k0, mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
        var phi1 = mu + (3 * e1 / 2 - 27 * Math.pow(e1, 3) / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * Math.pow(e1, 4) / 32) * Math.sin(4 * mu) +
                   (151 * Math.pow(e1, 3) / 96) * Math.sin(6 * mu) + (1097 * Math.pow(e1, 4) / 512) * Math.sin(8 * mu);
        var N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) * Math.sin(phi1)), T1 = Math.tan(phi1) * Math.tan(phi1);
        var C1 = ep2 * Math.cos(phi1) * Math.cos(phi1), R1 = a * (1 - e2) / Math.pow(1 - e2 * Math.sin(phi1) * Math.sin(phi1), 1.5), D = x / (N1 * k0);
        var lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4) / 24 +
                  (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6) / 720);
        var lon = (D - (1 + 2 * T1 + C1) * Math.pow(D, 3) / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5) / 120) / Math.cos(phi1);
        return { lat: lat / GRAD, lon: ((zone - 1) * 6 - 180 + 3) + lon / GRAD };
    }

    // Freitext -> {lat, lon} oder null
    function leseKoordinate(text) {
        var t = String(text || '').trim();
        if (!t) return null;
        // UTM: "32U 399587 5578583", "32 399587 5578583", "399587 5578583" (Zone 32)
        var u = t.replace(/[,;]/g, ' ').match(/^(?:(\d{1,2})\s*([C-X])?\s+)?(?:E\s*)?(\d{6}(?:[.,]\d+)?)\s+(?:N\s*)?(\d{7}(?:[.,]\d+)?)$/i);
        if (u) {
            var zone = u[1] ? parseInt(u[1], 10) : 32, band = (u[2] || 'U').toUpperCase();
            return utmZuGrad(zone, parseFloat(u[3].replace(',', '.')), parseFloat(u[4].replace(',', '.')), band < 'N');
        }
        // Grad/Minuten/Sekunden: 50°21'02.8"N 7°35'18.9"E
        var gms = t.match(/(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*['′]\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:"|″|'')\s*)?([NSOEW])?/gi);
        if (gms && gms.length === 2 && /°/.test(t)) {
            var werte = gms.map(function (g) {
                var m = g.match(/(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*['′]\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:"|″|'')\s*)?([NSOEW])?/i);
                var v = parseFloat(m[1].replace(',', '.')) + (m[2] ? parseFloat(m[2].replace(',', '.')) / 60 : 0) + (m[3] ? parseFloat(m[3].replace(',', '.')) / 3600 : 0);
                return { v: /[SW]/i.test(m[4] || '') ? -v : v, h: (m[4] || '').toUpperCase() };
            });
            if (/[OEW]/.test(werte[0].h)) werte.reverse();
            return { lat: werte[0].v, lon: werte[1].v };
        }
        // Dezimalgrad, Komma oder Punkt als Dezimalzeichen
        if (/\d,\d/.test(t) && !/\d\.\d/.test(t)) t = t.replace(/(\d),(\d)/g, '$1.$2');
        var z = t.match(/-?\d+(?:\.\d+)?/g);
        if (!z || z.length !== 2) return null;
        var a = parseFloat(z[0]), b = parseFloat(z[1]);
        if (Math.abs(a) > 90 || (Math.abs(b) > 40 && Math.abs(a) < 40)) { var h = a; a = b; b = h; }   // "Länge, Breite"
        if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
        return { lat: a, lon: b };
    }

    // Anteil der Länge (0..1) -> km, stückweise linear zwischen den Stützpunkten
    function anteilZuKm(ab, f) {
        var a = ab.anker;
        for (var i = 1; i < a.length; i++) {
            if (f <= a[i][0] || i === a.length - 1) {
                var t = a[i][0] === a[i - 1][0] ? 0 : (f - a[i - 1][0]) / (a[i][0] - a[i - 1][0]);
                return a[i - 1][1] + t * (a[i][1] - a[i - 1][1]);
            }
        }
        return ab.bis;
    }
    // km -> Anteil der Länge (km ist zwischen den Stützpunkten monoton)
    function kmZuAnteil(ab, m) {
        var a = ab.anker;
        for (var i = 1; i < a.length; i++) {
            var k0 = a[i - 1][1], k1 = a[i][1];
            if ((m - k0) * (m - k1) <= 0) return k1 === k0 ? a[i - 1][0] : a[i - 1][0] + (m - k0) / (k1 - k0) * (a[i][0] - a[i - 1][0]);
        }
        return null;
    }

    // Nächster Punkt auf einem Abschnitt; Rückgabe { d, km, lat, lon }
    function aufAbschnitt(ab, p) {
        var cos = Math.cos(p[0] * GRAD), best = null;
        for (var i = 1; i < ab.pts.length; i++) {
            var a = ab.pts[i - 1], b = ab.pts[i];
            var ax = (a[1] - p[1]) * cos * 111320, ay = (a[0] - p[0]) * 110574;
            var bx = (b[1] - p[1]) * cos * 111320, by = (b[0] - p[0]) * 110574;
            var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            var t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
            var x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
            if (!best || d < best.d) best = { d: d, i: i, t: t };
        }
        if (!best) return null;
        var a2 = ab.pts[best.i - 1], b2 = ab.pts[best.i];
        var s = ab.lang[best.i - 1] + best.t * (ab.lang[best.i] - ab.lang[best.i - 1]);
        var gesamt = ab.lang[ab.lang.length - 1] || 1;
        return {
            d: best.d,
            km: anteilZuKm(ab, s / gesamt),
            lat: a2[0] + best.t * (b2[0] - a2[0]), lon: a2[1] + best.t * (b2[1] - a2[1])
        };
    }

    // Koordinate -> nächste Strecken (je Strecke der beste Punkt), sortiert nach Abstand
    function punktZuStrecken(netz, lat, lon, radius, nurNr) {
        radius = radius || 1000;
        var dLat = radius / 110574, dLon = radius / (111320 * Math.cos(lat * GRAD)), p = [lat, lon], erg = [];
        Object.keys(netz).forEach(function (nr) {
            if (nurNr && nr !== nurNr) return;
            var best = null;
            netz[nr].abschnitte.forEach(function (ab) {
                if (lat < ab.box[0] - dLat || lat > ab.box[2] + dLat || lon < ab.box[1] - dLon || lon > ab.box[3] + dLon) return;
                var r = aufAbschnitt(ab, p);
                if (r && (!best || r.d < best.d)) best = r;
            });
            if (best && best.d <= radius) { best.nr = nr; best.name = netz[nr].name; erg.push(best); }
        });
        return erg.sort(function (a, b) { return a.d - b.d; });
    }

    // Strecke + km (Meter) -> Punkt(e) auf der Strecke
    function kmZuPunkt(netz, nr, m) {
        var s = netz[nr];
        if (!s) return [];
        var treffer = [];
        s.abschnitte.forEach(function (ab) {
            if (m < Math.min(ab.von, ab.bis) || m > Math.max(ab.von, ab.bis) || ab.pts.length < 2) return;
            var f = kmZuAnteil(ab, m);
            if (f == null) return;
            var ziel = f * ab.lang[ab.lang.length - 1];
            for (var i = 1; i < ab.pts.length; i++) {
                if (ab.lang[i] >= ziel || i === ab.pts.length - 1) {
                    var l = ab.lang[i] - ab.lang[i - 1], t = l ? Math.max(0, Math.min(1, (ziel - ab.lang[i - 1]) / l)) : 0;
                    var a = ab.pts[i - 1], b = ab.pts[i];
                    treffer.push({ lat: a[0] + t * (b[0] - a[0]), lon: a[1] + t * (b[1] - a[1]), km: m, nr: nr, name: s.name });
                    break;
                }
            }
        });
        // doppelte Treffer an Abschnittsgrenzen entfernen
        return treffer.filter(function (t, i) {
            return !treffer.slice(0, i).some(function (u) { return abstandM([t.lat, t.lon], [u.lat, u.lon]) < 20; });
        });
    }

    // Teil einer Strecke zwischen zwei km (Meter) als Punktliste [[lat, lon], ...] in Fahrtrichtung
    function teilLinie(netz, nr, ma, mb) {
        var s = netz[nr];
        if (!s) return null;
        var lo = Math.min(ma, mb), hi = Math.max(ma, mb), stuecke = [];
        s.abschnitte.forEach(function (ab) {
            var alo = Math.min(ab.von, ab.bis), ahi = Math.max(ab.von, ab.bis);
            if (ahi < lo || alo > hi || ab.pts.length < 2) return;
            var f1 = kmZuAnteil(ab, Math.max(lo, alo)), f2 = kmZuAnteil(ab, Math.min(hi, ahi));
            if (f1 == null || f2 == null) return;
            var a = Math.min(f1, f2), b = Math.max(f1, f2), L = ab.lang[ab.lang.length - 1];
            var punkte = [punktBeiLaenge(ab, a * L)];
            for (var i = 1; i < ab.pts.length - 1; i++) {
                if (ab.lang[i] > a * L && ab.lang[i] < b * L) punkte.push(ab.pts[i]);
            }
            punkte.push(punktBeiLaenge(ab, b * L));
            // Reihenfolge nach km aufsteigend
            if (ab.bis < ab.von) punkte.reverse();   // Punkte liegen in Linienrichtung vor; aufsteigender km
            stuecke.push({ km: Math.max(lo, alo), pts: punkte });
        });
        if (!stuecke.length) return null;
        stuecke.sort(function (x, y) { return x.km - y.km; });
        var alle = [];
        stuecke.forEach(function (st) { alle = alle.concat(st.pts); });
        if (ma > mb) alle.reverse();
        return alle;
    }

    function punktBeiLaenge(ab, l) {
        for (var i = 1; i < ab.pts.length; i++) {
            if (ab.lang[i] >= l || i === ab.pts.length - 1) {
                var d = ab.lang[i] - ab.lang[i - 1], t = d ? Math.max(0, Math.min(1, (l - ab.lang[i - 1]) / d)) : 0;
                return [ab.pts[i - 1][0] + t * (ab.pts[i][0] - ab.pts[i - 1][0]), ab.pts[i - 1][1] + t * (ab.pts[i][1] - ab.pts[i - 1][1])];
            }
        }
        return ab.pts[ab.pts.length - 1];
    }

    window.epStreckeGeo = { teilLinie: teilLinie, dekodiere: dekodiere, bereite: bereite, kmText: kmText, kmWert: kmWert, leseKoordinate: leseKoordinate,
                            punktZuStrecken: punktZuStrecken, kmZuPunkt: kmZuPunkt, utmZuGrad: utmZuGrad, abstandM: abstandM };

    // =================================================================
    // Seite
    // =================================================================
    function $(id) { return document.getElementById(id); }
    if (typeof document === 'undefined') return;

    var netz = null;            // aufbereitete Geometrie
    var stellen = [];           // Quelle "Strecken" (Betriebsstellen je Strecke)
    var karte = null, ebeneStrecke = null, ebenePunkt = null;
    var aktuelleNr = '';
    var laender = B.speicherLies('ep-bhf-laender') || [];

    function parameter(name) {
        var m = location.search.match(new RegExp('[?&]' + name + '=([^&#]*)'));
        if (!m) return '';
        try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return m[1]; }
    }

    function setzeAdresse(werte) {
        var q = Object.keys(werte).filter(function (k) { return werte[k] !== '' && werte[k] != null; })
            .map(function (k) { return k + '=' + encodeURIComponent(werte[k]); }).join('&');
        try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '')); } catch (e) { /* file:// in manchen Browsern */ }
    }

    // Geometriedatei laden (Doppelklick und SharePoint: per <script>)
    function ladeGeometrie() {
        return new Promise(function (ok, fehler) {
            if (window.epStreckengeometrie) return ok(window.epStreckengeometrie);
            var el = document.createElement('script');
            el.src = B.basisPfad + encodeURI(K.geometrie || 'Daten_Streckengeometrie.js');
            el.onload = function () { window.epStreckengeometrie ? ok(window.epStreckengeometrie) : fehler(new Error('Geometriedatei ohne Inhalt')); };
            el.onerror = function () { fehler(new Error('Die Datei ' + (K.geometrie || 'Daten_Streckengeometrie.js') + ' fehlt im Ordner dieser Seite.')); };
            document.head.appendChild(el);
        }).then(bereite);
    }

    // Betriebsstellen einer Strecke, nach km sortiert
    function stellenVon(nr) {
        return stellen.filter(function (z) { return z.streckennummer === nr; })
            .map(function (z) { return { z: z, m: kmWert(z.km.split('–')[0]) }; })
            .sort(function (a, b) { return (a.m == null ? 1e12 : a.m) - (b.m == null ? 1e12 : b.m); });
    }

    function nachbarn(nr, m) {
        var liste = stellenVon(nr).filter(function (x) { return x.m != null; }), vor = null, nach = null;
        liste.forEach(function (x) {
            if (x.m <= m && (!vor || x.m > vor.m)) vor = x;
            if (x.m >= m && (!nach || x.m < nach.m)) nach = x;
        });
        return { vor: vor, nach: nach };
    }

    function bpolmapsLink(lat, lon) {
        return B.kartenLink({ bpolmaps: '', lat: String(lat), lon: String(lon) });
    }

    // --- Karte ---------------------------------------------------------
    function baueKarte() {
        if (!window.L) { $('ep-strKarte').innerHTML = '<div class="empty-message ep-bhf-warnung">Die Kartenbibliothek leaflet.js wurde nicht gefunden – bitte leaflet.js und leaflet.css in den Ordner dieser Seite kopieren.</div>'; return; }
        karte = L.map('ep-strKarte', { zoomControl: true }).setView([50.35, 7.59], 8);
        if (B.kartenVollbild) B.kartenVollbild(karte);
        // Hintergrund: erster Kartendienst, dessen Kacheln laden; schlagen die ersten fehl, nächsten versuchen
        var dienste = [].concat(K.kacheln || []).filter(function (k) { return k && k.url; });
        if (!dienste.length) dienste = [{ typ: 'xyz', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap-Mitwirkende' }];
        function grundkarte(nr) {
            var kc = dienste[nr], opt = { attribution: kc.attribution || '', maxZoom: kc.maxZoom || 19, maxNativeZoom: kc.maxNativeZoom || kc.maxZoom || 19 };
            var ebene = kc.typ === 'wms'
                ? L.tileLayer.wms(kc.url, Object.assign(opt, { layers: kc.layers, format: kc.format || 'image/png' }))
                : L.tileLayer(kc.url, opt);
            var geladen = false, fehler = 0;
            ebene.on('tileload', function () { geladen = true; });
            ebene.on('tileerror', function () {
                if (geladen || ++fehler < 3 || nr + 1 >= dienste.length) return;
                karte.removeLayer(ebene);
                grundkarte(nr + 1).addTo(karte).bringToBack();
            });
            return ebene;
        }
        grundkarte(0).addTo(karte);
        var overlays = {};
        if (K.dbWms) {
            overlays['DB-Streckennetz'] = L.tileLayer.wms(K.dbWms, { layers: 'TN.RailwayLinkPassengers,TN.RailwayLinkCargo,TN.RailwayLinkMixed', format: 'image/png', transparent: true, attribution: 'DB InfraGO AG (CC BY 4.0)' });
            overlays['DB-Kilometermarken'] = L.tileLayer.wms(K.dbWms, { layers: 'TN.MarkerPost', format: 'image/png', transparent: true, minZoom: 12 });
            overlays['DB-Kilometermarken'].addTo(karte);
        }
        L.control.layers(null, overlays, { collapsed: true }).addTo(karte);
        L.control.scale({ imperial: false }).addTo(karte);
        ebeneStrecke = L.layerGroup().addTo(karte);
        ebenePunkt = L.layerGroup().addTo(karte);
        karte.on('click', function (e) {
            $('ep-strKoord').value = e.latlng.lat.toFixed(6) + ', ' + e.latlng.lng.toFixed(6);
            bestimmePunkt(e.latlng.lat, e.latlng.lng, true);
        });
    }

    function zeigeStrecke(nr, markiereRl100, zoom) {
        aktuelleNr = nr;
        ebeneStrecke.clearLayers();
        var s = netz[nr];
        if (!s) { $('ep-strInfo').innerHTML = '<div class="empty-message ep-bhf-warnung">Strecke ' + esc(nr) + ' nicht gefunden.</div>'; return; }
        var grenzen = L.latLngBounds([]);
        s.abschnitte.forEach(function (ab) {
            L.polyline(ab.pts, { color: '#ffffff', weight: 9, opacity: 0.9 }).addTo(ebeneStrecke);
            var l = L.polyline(ab.pts, { color: '#b91c1c', weight: 5, opacity: 0.95 }).addTo(ebeneStrecke);
            l.bindTooltip('Strecke ' + esc(nr) + ': km ' + kmText(ab.von) + ' – ' + kmText(ab.bis), { sticky: true });
            grenzen.extend(l.getBounds());
        });
        var liste = stellenVon(nr), markiert = null;
        liste.forEach(function (x) {
            var z = x.z, lat = parseFloat(z.lat), lon = parseFloat(z.lon);
            if (isNaN(lat) || isNaN(lon)) return;
            var hervor = markiereRl100 && norm(z.rl100) === norm(markiereRl100);
            var m = L.circleMarker([lat, lon], { radius: hervor ? 8 : 5, color: '#b71c1c', weight: 2, fillColor: hervor ? '#f59e0b' : '#ffffff', fillOpacity: 1 })
                .addTo(ebeneStrecke)
                .bindTooltip('<strong>' + esc(z.name) + '</strong>' + (z.rl100 ? ' (' + esc(z.rl100) + ')' : '') + '<br>km ' + esc(z.km), { direction: 'top' });
            if (hervor) markiert = m;
        });
        if (zoom !== false && grenzen.isValid()) karte.fitBounds(grenzen, { padding: [24, 24] });
        if (markiert) markiert.openTooltip();

        // Tabelle der Betriebsstellen
        var html = '<div class="ep-str-kopf"><h2>Strecke ' + esc(nr) + '</h2><span>' + esc(s.name) + '</span>' +
            '<span class="ep-via">km ' + esc(kmText(Math.min.apply(null, s.abschnitte.map(function (a) { return Math.min(a.von, a.bis); })))) + ' bis ' +
            esc(kmText(Math.max.apply(null, s.abschnitte.map(function (a) { return Math.max(a.von, a.bis); })))) + '</span></div>';
        if (liste.length) {
            html += '<div class="ep-tafel-scroll"><table class="ep-tafel"><thead><tr><th>km</th><th>Betriebsstelle</th><th>RL100</th><th>Art</th><th>Netzbezirk</th><th>Bundesland</th></tr></thead><tbody>';
            liste.forEach(function (x) {
                var z = x.z;
                html += '<tr class="' + (markiereRl100 && norm(z.rl100) === norm(markiereRl100) ? 'ep-str-aktiv' : '') + (norm(z.betriebszustand) !== 'inbetrieb' ? ' ep-str-ausser' : '') + '" data-lat="' + esc(z.lat) + '" data-lon="' + esc(z.lon) + '">' +
                    '<td class="ep-mono ep-km">' + esc(z.km) + '</td>' +
                    '<td><a class="doc-link" href="' + esc(K.streckenseite || 'strecke.html') + '?s=' + encodeURIComponent(nr) + '&amp;b=' + encodeURIComponent(z.rl100) + '" data-stelle="' + esc(z.rl100) + '">' + esc(z.name) + '</a>' +
                        (norm(z.betriebszustand) !== 'inbetrieb' ? '<div class="ep-via">' + esc(z.betriebszustand) + '</div>' : '') + '</td>' +
                    '<td>' + (z.rl100 ? '<a href="bahnhof.html?b=' + encodeURIComponent(z.rl100) + '" class="ep-rl100" title="Bahnhofsseite">' + esc(z.rl100) + '</a>' : '') + '</td>' +
                    '<td>' + esc(z.art) + '</td><td>' + esc(z.netzbezirk) + '</td><td>' + esc(z.bundesland) + '</td></tr>';
            });
            html += '</tbody></table></div>';
        }
        $('ep-strInfo').innerHTML = html;
        document.title = window.epTitel ? epTitel('Strecke ' + nr) : 'Feuerwehr-Portal - Strecke ' + nr;
        var bereich = $('ep-bereich'); if (bereich) bereich.textContent = ' · Strecke ' + nr;
        markiereInLeiste();
    }

    // --- Koordinate -> Streckenpunkt ------------------------------------
    function bestimmePunkt(lat, lon, ausKlick) {
        ebenePunkt.clearLayers();
        var erg = punktZuStrecken(netz, lat, lon, K.suchradius || 1000);
        L.circleMarker([lat, lon], { radius: 7, color: '#111827', weight: 2, fillColor: '#3b82f6', fillOpacity: 1 })
            .addTo(ebenePunkt).bindTooltip('Eingabe: ' + lat.toFixed(6) + ', ' + lon.toFixed(6));
        var html = '<div class="ep-str-ergebnis-kopf">Koordinate <span class="ep-mono">' + lat.toFixed(6) + ', ' + lon.toFixed(6) + '</span>' +
            (bpolmapsLink(lat, lon) ? ' · <a href="' + esc(bpolmapsLink(lat, lon)) + '" target="_blank" rel="noopener">in bpolmaps</a>' : '') + '</div>';
        if (!erg.length) {
            html += '<div class="empty-message">Keine Strecke im Umkreis von ' + (K.suchradius || 1000) + ' m.</div>';
            if (!ausKlick) karte.setView([lat, lon], 14);
        } else {
            html += '<ol class="ep-str-treffer">';
            erg.slice(0, 6).forEach(function (r, i) {
                var nb = nachbarn(r.nr, r.km);
                var zwischen = (nb.vor && nb.nach && nb.vor !== nb.nach)
                    ? 'zwischen ' + esc(nb.vor.z.name) + ' (km ' + esc(kmText(nb.vor.m)) + ') und ' + esc(nb.nach.z.name) + ' (km ' + esc(kmText(nb.nach.m)) + ')'
                    : (nb.vor || nb.nach) ? 'bei ' + esc((nb.vor || nb.nach).z.name) : '';
                html += '<li' + (i === 0 ? ' class="ep-str-best"' : '') + '>' +
                    '<div><a href="#" class="ep-str-zeige" data-nr="' + esc(r.nr) + '" data-km="' + Math.round(r.km) + '"><strong>Strecke ' + esc(r.nr) + '</strong></a> · ' +
                    '<span class="ep-str-km">km ' + esc(kmText(r.km)) + '</span> · ' + Math.round(r.d) + ' m entfernt</div>' +
                    '<div class="ep-via">' + esc(r.name) + (zwischen ? ' – ' + zwischen : '') + '</div></li>';
                if (i < 3) {
                    L.polyline([[lat, lon], [r.lat, r.lon]], { color: '#111827', weight: 1.5, dashArray: '4 4' }).addTo(ebenePunkt);
                    L.circleMarker([r.lat, r.lon], { radius: i === 0 ? 7 : 5, color: '#b91c1c', weight: 2, fillColor: '#fde68a', fillOpacity: 1 })
                        .addTo(ebenePunkt).bindTooltip('Strecke ' + esc(r.nr) + ', km ' + esc(kmText(r.km)), { permanent: i === 0, direction: 'right' });
                }
            });
            html += '</ol>';
            if (erg[0].nr !== aktuelleNr) zeigeStrecke(erg[0].nr, '', false);
            if (!ausKlick) karte.setView([lat, lon], Math.max(karte.getZoom(), 15));
        }
        $('ep-strErgebnisPunkt').innerHTML = html;
        setzeAdresse({ p: lat.toFixed(6) + ',' + lon.toFixed(6) });
    }

    // --- Strecke + km -> Koordinate -------------------------------------
    function bestimmeKm(nr, m) {
        ebenePunkt.clearLayers();
        if (!netz[nr]) { $('ep-strErgebnisPunkt').innerHTML = '<div class="empty-message ep-bhf-warnung">Strecke ' + esc(nr) + ' nicht gefunden.</div>'; return; }
        if (nr !== aktuelleNr) zeigeStrecke(nr, '', false);
        var treffer = kmZuPunkt(netz, nr, m);
        var html = '<div class="ep-str-ergebnis-kopf">Strecke ' + esc(nr) + ', km ' + esc(kmText(m)) + '</div>';
        if (!treffer.length) {
            html += '<div class="empty-message">Diesen km gibt es auf Strecke ' + esc(nr) + ' nicht.</div>';
        } else {
            html += '<ol class="ep-str-treffer">';
            treffer.forEach(function (t, i) {
                var nb = nachbarn(nr, m), link = bpolmapsLink(t.lat, t.lon);
                html += '<li' + (i === 0 ? ' class="ep-str-best"' : '') + '><div><strong class="ep-mono">' + t.lat.toFixed(6) + ', ' + t.lon.toFixed(6) + '</strong>' +
                    (link ? ' · <a href="' + esc(link) + '" target="_blank" rel="noopener">in bpolmaps</a>' : '') + '</div>' +
                    '<div class="ep-via">' + (nb.vor && nb.nach && nb.vor !== nb.nach ? 'zwischen ' + esc(nb.vor.z.name) + ' und ' + esc(nb.nach.z.name) : esc(netz[nr].name)) + '</div></li>';
                L.circleMarker([t.lat, t.lon], { radius: 8, color: '#b91c1c', weight: 2, fillColor: '#fde68a', fillOpacity: 1 })
                    .addTo(ebenePunkt).bindTooltip('Strecke ' + esc(nr) + ', km ' + esc(kmText(m)), { permanent: true, direction: 'right' });
            });
            html += '</ol>';
            if (treffer.length > 1) html += '<div class="ep-quelle">Der km kommt auf der Strecke mehrfach vor (Kilometrierungssprung).</div>';
            karte.setView([treffer[0].lat, treffer[0].lon], Math.max(karte.getZoom(), 15));
        }
        $('ep-strErgebnisPunkt').innerHTML = html;
        setzeAdresse({ s: nr, km: kmText(m).replace(/\s/g, '') });
    }

    // --- Seitenleiste: Strecken nach Bundesland --------------------------
    function streckenListe() {
        var info = {};
        stellen.forEach(function (z) {
            var e = info[z.streckennummer] = info[z.streckennummer] || { laender: {}, name: z.streckenname };
            e.laender[z.bundesland] = true;
        });
        Object.keys(netz).forEach(function (nr) { if (!info[nr]) info[nr] = { laender: {}, name: netz[nr].name }; });
        return info;
    }

    var info = {};
    function baueLeiste() {
        var f = norm($('ep-strFilter').value);
        var nrn = Object.keys(info).filter(function (nr) {
            if (laender.length && !laender.some(function (l) { return info[nr].laender[l]; })) return false;
            return !f || (nr + ' ' + norm(info[nr].name)).indexOf(f) > -1 || norm(nr).indexOf(f) === 0;
        }).sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); });
        var html = '<div class="ep-bhf-leer">' + nrn.length + ' Strecken' + (laender.length ? ' in ' + esc(laender.join(', ')) : '') + '</div>';
        nrn.slice(0, 400).forEach(function (nr) {
            html += '<a href="?s=' + encodeURIComponent(nr) + '" class="topic-btn ep-bhf-eintrag" data-nr="' + esc(nr) + '"><span><strong>' + esc(nr) + '</strong> ' + esc(info[nr].name) + '</span></a>';
        });
        if (nrn.length > 400) html += '<div class="ep-bhf-leer">… bitte weiter eingrenzen</div>';
        $('ep-strListe').innerHTML = html;
        markiereInLeiste();
    }

    function markiereInLeiste() {
        Array.prototype.forEach.call(document.querySelectorAll('#ep-strListe [data-nr]'), function (a) {
            a.classList.toggle('aktiv', a.getAttribute('data-nr') === aktuelleNr);
        });
    }

    function baueLaenderFilter() {
        var alle = {};
        stellen.forEach(function (z) { if (z.bundesland) alle[z.bundesland] = true; });
        alle = Object.keys(alle).sort(function (a, b) { return a.localeCompare(b, 'de'); });
        laender = laender.filter(function (l) { return alle.indexOf(l) > -1; });
        var titel = !laender.length ? 'alle' : laender.length <= 2 ? laender.join(', ') : laender.length + ' ausgewählt';
        var box = $('ep-strLaender'), offen = box.querySelector('details') && box.querySelector('details').open;
        box.innerHTML = '<details class="ep-laender"' + (offen ? ' open' : '') + '><summary>Bundesländer: <strong>' + esc(titel) + '</strong></summary>' +
            '<div class="ep-laender-liste">' + alle.map(function (l) {
                return '<label><input type="checkbox" value="' + esc(l) + '"' + (laender.indexOf(l) > -1 ? ' checked' : '') + '> ' + esc(l) + '</label>';
            }).join('') + '</div>' + (laender.length ? '<button type="button" class="ep-laender-alle">Alle anzeigen</button>' : '') + '</details>';
    }

    // --- Start ----------------------------------------------------------
    function start() {
        if (!$('ep-strKarte')) return;   // nur auf strecke.html (andere Seiten nutzen nur window.epStreckeGeo)
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); B.navAktiv(); }
        baueKarte();
        if (!karte) return;
        $('ep-strInfo').innerHTML = '<div class="empty-message">Streckendaten werden geladen …</div>';

        Promise.all([ladeGeometrie(), B.ladeStrecken().catch(function () { return []; })]).then(function (r) {
            netz = r[0]; stellen = r[1];
            info = streckenListe();
            baueLaenderFilter();
            baueLeiste();

            var s = parameter('s'), km = parameter('km'), p = parameter('p'), b = parameter('b');
            if (p && leseKoordinate(p)) {
                var k = leseKoordinate(p); $('ep-strKoord').value = p; bestimmePunkt(k.lat, k.lon, false);
            } else if (s && km && kmWert(km) != null) {
                $('ep-strNr').value = s; $('ep-strKm').value = km; bestimmeKm(s, kmWert(km));
            } else if (s) {
                $('ep-strNr').value = s; zeigeStrecke(s, b);
            } else {
                $('ep-strInfo').innerHTML = '<div class="empty-message">Strecke links auswählen, eine Koordinate eingeben oder in die Karte klicken.</div>';
            }
        }).catch(function (e) {
            $('ep-strInfo').innerHTML = '<div class="empty-message ep-bhf-warnung">Streckendaten nicht verfügbar: ' + esc(e.message || e) + '</div>';
        });

        $('ep-strFormKoord').addEventListener('submit', function (e) {
            e.preventDefault();
            if (!netz) return;
            var k = leseKoordinate($('ep-strKoord').value);
            if (!k) { $('ep-strErgebnisPunkt').innerHTML = '<div class="empty-message ep-bhf-warnung">Koordinate nicht erkannt. Beispiele: 50.3507, 7.5886 · 50°21\'02.8"N 7°35\'18.9"E · 32U 399587 5578583</div>'; return; }
            bestimmePunkt(k.lat, k.lon, false);
        });
        $('ep-strFormKm').addEventListener('submit', function (e) {
            e.preventDefault();
            if (!netz) return;
            var nr = $('ep-strNr').value.trim(), m = kmWert($('ep-strKm').value);
            if (!nr) return;
            if (m == null) { ebenePunkt.clearLayers(); zeigeStrecke(nr, ''); setzeAdresse({ s: nr }); return; }
            bestimmeKm(nr, m);
        });
        $('ep-strFilter').addEventListener('input', baueLeiste);
        document.addEventListener('click', function (e) {
            var a = e.target.closest ? e.target.closest('[data-nr], [data-stelle], tr[data-lat]') : null;
            if (!a || !$('ep-root').contains(a) || e.ctrlKey || e.metaKey || e.shiftKey) return;
            if (a.hasAttribute('data-stelle')) {
                e.preventDefault();
                var tr = a.closest('tr');
                var lat = parseFloat(tr.getAttribute('data-lat')), lon = parseFloat(tr.getAttribute('data-lon'));
                if (!isNaN(lat)) karte.setView([lat, lon], 15);
                return;
            }
            if (a.hasAttribute('data-nr')) {
                e.preventDefault();
                var nr = a.getAttribute('data-nr');
                $('ep-strNr').value = nr;
                if (a.hasAttribute('data-km')) {
                    $('ep-strKm').value = kmText(+a.getAttribute('data-km'));
                    zeigeStrecke(nr, '', true);
                } else {
                    ebenePunkt.clearLayers(); $('ep-strKm').value = ''; $('ep-strErgebnisPunkt').innerHTML = '';
                    zeigeStrecke(nr, ''); setzeAdresse({ s: nr });
                }
                var main = document.querySelector('#ep-root .db-main');
                if (main && main.getBoundingClientRect().top < 0) main.scrollIntoView({ block: 'start' });
            }
        });
        var box = $('ep-strLaender');
        box.addEventListener('change', function () {
            laender = Array.prototype.map.call(box.querySelectorAll('input:checked'), function (i) { return i.value; });
            B.speicherSchreib('ep-bhf-laender', laender); baueLaenderFilter(); baueLeiste();
        });
        box.addEventListener('click', function (e) {
            if (e.target.classList.contains('ep-laender-alle')) { laender = []; B.speicherSchreib('ep-bhf-laender', laender); baueLaenderFilter(); baueLeiste(); }
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
