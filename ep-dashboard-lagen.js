/*
 * ep-dashboard-lagen.js – Lagefeld-Dashboards Hochwasser, Waldbrand und Verkehr
 *   dashboard-hochwasser.html, dashboard-waldbrand.html, dashboard-verkehr.html
 *
 * Baut auf ep-dashboard.js auf (Kacheln, Diagramme, Karte, Uhr, Vollbild) und ergänzt je Lagefeld
 * eigene Kennzahlen und Grafiken. Welche Seite gemeint ist, steht in <main data-lage="…">.
 * Orte, Pegel und Filter unten in EP_DB_LAGEN anpassen.
 */
var EP_DB_LAGEN = {
    hochwasser: {
        // Bundeswasserstraßen (PEGELONLINE): Gewässer und die Pegel, die als Band gezeigt werden (Name wie bei PEGELONLINE)
        gewaesser: ['RHEIN', 'MOSEL', 'LAHN'],
        hauptpegel: ['MAINZ', 'KOBLENZ', 'ANDERNACH', 'BONN', 'Trier UP', 'Cochem', 'Kalkofen neu', 'Leun neu'],
        moselPegel: 'Cochem',
        // Niederschlag in den Einzugsgebieten (Open-Meteo)
        regenOrte: [
            { name: 'Koblenz', lat: 50.3569, lon: 7.5890 },
            { name: 'Eifel (Adenau)', lat: 50.383, lon: 6.933 },
            { name: 'Hunsrück (Kastellaun)', lat: 50.069, lon: 7.441 },
            { name: 'Westerwald (Westerburg)', lat: 50.558, lon: 7.973 },
            { name: 'Mosel (Cochem)', lat: 50.147, lon: 7.167 }
        ],
        dwdFilter: /REGEN|TAUWETTER|SCHNEESCHMELZE|HOCHWASSER|UNWETTER/i,
        ninaFilter: function (m) { return /^lhp/i.test(m.id || '') || /hochwasser|überflut|pegel/i.test(m.titel || ''); }
    },
    waldbrand: {
        // Orte für die Feuerwetter-Übersicht (EFFIS) – Wälder rund um Koblenz
        orte: [
            { name: 'Koblenz', lat: 50.3569, lon: 7.5890 },
            { name: 'Koblenzer Stadtwald', lat: 50.318, lon: 7.548 },
            { name: 'Eifel (Mayen)', lat: 50.33, lon: 7.22 },
            { name: 'Hunsrück (Emmelshausen)', lat: 50.155, lon: 7.556 },
            { name: 'Westerwald (Montabaur)', lat: 50.437, lon: 7.826 },
            { name: 'Taunus (Nastätten)', lat: 50.199, lon: 7.857 },
            { name: 'Ahrtal (Altenahr)', lat: 50.517, lon: 6.989 }
        ],
        tage: 6,
        dwdFilter: /HITZE|STURM|ORKAN|GEWITTER|WIND|TROCKEN/i,
        ninaFilter: function (m) { return /brand|feuer|rauch|waldbrand/i.test(m.titel || ''); }
    },
    verkehr: {
        schifffahrtPegel: 'KAUB',     // Rhein-Engstelle: maßgeblich für die Schifffahrt
        niedrigwasser: 80,             // cm – darunter eingeschränkte Schifffahrt (Richtwert)
        dwdFilter: /GLÄTTE|GLATTEIS|FROST|NEBEL|SCHNEE|STURM|ORKAN|GEWITTER|STARKREGEN|HAGEL/i,
        ninaFilter: function (m) { return /^pol/i.test(m.id || '') || /verkehr|unfall|sperr|stau/i.test(m.titel || ''); }
    }
};

