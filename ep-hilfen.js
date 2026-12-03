/*
 * ep-hilfen.js – Einsatzhilfen (hilfen.html)
 *
 * 1. Gefahrstoff-Schnellsuche nach UN-Nummer oder Bezeichnung (Daten_Gefahrstoffe.js, aus Wikipedia
 *    „Liste der UN-Nummern“, CC BY-SA 4.0) mit Warntafel, Erklärung der Gefahrnummer und der Klasse.
 *    Funktioniert ohne Internet (Daten liegen im Portal-Ordner).
 * 2. Rechner: Schlauchleitung/Pumpendruck, Atemschutz, Löschwasser und Pendelverkehr, Absperrbereiche.
 *
 * Alle Werte sind Näherungen bzw. Anhaltswerte für die Ausbildung und Planung – ohne Gewähr.
 * Maßgeblich sind ADR/RID, Feuerwehr-Dienstvorschriften und örtliche Vorgaben.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_HILFEN = {
    maxTreffer: 60,
    // Schläuche: Innendurchmesser (mm) und Länge eines Schlauchs (m)
    schlaeuche: [
        { name: 'A (110 mm)', d: 110, laenge: 5 },
        { name: 'B (75 mm)', d: 75, laenge: 20 },
        { name: 'C 52 (52 mm)', d: 52, laenge: 15 },
        { name: 'C 42 (42 mm)', d: 42, laenge: 15 },
        { name: 'D (25 mm)', d: 25, laenge: 15 }
    ],
    // Faustwert Reibungsverlust: B-Schlauch, 100 m, 800 l/min ≈ 1,0 bar; andere Werte quadratisch (Durchfluss) bzw.
    // mit der 5. Potenz des Durchmessers umgerechnet (Näherung)
    reibung: { bar: 1.0, d: 75, q: 800, l: 100 },
    links: {
        gestis: 'https://gestis.dguv.de/',
        eriCards: 'https://ericards.net/',
        wikipedia: 'https://de.wikipedia.org/w/index.php?search='
    }
};

(function () {
    'use strict';
    var K = window.EP_HILFEN;
    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function zahl(id) { var v = parseFloat(String(($(id) || {}).value || '').replace(',', '.')); return isNaN(v) ? 0 : v; }
    function fmt(x, n) { return (Math.round(x * Math.pow(10, n || 0)) / Math.pow(10, n || 0)).toLocaleString('de-DE'); }

    // -----------------------------------------------------------------
    // Gefahrstoffe
    // -----------------------------------------------------------------
    var ZIFFER = {
        '2': 'Entweichen von Gas durch Druck oder chemische Reaktion',
        '3': 'Entzündbarkeit von flüssigen Stoffen (Dämpfen) und Gasen oder selbsterhitzungsfähiger flüssiger Stoff',
        '4': 'Entzündbarkeit fester Stoffe oder selbsterhitzungsfähiger fester Stoff',
        '5': 'Oxidierende (brandfördernde) Wirkung',
        '6': 'Giftigkeit oder Ansteckungsgefahr',
        '7': 'Radioaktivität',
        '8': 'Ätzwirkung',
        '9': 'Gefahr einer spontanen heftigen Reaktion'
    };
    var SONDER = {
        '22': 'tiefgekühlt verflüssigtes Gas, erstickend',
        '44': 'entzündbarer fester Stoff, der sich bei erhöhter Temperatur in geschmolzenem Zustand befindet',
        '90': 'umweltgefährdender Stoff; verschiedene gefährliche Stoffe',
        '99': 'verschiedene gefährliche Stoffe in erwärmtem Zustand'
    };
    var KLASSE = {
        '1': 'Explosive Stoffe und Gegenstände mit Explosivstoff', '2': 'Gase', '3': 'Entzündbare flüssige Stoffe',
        '4.1': 'Entzündbare feste Stoffe, selbstzersetzliche Stoffe, desensibilisierte explosive Stoffe',
        '4.2': 'Selbstentzündliche Stoffe', '4.3': 'Stoffe, die in Berührung mit Wasser entzündbare Gase entwickeln',
        '5.1': 'Entzündend (oxidierend) wirkende Stoffe', '5.2': 'Organische Peroxide', '6.1': 'Giftige Stoffe',
        '6.2': 'Ansteckungsgefährliche Stoffe', '7': 'Radioaktive Stoffe', '8': 'Ätzende Stoffe',
        '9': 'Verschiedene gefährliche Stoffe und Gegenstände'
    };

    function erklaereGz(gz) {
        if (!gz) return [];
        var teile = String(gz).split(/\s*\+\s*/), aus = [];
        teile.forEach(function (g) {
            g = g.trim();
            var x = /^X/i.test(g), z = g.replace(/^X/i, '');
            var s = [];
            if (x) s.push('<b>X</b>: reagiert gefährlich mit Wasser – <b>kein Wasser</b> (nur mit Zustimmung von Sachverständigen)');
            if (SONDER[z]) s.push('<b>' + esc(z) + '</b>: ' + esc(SONDER[z]));
            else {
                var gesehen = {};
                z.split('').forEach(function (c, i) {
                    if (c === '0' || gesehen[c]) return;
                    gesehen[c] = true;
                    if (ZIFFER[c]) s.push('<b>' + c + '</b>: ' + esc(ZIFFER[c]) + (z.split(c).length > 2 ? ' – <b>verstärkt</b> (Ziffer doppelt)' : ''));
                });
            }
            if (s.length) aus.push(s.join('<br>'));
        });
        return aus;
    }

    function warntafel(gz, un) {
        return '<div class="ep-hf-tafel" aria-label="Warntafel ' + esc(gz) + ' / ' + esc(un) + '">' +
            '<div>' + esc(gz || ' ') + '</div><div>' + esc(un) + '</div></div>';
    }

    var daten = null;
    function stoffe() {
        if (daten) return daten;
        var g = window.epGefahrstoffe;
        if (!g || !g.eintraege) return null;
        daten = g.eintraege.map(function (e) { return { un: e[0], gz: e[1], kl: e[2], name: e[3], suche: (e[0] + ' ' + e[3]).toLowerCase() }; });
        return daten;
    }

    function suche() {
        var liste = stoffe(), q = ($('ep-hfSuche').value || '').trim().toLowerCase(), ziel = $('ep-hfTreffer');
        if (!liste) { ziel.innerHTML = '<div class="ep-wn-leer ep-wn-fehlertext">Daten_Gefahrstoffe.js fehlt im Portal-Ordner.</div>'; return; }
        if (!q) { ziel.innerHTML = '<div class="ep-wn-leer">UN-Nummer (z. B. 1203) oder Stoffname (z. B. Chlor) eingeben.</div>'; return; }
        var ziffern = q.replace(/^un\s*/, '');
        var treffer;
        if (/^\d{1,4}$/.test(ziffern)) {
            treffer = liste.filter(function (s) { return s.un.indexOf(ziffern) === 0; });
        } else {
            var worte = q.split(/\s+/);
            treffer = liste.filter(function (s) { return worte.every(function (w) { return s.suche.indexOf(w) >= 0; }); });
            treffer.sort(function (a, b) { return (a.name.toLowerCase().indexOf(worte[0]) === 0 ? 0 : 1) - (b.name.toLowerCase().indexOf(worte[0]) === 0 ? 0 : 1); });
        }
        var gesamt = treffer.length;
        treffer = treffer.slice(0, K.maxTreffer);
        if (!gesamt) { ziel.innerHTML = '<div class="ep-wn-leer">Kein Eintrag gefunden.</div>'; return; }
        ziel.innerHTML = '<div class="ep-wn-meta" style="margin:0 0 8px">' + gesamt + ' Treffer' + (gesamt > treffer.length ? ', die ersten ' + treffer.length + ' angezeigt' : '') + '</div>' +
            treffer.map(function (s) {
                var gz = erklaereGz(s.gz), kl = KLASSE[s.kl] || KLASSE[String(s.kl).split('.')[0]] || '';
                return '<div class="card ep-hf-stoff">' + warntafel(s.gz, s.un) +
                    '<div class="ep-hf-stoff-text"><div class="ep-hf-stoff-name">UN ' + esc(s.un) + ' – ' + esc(s.name) + '</div>' +
                    '<div class="ep-wn-meta">Klasse ' + esc(s.kl || '–') + (kl ? ': ' + esc(kl) : '') + (s.gz ? '' : ' · keine Gefahrnummer angegeben') + '</div>' +
                    (gz.length ? '<div class="ep-hf-gz">' + gz.join('<hr>') + '</div>' : '') +
                    '<div class="ep-hf-links"><a class="doc-link" href="' + esc(K.links.gestis) + '" target="_blank" rel="noopener">GESTIS-Stoffdatenbank</a> · ' +
                    '<a class="doc-link" href="' + esc(K.links.eriCards) + '" target="_blank" rel="noopener">ERI-Cards</a> · ' +
                    '<a class="doc-link" href="' + esc(K.links.wikipedia + encodeURIComponent(s.name.split(/[,(]/)[0].trim())) + '" target="_blank" rel="noopener">Wikipedia</a></div>' +
                    '</div></div>';
            }).join('');
    }

    // -----------------------------------------------------------------
    // Rechner
    // -----------------------------------------------------------------
    function rechneSchlauch() {
        var s = K.schlaeuche[+$('ep-hfSTyp').value] || K.schlaeuche[1], R = K.reibung;
        var l = zahl('ep-hfSLaenge'), q = zahl('ep-hfSQ'), h = zahl('ep-hfSHoehe'), p0 = zahl('ep-hfSDruck');
        var reib = R.bar * (l / R.l) * Math.pow(q / R.q, 2) * Math.pow(R.d / s.d, 5);
        var hoehe = h / 10, pumpe = p0 + reib + hoehe;
        $('ep-hfSErg').innerHTML =
            '<div>Schläuche: <b>' + Math.ceil(l / s.laenge) + ' × ' + esc(s.name.split(' (')[0]) + '</b> (' + s.laenge + ' m)</div>' +
            '<div>Reibungsverlust: <b>' + fmt(reib, 1) + ' bar</b></div>' +
            '<div>Höhenunterschied: <b>' + (hoehe >= 0 ? '+' : '') + fmt(hoehe, 1) + ' bar</b> (10 m ≈ 1 bar)</div>' +
            '<div class="ep-hf-gross">Pumpenausgangsdruck ≈ ' + fmt(pumpe, 1) + ' bar</div>' +
            (pumpe > 16 ? '<div class="ep-wn-fehlertext">Über 16 bar: Verstärkerpumpe oder zweite Leitung einplanen.</div>' : '') +
            (reib > 4 ? '<div class="ep-wn-fehlertext">Hoher Reibungsverlust: größeren Schlauch oder Parallelleitung prüfen.</div>' : '');
    }

    function rechneAtemschutz() {
        var v = zahl('ep-hfAVol'), p = zahl('ep-hfADruck'), rest = zahl('ep-hfARest'), verbr = zahl('ep-hfAVerbr');
        var luft = v * Math.max(0, p - rest), min = verbr > 0 ? luft / verbr : 0;
        var start = zahl('ep-hfAStart'), ziel = zahl('ep-hfAZiel');
        var rueck = start > ziel && ziel > 0 ? 2 * (start - ziel) : 0;
        $('ep-hfAErg').innerHTML =
            '<div>Nutzbare Luft: <b>' + fmt(luft, 0) + ' l</b> (' + fmt(v, 1) + ' l × ' + fmt(p - rest, 0) + ' bar)</div>' +
            '<div class="ep-hf-gross">Einsatzzeit ≈ ' + fmt(min, 0) + ' min</div>' +
            '<div class="ep-wn-meta">bei ' + fmt(verbr, 0) + ' l/min Luftverbrauch (schwere Arbeit: 50–80 l/min)</div>' +
            (rueck ? '<div style="margin-top:8px">Hinweg verbraucht ' + fmt(start - ziel, 0) + ' bar → <b>Rückzug spätestens bei ' + fmt(rueck, 0) +
                ' bar</b> (doppelte Luftmenge des Hinwegs)' + (rueck >= ziel ? ' – <span class="ep-wn-fehlertext">sofort zurück!</span>' : '') + '</div>' : '');
    }

    function rechneWasser() {
        var vorrat = zahl('ep-hfWVorrat'), q = zahl('ep-hfWQ');
        var tank = zahl('ep-hfWTank'), fahrt = zahl('ep-hfWFahrt'), fuell = zahl('ep-hfWFuell'), leer = zahl('ep-hfWLeer'), n = Math.max(1, zahl('ep-hfWAnzahl'));
        var dauer = q > 0 ? vorrat * 1000 / q : 0;
        var umlauf = 2 * fahrt + fuell + leer, leistung = umlauf > 0 ? n * tank / umlauf : 0;
        $('ep-hfWErg').innerHTML =
            '<div class="ep-hf-gross">Vorrat reicht ≈ ' + fmt(dauer, 0) + ' min</div>' +
            '<div class="ep-wn-meta">' + fmt(vorrat, 1) + ' m³ bei ' + fmt(q, 0) + ' l/min</div>' +
            '<div style="margin-top:8px">Pendelverkehr: Umlauf ' + fmt(umlauf, 0) + ' min je Fahrzeug → <b>≈ ' + fmt(leistung, 0) + ' l/min</b> mit ' + n + ' Fahrzeug(en)</div>' +
            (q > 0 && leistung > 0 ? '<div>' + (leistung >= q ? 'Pendelverkehr deckt die Entnahme.' :
                '<span class="ep-wn-fehlertext">Reicht nicht: etwa ' + Math.ceil(q * umlauf / tank) + ' Fahrzeuge nötig.</span>') + '</div>' : '');
    }

    function bindeRechner(ids, fn) {
        ids.forEach(function (id) { var e = $(id); if (e) { e.addEventListener('input', fn); e.addEventListener('change', fn); } });
        fn();
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)hilfen\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-hfSuche')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        var g = window.epGefahrstoffe;
        if (g) $('ep-hfStand').textContent = (g.eintraege || []).length + ' Einträge, Stand ' + g.stand;
        var t = null;
        $('ep-hfSuche').addEventListener('input', function () { clearTimeout(t); t = setTimeout(suche, 150); });
        // Suchbegriff aus der Adresse übernehmen (hilfen.html?un=1203)
        var m = /[?&](?:un|q)=([^&#]+)/.exec(location.search);
        if (m) $('ep-hfSuche').value = decodeURIComponent(m[1].replace(/\+/g, ' '));
        suche();

        $('ep-hfSTyp').innerHTML = K.schlaeuche.map(function (s, i) { return '<option value="' + i + '"' + (s.d === 75 ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
        bindeRechner(['ep-hfSTyp', 'ep-hfSLaenge', 'ep-hfSQ', 'ep-hfSHoehe', 'ep-hfSDruck'], rechneSchlauch);
        bindeRechner(['ep-hfAVol', 'ep-hfADruck', 'ep-hfARest', 'ep-hfAVerbr', 'ep-hfAStart', 'ep-hfAZiel'], rechneAtemschutz);
        bindeRechner(['ep-hfWVorrat', 'ep-hfWQ', 'ep-hfWTank', 'ep-hfWFahrt', 'ep-hfWFuell', 'ep-hfWLeer', 'ep-hfWAnzahl'], rechneWasser);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
