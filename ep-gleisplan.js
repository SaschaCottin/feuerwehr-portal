/*
 * ep-gleisplan.js – Gleispläne als interaktive Karte (gleisplan.html)
 *
 * Zeigt Gleise, Weichen, Bahnsteige, Gleisnummern, Signale, Höchstgeschwindigkeit und Oberleitung
 * aus OpenRailwayMap (Daten: OpenStreetMap-Mitwirkende) über einer amtlichen bzw. OSM-Grundkarte,
 * dazu Streckennetz und Kilometermarken der DB InfraGO (WMS, CC BY 4.0).
 * Bahnhöfe und Haltepunkte kommen aus den Streckendaten (Daten_Strecken.js bzw. Liste „Strecken“).
 *
 * Aufruf: gleisplan.html?bf=KKO   (RL100; springt auf den Bahnhof)
 * Hinweis: OSM-Daten sind nicht amtlich und können unvollständig sein – im Einsatz gilt die
 * Auskunft des Notfallmanagers der DB InfraGO.
 */
var EP_GLEISPLAN = {
    start: { lat: 50.3508, lon: 7.5886, zoom: 15 },          // Koblenz Hbf
    zoomBahnhof: 17,
    // OpenRailwayMap-Kacheln ({stil}: standard, maxspeed, signals, electrification, gauge)
    orm: 'https://tiles.openrailwaymap.org/{stil}/{z}/{x}/{y}.png',
    stile: [
        { stil: 'standard',        name: 'Gleise, Weichen, Bahnsteige (OpenRailwayMap)', an: true },
        { stil: 'maxspeed',        name: 'Höchstgeschwindigkeit' },
        { stil: 'signals',         name: 'Signale und Zugsicherung' },
        { stil: 'electrification', name: 'Oberleitung / Stromsystem' }
    ],
    // Bahnhöfe im Umkreis (km) um den Startpunkt zuerst in der Liste
    umkreis: 40
};

