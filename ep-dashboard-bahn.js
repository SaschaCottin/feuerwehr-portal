/*
 * ep-dashboard-bahn.js – Lagefeld-Dashboard Bahn (dashboard-bahn.html)
 *
 * Aktuelle Einschränkungen im Bahnverkehr rund um Koblenz aus der offenen Fahrplanschnittstelle
 * der DB (IRIS, ohne Anmeldung, im Browser abrufbar): Zugausfälle, Verspätungen, Gleiswechsel,
 * Baustellen-/Störungsmeldungen (HIM) und Verspätungsgründe je Bahnhof.
 *
 * Grenzen der Quelle: IRIS liefert zu Baustellen und Störungen nur Kategorie und Zeitraum, keinen
 * Text. Details (betroffene Strecke, Ersatzverkehr) stehen auf strecken-info.de (DB InfraGO) –
 * dorthin führen die Links. Gebaut auf ep-dashboard.js (window.epDb) und ep-bahnhoefe.js (window.epBahnhof).
 *
 * Bahnhöfe unten in EP_DB_BAHN anpassen (EVA-Nummer: bahnhof.html → Suche, oder IRIS /station/<Name>).
 */
var EP_DB_BAHN = {
    // Zeitfenster der Auswertung in Minuten ab jetzt (zusätzlich: noch nicht abgefahrene Züge der letzten Stunde)
    minuten: 60,
    // höchstens so viele Bahnhöfe gleichzeitig abfragen (schont die Schnittstelle)
    gleichzeitig: 3,
    // ab so vielen Minuten gilt ein Zug als verspätet (DB-Statistik: 6 Minuten)
    verspaetetAb: 6,
    bahnhoefe: [
        { name: 'Koblenz Hbf',          kurz: 'Koblenz Hbf',   eva: '8000206', rl100: 'KKO',  lat: 50.350766, lon: 7.588582 },
        { name: 'Koblenz Stadtmitte',   kurz: 'Ko-Stadtmitte', eva: '8003341', rl100: 'KKSM', lat: 50.358116, lon: 7.590105 },
        { name: 'Koblenz-Lützel',       kurz: 'Ko-Lützel',     eva: '8003352', rl100: 'KKOL', lat: 50.367117, lon: 7.591460 },
        { name: 'Koblenz-Ehrenbreitstein', kurz: 'Ko-Ehrenbr.', eva: '8003351', rl100: 'KKOE', lat: 50.361786, lon: 7.609912 },
        { name: 'Niederlahnstein',      kurz: 'Niederlahnst.', eva: '8000278', rl100: 'KNL',  lat: 50.316305, lon: 7.599131 },
        { name: 'Andernach',            kurz: 'Andernach',     eva: '8000331', rl100: 'KAND', lat: 50.434691, lon: 7.404391 },
        { name: 'Neuwied',              kurz: 'Neuwied',       eva: '8000276', rl100: 'KNE',  lat: 50.431384, lon: 7.473102 },
        { name: 'Boppard Hbf',          kurz: 'Boppard',       eva: '8000045', rl100: 'KBOP', lat: 50.231447, lon: 7.586054 },
        { name: 'Bad Ems',              kurz: 'Bad Ems',       eva: '8000701', rl100: 'FEMS', lat: 50.327653, lon: 7.728822 },
        { name: 'Kobern-Gondorf',       kurz: 'Kobern-Gond.',  eva: '8003350', rl100: 'SKG',  lat: 50.300617, lon: 7.460614 },
        { name: 'Cochem(Mosel)',        kurz: 'Cochem',        eva: '8001340', rl100: 'SCOC', lat: 50.153112, lon: 7.166892 },
        { name: 'Mayen Ost',            kurz: 'Mayen Ost',     eva: '8000248', rl100: 'KMYO', lat: 50.329678, lon: 7.238886 }
    ],
    // Links für Details
    links: {
        streckeninfo: 'https://strecken-info.de/',
        bauinfos: 'https://bauinfos.deutschebahn.com/',
        vrm: 'https://www.vrminfo.de/'
    },
    dwdFilter: /STURM|ORKAN|GLATTEIS|GLÄTTE|SCHNEE|GEWITTER|UNWETTER|HOCHWASSER/i,
    ninaFilter: function (m) { return /bahn|zug|gleis|unfall|sperr/i.test(m.titel || ''); }
};