(function () {
    'use strict';
    var B = window.epDb = window.epDb || {};
    B.zusatz = B.zusatz || []; B.start = B.start || [];
    var PEGEL_API = 'https://www.pegelonline.wsv.de/webservices/rest-api/v2';
    var METEO = 'https://api.open-meteo.com/v1/forecast';

    function lage() { var m = document.querySelector('main.ep-db'); return m ? m.getAttribute('data-lage') : ''; }
    function zahl(x, st) { return x == null || isNaN(x) ? '–' : (+x).toFixed(st || 0).replace('.', ','); }
    function datum(d) { return d.getFullYear() + '-' + B.zwei(d.getMonth() + 1) + '-' + B.zwei(d.getDate()); }
    function seit(iso) {
        var m = Math.round((Date.now() - new Date(iso)) / 6e4);
        if (isNaN(m)) return '';
        if (m < 0) return 'ab ' + new Date(iso).toLocaleDateString('de-DE');
        return m < 60 ? 'seit ' + m + ' min' : m < 1440 ? 'seit ' + Math.round(m / 60) + ' h' : 'seit ' + Math.round(m / 1440) + ' Tagen';
    }
    function pegelApi() { return (window.EP_LAGEBILD && EP_LAGEBILD.pegel && EP_LAGEBILD.pegel.api) || [PEGEL_API]; }

    // Gruppierte Balken (SVG): labels je Gruppe, reihen [{ name, farbe, werte:[], farben:[] }]
    function balken(labels, reihen, o) {
        o = o || {};
        var W = 600, H = o.hoehe || 170, l = 34, r = 8, ob = 14, u = 24, n = labels.length;
        var max = o.min || 1;
        reihen.forEach(function (s) { s.werte.forEach(function (v) { if (v > max) max = v; }); });
        max *= 1.1;
        var gw = (W - l - r) / n, bw = Math.max(2, gw * 0.78 / reihen.length);
        function y(v) { return ob + (1 - v / max) * (H - ob - u); }
        var s = '<svg class="ep-db-diagramm" viewBox="0 0 ' + W + ' ' + H + '" style="height:' + H + 'px" preserveAspectRatio="none">';
        for (var k = 0; k <= 3; k++) {
            var v = max * k / 3;
            s += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="gitter"/><text x="' + (l - 4) + '" y="' + (y(v) + 3).toFixed(1) + '" text-anchor="end" class="achse">' + zahl(v, max < 6 ? 1 : 0) + '</text>';
        }
        if (o.heute != null) {
            var xh = l + o.heute * gw;
            s += '<rect x="' + xh.toFixed(1) + '" y="' + ob + '" width="' + (W - r - xh).toFixed(1) + '" height="' + (H - ob - u) + '" fill="#ffffff" opacity=".035"/>' +
                 '<line x1="' + xh.toFixed(1) + '" x2="' + xh.toFixed(1) + '" y1="' + (ob - 6) + '" y2="' + (H - u) + '" class="jetzt"/><text x="' + (xh + 3).toFixed(1) + '" y="' + (ob - 3) + '" class="achse">Vorhersage ›</text>';
        }
        labels.forEach(function (lab, i) {
            var x0 = l + i * gw + gw * 0.11;
            reihen.forEach(function (sr, j) {
                var v = sr.werte[i];
                if (v == null || v <= 0) return;
                var hh = H - u - y(v);
                s += '<rect x="' + (x0 + j * bw).toFixed(1) + '" y="' + y(v).toFixed(1) + '" width="' + (bw - 1).toFixed(1) + '" height="' + Math.max(1, hh).toFixed(1) + '" fill="' + ((sr.farben && sr.farben[i]) || sr.farbe) + '" rx="1"><title>' + B.esc(sr.name + ' ' + lab + ': ' + zahl(v, 1) + ' ' + (o.einheit || '')) + '</title></rect>';
            });
            if (!o.labelJe || i % o.labelJe === 0 || i === n - 1) s += '<text x="' + (l + i * gw + gw / 2).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" class="achse">' + B.esc(lab) + '</text>';
        });
        return s + '</svg>';
    }
    function legende(reihen) {
        return '<div class="ep-db-legende">' + reihen.map(function (r) { return '<span><i class="ep-db-farbe" style="background:' + r.farbe + '"></i>' + B.esc(r.name) + '</span>'; }).join('') + '</div>';
    }
    function tagLabel(d, i, heuteIdx) { return i === heuteIdx ? 'heute' : B.WT[d.getDay()] + ' ' + d.getDate() + '.'; }

    // UTM Zone 32 (ETRS89) -> geografische Koordinaten (für die Landespegel des LfU)
    function utm32(E, N) {
        var a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2), x = E - 500000;
        var mu = N / k0 / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
        var e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
        var p = mu + (3 * e1 / 2 - 27 * Math.pow(e1, 3) / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * Math.pow(e1, 4) / 32) * Math.sin(4 * mu) + (151 * Math.pow(e1, 3) / 96) * Math.sin(6 * mu);
        var sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p);
        var N1 = a / Math.sqrt(1 - e2 * sp * sp), T1 = tp * tp, C1 = ep2 * cp * cp, R1 = a * (1 - e2) / Math.pow(1 - e2 * sp * sp, 1.5), D = x / (N1 * k0);
        var lat = p - (N1 * tp / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4) / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6) / 720);
        var lon = (D - (1 + 2 * T1 + C1) * Math.pow(D, 3) / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5) / 120) / cp;
        return [lat * 180 / Math.PI, 9 + lon * 180 / Math.PI];
    }

    // =================================================================
    // HOCHWASSER
    // =================================================================
    var LAGE_FARBE = { low: '#38bdf8', normal: '#22c55e', high: '#ef4444' };
    var LAGE_TEXT = { low: 'unter Mittelniedrigwasser', normal: 'normal', high: 'über Mittelhochwasser' };
    var pegelEbene = null;

    function hwBund() {
        var H = EP_DB_LAGEN.hochwasser;
        return B.aus(pegelApi(), '/stations.json?waters=' + encodeURIComponent(H.gewaesser.join(',')) + '&includeTimeseries=true&includeCurrentMeasurement=true&includeCharacteristicValues=true')
            .then(function (st) {
                var liste = (st || []).map(function (s) {
                    var w = (s.timeseries || []).filter(function (t) { return t.shortname === 'W'; })[0], c = w && w.currentMeasurement;
                    if (!c) return null;
                    var cv = {}; (w.characteristicValues || []).forEach(function (x) { cv[x.shortname] = x.value; });
                    return { uuid: s.uuid, name: s.shortname, langname: s.longname, fluss: (s.water && s.water.shortname) || '', lat: s.latitude, lon: s.longitude,
                             wert: c.value, zeit: c.timestamp, lage: c.stateMnwMhw, hsw: c.stateNswHsw, cv: cv };
                }).filter(Boolean);
                var hoch = liste.filter(function (s) { return s.lage === 'high'; }), niedrig = liste.filter(function (s) { return s.lage === 'low'; });
                B.kachel('ep-hwBund', {
                    wert: hoch.length + '<small> von ' + liste.length + '</small>', stufe: hoch.length ? 'hoch' : 'ok',
                    grafik: B.stufenBalken([['hoch', hoch.length, 'hoch'], ['normal', liste.length - hoch.length - niedrig.length, 'ok'], ['niedrig', niedrig.length, 'blau']]),
                    info: 'Pegel über Mittelhochwasser (MHW)<br>' + niedrig.length + ' unter Mittelniedrigwasser'
                });
                var mosel = liste.filter(function (s) { return s.name.toLowerCase() === H.moselPegel.toLowerCase(); })[0];
                // Pegelband + Verlauf der Hauptpegel
                var haupt = H.hauptpegel.map(function (n) { return liste.filter(function (s) { return s.name.toLowerCase() === n.toLowerCase(); })[0]; }).filter(Boolean);
                return Promise.all(haupt.map(function (s) {
                    return B.aus(pegelApi(), '/stations/' + s.uuid + '/W/measurements.json?start=P2D').then(function (m) {
                        s.verlauf = (m || []).map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value }; });
                    }, function () { s.verlauf = []; });
                })).then(function () {
                    zeichneBand(haupt);
                    if (mosel) {
                        var v = mosel.verlauf || [], alt = v.filter(function (p) { return p.t <= Date.now() - 864e5; }).pop(), diff = alt ? mosel.wert - alt.w : null;
                        B.kachel('ep-hwMosel', { wert: zahl(mosel.wert) + '<small> cm</small>', stufe: mosel.lage === 'high' ? 'hoch' : 'ok',
                            grafik: B.spark([{ punkte: v, farbe: '#60a5fa' }], { minSpanne: 20 }),
                            info: (diff != null ? (diff > 0 ? '↗ +' : diff < 0 ? '↘ ' : '→ ') + zahl(diff) + ' cm in 24 h · ' : '') + (LAGE_TEXT[mosel.lage] || '') + (mosel.cv.MHW ? '<br>MHW ' + mosel.cv.MHW + ' cm' : '') });
                    }
                    zeichnePegelKarte(liste);
                });
            }).then(null, function (e) { B.fehlerKachel('ep-hwBund', e); B.fehlerKachel('ep-hwMosel', e); B.$('ep-hwBand').innerHTML = '<div class="ep-db-leer">PEGELONLINE nicht abrufbar.</div>'; });
    }
    function zeichneBand(haupt) {
        B.$('ep-hwBand').innerHTML = '<div class="ep-db-band-kopf"><span>Pegel</span><span>Stand</span><span>MNW ··· MW ··· MHW</span><span>48 h</span></div>' + haupt.map(function (s) {
            var cv = s.cv, lo = Math.min(cv.MNW || s.wert, s.wert) * 0.85, hi = Math.max((cv.MHW || s.wert) * 1.12, s.wert * 1.05);
            function p(v) { return ((v - lo) / (hi - lo) * 100).toFixed(1); }
            var zonen = cv.MNW && cv.MHW ? '<i class="z-niedrig" style="left:0;width:' + p(cv.MNW) + '%"></i><i class="z-normal" style="left:' + p(cv.MNW) + '%;width:' + (p(cv.MHW) - p(cv.MNW)).toFixed(1) + '%"></i><i class="z-hoch" style="left:' + p(cv.MHW) + '%;right:0"></i>' : '';
            var mw = cv.MW ? '<i class="mw" style="left:' + p(cv.MW) + '%" title="Mittelwasser ' + cv.MW + ' cm"></i>' : '';
            var v = s.verlauf || [], alt = v.filter(function (q) { return q.t <= Date.now() - 864e5; }).pop(), diff = alt ? s.wert - alt.w : null;
            return '<div class="ep-db-band-zeile"><span class="n"><b>' + B.esc(s.name.replace(/ (UP|neu)$/i, '')) + '</b><small>' + B.esc(s.fluss.charAt(0) + s.fluss.slice(1).toLowerCase()) + '</small></span>' +
                '<span class="w" style="color:' + (LAGE_FARBE[s.lage] || '#e5e7eb') + '">' + zahl(s.wert) + '<small> cm</small><small class="t">' + (diff == null ? '' : (diff > 0 ? '↗ +' : diff < 0 ? '↘ ' : '→ ') + zahl(diff)) + '</small></span>' +
                '<span class="ep-db-band" title="' + B.esc(LAGE_TEXT[s.lage] || '') + (cv.MNW ? ' · MNW ' + cv.MNW + ' · MW ' + cv.MW + ' · MHW ' + cv.MHW + ' cm' : '') + '">' + zonen + mw +
                '<b style="left:' + p(s.wert) + '%;background:' + (LAGE_FARBE[s.lage] || '#e5e7eb') + '"></b></span>' +
                '<span class="s">' + B.spark([{ punkte: v, farbe: '#60a5fa' }], { minSpanne: 15, hoehe: 26 }) + '</span></div>';
        }).join('');
    }
    function zeichnePegelKarte(liste) {
        if (!B.karte || !window.L) return;
        if (pegelEbene) pegelEbene.remove();
        pegelEbene = L.layerGroup().addTo(B.karte);
        liste.forEach(function (s) {
            if (s.lat == null || / OP$/i.test(s.name)) return;
            L.circleMarker([s.lat, s.lon], { radius: 5, color: '#0f141c', weight: 1, fillColor: LAGE_FARBE[s.lage] || '#94a3b8', fillOpacity: 0.95 })
                .bindTooltip('<b>' + B.esc(s.name) + '</b> (' + B.esc(s.fluss) + ')<br>' + zahl(s.wert) + ' cm · ' + B.esc(LAGE_TEXT[s.lage] || 'ohne Einstufung')).addTo(pegelEbene);
        });
        landEbene && landEbene.bringToFront && landEbene.bringToFront();
    }

    // Hochwassermeldedienst RLP: Gebiete + Landespegel
    var hwKonfig = null, landEbene = null;
    function hwLand() {
        var H = window.EP_LAGEBILD && EP_LAGEBILD.hochwasserRlp;
        if (!H) return Promise.resolve();
        var k = hwKonfig ? Promise.resolve(hwKonfig) : B.aus(H.api, '/config').then(function (c) { hwKonfig = c; return c; });
        return Promise.all([k, B.aus(H.api, '/index')]).then(function (r) {
            var c = r[0] || {}, d = r[1] || {}, klassen = c.alertclasses || {}, reg = d.alertregions || {}, stamm = c.measurementsite || {}, akt = d.measurementSites || {};
            // Gebiete als farbige Felder
            B.$('ep-hwGebiete').innerHTML = '<div class="ep-db-gebiete">' + (H.gebiete || []).map(function (id) {
                var g = reg[id] || {}, kl = klassen[g.alertClassId] || {}, name = (g.name || (c.alertregions && c.alertregions[id] && c.alertregions[id].name) || ('Gebiet ' + id)).replace(/-Einzugsgebiet$/, '');
                return '<div class="ep-db-gebiet" style="border-color:' + B.esc(kl.color || '#475569') + '"><span class="f" style="background:' + B.esc(kl.color || '#475569') + '"></span>' +
                    '<b>' + B.esc(name) + '</b><small>' + B.esc((kl.name || 'keine Angabe').replace(/ Hochwassergefahr$/, '')) + (g.preAlert ? ' · <em>Vorwarnung</em>' : '') + '</small></div>';
            }).join('') + '</div>';
            // Landespegel
            var nummern = [];
            (H.flussgebiete || []).forEach(function (fg) {
                var ra = (c.riverareas || {})[fg];
                if (ra && ra.rivers) Object.keys(ra.rivers).forEach(function (rv) { (ra.rivers[rv].measurementSites || []).forEach(function (n) { if (nummern.indexOf(String(n)) < 0) nummern.push(String(n)); }); });
            });
            (H.pegel || []).forEach(function (n) { if (nummern.indexOf(String(n)) < 0) nummern.push(String(n)); });
            var ROT = { '#f3e600': 1, '#f8ae64': 2, '#de0a14': 3, '#8a2d87': 4, '#5b105b': 5 };
            var auff = 0, maxR = 0, maxName = '';
            if (B.karte && window.L) { if (landEbene) landEbene.remove(); landEbene = L.layerGroup().addTo(B.karte); }
            nummern.forEach(function (n) {
                var s = stamm[n] || {}, a = akt[n] || {}, f = String(a.legendColor || '').toLowerCase(), rang = ROT[f] || 0;
                if (rang) { auff++; if (rang > maxR) { maxR = rang; maxName = s.name; } }
                if (landEbene && s.easting && s.northing) {
                    var ll = utm32(s.easting, s.northing);
                    L.circleMarker(ll, { radius: 4.5, color: '#0f141c', weight: 1, fillColor: /^#[0-9a-f]{6}$/.test(f) && f !== '#f0f0f0' ? f : '#94a3b8', fillOpacity: 0.95 })
                        .bindTooltip('<b>' + B.esc(s.name) + '</b> (Landespegel)<br>' + B.esc(a.yLast == null ? '–' : a.yLast) + ' cm').addTo(landEbene);
                }
            });
            var stufe = ['ok', 'gering', 'mittel', 'hoch', 'extrem', 'extrem'][maxR];
            B.kachel('ep-hwLand', { wert: auff + '<small> von ' + nummern.length + '</small>', stufe: stufe,
                grafik: B.bogen(maxR / 5.2), info: auff ? 'auffällig, höchster: <b>' + B.esc(maxName) + '</b>' : 'Landespegel (Ahr, Wied, Nette …) unauffällig' });
        }).then(null, function (e) { B.fehlerKachel('ep-hwLand', e); B.$('ep-hwGebiete').innerHTML = '<div class="ep-db-leer">Hochwassermeldedienst RLP nicht abrufbar.</div>'; });
    }

    // Wasserstandsvorhersage: kleine Diagramme; Pegel und Abruf wie im Lagebild (EP_LAGEBILD.pegelVorhersage)
    function hwVorhersage() {
        var V = window.EP_LAGEBILD && EP_LAGEBILD.pegelVorhersage;
        if (!V) return Promise.resolve();
        return Promise.all(V.pegel.map(function (pg) {
            var id = encodeURIComponent(pg.id);
            return Promise.all([
                B.aus(V.api, '/stations/' + id + '/W/measurements.json?start=' + (V.rueckblick || 'P2D')),
                EP_LAGEBILD.holePrognose(pg).then(null, function () { return { punkte: [], fehler: true }; }),
                B.aus(V.api, '/stations/' + id + '/W.json?includeCharacteristicValues=true').then(null, function () { return {}; })
            ]).then(function (r) {
                var gem = (r[0] || []).map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value }; });
                var prog = r[1], vh = prog.punkte.filter(function (p) { return p.typ === 'forecast'; });
                var cv = {}; ((r[2] && r[2].characteristicValues) || []).forEach(function (c) { cv[c.shortname] = c.value; });
                var akt = gem[gem.length - 1], max = EP_LAGEBILD.hoechsterWert(vh);
                // Stauregulierte Pegel: unterhalb von "ab" ist die Vorhersage nur eine konstante Linie ohne Aussage
                var unterAb = !!(max && prog.ab && max.w <= prog.ab);
                var stoerung = !akt && r[2] && r[2].comment ? r[2].comment.shortDescription : '';
                var text = (akt ? zahl(akt.w) + ' cm' : 'keine aktuellen Messwerte' + (stoerung ? ': ' + B.esc(stoerung) : '')) +
                    (unterAb ? ' · Vorhersage <b>nicht über ' + zahl(prog.ab) + ' cm</b>' : max ? ' · Vorhersage max. <b>' + zahl(max.w) + ' cm</b>' :
                        pg.nurMessung ? ' · keine amtliche Vorhersage' : prog.fehler ? ' · Vorhersage nicht abrufbar' : '');
                var linien = []; if (cv.MW) linien.push({ w: cv.MW, name: 'MW', farbe: '#4ade80' }); if (cv.M_I) linien.push({ w: cv.M_I, name: 'HSW I', farbe: '#fb923c' });
                return '<div class="ep-db-vh"><div class="ep-db-vh-kopf"><b>' + B.esc(pg.name) + '</b><span>' + text + '</span></div>' +
                    B.liniendiagramm([{ punkte: gem, farbe: '#60a5fa' }, { punkte: vh, farbe: '#f87171', strich: '6 4' }], { hoehe: 120, linien: linien }) + '</div>';
            }, function () { return '<div class="ep-db-vh"><div class="ep-db-vh-kopf"><b>' + B.esc(pg.name) + '</b><span>nicht abrufbar</span></div></div>'; });
        })).then(function (teile) {
            B.$('ep-hwVorhersage').innerHTML = teile.join('') + '<div class="ep-db-legende"><span style="color:#60a5fa">━ gemessen</span><span style="color:#f87171">┅ Vorhersage (Rhein: WSV, Mosel: HVZ RLP)</span><span style="color:#4ade80">– – Mittelwasser</span><span style="color:#fb923c">– – Hochwassermarke I</span></div>';
        });
    }

    // Niederschlag in den Einzugsgebieten: 3 Tage zurück, 4 Tage voraus
    function hwRegen() {
        var H = EP_DB_LAGEN.hochwasser, O = H.regenOrte;
        var url = METEO + '?latitude=' + O.map(function (o) { return o.lat; }).join(',') + '&longitude=' + O.map(function (o) { return o.lon; }).join(',') +
            '&daily=precipitation_sum&hourly=precipitation&past_days=3&forecast_days=4&timezone=Europe%2FBerlin';
        var FARBEN = ['#60a5fa', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#f87171'];
        return B.holeJson(url).then(function (d) {
            d = Array.isArray(d) ? d : [d];
            var tage = (d[0].daily.time || []).map(function (t) { return new Date(t + 'T12:00'); });
            var heute = 3;
            var reihen = d.map(function (x, i) { return { name: O[i].name, farbe: FARBEN[i % FARBEN.length], werte: x.daily.precipitation_sum }; });
            B.$('ep-hwRegen').innerHTML = balken(tage.map(function (t, i) { return tagLabel(t, i, heute); }), reihen, { heute: heute, einheit: 'mm', min: 5, hoehe: 190 }) + legende(reihen);
            // Kachel: Summe der letzten 24 h und der nächsten 48 h (höchster Ort)
            var jetzt = Date.now(), zurueck = 0, vor = 0, vorOrt = '';
            d.forEach(function (x, i) {
                var z = 0, v = 0;
                (x.hourly.time || []).forEach(function (t, k) {
                    var ms = new Date(t).getTime(), p = x.hourly.precipitation[k] || 0;
                    if (ms <= jetzt && ms > jetzt - 864e5) z += p;
                    if (ms > jetzt && ms <= jetzt + 1728e5) v += p;
                });
                if (z > zurueck) zurueck = z;
                if (v > vor) { vor = v; vorOrt = O[i].name; }
            });
            B.kachel('ep-hwRegenK', { wert: zahl(vor, 1) + '<small> mm</small>', stufe: vor >= 50 ? 'hoch' : vor >= 25 ? 'mittel' : vor >= 10 ? 'gering' : 'ok',
                grafik: B.bogen(vor / 60), info: 'Niederschlag nächste 48 h' + (vor > 0 ? ' (max. ' + B.esc(vorOrt) + ')' : '') + '<br>letzte 24 h bis ' + zahl(zurueck, 1) + ' mm' });
        }).then(null, function (e) { B.fehlerKachel('ep-hwRegenK', e); B.$('ep-hwRegen').innerHTML = '<div class="ep-db-leer">Niederschlagsdaten nicht abrufbar.</div>'; });
    }

    // =================================================================
    // WALDBRAND
    // =================================================================
    var KLASSEN_TXT = ['gering', 'mäßig', 'hoch', 'sehr hoch', 'extrem', 'sehr extrem'];
    function wbMatrix() {
        var W = EP_DB_LAGEN.waldbrand, tage = [];
        for (var i = 0; i < W.tage; i++) { var d = new Date(); d.setDate(d.getDate() + i); tage.push(d); }
        return Promise.all(W.orte.map(function (o) {
            return Promise.all(tage.map(function (d) { return B.fwiTag(datum(d), o.lat, o.lon).then(null, function () { return null; }); }));
        })).then(function (erg) {
            var max = -1, maxOrt = '', maxTag = 0, heuteMax = -1;
            erg.forEach(function (z, i) { z.forEach(function (k, j) { if (k != null && k > max) { max = k; maxOrt = W.orte[i].name; maxTag = j; } if (j === 0 && k != null && k > heuteMax) heuteMax = k; }); });
            if (max < 0) { B.fehlerKachel('ep-wbMax', 'EFFIS'); B.$('ep-wbMatrix').innerHTML = '<div class="ep-db-leer">EFFIS nicht abrufbar.</div>'; return; }
            var F = B.FWI;
            B.kachel('ep-wbMax', { wert: F[max][3], stufe: F[max][4], grafik: B.bogen((max + 0.5) / 6),
                info: 'höchste Stufe in ' + W.tage + ' Tagen<br>' + B.esc(maxOrt) + ', ' + (maxTag === 0 ? 'heute' : B.WT[tage[maxTag].getDay()]) });
            B.$('ep-wbMatrix').innerHTML = '<table class="ep-db-matrix"><thead><tr><th></th>' + tage.map(function (d, j) { return '<th>' + (j === 0 ? 'heute' : B.WT[d.getDay()] + ' ' + d.getDate() + '.') + '</th>'; }).join('') + '</tr></thead><tbody>' +
                erg.map(function (z, i) {
                    return '<tr><th>' + B.esc(W.orte[i].name) + '</th>' + z.map(function (k) {
                        return k == null ? '<td class="leer">–</td>' : '<td style="background:rgb(' + F[k].slice(0, 3).join(',') + ');color:' + (k <= 2 ? '#111' : '#fff') + '">' + F[k][3] + '</td>';
                    }).join('') + '</tr>';
                }).join('') + '</tbody></table><div class="ep-db-legende">' + F.map(function (k) { return '<span><i class="ep-db-farbe" style="background:rgb(' + k.slice(0, 3).join(',') + ')"></i>' + k[3] + '</span>'; }).join('') + '</div>';
        });
    }
    function wbWetter() {
        var D = B.D.ort;
        var url = METEO + '?latitude=' + D.lat + '&longitude=' + D.lon + '&daily=precipitation_sum,temperature_2m_max,relative_humidity_2m_min,wind_gusts_10m_max&past_days=30&forecast_days=6' +
            '&hourly=temperature_2m,relative_humidity_2m,wind_gusts_10m&forecast_hours=72&timezone=Europe%2FBerlin';
        return B.holeJson(url).then(function (d) {
            var dl = d.daily, h = d.hourly, heute = 30;
            var tmax = dl.temperature_2m_max[heute], rh = dl.relative_humidity_2m_min[heute], boe = dl.wind_gusts_10m_max[heute];
            var tz = dl.time.map(function (t) { return new Date(t + 'T12:00').getTime(); });
            B.kachel('ep-wbTemp', { wert: zahl(tmax) + '<small> °C</small>', stufe: tmax >= 30 ? 'hoch' : tmax >= 25 ? 'mittel' : tmax >= 20 ? 'gering' : '',
                grafik: B.spark([{ punkte: tz.slice(heute).map(function (t, i) { return { t: t, w: dl.temperature_2m_max[heute + i] }; }), farbe: '#fbbf24' }], { minSpanne: 6 }),
                info: 'Höchstwert heute · bis ' + zahl(Math.max.apply(null, dl.temperature_2m_max.slice(heute))) + ' °C in 6 Tagen' });
            B.kachel('ep-wbFeuchte', { wert: zahl(rh) + '<small> %</small>', stufe: rh < 30 ? 'hoch' : rh < 40 ? 'mittel' : rh < 50 ? 'gering' : 'ok',
                grafik: B.bogen((100 - rh) / 85), info: 'niedrigste Luftfeuchte heute<br>unter 30 % – Feuer breitet sich schnell aus' });
            B.kachel('ep-wbWind', { wert: zahl(boe) + '<small> km/h</small>', stufe: boe >= 75 ? 'hoch' : boe >= 50 ? 'mittel' : boe >= 35 ? 'gering' : 'ok',
                grafik: B.bogen(boe / 100), info: 'stärkste Böen heute<br>Wind treibt Feuer und Funkenflug' });
            // Trockenheit: Tage seit dem letzten Regen ≥ 1 mm
            var ohne = 0;
            for (var i = heute; i >= 0; i--) { if ((dl.precipitation_sum[i] || 0) >= 1) break; ohne++; }
            var summe30 = dl.precipitation_sum.slice(0, heute + 1).reduce(function (s, v) { return s + (v || 0); }, 0);
            B.kachel('ep-wbTrocken', { wert: (ohne > 30 ? '> 30' : ohne) + '<small> Tage</small>', stufe: ohne >= 14 ? 'hoch' : ohne >= 7 ? 'mittel' : ohne >= 3 ? 'gering' : 'ok',
                grafik: B.spark([{ punkte: tz.slice(0, heute + 1).map(function (t, i) { return { t: t, w: dl.precipitation_sum[i] || 0 }; }), farbe: '#60a5fa' }], { minSpanne: 2 }),
                info: 'ohne Regen (≥ 1 mm)<br>30 Tage zusammen: ' + zahl(summe30, 1) + ' mm' });
            // Niederschlag 30 Tage + Vorhersage
            var labels = tz.map(function (t, i) { var x = new Date(t); return i === heute ? 'heute' : x.getDate() + '.' + (x.getMonth() + 1) + '.'; });
            B.$('ep-wbRegen').innerHTML = balken(labels, [{ name: 'Niederschlag', farbe: '#3b82f6', werte: dl.precipitation_sum, farben: dl.precipitation_sum.map(function (v, i) { return i > heute ? '#93c5fd' : '#3b82f6'; }) }],
                { heute: heute + 1, einheit: 'mm', min: 5, labelJe: 5, hoehe: 160 }) +
                '<div class="ep-db-legende"><span><i class="ep-db-farbe" style="background:#3b82f6"></i>gemessen (Modell)</span><span><i class="ep-db-farbe" style="background:#93c5fd"></i>Vorhersage</span><span>Summe 30 Tage: <b>' + zahl(summe30, 1) + ' mm</b></span></div>';
            // 72 Stunden
            var zeiten = h.time.map(function (t) { return new Date(t).getTime(); });
            function reihe(feld) { return zeiten.map(function (t, i) { return { t: t, w: h[feld][i] }; }); }
            B.$('ep-wbVerlauf').innerHTML =
                B.liniendiagramm([{ punkte: reihe('temperature_2m'), farbe: '#fbbf24' }], { hoehe: 120, nullLinie: true }) +
                B.liniendiagramm([{ punkte: reihe('relative_humidity_2m'), farbe: '#22d3ee' }], { hoehe: 110, linien: [{ w: 30, name: 'kritisch <', farbe: '#f87171' }], minNull: true }) +
                B.liniendiagramm([{ punkte: reihe('wind_gusts_10m'), farbe: '#a78bfa' }], { hoehe: 100, minNull: true }) +
                '<div class="ep-db-legende"><span style="color:#fbbf24">━ Temperatur °C</span><span style="color:#22d3ee">━ Luftfeuchte %</span><span style="color:#a78bfa">━ Böen km/h</span></div>';
        }).then(null, function (e) {
            ['ep-wbTemp', 'ep-wbFeuchte', 'ep-wbWind', 'ep-wbTrocken'].forEach(function (id) { B.fehlerKachel(id, e); });
            B.$('ep-wbVerlauf').innerHTML = B.$('ep-wbRegen').innerHTML = '<div class="ep-db-leer">Wetterdaten nicht abrufbar.</div>';
        });
    }
    // Rettungspunkte und Feuerwachen aus der täglichen OpenStreetMap-Kopie (Daten_OSM.js)
    function wbKarte() {
        var O = window.epOsmDaten;
        if (!B.karte || !window.L || !O || !O.ebenen) return;
        // Rettungspunkte erst ab Zoomstufe 12 zeigen (in der Region rund 7000 Stück)
        var g = L.layerGroup(), rp = L.layerGroup(), z = 0;
        function zoomPruefen() {
            var zz = B.karte.getZoom();
            if (zz >= 12) rp.addTo(B.karte); else rp.remove();
            if (zz >= 11) g.addTo(B.karte); else g.remove();
        }
        B.karte.on('zoomend', zoomPruefen);
        (O.ebenen.rp || []).forEach(function (p) {
            var t = p[2] || {};
            L.circleMarker([p[0], p[1]], { radius: 3, color: '#14532d', weight: 1, fillColor: '#4ade80', fillOpacity: 0.9 })
                .bindTooltip('Rettungspunkt <b>' + B.esc(t.ref || t.name || '') + '</b>' + (t.name && t.ref ? '<br>' + B.esc(t.name) : '')).addTo(rp);
            z++;
        });
        (O.ebenen.fw || []).forEach(function (p) {
            var t = p[2] || {};
            L.circleMarker([p[0], p[1]], { radius: 5, color: '#fff', weight: 1, fillColor: '#ef4444', fillOpacity: 1 }).bindTooltip('Feuerwehr: ' + B.esc(t.name || '')).addTo(g);
        });
        zoomPruefen();
        B.$('ep-wbKarteInfo').innerHTML = '<span><i class="ep-db-farbe" style="background:#4ade80"></i>Rettungspunkte (' + z + ', ab Zoomstufe 12 – hineinzoomen)</span><span><i class="ep-db-farbe" style="background:#ef4444"></i>Feuerwehr (ab Zoomstufe 11)</span><span>Fläche: Feuerwetter-Index heute (EFFIS)</span>' +
            (O.stand ? '<span>OSM-Stand ' + B.esc(String(O.stand).slice(0, 10)) + '</span>' : '');
    }

    // =================================================================
    // VERKEHR
    // =================================================================
    var TYP = {
        closure: { name: 'Sperrung', farbe: '#ef4444' },
        warning: { name: 'Verkehrsmeldung', farbe: '#f97316' },
        roadworks: { name: 'Baustelle', farbe: '#eab308' }
    };
    var verkehrEbene = null, umkreisGezeigt = false;
    function vkAutobahn() {
        var A = window.EP_LAGEBILD && EP_LAGEBILD.autobahn;
        if (!A) return Promise.resolve();
        var u = A.umkreis || {}, alle = [], gesehen = {}, ok = 0;
        function drin(m) {
            var c = m && m.coordinate; if (!u.km || !c) return true;
            var la = parseFloat(c.lat), lo = parseFloat(c.long != null ? c.long : c.lon);
            return isNaN(la) || isNaN(lo) || B.km(u.lat, u.lon, la, lo) <= u.km;
        }
        var abrufe = [];
        A.strassen.forEach(function (s) {
            Object.keys(TYP).forEach(function (typ) {
                abrufe.push(B.aus(A.api, '/' + encodeURIComponent(s) + '/services/' + typ).then(function (d) {
                    ok++;
                    (d[typ] || []).forEach(function (m) {
                        if (m.future === true || !drin(m)) return;
                        var k = m.identifier || (m.title + m.subtitle);
                        if (gesehen[k]) return;
                        gesehen[k] = 1;
                        alle.push({ typ: typ, strasse: s, m: m });
                    });
                }, function () {}));
            });
        });
        return Promise.all(abrufe).then(function () {
            if (!ok) throw new Error('Autobahn GmbH nicht erreichbar');
            var sperr = alle.filter(function (x) { return x.typ === 'closure'; }), meld = alle.filter(function (x) { return x.typ === 'warning'; }),
                bau = alle.filter(function (x) { return x.typ === 'roadworks'; });
            var kurz = bau.filter(function (x) { return /SHORT/i.test(x.m.display_type || ''); }).length;
            var ast = sperr.filter(function (x) { return /ENTRY|EXIT/i.test(x.m.display_type || ''); }).length;
            var stau = meld.filter(function (x) { return /stau|stockend/i.test((x.m.title || '') + ' ' + (x.m.description || []).join(' ')); }).length;
            B.kachel('ep-vkSperr', { wert: sperr.length, stufe: sperr.length ? 'gering' : 'ok', info: 'Sperrungen im Umkreis ' + u.km + ' km<br>davon ' + ast + ' An-/Abfahrten' });
            B.kachel('ep-vkMeld', { wert: meld.length, stufe: meld.length >= 5 ? 'mittel' : meld.length ? 'gering' : 'ok', info: 'Verkehrsmeldungen<br>' + stau + ' mit Stau' });
            B.kachel('ep-vkBau', { wert: bau.length, stufe: '', info: 'Baustellen<br>davon ' + kurz + ' kurzfristig (Tagesbaustellen)' });
            // Balken je Autobahn
            var reihen = Object.keys(TYP).map(function (typ) {
                return { name: TYP[typ].name, farbe: TYP[typ].farbe, werte: A.strassen.map(function (s) { return alle.filter(function (x) { return x.strasse === s && x.typ === typ; }).length; }) };
            });
            var maxS = Math.max(1, Math.max.apply(null, A.strassen.map(function (s, i) { return reihen.reduce(function (a, r) { return a + r.werte[i]; }, 0); })));
            B.$('ep-vkBalken').innerHTML = '<div class="ep-db-hbalken">' + A.strassen.map(function (s, i) {
                var sum = reihen.reduce(function (a, r) { return a + r.werte[i]; }, 0);
                return '<div class="z"><b class="ep-db-ab">' + B.esc(s) + '</b><span class="b">' + reihen.map(function (r) {
                    return r.werte[i] ? '<i style="width:' + (r.werte[i] / maxS * 100).toFixed(1) + '%;background:' + r.farbe + '" title="' + r.werte[i] + ' ' + B.esc(r.name) + '">' + r.werte[i] + '</i>' : '';
                }).join('') + '</span><span class="s">' + sum + '</span></div>';
            }).join('') + '</div>' + legende(reihen);
            // Listen
            function eintrag(x) {
                var m = x.m, d = (m.description || []).filter(function (z) { return z && !/^(Beginn|Ende|Zeitraum|Länge|\(Ende)/.test(z); });
                return '<li><span class="ep-db-ab klein" style="border-color:' + TYP[x.typ].farbe + '">' + B.esc(x.strasse) + '</span> <b>' + B.esc(String(m.title || '').replace(/^A\d+\s*\|\s*/, '')) + '</b>' +
                    '<span class="ep-wn-meta"> · ' + B.esc(String(m.subtitle || '').trim()) + (m.startTimestamp ? ' · ' + B.esc(seit(m.startTimestamp)) : '') + '</span>' +
                    (d[0] && x.typ !== 'roadworks' ? '<div class="ep-db-klein-text">' + B.esc(d.slice(0, 2).join(' ')) + '</div>' : '') + '</li>';
            }
            B.$('ep-vkSperrListe').innerHTML = sperr.length ? '<ul class="ep-db-liste">' + sperr.map(eintrag).join('') + '</ul>' : '<div class="ep-db-leer ok">Keine Sperrungen im Umkreis.</div>';
            B.$('ep-vkMeldListe').innerHTML = meld.length ? '<ul class="ep-db-liste">' + meld.map(eintrag).join('') + '</ul>' : '<div class="ep-db-leer ok">Keine Verkehrsmeldungen im Umkreis.</div>';
            // Karte
            if (B.karte && window.L) {
                if (verkehrEbene) verkehrEbene.remove();
                verkehrEbene = L.layerGroup().addTo(B.karte);
                if (!umkreisGezeigt && u.km) { L.circle([u.lat, u.lon], { radius: u.km * 1000, color: '#64748b', weight: 1, dashArray: '4 4', fill: false }).addTo(B.karte); umkreisGezeigt = true; }
                ['roadworks', 'warning', 'closure'].forEach(function (typ) {
                    alle.filter(function (x) { return x.typ === typ; }).forEach(function (x) {
                        var c = x.m.coordinate || {}, la = parseFloat(c.lat), lo = parseFloat(c.long);
                        if (isNaN(la) || isNaN(lo)) return;
                        L.circleMarker([la, lo], { radius: typ === 'roadworks' ? 4 : 6, color: '#0f141c', weight: 1, fillColor: TYP[typ].farbe, fillOpacity: 0.95 })
                            .bindPopup('<b>' + B.esc(TYP[typ].name) + ': ' + B.esc(x.m.title || '') + '</b><br>' + B.esc(x.m.subtitle || '') + '<br><small>' + B.esc((x.m.description || []).slice(0, 4).join(' · ')) + '</small>')
                            .addTo(verkehrEbene);
                    });
                });
            }
        }).then(null, function (e) {
            ['ep-vkSperr', 'ep-vkMeld', 'ep-vkBau'].forEach(function (id) { B.fehlerKachel(id, e); });
            B.$('ep-vkSperrListe').innerHTML = B.$('ep-vkMeldListe').innerHTML = '<div class="ep-db-leer">Autobahn GmbH nicht abrufbar.</div>';
        });
    }
    function vkWetter() {
        var D = B.D.ort;
        var url = METEO + '?latitude=' + D.lat + '&longitude=' + D.lon + '&hourly=temperature_2m,precipitation,visibility,snowfall&forecast_hours=36&timezone=Europe%2FBerlin';
        return B.holeJson(url).then(function (d) {
            var h = d.hourly, z = h.time.map(function (t) { return new Date(t).getTime(); });
            var t24 = h.temperature_2m.slice(0, 24), tmin = Math.min.apply(null, t24), schnee = h.snowfall.slice(0, 24).reduce(function (s, v) { return s + (v || 0); }, 0);
            var nass = h.precipitation.slice(0, 24).some(function (v, i) { return v > 0.1 && t24[i] <= 2; });
            B.kachel('ep-vkTemp', { wert: zahl(tmin, 1) + '<small> °C</small>', stufe: tmin <= 0 && (nass || schnee > 0) ? 'hoch' : tmin <= 0 ? 'mittel' : tmin <= 3 ? 'gering' : 'ok',
                grafik: B.spark([{ punkte: z.slice(0, 24).map(function (t, i) { return { t: t, w: t24[i] }; }), farbe: '#38bdf8' }], { minSpanne: 4 }),
                info: 'Tiefstwert 24 h (Luft)' + (schnee > 0 ? '<br><b>Schnee ' + zahl(schnee, 1) + ' cm</b>' : nass ? '<br><b>Niederschlag bei Frost – Glätte!</b>' : tmin <= 3 ? '<br>Bodenfrost möglich' : '') });
            var sicht = h.visibility.slice(0, 24), smin = Math.min.apply(null, sicht);
            B.kachel('ep-vkSicht', { wert: smin >= 1000 ? zahl(smin / 1000, 1) + '<small> km</small>' : zahl(smin) + '<small> m</small>',
                stufe: smin < 150 ? 'hoch' : smin < 500 ? 'mittel' : smin < 2000 ? 'gering' : 'ok',
                grafik: B.bogen(1 - Math.min(1, smin / 5000)), info: 'geringste Sichtweite 24 h<br>unter 150 m: dichter Nebel' });
            var temp = z.map(function (t, i) { return { t: t, w: h.temperature_2m[i] }; }), regen = z.map(function (t, i) { return { t: t, w: h.precipitation[i] }; });
            B.$('ep-vkWetter').innerHTML =
                B.liniendiagramm([{ punkte: temp, farbe: '#38bdf8' }], { hoehe: 130, balken: regen, balkenEinheit: 'mm', nullLinie: true, linien: [{ w: 0, name: 'Frost', farbe: '#93c5fd' }] }) +
                B.liniendiagramm([{ punkte: z.map(function (t, i) { return { t: t, w: Math.min(10, h.visibility[i] / 1000) }; }), farbe: '#cbd5e1' }], { hoehe: 90, minNull: true, linien: [{ w: 0.15, name: 'Nebel', farbe: '#fb923c' }] }) +
                '<div class="ep-db-legende"><span style="color:#38bdf8">━ Temperatur °C</span><span style="color:#60a5fa">▮ Niederschlag</span><span style="color:#cbd5e1">━ Sichtweite km (bis 10)</span></div>';
        }).then(null, function (e) { B.fehlerKachel('ep-vkTemp', e); B.fehlerKachel('ep-vkSicht', e); B.$('ep-vkWetter').innerHTML = '<div class="ep-db-leer">Wetterdaten nicht abrufbar.</div>'; });
    }
    function vkSchiff() {
        var V = EP_DB_LAGEN.verkehr, id = encodeURIComponent(V.schifffahrtPegel);
        return Promise.all([
            B.aus(pegelApi(), '/stations/' + id + '/W.json?includeCurrentMeasurement=true&includeCharacteristicValues=true'),
            B.aus(pegelApi(), '/stations/' + id + '/W/measurements.json?start=P3D').then(null, function () { return []; })
        ]).then(function (r) {
            var c = r[0].currentMeasurement || {}, v = (r[1] || []).map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value }; });
            var hsw = c.stateNswHsw === 'high', niedrig = c.value < V.niedrigwasser;
            B.kachel('ep-vkSchiff', { wert: zahl(c.value) + '<small> cm</small>', stufe: hsw ? 'hoch' : niedrig ? 'mittel' : 'ok',
                grafik: B.spark([{ punkte: v, farbe: '#60a5fa' }], { minSpanne: 20 }),
                info: 'Pegel ' + B.esc(V.schifffahrtPegel.charAt(0) + V.schifffahrtPegel.slice(1).toLowerCase()) + ' · ' + (hsw ? '<b>Höchster Schifffahrtswasserstand überschritten</b>' : niedrig ? '<b>Niedrigwasser</b> – Schiffe fahren mit wenig Ladung' : 'Schifffahrt normal') });
        }).then(null, function (e) { B.fehlerKachel('ep-vkSchiff', e); });
    }

    // =================================================================
    // Anmelden je nach Seite
    // =================================================================
    B.start.push(function () {
        var l = lage(), K = EP_DB_LAGEN[l];
        if (!K) return;
        B.dwdFilter = K.dwdFilter; B.ninaFilter = K.ninaFilter;
        if (l === 'hochwasser') { B.dwdText = 'Warnung vor Regen/Tauwetter'; B.ninaText = 'Hochwassermeldung'; B.zusatz.push(hwBund, hwLand, hwVorhersage, hwRegen); }
        if (l === 'waldbrand') { B.dwdText = 'Warnung vor Hitze/Sturm/Gewitter'; B.ninaText = 'Brandmeldung'; B.zusatz.push(wbMatrix, wbWetter); wbKarte(); }
        if (l === 'verkehr') { B.dwdText = 'Warnung vor Glätte/Nebel/Sturm'; B.ninaText = 'Polizei-/Verkehrsmeldung'; B.zusatz.push(vkAutobahn, vkWetter, vkSchiff); }
    });
})();