(function () {
    'use strict';
    var G = EP_GLEISPLAN, B = window.epBahnhof, K = window.EP_BAHNHOF || {};
    var karte, markierung, stellen = [];
    function $(id) { return document.getElementById(id); }
    function esc(s) { return B ? B.esc(s) : String(s == null ? '' : s); }
    function km(a, b, c, d) {
        var r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
        return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
    }
    function zahl(s) { return parseFloat(String(s || '').replace(',', '.')); }
    function parameter(n) { var m = new RegExp('[?&]' + n + '=([^&#]*)').exec(location.search); return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''; }

    function baueKarte() {
        if (!window.L) { $('ep-gpKarte').innerHTML = '<div class="empty-message ep-bhf-warnung">Die Kartenbibliothek leaflet.js wurde nicht gefunden.</div>'; return; }
        karte = L.map('ep-gpKarte', { zoomControl: true, maxZoom: 19 }).setView([G.start.lat, G.start.lon], G.start.zoom);
        if (B && B.kartenVollbild) B.kartenVollbild(karte);
        var grund = {}, erster = null;
        (K.kacheln || [{ typ: 'xyz', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap-Mitwirkende', maxZoom: 19 }]).forEach(function (kc, i) {
            var opt = { attribution: kc.attribution || '', maxZoom: 19, maxNativeZoom: kc.maxNativeZoom || kc.maxZoom || 19 };
            var e = kc.typ === 'wms' ? L.tileLayer.wms(kc.url, Object.assign(opt, { layers: kc.layers, format: kc.format || 'image/png' })) : L.tileLayer(kc.url, opt);
            grund[/geodatenzentrum|topplus/i.test(kc.url) ? 'Amtliche Karte (BKG TopPlusOpen)' : /openstreetmap/i.test(kc.url) ? 'OpenStreetMap' : 'Karte ' + (i + 1)] = e;
            if (!erster) erster = e;
        });
        grund['Luftbild (Esri)'] = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: '© Esri, Maxar, Earthstar Geographics', maxZoom: 19 });
        grund['Grau (für Gleisplan)'] = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { attribution: '© Esri, HERE, Garmin', maxNativeZoom: 16, maxZoom: 19 });
        (grund['Grau (für Gleisplan)']).addTo(karte);
        var ueber = {};
        // OpenRailwayMap verlangt eine Herkunftsangabe (Referer) – die fehlt beim Öffnen per Doppelklick (file://).
        // Dann einen Hinweis zeigen und ersatzweise das DB-Streckennetz einschalten.
        var ormFehler = 0, hinweisGezeigt = false;
        function ormFehlt() {
            if (hinweisGezeigt || ++ormFehler < 4) return;
            hinweisGezeigt = true;
            var q = document.querySelector('#ep-gpInhalt .ep-quelle');
            if (q) q.insertAdjacentHTML('beforebegin', '<div class="ep-wn-hinweis ep-bhf-warnung">Die Gleiskarte (OpenRailwayMap) lädt hier nicht' +
                (location.protocol === 'file:' ? ' – beim Öffnen per Doppelklick fehlt die Herkunftsangabe, die der Kartendienst verlangt. Online (GitHub Pages) erscheint sie normal.' : '.') +
                ' Ersatzweise ist das DB-Streckennetz eingeschaltet; <a href="https://www.openrailwaymap.org/" target="_blank" rel="noopener">OpenRailwayMap direkt öffnen</a>.</div>');
            if (ueber['DB-Streckennetz (InfraGO)'] && !karte.hasLayer(ueber['DB-Streckennetz (InfraGO)'])) ueber['DB-Streckennetz (InfraGO)'].addTo(karte);
        }
        G.stile.forEach(function (s) {
            var e = L.tileLayer(G.orm.replace('{stil}', s.stil), { maxZoom: 19, attribution: 'Gleiskarte © <a href="https://www.openrailwaymap.org/" target="_blank" rel="noopener">OpenRailwayMap</a> (CC BY-SA), Daten © OpenStreetMap-Mitwirkende' });
            e.on('tileerror', ormFehlt);
            ueber[s.name] = e;
            if (s.an) e.addTo(karte);
        });
        if (K.dbWms) {
            ueber['DB-Streckennetz (InfraGO)'] = L.tileLayer.wms(K.dbWms, { layers: 'TN.RailwayLinkPassengers,TN.RailwayLinkCargo,TN.RailwayLinkMixed', format: 'image/png', transparent: true, opacity: 0.6, attribution: 'DB InfraGO AG (CC BY 4.0)' });
            ueber['DB-Kilometermarken'] = L.tileLayer.wms(K.dbWms, { layers: 'TN.MarkerPost', format: 'image/png', transparent: true, minZoom: 12, attribution: 'DB InfraGO AG (CC BY 4.0)' }).addTo(karte);
        }
        L.control.layers(grund, ueber, { collapsed: window.innerWidth < 900 }).addTo(karte);
        L.control.scale({ imperial: false }).addTo(karte);
        markierung = L.layerGroup().addTo(karte);
        karte.on('click', function (e) {
            var la = e.latlng.lat.toFixed(6), lo = e.latlng.lng.toFixed(6);
            L.popup().setLatLng(e.latlng).setContent('<b>' + la + ', ' + lo + '</b><br><a href="strecke.html?p=' + la + ',' + lo + '">Strecke und km bestimmen ›</a>').openOn(karte);
        });
    }

    // Bahnhöfe und Haltepunkte (eine Zeile je Betriebsstelle, nicht je Strecke)
    function baueStellen(zeilen) {
        var m = {};
        zeilen.forEach(function (z) {
            if (!/bahnhof|haltepunkt|haltestelle|^bf|^hp/i.test(z.art || '') || !z.rl100) return;
            var la = zahl(z.lat), lo = zahl(z.lon);
            if (isNaN(la) || isNaN(lo) || m[z.rl100]) return;
            m[z.rl100] = { name: z.name, rl100: z.rl100, art: z.art, lat: la, lon: lo, abstand: km(G.start.lat, G.start.lon, la, lo), strecken: [] };
        });
        zeilen.forEach(function (z) { var s = m[z.rl100]; if (s && z.streckennummer && s.strecken.indexOf(z.streckennummer) < 0) s.strecken.push(z.streckennummer); });
        return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.abstand - b.abstand; });
    }

    function liste(filter) {
        var f = B ? B.norm(filter) : String(filter || '').toLowerCase();
        var treffer = f ? stellen.filter(function (s) { return B.norm(s.name).indexOf(f) > -1 || B.norm(s.rl100) === f; }).slice(0, 60)
                        : stellen.filter(function (s) { return s.abstand <= G.umkreis; }).slice(0, 60);
        $('ep-gpListe').innerHTML = treffer.length ? treffer.map(function (s) {
            return '<a href="?bf=' + encodeURIComponent(s.rl100) + '" data-rl100="' + esc(s.rl100) + '" class="ep-gp-bf">' + esc(s.name) +
                '<small>' + esc(s.rl100) + ' · ' + Math.round(s.abstand) + ' km</small></a>';
        }).join('') : '<div class="ep-bhf-leer">Kein Bahnhof gefunden.</div>';
    }

    function zeige(rl100, verlauf) {
        var s = stellen.filter(function (x) { return x.rl100.toUpperCase() === String(rl100).toUpperCase(); })[0];
        if (!s || !karte) return false;
        karte.setView([s.lat, s.lon], G.zoomBahnhof);
        markierung.clearLayers();
        L.circleMarker([s.lat, s.lon], { radius: 9, color: '#b91c1c', weight: 3, fill: false }).addTo(markierung);
        $('ep-gpInfo').innerHTML = '<div class="card-header ep-ohne-klick">' + esc(s.name) + ' (' + esc(s.rl100) + ')</div><div class="ep-gp-info">' +
            esc(s.art) + ' · Strecke ' + esc(s.strecken.join(', ')) + ' · ' + s.lat.toFixed(5) + ', ' + s.lon.toFixed(5) +
            '<br><a href="bahnhof.html?b=' + encodeURIComponent(s.rl100) + '">Bahnhof und Tafel ›</a> · ' +
            '<a href="strecke.html?s=' + encodeURIComponent(s.strecken[0] || '') + '&amp;b=' + encodeURIComponent(s.rl100) + '">Streckenkarte ›</a> · ' +
            '<a href="https://www.openrailwaymap.org/?style=standard&amp;lat=' + s.lat + '&amp;lon=' + s.lon + '&amp;zoom=17" target="_blank" rel="noopener">OpenRailwayMap ›</a> · ' +
            '<a href="https://www.bahnhof.de/suche?query=' + encodeURIComponent(s.name) + '" target="_blank" rel="noopener">Bahnhofsplan (bahnhof.de) ›</a></div>';
        Array.prototype.forEach.call(document.querySelectorAll('.ep-gp-bf'), function (a) { a.classList.toggle('aktiv', a.getAttribute('data-rl100') === s.rl100); });
        if (verlauf && history.replaceState) history.replaceState(null, '', '?bf=' + encodeURIComponent(s.rl100));
        return true;
    }

    function start() {
        if (!$('ep-gpKarte')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); if (B && B.navAktiv) B.navAktiv(); }
        baueKarte();
        $('ep-gpListe').innerHTML = '<div class="ep-bhf-leer">Bahnhöfe werden geladen …</div>';
        (B ? B.ladeStrecken() : Promise.reject(new Error('ep-bahnhoefe.js fehlt'))).then(function (z) {
            stellen = baueStellen(z);
            liste('');
            zeige(parameter('bf') || parameter('b'), false);
        }).catch(function (e) {
            $('ep-gpListe').innerHTML = '<div class="ep-bhf-leer">Bahnhofsliste nicht verfügbar (' + esc(e.message || e) + '). Die Karte funktioniert trotzdem.</div>';
        });
        $('ep-gpFilter').addEventListener('input', function () { liste(this.value); });
        $('ep-gpListe').addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('a[data-rl100]');
            if (!a) return;
            e.preventDefault();
            zeige(a.getAttribute('data-rl100'), true);
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