(function () {
    'use strict';
    var B = window.epDb = window.epDb || {};
    B.zusatz = B.zusatz || []; B.start = B.start || [];
    var K = EP_DB_BAHN;
    var KAT_FARBE = { BAUARBEITEN: '#eab308', 'STÖRUNG': '#ef4444', STOERUNG: '#ef4444', GROSSSTOERUNG: '#a855f7', INFORMATION: '#38bdf8' };

    function lage() { var m = document.querySelector('main.ep-db'); return m ? m.getAttribute('data-lage') : ''; }
    function katName(k) { k = String(k || '').toUpperCase().replace(/_/g, ' '); return k.charAt(0) + k.slice(1).toLowerCase().replace('stoerung', 'störung'); }
    function katFarbe(k) { return KAT_FARBE[String(k || '').toUpperCase()] || '#f97316'; }
    function tagUhr(d) {
        if (!d) return '?';
        var h = new Date(), gleich = d.toDateString() === h.toDateString();
        return (gleich ? 'heute ' : B.WT[d.getDay()] + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '. ') + B.uhr(d);
    }
    function grundText(c) { var G = window.epBahnhof && window.epBahnhof.GRUND; return (G && G[c]) || 'Grund Nr. ' + c; }
    function tafelLink(b) { return 'bahnhof.html?b=' + encodeURIComponent(b.rl100 || b.eva); }

    // Aufgaben mit begrenzter Gleichzeitigkeit abarbeiten
    function nacheinander(liste, n, f) {
        var i = 0, erg = new Array(liste.length);
        function weiter() {
            if (i >= liste.length) return Promise.resolve();
            var k = i++;
            return Promise.resolve().then(function () { return f(liste[k]); }).then(function (r) { erg[k] = r; }, function (e) { erg[k] = { fehler: e }; }).then(weiter);
        }
        var laeufer = [];
        for (var j = 0; j < Math.min(n, liste.length); j++) laeufer.push(weiter());
        return Promise.all(laeufer).then(function () { return erg; });
    }

    // je Bahnhof: Halte (Ankunft/Abfahrt zusammengefasst je Fahrt) auswerten
    function auswerten(b, t) {
        var halte = {};
        (t.abfahrt || []).concat(t.ankunft || []).forEach(function (z) {
            var h = halte[z.id];
            if (!h) h = halte[z.id] = { id: z.id, zug: z.zug, linie: z.linie, ziel: '', soll: z.soll, verspaetung: 0, ausfall: true, teilAusfall: false, zusatz: false, gleisWechsel: '', him: {}, gruende: {} };
            if (z.soll < h.soll) h.soll = z.soll;
            h.verspaetung = Math.max(h.verspaetung, z.verspaetung || 0);
            if (!z.ausfall) h.ausfall = false; else h.teilAusfall = true;
            if (z.zusatz) h.zusatz = true;
            if (z.gleisAlt) h.gleisWechsel = z.gleisAlt + ' → ' + z.gleis;
            if (z.bahnhof && (!h.ziel || t.abfahrt.indexOf(z) > -1)) h.ziel = z.bahnhof;
            (z.him || []).forEach(function (m) { h.him[m.id] = m; });
            (z.gruende || []).forEach(function (c) { h.gruende[c] = 1; });
        });
        var liste = Object.keys(halte).map(function (k) { return halte[k]; });
        var fahrend = liste.filter(function (h) { return !h.ausfall; });
        return {
            b: b, halte: liste, ohneZuege: !liste.length,
            ausfaelle: liste.filter(function (h) { return h.ausfall; }),
            verspaetet: fahrend.filter(function (h) { return h.verspaetung >= K.verspaetetAb; }),
            gleis: fahrend.filter(function (h) { return h.gleisWechsel; }),
            schnitt: fahrend.length ? fahrend.reduce(function (s, h) { return s + h.verspaetung; }, 0) / fahrend.length : 0
        };
    }
    function stufeBahnhof(e) {
        if (e.fehler) return 'fehler';
        if (e.ohneZuege) return 'leer';
        var n = e.halte.length || 1, anteil = (e.ausfaelle.length + e.verspaetet.length) / n;
        return e.ausfaelle.length >= 3 || anteil >= 0.5 ? 'hoch' : e.ausfaelle.length || anteil >= 0.25 ? 'mittel' : anteil > 0 ? 'gering' : 'ok';
    }
    var STUFE_FARBE = { ok: '#22c55e', gering: '#eab308', mittel: '#f97316', hoch: '#ef4444', fehler: '#64748b', leer: '#a855f7' };

    var ebene = null;
    function bfIris() {
        var BH = window.epBahnhof;
        if (!BH || !BH.ladeTafeln) {
            ['ep-bfAusfall', 'ep-bfPuenkt', 'ep-bfHim', 'ep-bfGleis'].forEach(function (id) { B.fehlerKachel(id, 'ep-bahnhoefe.js fehlt'); });
            return Promise.resolve();
        }
        return nacheinander(K.bahnhoefe, K.gleichzeitig, function (b) {
            return BH.ladeTafeln(b.eva, K.minuten).then(function (t) { return auswerten(b, t); });
        }).then(function (erg) {
            erg = erg.map(function (e, i) { return e && !e.fehler ? e : { b: K.bahnhoefe[i], fehler: (e && e.fehler) || new Error('keine Antwort'), halte: [], ausfaelle: [], verspaetet: [], gleis: [] }; });
            var gut = erg.filter(function (e) { return !e.fehler; });
            if (!gut.length) throw erg[0].fehler;
            zeichne(erg, gut);
        }).then(null, function (e) {
            ['ep-bfAusfall', 'ep-bfPuenkt', 'ep-bfHim', 'ep-bfGleis'].forEach(function (id) { B.fehlerKachel(id, e); });
            ['ep-bfLage', 'ep-bfHimListe', 'ep-bfAusfallListe', 'ep-bfGruende'].forEach(function (id) {
                B.$(id).innerHTML = '<div class="ep-db-leer">DB-Fahrplanschnittstelle (IRIS) nicht erreichbar – ' + B.esc(e && e.message || e) + '.</div>';
            });
        });
    }

    function zeichne(erg, gut) {
        var jetzt = new Date();
        // Züge netzweit nur einmal zählen (gleiche Zugnummer an mehreren Bahnhöfen)
        function einmalig(feld) {
            var m = {};
            gut.forEach(function (e) { e[feld].forEach(function (h) { if (!m[h.zug]) m[h.zug] = { h: h, bahnhoefe: [] }; m[h.zug].bahnhoefe.push(e.b.kurz); }); });
            return Object.keys(m).map(function (k) { return m[k]; });
        }
        var alleZuege = einmalig('halte'), ausf = einmalig('ausfaelle'), versp = einmalig('verspaetet'), gleis = einmalig('gleis');
        var teil = ausf.filter(function (x) { return alleZuege.some(function (y) { return y.h.zug === x.h.zug && !y.h.ausfall; }); });

        // KPI Ausfälle (dazu Bahnhöfe, an denen laut Fahrplan gar kein Zug hält – z. B. Streckensperrung mit Ersatzverkehr)
        var leer = gut.filter(function (e) { return e.ohneZuege; });
        B.kachel('ep-bfAusfall', { wert: ausf.length, stufe: ausf.length >= 5 || leer.length ? 'hoch' : ausf.length >= 2 ? 'mittel' : ausf.length ? 'gering' : 'ok',
            info: 'Zugausfälle (nächste ' + K.minuten + ' min)' + (teil.length ? '<br>davon ' + teil.length + ' Teilausfälle' : '') +
                (leer.length ? '<br><b>Kein Zug im Fahrplan: ' + B.esc(leer.map(function (e) { return e.b.kurz; }).join(', ')) + '</b>' : '') });
        // KPI Pünktlichkeit
        var fahrend = alleZuege.filter(function (x) { return !x.h.ausfall; }).length || 0;
        var puenkt = fahrend ? 1 - versp.length / fahrend : 1;
        var schnitt = gut.reduce(function (s, e) { return s + e.schnitt * e.halte.length; }, 0) / Math.max(1, gut.reduce(function (s, e) { return s + e.halte.length; }, 0));
        B.kachel('ep-bfPuenkt', { wert: Math.round(puenkt * 100) + '<small> %</small>', stufe: puenkt < 0.6 ? 'hoch' : puenkt < 0.75 ? 'mittel' : puenkt < 0.9 ? 'gering' : 'ok',
            grafik: B.bogen(1 - puenkt), info: 'pünktlich (unter ' + K.verspaetetAb + ' min)<br>' + versp.length + ' von ' + fahrend + ' Zügen verspätet · Ø ' + schnitt.toFixed(1).replace('.', ',') + ' min' });

        // Baustellen-/Störungsmeldungen (HIM): je Meldung betroffene Bahnhöfe und Züge sammeln
        var him = {};
        gut.forEach(function (e) {
            e.halte.forEach(function (h) {
                Object.keys(h.him).forEach(function (id) {
                    var m = h.him[id];
                    if (m.bis && m.bis < jetzt) return;
                    var x = him[id] || (him[id] = { m: m, bahnhoefe: {}, zuege: {} });
                    x.bahnhoefe[e.b.kurz] = 1; x.zuege[h.zug] = 1;
                });
            });
        });
        var himListe = Object.keys(him).map(function (k) { return him[k]; }).sort(function (a, b) { return (b.m.prio - a.m.prio) || (Object.keys(b.zuege).length - Object.keys(a.zuege).length); });
        var aktiv = himListe.filter(function (x) { return !x.m.von || x.m.von <= jetzt; });
        var proKat = {};
        himListe.forEach(function (x) { proKat[x.m.kat] = (proKat[x.m.kat] || 0) + 1; });
        var stoer = himListe.filter(function (x) { return !/BAU/i.test(x.m.kat); }).length;
        B.kachel('ep-bfHim', { wert: himListe.length, stufe: stoer ? 'hoch' : himListe.length ? 'gering' : 'ok',
            grafik: B.stufenBalken(Object.keys(proKat).map(function (k) { return [katName(k), proKat[k], /BAU/i.test(k) ? 'gering' : 'hoch']; })),
            info: himListe.length ? Object.keys(proKat).map(function (k) { return proKat[k] + '× ' + B.esc(katName(k)); }).join(', ') +
                (aktiv.length < himListe.length ? '<br>' + (himListe.length - aktiv.length) + ' beginnen später' : '') : 'keine Baustellen-/Störungsmeldungen' });
        B.kachel('ep-bfGleis', { wert: gleis.length, stufe: gleis.length >= 5 ? 'gering' : '', info: 'Gleiswechsel<br>' + (gleis.slice(0, 2).map(function (x) { return B.esc(x.h.zug + ' (' + x.bahnhoefe[0] + ' ' + x.h.gleisWechsel + ')'); }).join(', ') || 'keine') });

        // Lage je Bahnhof (Balken: pünktlich, verspätet, Ausfall)
        var max = Math.max.apply(null, erg.map(function (e) { return e.halte.length; }).concat([1]));
        B.$('ep-bfLage').innerHTML = '<div class="ep-db-hbalken breit">' + erg.map(function (e) {
            var p = e.halte.length - e.ausfaelle.length - e.verspaetet.length;
            var teile = [[p, '#22c55e', 'pünktlich'], [e.verspaetet.length, '#f97316', 'verspätet'], [e.ausfaelle.length, '#ef4444', 'fallen aus']];
            return '<div class="z"><a href="' + tafelLink(e.b) + '" title="Tafel ' + B.esc(e.b.name) + '"><b>' + B.esc(e.b.kurz) + '</b></a><span class="b">' +
                (e.fehler ? '<em class="ep-wn-meta">nicht abrufbar</em>' : e.ohneZuege ? '<em class="ep-wn-meta" style="color:#c084fc">kein Zug im Fahrplan – Sperrung/Ersatzverkehr?</em>' : teile.map(function (t) { return t[0] ? '<i style="width:' + (t[0] / max * 100).toFixed(1) + '%;background:' + t[1] + '" title="' + t[0] + ' ' + t[2] + '">' + t[0] + '</i>' : ''; }).join('')) +
                '</span><span class="s">' + (e.fehler ? '–' : e.halte.length) + '</span></div>';
        }).join('') + '</div><div class="ep-db-legende"><span><i class="ep-db-farbe" style="background:#22c55e"></i>pünktlich</span><span><i class="ep-db-farbe" style="background:#f97316"></i>verspätet ≥ ' + K.verspaetetAb + ' min</span><span><i class="ep-db-farbe" style="background:#ef4444"></i>Ausfall</span><span>Halte in den nächsten ' + K.minuten + ' min · Name anklicken = Tafel</span></div>';

        // Liste Einschränkungen (HIM)
        B.$('ep-bfHimListe').innerHTML = himListe.length ? '<ul class="ep-db-liste">' + himListe.map(function (x) {
            var z = Object.keys(x.zuege), bh = Object.keys(x.bahnhoefe);
            var zukunft = x.m.von && x.m.von > jetzt;
            return '<li><span class="ep-db-ab klein" style="border-color:' + katFarbe(x.m.kat) + '">' + B.esc(katName(x.m.kat)) + '</span> ' +
                '<b>' + (zukunft ? 'ab ' + B.esc(tagUhr(x.m.von)) : 'bis ' + B.esc(tagUhr(x.m.bis))) + '</b>' +
                '<span class="ep-wn-meta"> · seit ' + B.esc(tagUhr(x.m.von)) + '</span>' +
                '<div class="ep-db-klein-text">' + z.length + ' Züge betroffen: ' + B.esc(z.slice(0, 8).join(', ')) + (z.length > 8 ? ' …' : '') + '<br>an ' + B.esc(bh.join(', ')) + '</div></li>';
        }).join('') + '</ul>' : '<div class="ep-db-leer ok">Keine Baustellen- oder Störungsmeldungen zu Zügen im Zeitfenster.</div>';

        // Liste Ausfälle und auffällige Verspätungen
        var stark = versp.filter(function (x) { return x.h.verspaetung >= 20; }).sort(function (a, b) { return b.h.verspaetung - a.h.verspaetung; });
        function zeile(x, art) {
            var h = x.h, gr = Object.keys(h.gruende).map(grundText);
            return '<li><span class="ep-db-ab klein" style="border-color:' + (art === 'a' ? '#ef4444' : '#f97316') + '">' + (art === 'a' ? (h.teilAusfall && !h.ausfall ? 'Teilausfall' : 'Ausfall') : '+' + h.verspaetung + ' min') + '</span> ' +
                '<b>' + B.esc(h.zug) + (h.linie ? ' (' + B.esc(h.linie) + ')' : '') + '</b> ' + B.esc(B.uhr(h.soll)) + (h.ziel ? ' → ' + B.esc(h.ziel) : '') +
                '<span class="ep-wn-meta"> · ' + B.esc(x.bahnhoefe.slice(0, 3).join(', ')) + '</span>' +
                (gr.length ? '<div class="ep-db-klein-text">' + B.esc(gr.join(' · ')) + '</div>' : '') + '</li>';
        }
        B.$('ep-bfAusfallListe').innerHTML = ausf.length || stark.length ? '<ul class="ep-db-liste">' + ausf.map(function (x) { return zeile(x, 'a'); }).join('') + stark.map(function (x) { return zeile(x, 'v'); }).join('') + '</ul>'
            : '<div class="ep-db-leer ok">Keine Ausfälle und keine Verspätungen über 20 Minuten.</div>';

        // Verspätungsgründe (Anzahl Züge je Grund)
        var gruende = {};
        alleZuege.forEach(function (x) { Object.keys(x.h.gruende).forEach(function (c) { gruende[c] = (gruende[c] || 0) + 1; }); });
        var gl = Object.keys(gruende).sort(function (a, b) { return gruende[b] - gruende[a]; }).slice(0, 8), gmax = gl.length ? gruende[gl[0]] : 1;
        B.$('ep-bfGruende').innerHTML = gl.length ? '<div class="ep-db-hbalken breit">' + gl.map(function (c) {
            var sicher = /^(2|3|5|6|7|8|10|11|15|16|17|18|19|20|28|33|35|38|41|53|59|65|66|67)$/.test(c); // einsatzrelevant (Polizei, Feuerwehr, Personen/Tiere, Unfall, Unwetter …)
            return '<div class="z"><b title="Code ' + c + '">' + B.esc(grundText(c)) + '</b><span class="b"><i style="width:' + (gruende[c] / gmax * 100).toFixed(1) + '%;background:' + (sicher ? '#ef4444' : '#94a3b8') + '">' + gruende[c] + '</i></span><span class="s">' + gruende[c] + '</span></div>';
        }).join('') + '</div><div class="ep-db-legende"><span><i class="ep-db-farbe" style="background:#ef4444"></i>einsatzrelevant (Feuerwehr, Personen/Tiere im Gleis, Unfall, Unwetter …)</span><span>Anzahl Züge</span></div>'
            : '<div class="ep-db-leer ok">Keine Verspätungsgründe gemeldet.</div>';

        // Karte: Bahnhöfe nach Lage einfärben
        if (B.karte && window.L) {
            if (ebene) ebene.remove();
            ebene = L.layerGroup().addTo(B.karte);
            erg.forEach(function (e) {
                var st = stufeBahnhof(e);
                L.circleMarker([e.b.lat, e.b.lon], { radius: 8, color: '#0f141c', weight: 2, fillColor: STUFE_FARBE[st], fillOpacity: 0.95 })
                    .bindPopup('<b>' + B.esc(e.b.name) + '</b><br>' + (e.fehler ? 'nicht abrufbar' : e.ohneZuege ? 'Kein Zug im Fahrplan (nächste ' + K.minuten + ' min) – Streckensperrung oder Ersatzverkehr? Details: strecken-info.de' :
                        e.halte.length + ' Halte · ' + e.ausfaelle.length + ' Ausfälle · ' + e.verspaetet.length + ' verspätet' + (e.gleis.length ? ' · ' + e.gleis.length + ' Gleiswechsel' : '')) +
                        '<br><a href="' + tafelLink(e.b) + '">Tafel</a> · <a href="gleisplan.html?bf=' + encodeURIComponent(e.b.rl100) + '">Gleisplan</a>')
                    .bindTooltip(B.esc(e.b.kurz))
                    .addTo(ebene);
            });
        }
    }

    B.start.push(function () {
        if (lage() !== 'bahn') return;
        B.dwdFilter = K.dwdFilter; B.ninaFilter = K.ninaFilter;
        B.dwdText = 'Warnung vor Sturm/Glätte/Gewitter'; B.ninaText = 'Bahn-/Unfallmeldung';
        B.zusatz.push(bfIris);
    });
})();
