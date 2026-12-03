/*
 * ep-dashboard.js – Lage-Dashboard (dashboard.html)
 *
 * Fasst die wichtigsten Werte aller Lageseiten auf einer Seite zusammen: Kennzahlen als Ampel-Kacheln,
 * Diagramme (Wetter 48 h, Rhein-Pegel mit Vorhersage, Feuerwetter), eine kleine Lagekarte und die
 * aktuellen Meldungen. Jede Kachel führt zur ausführlichen Seite.
 *
 * Orte, Regionen und Schnittstellen kommen aus den Einstellungen der Einzelseiten
 * (EP_WARNUNGEN in ep-warnungen.js, EP_WETTER in ep-wetter.js, EP_LAGEBILD in ep-lagebild.js,
 * EP_NACHRICHTEN in ep-nachrichten.js) – dort ändern, dann gilt es auch hier.
 */
var EP_DASHBOARD = {
    ort: { name: 'Koblenz', lat: 50.3569, lon: 7.5890 },
    pegel: { id: 'KOBLENZ', name: 'Rhein, Pegel Koblenz' },
    wetterApi: 'https://api.open-meteo.com/v1/forecast',   // Diagramm „Wetter 48 Stunden“ (Modell ICON des DWD)
    nachrichten: { region: 11, anzahl: 6 },                // tagesschau: 11 = Rheinland-Pfalz
    meldungen: 8,                                           // so viele Warnmeldungen in der Liste zeigen
    // Kartenebenen für data-ebenen="orm" bzw. "dipul" (Bahn- und Luftverkehrs-Dashboard)
    orm: 'https://tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png',
    dipul: { url: 'https://uas-betrieb.de/geoservices/dipul/wms', ebenen: 'kontrollzonen,flughaefen,flugplaetze,flugbeschraenkungsgebiete,temporaere_betriebseinschraenkungen,krankenhaeuser,industrieanlagen,kraftwerke,justizvollzugsanstalten,militaerische_anlagen' },
    aktualisieren: 300,                                     // Sekunden (0 = aus)
    zeitlimit: 15
};

