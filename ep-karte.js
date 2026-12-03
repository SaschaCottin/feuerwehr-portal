/*
 * ep-karte.js – Einsatzkarte (karte.html)
 *
 * Einbindung im <head> von karte.html NACH ep-sp-listen.js, ep-menue.js und leaflet.js.
 *
 * Kartenebenen (alle öffentlich, ohne Anmeldung, für Browserabrufe freigegeben):
 *   - Grundkarte: OpenStreetMap
 *   - Deutscher Wetterdienst (Kartendienst maps.dwd.de, WMS): Niederschlagsradar, Blitzdichte,
 *     amtliche Unwetterwarnungen je Gemeinde
 *   - OpenStreetMap-Daten über die Overpass-Schnittstelle: Hydranten, Löschwasserentnahmestellen,
 *     Feuerwachen, Krankenhäuser mit Notaufnahme. Geladen wird jeweils nur der sichtbare Ausschnitt;
 *     Hydranten und Löschwasser erst ab einer Mindest-Zoomstufe (sonst zu viele Punkte).
 *     Hinweis: OSM-Daten werden ehrenamtlich gepflegt und sind nicht vollständig – kein Ersatz für
 *     amtliche Hydrantenpläne.
 *   - Hydranten der Vereinigten Wasserwerke Mittelrhein (VWM, betreut von Energienetze Mittelrhein enm):
 *     öffentlicher ArcGIS-Dienst „Hydranten VWM“ (Art, Nennweite, Nummer), ebenfalls nur der sichtbare
 *     Ausschnitt ab Mindest-Zoomstufe. Weitere ArcGIS-Punktdienste lassen sich unter arcgis.ebenen ergänzen.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_KARTE = {
    mitte: [50.3569, 7.5890],   // Koblenz
    zoom: 11,

    grundkarte: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap-Mitwirkende', maxZoom: 19 },

    // DWD-Kartendienst (WMS); sichtbar: true = beim Öffnen eingeschaltet
    dwd: {
        url: 'https://maps.dwd.de/geoserver/dwd/wms',
        ebenen: [
            { name: 'Niederschlagsradar', layer: 'dwd:Niederschlagsradar', deckkraft: 0.6, sichtbar: true },
            { name: 'Blitzdichte',        layer: 'dwd:Blitzdichte',        deckkraft: 0.7, sichtbar: false },
            { name: 'Unwetterwarnungen (Gemeinden)', layer: 'dwd:Warnungen_Gemeinden', deckkraft: 0.45, sichtbar: false }
        ],
        attribution: 'Wetter: © Deutscher Wetterdienst'
    },

    // Weitere Kartendienste (WMS); heute: true = Tageswert von heute anfordern (Parameter time)
    weitereWms: [
        { name: 'Feuerwetter-Index (EFFIS)', url: 'https://maps.effis.emergency.copernicus.eu/effis', layer: 'mf010.fwi',
          deckkraft: 0.45, sichtbar: false, heute: true, attribution: 'Feuerwetter: EFFIS / Copernicus' },
        { name: 'Drohnen-Geozonen (DFS dipul)', url: 'https://uas-betrieb.de/geoservices/dipul/wms',
          layer: 'kontrollzonen,flughaefen,flugplaetze,flugbeschraenkungsgebiete,temporaere_betriebseinschraenkungen,krankenhaeuser,industrieanlagen,kraftwerke,justizvollzugsanstalten,militaerische_anlagen',
          deckkraft: 0.5, sichtbar: false, attribution: 'Geozonen: © DFS, BKG (dipul)' }
    ],

    // Weitere Kachel-Ebenen (XYZ, {z}/{x}/{y}) – z. B. Gleiskarte
    weitereXyz: [
        { name: 'Gleiskarte (OpenRailwayMap)', url: 'https://tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png', deckkraft: 0.9, sichtbar: false,
          attribution: 'Gleise: © OpenRailwayMap (CC BY-SA)' }
    ],

    // Tägliche Kopie der OpenStreetMap-Objekte (Daten_OSM.js, erzeugt von werkzeuge/osm/hole_osm.py per GitHub Action).
    // Ebenen mit "datei" werden daraus gezeigt; fehlt die Datei, wird live über Overpass abgefragt.

    // OpenStreetMap-Objekte (Overpass); abZoom = erst ab dieser Zoomstufe laden
    overpass: {
        // Server der Reihe nach probiert (überlastete Server antworten mit Fehler oder "remark")
        api: ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
              'https://overpass.kumi.systems/api/interpreter'],
        ebenen: [
            { name: 'Feuerwachen',  filter: ['nwr["amenity"="fire_station"]'], datei: 'fw', farbe: '#b71c1c', kuerzel: 'FW', abZoom: 9,  sichtbar: true },
            { name: 'Krankenhäuser (Notaufnahme)', filter: ['nwr["amenity"="hospital"]["emergency"="yes"]', 'nwr["healthcare"="hospital"]["emergency"="yes"]'], datei: 'kh', farbe: '#1d4ed8', kuerzel: 'H', abZoom: 9, sichtbar: true },
            { name: 'Löschwasser (Brunnen, Teiche, Saugstellen)', filter: ['nwr["emergency"~"^(water_tank|suction_point|fire_water_pond|fire_well)$"]'], datei: 'lw', farbe: '#0891b2', kuerzel: 'W', abZoom: 13, sichtbar: true },
            { name: 'Rettungspunkte (Wald)', filter: ['node["highway"="emergency_access_point"]'], datei: 'rp', farbe: '#15803d', kuerzel: 'RP', abZoom: 11, sichtbar: false },
            { name: 'Flugplätze und Hubschrauberlandeplätze', filter: ['nwr["aeroway"~"^(aerodrome|heliport|helipad)$"]'], datei: 'lf', farbe: '#7c3aed', kuerzel: 'HS', abZoom: 9, sichtbar: false },
            { name: 'Hydranten (OpenStreetMap)', filter: ['node["emergency"="fire_hydrant"]'], farbe: '#dc2626', punkt: true, abZoom: 15, sichtbar: false }
        ],
        attribution: 'Objekte: © OpenStreetMap-Mitwirkende (ODbL)',
        zeitlimit: 30
    },

    // Punktdaten aus öffentlichen ArcGIS-Diensten (FeatureServer-Layer); felder: Feldname -> Beschriftung im Popup
    arcgis: {
        ebenen: [
            { name: 'Hydranten VWM / enm', url: 'https://services6.arcgis.com/Saq3s6N8xUKDOb8W/arcgis/rest/services/Hydranten_VWM/FeatureServer/0',
              titel: 'BART', felder: { BART: 'Art', DN: 'Nennweite (DN)', NRNEU: 'Nummer' },
              farbe: '#1565c0', punkt: true, abZoom: 14, sichtbar: true,
              attribution: 'Hydranten: Vereinigte Wasserwerke Mittelrhein / Energienetze Mittelrhein' }
        ],
        zeitlimit: 30
    },

    // Wetterebenen automatisch neu laden, in Sekunden (0 = aus)
    aktualisieren: 300
};

(function () {
    'use strict';

    var K = window.EP_KARTE;
    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }

    var karte, dwdEbenen = [], osmEbenen = [], agsEbenen = [], ladeTimer = null, abfrageNr = 0, overpassNr = 0;

    // -----------------------------------------------------------------
    // Overpass: Objekte im sichtbaren Ausschnitt
    // -----------------------------------------------------------------
    function overpass(abfrage) {
        var liste = K.overpass.api, folge = liste.map(function (x, i) { return i; });
        folge = [overpassNr].concat(folge.filter(function (i) { return i !== overpassNr; }));
        function versuch(k, letzter) {
            if (k >= folge.length) return Promise.reject(letzter || new Error('nicht erreichbar'));
            var i = folge[k];
            var ctrl = window.AbortController ? new AbortController() : null;
            var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, (K.overpass.zeitlimit || 30) * 1000) : null;
            return fetch(liste[i], {
                method: 'POST', body: 'data=' + encodeURIComponent(abfrage),
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                signal: ctrl ? ctrl.signal : undefined
            }).then(function (r) {
                if (timer) clearTimeout(timer);
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json().then(null, function () { throw new Error('keine gültige Antwort'); });
            }).then(function (d) {
                // Überlastung/Zeitüberschreitung meldet Overpass als "remark" ohne Ergebnisse
                if (!d || !Array.isArray(d.elements) || (d.remark && /error|timeout|runtime/i.test(d.remark) && !d.elements.length)) {
                    throw new Error(d && d.remark ? 'Server überlastet' : 'ungültige Antwort');
                }
                overpassNr = i; return d;
            }).then(null, function (e) {
                if (timer) clearTimeout(timer);
                return versuch(k + 1, e && e.name === 'AbortError' ? new Error('Zeitüberschreitung') : e);
            });
        }
        return versuch(0);
    }

    var TAGNAMEN = {
        'fire_hydrant:type': 'Art', 'fire_hydrant:position': 'Lage', 'fire_hydrant:diameter': 'Nennweite',
        'fire_hydrant:pressure': 'Druck', 'flow_rate': 'Durchfluss', 'water_volume': 'Volumen', 'ref': 'Nummer',
        'operator': 'Betreiber', 'water_source': 'Wasserquelle', 'emergency': 'Art', 'name': 'Name',
        'emergency_access_point:ref': 'Rettungspunkt-Nr.', 'description': 'Beschreibung',
        'addr:street': 'Straße', 'addr:housenumber': 'Hausnr.', 'addr:city': 'Ort', 'phone': 'Telefon', 'website': 'Webseite'
    };
    var WERTE = { pillar: 'Überflurhydrant', underground: 'Unterflurhydrant', wall: 'Wandhydrant', pipe: 'Steigleitung',
                  sidewalk: 'Gehweg', lane: 'Fahrbahn', parking_lot: 'Parkplatz', green: 'Grünfläche',
                  water_tank: 'Löschwasserbehälter', suction_point: 'Saugstelle', fire_water_pond: 'Löschteich', fire_well: 'Löschbrunnen' };

    function popup(e, el) {
        var t = el.tags || {}, zeilen = [];
        Object.keys(TAGNAMEN).forEach(function (k) {
            if (t[k] && k !== 'name') zeilen.push('<tr><td>' + esc(TAGNAMEN[k]) + '</td><td>' + esc(WERTE[t[k]] || t[k]) + '</td></tr>');
        });
        return '<b>' + esc(t.name || e.name.replace(/\s*\(.*\)$/, '').replace(/en$/, '')) + '</b>' +
            (zeilen.length ? '<table class="ep-kt-tags">' + zeilen.join('') + '</table>' : '') +
            (el.type ? '<div class="ep-kt-osm"><a href="https://www.openstreetmap.org/' + esc(el.type) + '/' + esc(el.id) + '" target="_blank" rel="noopener">in OpenStreetMap ansehen</a></div>' : '');
    }

    function marker(e, el, lat, lon) {
        if (e.punkt) {
            return L.circleMarker([lat, lon], { radius: 5, color: '#ffffff', weight: 1.5, fillColor: e.farbe, fillOpacity: 1 });
        }
        return L.marker([lat, lon], { icon: L.divIcon({
            className: 'ep-kt-symbol', iconSize: [24, 24], iconAnchor: [12, 12],
            html: '<span style="background:' + e.farbe + '">' + esc(e.kuerzel) + '</span>'
        }) });
    }

    // -----------------------------------------------------------------
    // ArcGIS-Punktdienste (z. B. Hydranten VWM/enm): sichtbarer Ausschnitt
    // -----------------------------------------------------------------
    function ladeArcgis(e, b, bbox) {
        var nr = e.nr = (e.nr || 0) + 1;
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, (K.arcgis.zeitlimit || 30) * 1000) : null;
        var q = e.url + '/query?f=json&where=1%3D1&outFields=' + encodeURIComponent(Object.keys(e.felder).join(',')) +
            '&geometry=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(function (x) { return x.toFixed(5); }).join(',') +
            '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&returnGeometry=true';
        e.anzahl = null; e.fehler = null; zeigeStatus();
        fetch(q, { signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (d) {
            if (timer) clearTimeout(timer);
            if (nr !== e.nr) return;
            if (!d || d.error || !Array.isArray(d.features)) throw new Error(d && d.error && d.error.message || 'ungültige Antwort');
            e.gruppe.clearLayers(); e.bbox = bbox; e.anzahl = 0; e.mehr = !!d.exceededTransferLimit;
            d.features.forEach(function (f) {
                var g = f.geometry, a = f.attributes || {};
                if (!g || g.x == null || g.y == null) return;
                var zeilen = Object.keys(e.felder).filter(function (k) { return a[k] != null && a[k] !== '' && k !== e.titel; }).map(function (k) {
                    return '<tr><td>' + esc(e.felder[k]) + '</td><td>' + esc(a[k]) + '</td></tr>';
                });
                marker(e, null, g.y, g.x).bindPopup('<b>' + esc(a[e.titel] || e.name) + '</b>' +
                    (zeilen.length ? '<table class="ep-kt-tags">' + zeilen.join('') + '</table>' : '') +
                    '<div class="ep-kt-osm">Quelle: ' + esc(e.attribution) + '</div>').addTo(e.gruppe);
                e.anzahl++;
            });
            zeigeStatus();
        }).then(null, function (err) {
            if (timer) clearTimeout(timer);
            if (nr !== e.nr) return;
            e.fehler = err && err.name === 'AbortError' ? 'Zeitüberschreitung' : (err && err.message) || 'Fehler';
            zeigeStatus();
        });
    }

    function ladeObjekte() {
        var z = karte.getZoom(), b = karte.getBounds();
        var bbox = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(function (x) { return x.toFixed(4); }).join(',');
        var aktiv = osmEbenen.filter(function (e) { return karte.hasLayer(e.gruppe); });
        osmEbenen.concat(agsEbenen).forEach(function (e) { if (z < e.abZoom) { e.gruppe.clearLayers(); e.bbox = null; } });
        agsEbenen.forEach(function (e) {
            if (karte.hasLayer(e.gruppe) && z >= e.abZoom && e.bbox !== bbox) ladeArcgis(e, b, bbox);
        });
        var laden = aktiv.filter(function (e) { return z >= e.abZoom && e.bbox !== bbox; });
        // Ebenen aus der täglichen Kopie (Daten_OSM.js): ohne Serverabfrage zeichnen
        var kopie = window.epOsmDaten && window.epOsmDaten.ebenen;
        laden = laden.filter(function (e) {
            var liste = kopie && e.datei && kopie[e.datei];
            if (!liste) return true;
            e.gruppe.clearLayers(); e.bbox = bbox; e.anzahl = 0; e.fehler = null;
            liste.forEach(function (x) {
                if (!b.contains([x[0], x[1]])) return;
                var typ = { n: 'node', w: 'way', r: 'relation' }[String(x[3] || '').charAt(0)];
                marker(e, null, x[0], x[1]).bindPopup(popup(e, { tags: x[2] || {}, type: typ, id: String(x[3] || '').slice(1) })).addTo(e.gruppe);
                e.anzahl++;
            });
            return false;
        });
        zeigeStatus();
        if (!laden.length) return;
        var nr = ++abfrageNr;
        var teile = [];
        laden.forEach(function (e) { e.filter.forEach(function (f) { teile.push(f + '(' + bbox + ');'); }); });
        $('ep-ktStatus').textContent = 'Lade ' + laden.map(function (e) { return e.name.replace(/\s*\(.*\)$/, ''); }).join(', ') + ' …';
        overpass('[out:json][timeout:25];(' + teile.join('') + ');out center tags;').then(function (d) {
            if (nr !== abfrageNr) return;
            var el = (d && d.elements) || [];
            laden.forEach(function (e) {
                e.gruppe.clearLayers(); e.bbox = bbox; e.anzahl = 0; e.fehler = null;
                el.forEach(function (x) {
                    var t = x.tags || {};
                    var passt = e.filter.some(function (f) {
                        var m = f.match(/\["([^"]+)"(=|~)"([^"]+)"\]/g) || [];
                        return m.every(function (b) {
                            var p = b.match(/\["([^"]+)"(=|~)"([^"]+)"\]/);
                            return p[2] === '=' ? t[p[1]] === p[3] : new RegExp(p[3]).test(t[p[1]] || '');
                        });
                    });
                    if (!passt) return;
                    var lat = x.lat != null ? x.lat : x.center && x.center.lat, lon = x.lon != null ? x.lon : x.center && x.center.lon;
                    if (lat == null || lon == null) return;
                    marker(e, x, lat, lon).bindPopup(popup(e, x)).addTo(e.gruppe);
                    e.anzahl++;
                });
            });
            zeigeStatus();
        }, function (err) {
            if (nr !== abfrageNr) return;
            laden.forEach(function (e) { e.fehler = err.message; });
            zeigeStatus();
        });
    }

    function zeigeStatus() {
        var z = karte.getZoom();
        var stand = window.epOsmDaten && window.epOsmDaten.stand;
        $('ep-ktStatus').innerHTML = (stand ? '<span class="ep-kt-info ep-wn-meta">OpenStreetMap-Stand: ' + esc(stand) + '</span>' : '') + osmEbenen.concat(agsEbenen).filter(function (e) { return karte.hasLayer(e.gruppe); }).map(function (e) {
            var n = e.name.replace(/\s*\(.*\)$/, '');
            if (e.fehler && z >= e.abZoom) return '<span class="ep-kt-info ep-wn-fehlertext">' + esc(n) + ': nicht abrufbar (' + esc(e.fehler) + (e.filter ? ', OpenStreetMap-Server gestört' : '') + ')</span>';
            return z < e.abZoom
                ? '<span class="ep-kt-info">' + esc(n) + ': ab Zoomstufe ' + e.abZoom + ' (näher heranzoomen)</span>'
                : '<span class="ep-kt-info"><span class="ep-kt-farbe" style="background:' + e.farbe + '"></span>' + esc(n) + ': ' +
                  (e.anzahl == null ? '…' : e.anzahl + (e.mehr ? '+ (Ausschnitt verkleinern)' : '')) + '</span>';
        }).join('');
    }

    // -----------------------------------------------------------------
    // Wetterebenen (DWD) neu laden
    // -----------------------------------------------------------------
    function aktualisiereWetter() {
        dwdEbenen.forEach(function (w) { w.setParams({ _t: Date.now() }); });
        var d = new Date();
        $('ep-ktStand').textContent = 'Wetter Stand ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)karte\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-ktKarte')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        if (!window.L) {
            $('ep-ktKarte').innerHTML = '<div class="ep-wn-leer ep-wn-fehlertext">Die Kartenbibliothek (leaflet.js) wurde nicht geladen.</div>';
            return;
        }
        // Ausschnitt aus der Adresse (#zoom/breite/länge), z. B. karte.html#16/50.3597/7.6035
        var h = (location.hash || '').match(/^#(\d{1,2})\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
        karte = L.map('ep-ktKarte', { zoomControl: true }).setView(h ? [+h[2], +h[3]] : K.mitte, h ? +h[1] : K.zoom);
        karte.on('moveend', function () {
            var c = karte.getCenter();
            try { history.replaceState(null, '', '#' + karte.getZoom() + '/' + c.lat.toFixed(4) + '/' + c.lng.toFixed(4)); } catch (e) {}
        });
        L.tileLayer(K.grundkarte.url, { attribution: K.grundkarte.attribution, maxZoom: K.grundkarte.maxZoom || 19 }).addTo(karte);

        var auswahl = {};
        K.dwd.ebenen.forEach(function (w) {
            var e = L.tileLayer.wms(K.dwd.url, { layers: w.layer, format: 'image/png', transparent: true, opacity: w.deckkraft,
                                                 attribution: K.dwd.attribution, maxZoom: 19 });
            dwdEbenen.push(e);
            auswahl['Wetter: ' + w.name] = e;
            if (w.sichtbar) e.addTo(karte);
        });
        var heute = new Date(), heuteIso = heute.getFullYear() + '-' + zwei(heute.getMonth() + 1) + '-' + zwei(heute.getDate());
        (K.weitereWms || []).forEach(function (w) {
            var opt = { layers: w.layer, format: 'image/png', transparent: true, opacity: w.deckkraft, attribution: w.attribution, maxZoom: 19 };
            if (w.heute) opt.time = heuteIso;
            var e = L.tileLayer.wms(w.url, opt);
            auswahl[w.name] = e;
            if (w.sichtbar) e.addTo(karte);
        });
        (K.weitereXyz || []).forEach(function (w) {
            var e = L.tileLayer(w.url, { opacity: w.deckkraft, attribution: w.attribution, maxZoom: 19 });
            auswahl[w.name] = e;
            if (w.sichtbar) e.addTo(karte);
        });
        K.overpass.ebenen.forEach(function (w) {
            var e = { name: w.name, filter: w.filter, datei: w.datei, farbe: w.farbe, kuerzel: w.kuerzel, punkt: w.punkt, abZoom: w.abZoom,
                      gruppe: L.layerGroup(), bbox: null, anzahl: null };
            osmEbenen.push(e);
            auswahl['<span class="ep-kt-farbe" style="background:' + w.farbe + '"></span>' + esc(w.name)] = e.gruppe;
            if (w.sichtbar) e.gruppe.addTo(karte);
        });
        (K.arcgis && K.arcgis.ebenen || []).forEach(function (w) {
            var e = { name: w.name, url: w.url, titel: w.titel, felder: w.felder, farbe: w.farbe, punkt: w.punkt, abZoom: w.abZoom,
                      attribution: w.attribution, gruppe: L.layerGroup(), bbox: null, anzahl: null };
            agsEbenen.push(e);
            auswahl['<span class="ep-kt-farbe" style="background:' + w.farbe + '"></span>' + esc(w.name)] = e.gruppe;
            if (w.sichtbar) e.gruppe.addTo(karte);
            if (w.attribution) karte.attributionControl.addAttribution(w.attribution);
        });
        karte.attributionControl.addAttribution(K.overpass.attribution);
        L.control.layers(null, auswahl, { collapsed: false }).addTo(karte);
        L.control.scale({ imperial: false }).addTo(karte);

        function spaeter() { clearTimeout(ladeTimer); ladeTimer = setTimeout(ladeObjekte, 500); }
        karte.on('moveend', spaeter);
        karte.on('overlayadd overlayremove', spaeter);
        ladeObjekte();

        $('ep-ktNeuLaden').addEventListener('click', function () {
            aktualisiereWetter();
            osmEbenen.concat(agsEbenen).forEach(function (e) { e.bbox = null; });
            ladeObjekte();
        });
        $('ep-ktStandort').addEventListener('click', function () {
            karte.locate({ setView: true, maxZoom: 16 });
        });
        karte.on('locationerror', function () { $('ep-ktStatus').innerHTML = '<span class="ep-wn-fehlertext">Standort nicht verfügbar.</span>'; });
        aktualisiereWetter();
        if (K.aktualisieren > 0) setInterval(function () { if (!document.hidden) aktualisiereWetter(); }, K.aktualisieren * 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