(function () {
    'use strict';
    var D = window.EP_DASHBOARD;
    // Schnittstelle für Zusatzseiten: zusatz = weitere Ladefunktionen, start = beim Seitenaufbau, Filter für Meldungen
    var B = window.epDb = window.epDb || {};
    B.zusatz = B.zusatz || []; B.start = B.start || []; B.D = D;
    // fehlt ein Element auf einer Dashboard-Seite, laufen Zuweisungen ins Leere
    var LEER = { innerHTML: '', textContent: '', className: '', style: {}, addEventListener: function () {}, querySelector: function () { return LEER; } };
    function gibt(id) { return document.getElementById(id); }
    function $(id) { return document.getElementById(id) || LEER; }
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function uhr(d) { d = new Date(d); return isNaN(d) ? '' : zwei(d.getHours()) + ':' + zwei(d.getMinutes()); }
    var WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

    // -----------------------------------------------------------------
    // Abruf mit Zeitlimit; Liste von Adressen der Reihe nach probieren
    // -----------------------------------------------------------------
    // bei Serverfehlern (z. B. 503) einmal nach kurzer Pause erneut versuchen
    function holeJson(url) {
        return holeJson1(url).then(null, function (e) {
            if (!(e.status >= 500) && e.message !== 'nicht erreichbar') throw e;
            return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return holeJson1(url); });
        });
    }
    function holeJson1(url) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var t = ctrl ? setTimeout(function () { ctrl.abort(); }, D.zeitlimit * 1000) : null;
        return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (t) clearTimeout(t);
            if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
            return r.json();
        }, function (e) {
            if (t) clearTimeout(t);
            throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar');
        });
    }
    var gemerkt = {};
    function aus(liste, pfad) {
        liste = liste || [];
        var schl = liste.join('|'), start = gemerkt[schl] || 0;
        var folge = [start].concat(liste.map(function (x, i) { return i; }).filter(function (i) { return i !== start; }));
        function v(k, letzter) {
            if (k >= folge.length) return Promise.reject(letzter || new Error('keine Adresse'));
            return holeJson(liste[folge[k]] + pfad).then(function (d) { gemerkt[schl] = folge[k]; return d; }, function (e) {
                if (e.status === 404) throw e;
                return v(k + 1, e);
            });
        }
        return v(0);
    }
    function km(lat1, lon1, lat2, lon2) {
        var r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2), b = Math.sin((lon2 - lon1) * r / 2);
        return 12742 * Math.asin(Math.sqrt(a * a + Math.cos(lat1 * r) * Math.cos(lat2 * r) * b * b));
    }

    // -----------------------------------------------------------------
    // Kacheln
    // -----------------------------------------------------------------
    // stufe: '' (neutral), 'ok', 'gering', 'mittel', 'hoch', 'extrem', 'fehler'
    function kachel(id, werte) {
        var el = gibt(id);
        if (!el) return;
        el.className = 'ep-db-kachel ep-db-kpi ' + (werte.stufe || '');
        el.querySelector('.ep-db-wert').innerHTML = werte.wert;
        el.querySelector('.ep-db-mini').innerHTML = werte.grafik || '';
        el.querySelector('.ep-db-info').innerHTML = werte.info || '';
    }
    // Mini-Verlaufslinie (ohne Achsen) – reihen: [{ punkte:[{t,w}], farbe, strich }]
    function spark(reihen, o) {
        o = o || {};
        var B = 200, H = o.hoehe || 38, alle = [];
        reihen.forEach(function (r) { alle = alle.concat(r.punkte.filter(function (p) { return p.w != null; })); });
        if (alle.length < 2) return '';
        var t0 = Math.min.apply(null, alle.map(function (p) { return p.t; })), t1 = Math.max.apply(null, alle.map(function (p) { return p.t; }));
        var w0 = Math.min.apply(null, alle.map(function (p) { return p.w; })), w1 = Math.max.apply(null, alle.map(function (p) { return p.w; }));
        if (w1 - w0 < (o.minSpanne || 1)) { var m = (w0 + w1) / 2; w0 = m - (o.minSpanne || 1) / 2; w1 = m + (o.minSpanne || 1) / 2; }
        function x(t) { return 2 + (t - t0) / Math.max(1, t1 - t0) * (B - 4); }
        function y(w) { return 3 + (1 - (w - w0) / (w1 - w0)) * (H - 6); }
        var s = '<svg viewBox="0 0 ' + B + ' ' + H + '" preserveAspectRatio="none" style="height:' + H + 'px">';
        reihen.forEach(function (r, k) {
            var p = r.punkte.filter(function (q) { return q.w != null; });
            if (p.length < 2) return;
            var d = p.map(function (q, i) { return (i ? 'L' : 'M') + x(q.t).toFixed(1) + ',' + y(q.w).toFixed(1); }).join('');
            if (k === 0 && !r.strich) s += '<path d="' + d + 'L' + x(p[p.length - 1].t).toFixed(1) + ',' + H + 'L' + x(p[0].t).toFixed(1) + ',' + H + 'Z" fill="' + r.farbe + '" opacity=".15"/>';
            s += '<path d="' + d + '" fill="none" stroke="' + r.farbe + '" stroke-width="2" vector-effect="non-scaling-stroke"' + (r.strich ? ' stroke-dasharray="4 3"' : '') + '/>';
        });
        var jetzt = Date.now();
        if (jetzt > t0 && jetzt < t1) s += '<line x1="' + x(jetzt).toFixed(1) + '" x2="' + x(jetzt).toFixed(1) + '" y1="0" y2="' + H + '" stroke="#94a3b8" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>';
        return s + '</svg>';
    }
    // Halbkreis-Zeigerinstrument: anteil 0..1, Farbskala grün -> gelb -> orange -> rot -> violett
    function bogen(anteil, beschriftung) {
        anteil = Math.max(0, Math.min(1, anteil || 0));
        var farben = ['#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'], R = 34, cx = 50, cy = 42, s = '<svg viewBox="0 0 100 50" style="height:50px;width:100px;display:block">';
        function pkt(a) { var w = Math.PI * (1 - a); return (cx + R * Math.cos(w)).toFixed(1) + ',' + (cy - R * Math.sin(w)).toFixed(1); }
        farben.forEach(function (f, i) {
            s += '<path d="M' + pkt(i / 5 + 0.005) + ' A' + R + ',' + R + ' 0 0 1 ' + pkt((i + 1) / 5 - 0.005) + '" stroke="' + f + '" stroke-width="7" fill="none" opacity="' + (anteil >= i / 5 ? 1 : 0.25) + '"/>';
        });
        var w = Math.PI * (1 - anteil);
        s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + (R - 8) * Math.cos(w)).toFixed(1) + '" y2="' + (cy - (R - 8) * Math.sin(w)).toFixed(1) + '" stroke="#f8fafc" stroke-width="2.5" stroke-linecap="round"/>' +
             '<circle cx="' + cx + '" cy="' + cy + '" r="3.5" fill="#f8fafc"/>';
        return '<div class="ep-db-bogen">' + s + '</svg>' + (beschriftung ? '<span>' + beschriftung + '</span>' : '') + '</div>';
    }
    // gestapelter Balken nach Warnstufe: [[name, anzahl, klasse], …]
    var STUFENFARBE = { ok: '#22c55e', blau: '#38bdf8', gering: '#eab308', mittel: '#f97316', hoch: '#ef4444', extrem: '#a855f7' };
    function stufenBalken(teile) {
        var summe = teile.reduce(function (s, x) { return s + x[1]; }, 0);
        if (!summe) return '<div class="ep-db-balken leer"></div>';
        return '<div class="ep-db-balken">' + teile.filter(function (x) { return x[1]; }).map(function (x) {
            return '<span style="flex:' + x[1] + ';background:' + STUFENFARBE[x[2]] + '" title="' + x[1] + ' ' + x[0] + '">' + x[1] + '</span>';
        }).join('') + '</div>';
    }
    function fehlerKachel(id, e) { kachel(id, { wert: '–', info: 'nicht abrufbar (' + esc(e && e.message || e) + ')', stufe: 'fehler' }); }

    var SCHWERE = { extreme: ['Extrem', 'extrem', 4], severe: ['Hoch', 'hoch', 3], moderate: ['Mittel', 'mittel', 2], minor: ['Gering', 'gering', 1] };
    var meldungen = { nina: [], dwd: [] };

    // NINA-Warnungen in den Kreisen der Warnlage
    function ladeNina() {
        var W = window.EP_WARNUNGEN;
        if (!W) return Promise.resolve();
        var gesehen = {}, liste = [], fehler = 0;
        return Promise.all(W.regionen.map(function (r) {
            return aus(W.api, '/dashboard/' + r.ars + '.json').then(function (d) {
                (Array.isArray(d) ? d : []).forEach(function (x) {
                    var p = (x.payload && x.payload.data) || {}, id = x.id || (x.payload && x.payload.id);
                    if (gesehen[id]) { gesehen[id].kreise.push(r.name); return; }
                    var m = { id: id, titel: (x.i18nTitle && x.i18nTitle.de) || p.headline || 'Warnung', schwere: String(p.severity || '').toLowerCase(),
                              zeit: x.sent || x.startDate, kreise: [r.name], quelle: 'NINA' };
                    gesehen[id] = m; liste.push(m);
                });
            }, function (e) { if (e.status !== 404) fehler++; });
        })).then(function () {
            if (fehler === W.regionen.length) throw new Error('NINA nicht erreichbar');
            if (B.ninaFilter) liste = liste.filter(B.ninaFilter);
            meldungen.nina = liste;
            var max = liste.reduce(function (m, x) { var s = SCHWERE[x.schwere]; return s && s[2] > m[2] ? s : m; }, ['', 'ok', 0]);
            kachel('ep-dbNina', {
                wert: liste.length, stufe: liste.length ? max[1] : 'ok', grafik: stufenBalken(['extreme', 'severe', 'moderate', 'minor'].map(function (k) {
                    return [SCHWERE[k][0], liste.filter(function (x) { return x.schwere === k; }).length, SCHWERE[k][1]]; })),
                info: (liste.length ? 'höchste Stufe: <b>' + esc(max[0] || 'unbekannt') + '</b>' : 'keine ' + (B.ninaText || 'Warnung') + ' in ' + W.regionen.length + ' Kreisen')
            });
            zeichneMeldungen();
        }).then(null, function (e) { fehlerKachel('ep-dbNina', e); });
    }

    // DWD-Wetterwarnungen an den Orten der Wetterseite
    var DWD_STUFE = { 2: ['Warnung', 'gering'], 3: ['Markant', 'mittel'], 4: ['Unwetter', 'hoch'], 5: ['Extrem', 'extrem'] };
    function imPolygon(lat, lon, p) {
        var innen = false;
        for (var i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
            var yi = p[i], xi = p[i + 1], yj = p[j], xj = p[j + 1];
            if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) innen = !innen;
        }
        return innen;
    }
    function trifft(w, o) {
        return (w.regions || []).some(function (r) {
            var p = r.polygon;
            if (!p && r.polygonGeometry && r.polygonGeometry.coordinates) { p = []; (r.polygonGeometry.coordinates[0] || []).forEach(function (c) { p.push(c[1], c[0]); }); }
            return p && p.length >= 6 && imPolygon(o.lat, o.lon, p);
        });
    }
    function ladeDwd() {
        var W = window.EP_WETTER;
        if (!W) return Promise.resolve();
        return aus(W.warnungen.api, '/gemeinde_warnings_v2.json').then(function (d) {
            var jetzt = Date.now(), gesehen = {}, liste = [];
            ((d && d.warnings) || []).forEach(function (w) {
                if (w.isVorabinfo || (w.end && w.end < jetzt) || !DWD_STUFE[w.level]) return;
                if (B.dwdFilter && !B.dwdFilter.test(w.event || '')) return;
                var orte = W.orte.filter(function (o) { return trifft(w, o); }).map(function (o) { return o.name; });
                if (!orte.length) return;
                var k = w.event + '|' + w.level + '|' + w.start;
                if (gesehen[k]) { orte.forEach(function (o) { if (gesehen[k].kreise.indexOf(o) < 0) gesehen[k].kreise.push(o); }); return; }
                gesehen[k] = { titel: w.event || w.headLine, stufe: w.level, zeit: w.start, ende: w.end, kreise: orte, quelle: 'DWD' };
                liste.push(gesehen[k]);
            });
            meldungen.dwd = liste;
            var max = liste.reduce(function (m, w) { return Math.max(m, w.stufe); }, 0);
            kachel('ep-dbDwd', {
                wert: liste.length, stufe: max ? DWD_STUFE[max][1] : 'ok', grafik: stufenBalken([5, 4, 3, 2].map(function (l) {
                    return [DWD_STUFE[l][0], liste.filter(function (w) { return w.stufe === l; }).length, DWD_STUFE[l][1]]; })),
                info: liste.length ? 'höchste Stufe: <b>' + DWD_STUFE[max][0] + '</b> · ' + esc(liste.map(function (w) { return w.titel; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 3).join(', ')) : 'keine ' + (B.dwdText || 'Warnung') + ' an ' + W.orte.length + ' Orten'
            });
            zeichneMeldungen();
        }).then(null, function (e) { fehlerKachel('ep-dbDwd', e); });
    }

    function zeichneMeldungen() {
        var ziel = $('ep-dbMeldungen');
        if (!ziel) return;
        var alle = meldungen.nina.map(function (m) {
            var s = SCHWERE[m.schwere] || ['Info', '', 0];
            return { rang: s[2], badge: s, titel: m.titel, quelle: 'NINA', kreise: m.kreise, zeit: m.zeit, link: 'warnungen.html' };
        }).concat(meldungen.dwd.map(function (w) {
            var s = DWD_STUFE[w.stufe];
            return { rang: w.stufe - 1, badge: [s[0], s[1]], titel: w.titel, quelle: 'DWD', kreise: w.kreise, zeit: w.zeit, link: 'wetter.html' };
        })).sort(function (a, b) { return b.rang - a.rang || new Date(b.zeit) - new Date(a.zeit); });
        if (!alle.length) { ziel.innerHTML = '<div class="ep-db-leer ok">Keine aktuellen Warnungen im Bereich.</div>'; return; }
        ziel.innerHTML = '<ul class="ep-db-liste">' + alle.slice(0, D.meldungen).map(function (m) {
            return '<li><a href="' + m.link + '"><span class="ep-wn-schwere ' + esc(m.badge[1]) + '">' + esc(m.badge[0]) + '</span> ' +
                '<b>' + esc(m.titel) + '</b><span class="ep-wn-meta"> · ' + esc(m.quelle) + ' · ' + esc(m.kreise.slice(0, 3).join(', ') + (m.kreise.length > 3 ? ' …' : '')) + '</span></a></li>';
        }).join('') + '</ul>' + (alle.length > D.meldungen ? '<div class="ep-db-mehr-zeile">… und ' + (alle.length - D.meldungen) + ' weitere</div>' : '');
    }

    // Rhein-Pegel mit Vorhersage (Kachel + Diagramm)
    function ladePegel() {
        var L = window.EP_LAGEBILD, api = (L && L.pegelVorhersage && L.pegelVorhersage.api) || ['https://www.pegelonline.wsv.de/webservices/rest-api/v2'];
        var id = encodeURIComponent(D.pegel.id);
        return Promise.all([
            aus(api, '/stations/' + id + '/W/measurements.json?start=P2D'),
            aus(api, '/stations/' + id + '/WV/measurements.json').then(null, function () { return []; }),
            aus(api, '/stations/' + id + '/W.json?includeCharacteristicValues=true').then(null, function () { return {}; })
        ]).then(function (r) {
            var gem = (r[0] || []).map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value }; });
            var vh = (r[1] || []).filter(function (p) { return p.type === 'forecast'; }).map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value }; });
            var cv = {}; ((r[2] && r[2].characteristicValues) || []).forEach(function (c) { cv[c.shortname] = c.value; });
            var akt = gem[gem.length - 1];
            if (!akt) throw new Error('keine Messwerte');
            var vor24 = gem.filter(function (p) { return p.t <= akt.t - 864e5; }).pop();
            var diff = vor24 ? akt.w - vor24.w : null;
            var zukunft = vh.filter(function (p) { return p.t > Date.now(); });
            var max = zukunft.reduce(function (m, p) { return !m || p.w > m.w ? p : m; }, null);
            var stufe = cv.M_II && akt.w >= cv.M_II ? 'extrem' : cv.M_I && akt.w >= cv.M_I ? 'hoch' : max && cv.M_I && max.w >= cv.M_I ? 'mittel' : 'ok';
            kachel('ep-dbPegel', {
                wert: akt.w + '<small> cm</small>', stufe: stufe,
                grafik: spark([{ punkte: gem, farbe: '#60a5fa' }, { punkte: zukunft, farbe: '#f87171', strich: true }], { minSpanne: 20 }),
                info: (diff != null ? (diff > 0 ? '↗ +' : diff < 0 ? '↘ ' : '→ ') + diff + ' cm in 24 h' : '') +
                    (max ? '<br>Vorhersage max. <b>' + max.w + ' cm</b>' : '') + (cv.M_I ? ' · HSW-Marke I ' + cv.M_I : '')
            });
            var linien = [];
            if (cv.MW) linien.push({ w: cv.MW, name: 'Mittelwasser', farbe: '#4ade80' });
            if (cv.M_I) linien.push({ w: cv.M_I, name: 'Hochwassermarke I', farbe: '#fb923c' });
            $('ep-dbPegelGrafik').innerHTML = liniendiagramm([
                { punkte: gem, farbe: '#60a5fa', name: 'gemessen' },
                { punkte: vh, farbe: '#f87171', name: 'Vorhersage', strich: '6 4' }
            ], { einheit: 'cm', linien: linien, nullLinie: false });
        }).then(null, function (e) {
            fehlerKachel('ep-dbPegel', e);
            $('ep-dbPegelGrafik').innerHTML = '<div class="ep-db-leer">Pegel nicht abrufbar.</div>';
        });
    }

    // Hochwasser RLP: höchste Gefahrenklasse der Gebiete
    var hwKonfig = null;
    function ladeHw() {
        var H = window.EP_LAGEBILD && window.EP_LAGEBILD.hochwasserRlp;
        if (!H) return Promise.resolve();
        var k = hwKonfig ? Promise.resolve(hwKonfig) : aus(H.api, '/config').then(function (c) { hwKonfig = c; return c; });
        return Promise.all([k, aus(H.api, '/index')]).then(function (r) {
            var klassen = (r[0] && r[0].alertclasses) || {}, reg = (r[1] && r[1].alertregions) || {};
            var max = 0, name = '', vor = false, namen = (r[0] && r[0].alertregions) || {};
            (H.gebiete || []).forEach(function (id) {
                var g = reg[id]; if (!g) return;
                if (g.preAlert) vor = true;
                if (+g.alertClassId > max) { max = +g.alertClassId; name = (g.name || (namen[id] && namen[id].name) || '').replace(/-Einzugsgebiet$/, ''); }
            });
            var kl = klassen[max] || {};
            var stufe = max >= 6 ? 'extrem' : max === 5 ? 'hoch' : max === 4 ? 'mittel' : max === 3 ? 'gering' : max === 2 ? 'ok' : '';
            var hwName = { 2: 'gering', 3: 'mäßig', 4: 'mittel', 5: 'hoch', 6: 'sehr hoch', 7: 'extrem' }[max] || (kl.name || 'keine Angabe');
            kachel('ep-dbHw', { wert: esc(hwName), stufe: stufe, grafik: max >= 2 ? bogen((max - 1.5) / 6) : '',
                info: (max > 2 ? 'höchste in: ' + esc(name) : 'in allen ' + (H.gebiete || []).length + ' Gebieten') + (vor ? '<br><b>Vorwarnung aktiv</b>' : '') });
        }).then(null, function (e) { fehlerKachel('ep-dbHw', e); });
    }

    // Autobahn: Sperrungen und Meldungen im Umkreis
    function ladeAutobahn() {
        var A = window.EP_LAGEBILD && window.EP_LAGEBILD.autobahn;
        if (!A) return Promise.resolve();
        var u = A.umkreis || {}, sperr = 0, meld = 0, ok = 0, strassen = {};
        function drin(m) {
            var c = m && m.coordinate; if (!u.km || !c) return true;
            var la = parseFloat(c.lat), lo = parseFloat(c.long != null ? c.long : c.lon);
            return isNaN(la) || isNaN(lo) || km(u.lat, u.lon, la, lo) <= u.km;
        }
        return Promise.all(A.strassen.map(function (s) {
            return Promise.all([
                aus(A.api, '/' + encodeURIComponent(s) + '/services/closure').then(function (d) { ok++; return (d.closure || []).filter(drin); }),
                aus(A.api, '/' + encodeURIComponent(s) + '/services/warning').then(function (d) { return (d.warning || []).filter(drin); }, function () { return []; })
            ]).then(function (r) {
                sperr += r[0].length; meld += r[1].length;
                if (r[0].length + r[1].length) strassen[s] = r[0].length + r[1].length;
            }, function () {});
        })).then(function () {
            if (!ok) throw new Error('Autobahn GmbH nicht erreichbar');
            var top = Object.keys(strassen).sort(function (a, b) { return strassen[b] - strassen[a]; }).slice(0, 4);
            kachel('ep-dbAutobahn', { wert: sperr + '<small> Sperrung' + (sperr === 1 ? '' : 'en') + '</small>', stufe: meld ? 'gering' : '',
                info: meld + ' Verkehrsmeldung' + (meld === 1 ? '' : 'en') + (top.length ? '<br>' + top.map(function (s) { return esc(s) + ': ' + strassen[s]; }).join(' · ') : '') });
        }).then(null, function (e) { fehlerKachel('ep-dbAutobahn', e); });
    }

    // Strahlung: nächste Messsonde
    function ladeOdl() {
        var O = window.EP_LAGEBILD && window.EP_LAGEBILD.strahlung;
        if (!O) return Promise.resolve();
        var dLat = 0.25, dLon = 0.4;
        var bbox = [O.lon - dLon, O.lat - dLat, O.lon + dLon, O.lat + dLat].map(function (x) { return x.toFixed(3); }).join(',');
        return aus(O.api, '?service=WFS&version=1.1.0&request=GetFeature&typeName=opendata:odlinfo_odl_1h_latest&outputFormat=application/json&srsName=EPSG:4326&bbox=' + bbox + ',EPSG:4326')
            .then(function (d) {
                var s = ((d && d.features) || []).map(function (f) {
                    var c = (f.geometry && f.geometry.coordinates) || [0, 0], p = f.properties || {};
                    return { name: p.name, wert: p.value, aktiv: p.site_status === 1, km: km(O.lat, O.lon, c[1], c[0]) };
                }).filter(function (x) { return x.aktiv && typeof x.wert === 'number'; }).sort(function (a, b) { return a.km - b.km; });
                if (!s.length) throw new Error('keine Messwerte');
                var max = Math.max.apply(null, s.map(function (x) { return x.wert; }));
                kachel('ep-dbOdl', { wert: s[0].wert.toFixed(3).replace('.', ',') + '<small> µSv/h</small>', stufe: max > 0.3 ? 'hoch' : 'ok',
                    grafik: bogen(s[0].wert / 0.5),
                    info: esc(s[0].name) + ' · max. im Umkreis ' + max.toFixed(3).replace('.', ',') + '<br>normal 0,05–0,18 µSv/h' });
            }).then(null, function (e) { fehlerKachel('ep-dbOdl', e); });
    }

    // Feuerwetter (EFFIS): Farbe der Karte am Ort -> Klasse, heute bis +5 Tage
    var FWI = [[156, 255, 192, 'gering', 'ok'], [205, 226, 78, 'mäßig', 'gering'], [230, 172, 0, 'hoch', 'mittel'],
               [217, 112, 16, 'sehr hoch', 'hoch'], [173, 6, 14, 'extrem', 'extrem'], [58, 0, 21, 'sehr extrem', 'extrem']];
    function fwiTag(datum, lat, lon) {
        var F = (window.EP_LAGEBILD && window.EP_LAGEBILD.feuerwetter) || { wms: 'https://maps.effis.emergency.copernicus.eu/effis', layer: 'mf010.fwi' };
        if (lat == null) { lat = D.ort.lat; lon = D.ort.lon; }
        return new Promise(function (ok, fehler) {
            var d = 0.2;
            var img = new Image(); img.crossOrigin = 'anonymous';
            var t = setTimeout(function () { fehler(new Error('Zeitüberschreitung')); }, 20000);
            img.onload = function () {
                clearTimeout(t);
                try {
                    var c = document.createElement('canvas'); c.width = c.height = 9;
                    var g = c.getContext('2d'); g.drawImage(img, 0, 0);
                    var p = g.getImageData(4, 4, 1, 1).data;
                    if (p[3] < 128) return ok(null);
                    var best = null, ab = 1e9;
                    FWI.forEach(function (k, i) { var a = Math.pow(k[0] - p[0], 2) + Math.pow(k[1] - p[1], 2) + Math.pow(k[2] - p[2], 2); if (a < ab) { ab = a; best = i; } });
                    ok(ab < 3000 ? best : null);
                } catch (e) { fehler(e); }
            };
            img.onerror = function () { clearTimeout(t); fehler(new Error('nicht erreichbar')); };
            img.src = F.wms + '?service=WMS&version=1.1.1&request=GetMap&layers=' + encodeURIComponent(F.layer) + '&styles=&srs=EPSG:4326&bbox=' +
                [lon - d, lat - d, lon + d, lat + d].map(function (v) { return v.toFixed(3); }).join(',') + '&width=9&height=9&format=image/png&transparent=true&time=' + datum;
        });
    }
    function ladeFeuer() {
        var tage = [];
        for (var i = 0; i < 6; i++) { var d = new Date(); d.setDate(d.getDate() + i); tage.push(d); }
        return Promise.all(tage.map(function (d) {
            return fwiTag(d.getFullYear() + '-' + zwei(d.getMonth() + 1) + '-' + zwei(d.getDate())).then(null, function () { return null; });
        })).then(function (erg) {
            if (erg[0] == null && erg.every(function (x) { return x == null; })) { fehlerKachel('ep-dbFeuer', 'EFFIS'); $('ep-dbFeuerTage').innerHTML = ''; return; }
            var heute = erg[0] != null ? FWI[erg[0]] : null, max = erg.reduce(function (m, x) { return x != null && x > m ? x : m; }, -1);
            kachel('ep-dbFeuer', { wert: heute ? heute[3] : '–', stufe: heute ? heute[4] : '', grafik: heute ? bogen((erg[0] + 0.5) / 6) : '',
                info: 'Feuerwetter-Index heute' + (max > (erg[0] || 0) ? '<br>bis ' + FWI[max][3] + ' in den nächsten Tagen' : '') });
            $('ep-dbFeuerTage').innerHTML = tage.map(function (d, i) {
                var k = erg[i] != null ? FWI[erg[i]] : null;
                return '<div class="ep-db-fwi"' + (k ? ' style="background:rgb(' + k.slice(0, 3).join(',') + ');color:' + (erg[i] <= 2 ? '#222' : '#fff') + '"' : '') + '>' +
                    '<span>' + (i === 0 ? 'heute' : WT[d.getDay()]) + '</span><b>' + (k ? k[3] : '–') + '</b></div>';
            }).join('');
        });
    }

    // Wetter 48 h (Open-Meteo, ICON) – Kachel „Wetter jetzt“ + Diagramm
    var WMO = { 0: 'klar', 1: 'heiter', 2: 'wolkig', 3: 'bedeckt', 45: 'Nebel', 48: 'Reifnebel', 51: 'Niesel', 53: 'Niesel', 55: 'Niesel',
                56: 'gefr. Niesel', 57: 'gefr. Niesel', 61: 'leichter Regen', 63: 'Regen', 65: 'starker Regen', 66: 'gefr. Regen', 67: 'gefr. Regen',
                71: 'leichter Schnee', 73: 'Schnee', 75: 'starker Schnee', 77: 'Schneegriesel', 80: 'Schauer', 81: 'Schauer', 82: 'heftige Schauer',
                85: 'Schneeschauer', 86: 'Schneeschauer', 95: 'Gewitter', 96: 'Gewitter, Hagel', 99: 'Gewitter, Hagel' };
    function ladeWetter() {
        var url = D.wetterApi + '?latitude=' + D.ort.lat + '&longitude=' + D.ort.lon +
            '&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,relative_humidity_2m' +
            '&hourly=temperature_2m,precipitation,wind_gusts_10m&forecast_hours=48&timezone=Europe%2FBerlin&models=icon_seamless';
        return holeJson(url).then(function (d) {
            var c = d.current || {}, h = d.hourly || {};
            var zeiten0 = (h.time || []).map(function (t) { return new Date(t).getTime(); });
            kachel('ep-dbWetter', { wert: Math.round(c.temperature_2m) + '<small> °C</small>', stufe: '',
                grafik: spark([{ punkte: zeiten0.slice(0, 24).map(function (t, i) { return { t: t, w: h.temperature_2m[i] }; }), farbe: '#fbbf24' }], { minSpanne: 4 }),
                info: esc(WMO[c.weather_code] || '') + ' · Wind ' + Math.round(c.wind_speed_10m || 0) + ', Böen ' + Math.round(c.wind_gusts_10m || 0) + ' km/h' });
            var zeiten = (h.time || []).map(function (t) { return new Date(t).getTime(); });
            var temp = zeiten.map(function (t, i) { return { t: t, w: h.temperature_2m[i] }; });
            var boe = zeiten.map(function (t, i) { return { t: t, w: h.wind_gusts_10m[i] }; });
            var regen = zeiten.map(function (t, i) { return { t: t, w: h.precipitation[i] }; });
            var summe = regen.reduce(function (s, p) { return s + (p.w || 0); }, 0);
            $('ep-dbWetterGrafik').innerHTML =
                liniendiagramm([{ punkte: temp, farbe: '#fbbf24', name: 'Temperatur' }], { einheit: '°C', balken: regen, balkenEinheit: 'mm', nullLinie: true }) +
                liniendiagramm([{ punkte: boe, farbe: '#a78bfa', name: 'Böen' }], { einheit: 'km/h', hoehe: 100, linien: [{ w: 65, name: 'Sturmböen', farbe: '#fb923c' }], minNull: true }) +
                '<div class="ep-db-legende"><span style="color:#fbbf24">━ Temperatur °C</span> <span style="color:#60a5fa">▮ Niederschlag (48 h: ' +
                summe.toFixed(1).replace('.', ',') + ' mm)</span> <span style="color:#a78bfa">━ Böen km/h</span></div>';
        }).then(null, function (e) {
            fehlerKachel('ep-dbWetter', e);
            $('ep-dbWetterGrafik').innerHTML = '<div class="ep-db-leer">Wetterdaten nicht abrufbar.</div>';
        });
    }

    // Nachrichten Rheinland-Pfalz (tagesschau)
    function ladeNachrichten() {
        var N = window.EP_NACHRICHTEN, api = (N && N.api) || ['https://www.tagesschau.de/api2u'];
        return aus(api, '/news/?regions=' + D.nachrichten.region).then(function (d) {
            var liste = ((d && d.news) || []).filter(function (n) { return n && n.title; }).slice(0, D.nachrichten.anzahl);
            $('ep-dbNews').innerHTML = liste.length ? '<ul class="ep-db-liste">' + liste.map(function (n) {
                var url = /^https:\/\//.test(n.shareURL || '') ? n.shareURL : (/^https:\/\//.test(n.detailsweb || '') ? n.detailsweb : '');
                return '<li>' + (n.breakingNews ? '<span class="ep-wn-schwere extrem">EIL</span> ' : '') +
                    (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' : '<span>') + '<b>' + esc(n.title) + '</b>' + (url ? '</a>' : '</span>') +
                    '<span class="ep-wn-meta"> · ' + esc(uhr(n.date)) + ' Uhr</span></li>';
            }).join('') + '</ul>' : '<div class="ep-db-leer">Keine Meldungen.</div>';
        }).then(null, function () { $('ep-dbNews').innerHTML = '<div class="ep-db-leer">Nachrichten nicht abrufbar.</div>'; });
    }

    // Sonne und Mond (ep-sonne.js rechnet)
    function zeichneSonne() {
        if (!window.epSonne || !gibt('ep-dbSonne')) return;
        var d = new Date(); d.setHours(12, 0, 0, 0);
        var s = epSonne.sonnenzeiten(d, D.ort.lat, D.ort.lon), p = epSonne.mondphase(d), jetzt = new Date();
        var hell = jetzt >= s.buergerAuf && jetzt <= s.buergerUnter;
        var tag0 = new Date(d); tag0.setHours(0, 0, 0, 0);
        function pz(x) { return ((x - tag0) / 864e5 * 100).toFixed(1); }
        var balken = '<div class="ep-db-tag"><i style="left:' + pz(s.buergerAuf) + '%;width:' + (pz(s.buergerUnter) - pz(s.buergerAuf)).toFixed(1) + '%" class="daemm"></i>' +
            '<i style="left:' + pz(s.auf) + '%;width:' + (pz(s.unter) - pz(s.auf)).toFixed(1) + '%" class="hell"></i><b style="left:' + pz(jetzt) + '%"></b></div>';
        kachel('ep-dbSonne', { wert: '<span class="ep-db-klein">↑ ' + uhr(s.auf) + ' &nbsp;↓ ' + uhr(s.unter) + '</span>', stufe: hell ? '' : 'nacht', grafik: balken,
            info: 'dunkel ab ' + uhr(s.buergerUnter) + ' Uhr' + (hell ? '' : ' · <b>jetzt dunkel</b>') + '<br>' + p.symbol + ' ' + esc(p.name) + ', ' + Math.round(p.licht * 100) + ' %' });
    }

    // -----------------------------------------------------------------
    // Liniendiagramm (SVG) mit optionalen Balken und Referenzlinien
    // -----------------------------------------------------------------
    function liniendiagramm(reihen, o) {
        o = o || {};
        var B = 600, H = o.hoehe || 170, l = 40, r = o.balken ? 40 : 10, ob = 10, u = 22;
        var alle = []; reihen.forEach(function (s) { alle = alle.concat(s.punkte.filter(function (p) { return p.w != null; })); });
        if (!alle.length) return '';
        var t0 = Math.min.apply(null, alle.map(function (p) { return p.t; })), t1 = Math.max.apply(null, alle.map(function (p) { return p.t; }));
        var ws = alle.map(function (p) { return p.w; }).concat((o.linien || []).filter(function (x) { return x.w <= Math.max.apply(null, alle.map(function (p) { return p.w; })) * 1.4; }).map(function (x) { return x.w; }));
        if (o.minNull) ws.push(0);
        var w0 = Math.min.apply(null, ws), w1 = Math.max.apply(null, ws), pad = Math.max(1, (w1 - w0) * 0.12);
        w0 -= pad; w1 += pad; if (o.minNull) w0 = Math.max(0, w0);
        function x(t) { return l + (t - t0) / Math.max(1, t1 - t0) * (B - l - r); }
        function y(w) { return ob + (1 - (w - w0) / Math.max(1e-9, w1 - w0)) * (H - ob - u); }
        var s = '<svg class="ep-db-diagramm" viewBox="0 0 ' + B + ' ' + H + '" style="height:' + H + 'px" preserveAspectRatio="none">';
        for (var k = 0; k <= 3; k++) {
            var wv = w0 + (w1 - w0) * k / 3, yy = y(wv);
            s += '<line x1="' + l + '" x2="' + (B - r) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" class="gitter"/><text x="' + (l - 4) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end" class="achse">' + Math.round(wv) + '</text>';
        }
        if (o.nullLinie && w0 < 0 && w1 > 0) s += '<line x1="' + l + '" x2="' + (B - r) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" class="null"/>';
        var d = new Date(t0); d.setHours(24, 0, 0, 0);
        for (; d.getTime() < t1; d.setDate(d.getDate() + 1)) {
            var xx = x(d.getTime());
            s += '<line x1="' + xx.toFixed(1) + '" x2="' + xx.toFixed(1) + '" y1="' + ob + '" y2="' + (H - u) + '" class="gitter"/><text x="' + (xx + 3).toFixed(1) + '" y="' + (H - 6) + '" class="achse">' + WT[d.getDay()] + ' ' + zwei(d.getDate()) + '.</text>';
        }
        if (o.balken && o.balken.some(function (p) { return p.w > 0; })) {
            var bmax = Math.max(1, Math.max.apply(null, o.balken.map(function (p) { return p.w || 0; })));
            var bw = Math.max(2, (B - l - r) / o.balken.length - 1);
            o.balken.forEach(function (p) {
                if (!p.w) return;
                var hh = p.w / bmax * (H - ob - u) * 0.6;
                s += '<rect x="' + (x(p.t) - bw / 2).toFixed(1) + '" y="' + (H - u - hh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hh.toFixed(1) + '" class="balken"/>';
            });
            s += '<text x="' + (B - r + 4) + '" y="' + (H - u - (H - ob - u) * 0.6 + 3).toFixed(1) + '" class="achse">' + bmax.toFixed(1).replace('.', ',') + ' ' + o.balkenEinheit + '</text>';
        }
        (o.linien || []).forEach(function (li) {
            if (li.w < w0 || li.w > w1) return;
            s += '<line x1="' + l + '" x2="' + (B - r) + '" y1="' + y(li.w).toFixed(1) + '" y2="' + y(li.w).toFixed(1) + '" stroke="' + li.farbe + '" stroke-dasharray="8 3" stroke-width="1.2"/>' +
                '<text x="' + (B - r - 2) + '" y="' + (y(li.w) - 3).toFixed(1) + '" text-anchor="end" class="achse" fill="' + li.farbe + '">' + esc(li.name) + ' ' + li.w + '</text>';
        });
        var jetzt = Date.now();
        if (jetzt > t0 && jetzt < t1) s += '<line x1="' + x(jetzt).toFixed(1) + '" x2="' + x(jetzt).toFixed(1) + '" y1="' + ob + '" y2="' + (H - u) + '" class="jetzt"/>';
        reihen.forEach(function (r2) {
            var p = r2.punkte.filter(function (q) { return q.w != null; });
            if (!p.length) return;
            s += '<path d="' + p.map(function (q, i) { return (i ? 'L' : 'M') + x(q.t).toFixed(1) + ',' + y(q.w).toFixed(1); }).join('') +
                '" fill="none" stroke="' + r2.farbe + '" stroke-width="2.2" vector-effect="non-scaling-stroke"' + (r2.strich ? ' stroke-dasharray="' + r2.strich + '"' : '') + '/>';
        });
        return s + '</svg>';
    }

    // -----------------------------------------------------------------
    // Lagekarte (Radar + Unwetterwarnungen)
    // -----------------------------------------------------------------
    var karte = null, radar = null;
    function baueKarte() {
        if (!window.L || !gibt('ep-dbKarte') || karte) return;   // Seiten ohne Karte (z. B. Nachrichten)
        var el = gibt('ep-dbKarte'), ebenen = (el.getAttribute('data-ebenen') || 'warn,radar').split(',');
        karte = L.map('ep-dbKarte', { zoomControl: !!el.getAttribute('data-zoom'), attributionControl: true, scrollWheelZoom: false })
            .setView([D.ort.lat, D.ort.lon], +(el.getAttribute('data-zoom') || 8));
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { attribution: '© Esri, HERE, Garmin, © OpenStreetMap', maxNativeZoom: 16, maxZoom: 17 }).addTo(karte);
        // Gleiskarte (OpenRailwayMap) und Drohnen-Geozonen (DFS dipul)
        if (ebenen.indexOf('orm') > -1) L.tileLayer(EP_DASHBOARD.orm, { opacity: 0.85, maxZoom: 17, attribution: '© <a href="https://www.openrailwaymap.org/" target="_blank" rel="noopener">OpenRailwayMap</a> (CC BY-SA)' }).addTo(karte);
        if (ebenen.indexOf('dipul') > -1) L.tileLayer.wms(EP_DASHBOARD.dipul.url, { layers: EP_DASHBOARD.dipul.ebenen, format: 'image/png', transparent: true, opacity: 0.5, attribution: '© DFS, BKG (dipul)' }).addTo(karte);
        if (ebenen.indexOf('fwi') > -1) {
            var F = (window.EP_LAGEBILD && window.EP_LAGEBILD.feuerwetter) || { wms: 'https://maps.effis.emergency.copernicus.eu/effis', layer: 'mf010.fwi' }, h = new Date();
            L.tileLayer.wms(F.wms, { layers: F.layer, format: 'image/png', transparent: true, opacity: 0.55, attribution: 'EFFIS/Copernicus',
                time: h.getFullYear() + '-' + zwei(h.getMonth() + 1) + '-' + zwei(h.getDate()) }).addTo(karte);
        }
        if (ebenen.indexOf('warn') > -1) L.tileLayer.wms('https://maps.dwd.de/geoserver/dwd/wms', { layers: 'dwd:Warnungen_Gemeinden', format: 'image/png', transparent: true, opacity: 0.45, attribution: '© DWD' }).addTo(karte);
        if (ebenen.indexOf('radar') > -1) radar = L.tileLayer.wms('https://maps.dwd.de/geoserver/dwd/wms', { layers: 'dwd:Niederschlagsradar', format: 'image/png', transparent: true, opacity: 0.6, attribution: '© DWD' }).addTo(karte);
        L.circleMarker([D.ort.lat, D.ort.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#ef4444', fillOpacity: 1 }).addTo(karte).bindTooltip(D.ort.name);
        B.karte = karte;
    }

    // -----------------------------------------------------------------
    // Bausteine für die Lagefeld-Dashboards (ep-dashboard-lagen.js)
    // -----------------------------------------------------------------
    B.$ = $; B.gibt = gibt; B.esc = esc; B.zwei = zwei; B.uhr = uhr; B.WT = WT; B.holeJson = holeJson; B.aus = aus; B.km = km;
    B.kachel = kachel; B.fehlerKachel = fehlerKachel; B.spark = spark; B.bogen = bogen; B.stufenBalken = stufenBalken;
    B.liniendiagramm = liniendiagramm; B.fwiTag = fwiTag; B.FWI = FWI; B.meldungen = meldungen; B.DWD_STUFE = DWD_STUFE; B.SCHWERE = SCHWERE;

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function ladeAlles() {
        $('ep-dbStand').textContent = 'wird geladen …';
        if (radar) radar.setParams({ _t: Date.now() });
        zeichneSonne();
        var teile = [[ladeNina, 'ep-dbNina'], [ladeDwd, 'ep-dbDwd'], [ladePegel, 'ep-dbPegel'], [ladeHw, 'ep-dbHw'], [ladeAutobahn, 'ep-dbAutobahn'],
                     [ladeOdl, 'ep-dbOdl'], [ladeFeuer, 'ep-dbFeuer'], [ladeWetter, 'ep-dbWetter'], [ladeNachrichten, 'ep-dbNews']];
        if (gibt('ep-dbMeldungen')) { if (!gibt('ep-dbNina')) teile.push([ladeNina, 'ep-dbMeldungen']); if (!gibt('ep-dbDwd')) teile.push([ladeDwd, 'ep-dbMeldungen']); }
        var laeufe = teile.filter(function (x) { return gibt(x[1]); }).map(function (x) { return x[0](); })
            .concat(B.zusatz.map(function (f) { try { return Promise.resolve(f()).then(null, function () {}); } catch (e) { return Promise.resolve(); } }));
        Promise.all(laeufe).then(function () {
            if (karte) karte.invalidateSize();
            var d = new Date();
            $('ep-dbStand').textContent = 'Stand ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
        });
    }
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)dashboard\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }
    function start() {
        if (!gibt('ep-dbKpis')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        baueKarte();
        B.start.forEach(function (f) { try { f(); } catch (e) {} });
        if (karte) { setTimeout(function () { karte.invalidateSize(); }, 400); window.addEventListener('load', function () { karte.invalidateSize(); }); }
        function tick() {
            var n = new Date();
            $('ep-dbUhr').textContent = zwei(n.getHours()) + ':' + zwei(n.getMinutes()) + ':' + zwei(n.getSeconds());
            $('ep-dbDatum').textContent = n.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
        }
        tick(); setInterval(tick, 1000);
        setInterval(zeichneSonne, 60000);
        $('ep-dbVollbild').addEventListener('click', function () {
            var root = $('ep-root'), an = !/ep-db-vollbild/.test(root.className);
            root.className = an ? root.className + ' ep-db-vollbild' : root.className.replace(/\s*ep-db-vollbild/, '');
            try {
                if (an && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
                else if (!an && document.fullscreenElement) document.exitFullscreen();
            } catch (e) {}
            if (karte) setTimeout(function () { karte.invalidateSize(); }, 300);
        });
        document.addEventListener('fullscreenchange', function () {
            if (!document.fullscreenElement) { $('ep-root').className = $('ep-root').className.replace(/\s*ep-db-vollbild/, ''); if (karte) setTimeout(function () { karte.invalidateSize(); }, 300); }
        });
        // ?vollbild in der Adresse: Kopf und Menü ausblenden (z. B. für einen Lagemonitor)
        if (/[?&]vollbild/.test(location.search)) $('ep-root').className += ' ep-db-vollbild';
        $('ep-dbNeuLaden').addEventListener('click', ladeAlles);
        ladeAlles();
        if (D.aktualisieren > 0) setInterval(function () { if (!document.hidden) ladeAlles(); }, D.aktualisieren * 1000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
