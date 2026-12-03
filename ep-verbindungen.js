/*
 * ep-verbindungen.js – viele Zugverbindungen auf einer Seite (verbindungen.html)
 *
 * Quelle: SharePoint-Liste "Zugverbindungen" bzw. Daten_Zugverbindungen.js (Doppelklick-Fassung),
 * eine Zeile je Zug: zug (z. B. "RE 4118"), abfahrt (ungefähr, am Anfangsbahnhof) und/oder
 * ankunft (ungefähr, am Endbahnhof), datum (leer = täglich), gruppe, zustaendig, bemerkung,
 * aktiv (Nein = ausblenden), optional bahnhof (nur als Suchhilfe). Vorlage: vorlagen/Zugverbindungen.xlsx
 * Ohne Bahnhof wird der Zug an Knotenbahnhöfen gesucht (EP_BAHNHOF.verbindungen.suchbahnhoefe);
 * angezeigt wird immer der ganze Laufweg vom Anfangs- bis zum Endbahnhof.
 *
 * Anzeige: Karte mit allen Zügen (Position jetzt, Laufwege), Übersichtstabelle (sortierbar)
 * und alle Begegnungen der Züge untereinander. Verspätungen werden jede Minute neu abgefragt.
 *
 * Einbindung NACH leaflet.js, ep-bahnhoefe.js, ep-strecke.js und ep-zuege.js.
 * Aufruf: verbindungen.html · verbindungen.html?g=Gruppenname
 */
(function () {
    'use strict';

    var K = window.EP_BAHNHOF || {};
    var B = window.epBahnhof, Z = window.epZugKern, G = window.epStreckeGeo;
    if (!B || !Z) { console.error('ep-verbindungen.js: ep-bahnhoefe.js, ep-strecke.js und ep-zuege.js müssen vorher eingebunden sein.'); return; }
    var norm = B.norm, esc = B.esc, uhr = Z.uhr;
    function $(id) { return document.getElementById(id); }

    var FARBEN = ['#d62728', '#1f77b4', '#2ca02c', '#9467bd', '#e67e00', '#0f9fb4', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22'];
    var zuege = [], gruppen = [], treffer = {};      // treffer: "i|j" -> [Begegnungen]
    var karte, ebeneLinien, ebenePos, ebeneTreffer;
    var sortierung = B.speicherLies('ep-vb-sort') || { feld: 'zeit', auf: true };
    var gruppeFilter = '', textFilter = '';
    var zeigeLinien = B.speicherLies('ep-vb-linien') !== false, zeigeTreffer = B.speicherLies('ep-vb-treffer') !== false;
    var nurKuenftig = true, artFilter = '';

    // --- Datum: leer = täglich; "30.11.2026", ISO (SharePoint) ---------------
    function istHeute(t) {
        t = String(t || '').trim();
        if (!t) return true;
        var d, m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
        if (m) d = new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
        else d = new Date(t);
        return !isNaN(d) && d.toDateString() === new Date().toDateString();
    }
    // Tag des Eintrags (leer = heute)
    function tagVon(t) {
        t = String(t || '').trim();
        var m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/), d = m ? new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]) : (t ? new Date(t) : new Date());
        if (isNaN(d)) d = new Date();
        d.setHours(0, 0, 0, 0); return d;
    }
    // Uhrzeit "13:05", "13.05", "1305", Excel-Bruchteil (0,545…) oder ISO-Datum -> Date am Tag
    function zeitVon(t, tag) {
        if (t == null || t === '') return null;
        var x = String(t).trim(), m, d = new Date(tag);
        if (/^\d{4}-\d{2}-\d{2}T/.test(x)) { var i = new Date(x); if (!isNaN(i)) { d.setHours(i.getHours(), i.getMinutes()); return d; } }
        if (/^0?[.,]\d+$/.test(x)) { var min = Math.round(parseFloat(x.replace(',', '.')) * 1440); d.setHours(Math.floor(min / 60), min % 60); return d; }
        m = x.match(/^(\d{1,2})(?:[:.h ]?(\d{2}))?/);
        if (!m || +m[1] > 23) return null;
        d.setHours(+m[1], m[2] ? +m[2] : 0); return d;
    }

    function ja(t) { t = norm(t); return t === '' || ['ja', 'j', 'x', '1', 'wahr', 'true'].indexOf(t) > -1; }

    function farbeVon(g) { var i = gruppen.indexOf(g || ''); return FARBEN[(i < 0 ? 0 : i) % FARBEN.length]; }

    // --- Laden -----------------------------------------------------------
    function ladeListe() {
        return B.ladeQuelle(K.verbindungen).then(function (liste) {
            var gesehen = {};
            liste.forEach(function (r) {
                var p = Z.leseZug(r.zug);
                if (!p || !ja(r.aktiv) || !istHeute(r.datum)) return;
                var key = norm(p.kat + p.nr);
                if (gesehen[key]) return;
                gesehen[key] = true;
                var tag = tagVon(r.datum), ab = zeitVon(r.abfahrt, tag), an = zeitVon(r.ankunft, tag);
                if (ab && an && an < ab) an = new Date(an.getTime() + 86400000);     // über Mitternacht
                var ort = String(r.bahnhof || '').trim();
                zuege.push({ zug: (p.kat + ' ' + p.nr).trim(), kat: p.kat, nr: p.nr, ort: ort, mitOrt: !!ort, ab: ab, an: an,
                    stunde: ort && (ab || an) ? (ab || an).getHours() : null, abIstStart: true,
                    gruppe: r.gruppe || '', zustaendig: r.zustaendig || '', bemerkung: r.bemerkung || '' });
            });
            neuIndizieren();
        });
    }

    // Gruppen, Farben und laufende Nummern neu vergeben (nach Laden/Entfernen von Einträgen)
    function neuIndizieren() {
        gruppen = [];
        zuege.forEach(function (z) { if (gruppen.indexOf(z.gruppe) < 0) gruppen.push(z.gruppe); });
        gruppen.sort(function (a, b) { return a.localeCompare(b, 'de'); });
        zuege.forEach(function (z, i) { z.i = i; z.farbe = farbeVon(z.gruppe); });
        var sel = $('ep-vbGruppe');
        if (sel) {
            if (gruppeFilter && gruppen.indexOf(gruppeFilter) < 0) gruppeFilter = '';
            sel.innerHTML = '<option value="">Alle Gruppen</option>' + gruppen.map(function (x) {
                return '<option value="' + esc(x) + '"' + (x === gruppeFilter ? ' selected' : '') + '>' + esc(x || '(ohne Gruppe)') + '</option>';
            }).join('');
        }
    }

    function sichtbar(z) {
        if (z.doppelt) return false;            // derselbe Zug ist schon als anderer Eintrag geladen
        if (gruppeFilter && z.gruppe !== gruppeFilter && (z.weitere || []).indexOf(gruppeFilter) < 0) return false;
        if (!textFilter) return true;
        return (' ' + [z.zug, z.linie, z.start, z.ziel, z.ort, z.gruppe, z.zustaendig, z.bemerkung, z.suchtext].map(norm).join(' ')).indexOf(textFilter) > -1;
    }

    // Begegnungen eines Zuges mit allen anderen (Vorfilter: Zeit und Fläche überlappen)
    function box(z) {
        if (z.box || !z.verlauf) return z.box;
        var b = [90, 180, -90, -180, Infinity, -Infinity];
        z.verlauf.forEach(function (p) {
            b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
            b[4] = Math.min(b[4], p[2]); b[5] = Math.max(b[5], p[2]);
        });
        return (z.box = b);
    }
    function berechneTreffer(z) {
        zuege.forEach(function (y) {
            if (y === z || !y.verlauf || !z.verlauf || y.luftlinie || z.luftlinie || y.doppelt || z.doppelt || zuege.indexOf(z) < 0) return;
            var a = z.i < y.i ? z : y, b = z.i < y.i ? y : z, k = a.i + '|' + b.i, ba = box(a), bb = box(b);
            if (ba[4] > bb[5] || bb[4] > ba[5] || ba[0] > bb[2] + 0.01 || bb[0] > ba[2] + 0.01 || ba[1] > bb[3] + 0.01 || bb[1] > ba[3] + 0.01) { delete treffer[k]; return; }
            var t = Z.begegnungen(a, b);
            if (t.length) treffer[k] = t.map(function (x) { x.a = a; x.b = b; return x; }); else delete treffer[k];
        });
    }

    // --- Darstellung: Kennzahlen --------------------------------------------
    function zeichneKennzahlen() {
        var sicht = zuege.filter(sichtbar), jetzt = Date.now(), n = { alle: sicht.length, unterwegs: 0, versp: 0, ausfall: 0, fehler: 0, laden: 0 };
        sicht.forEach(function (z) {
            if (z.fehler) n.fehler++;
            else if (!z.verlauf) n.laden++;
            else {
                if (z.ausfall) n.ausfall++;
                if ((z.verspaetung || 0) >= 5) n.versp++;
                var s = Z.stand(z, jetzt);
                if (s && (s.art === 'unterwegs' || s.art === 'halt')) n.unterwegs++;
            }
        });
        $('ep-vbZahlen').innerHTML =
            kachel(n.alle, 'Züge') + kachel(n.unterwegs, 'unterwegs') + kachel(n.versp, 'ab 5 min verspätet', n.versp ? 'ep-rot' : '') +
            kachel(n.ausfall, 'Ausfälle', n.ausfall ? 'ep-rot' : '') + kachel(anzahlTreffer(), 'Begegnungen (kommend)') +
            (n.laden ? kachel(n.laden, 'werden geladen …') : '') + (n.fehler ? kachel(n.fehler, 'nicht gefunden', 'ep-orange') : '') +
            reisendeKacheln(sicht);
    }
    function reisendeKacheln(sicht) {
        var r = { n: 0, b: 0, c: 0, bg: 0, da: false };
        sicht.forEach(function (z) { if (z.reise) { r.da = true; r.n += z.reise.n; r.b += z.reise.b; r.c += z.reise.c; r.bg += z.reise.bg; } });
        if (!r.da) return '';
        return kachel(r.n.toLocaleString('de-DE'), 'Reisende (CSV)') + kachel(r.b + ' / ' + r.c, 'Kat. B / Kat. C', r.c ? 'ep-rot' : r.b ? 'ep-orange' : '') +
            (r.bg ? kachel(r.bg, 'Begleitkräfte') : '');
    }
    function kachel(z, t, kl) { return '<div class="ep-vb-kachel"><strong class="' + (kl || '') + '">' + z + '</strong><span>' + esc(t) + '</span></div>'; }

    function alleTreffer() {
        var l = [], jetzt = Date.now();
        Object.keys(treffer).forEach(function (k) {
            treffer[k].forEach(function (t) {
                if (!sichtbar(t.a) || !sichtbar(t.b)) return;
                if (nurKuenftig && t.t.getTime() < jetzt - 120000) return;
                if (artFilter && t.art.indexOf(artFilter) !== 0) return;
                l.push(t);
            });
        });
        return l.sort(function (x, y) { return x.t - y.t; });
    }
    function anzahlTreffer() { var a = nurKuenftig, f = artFilter; nurKuenftig = true; artFilter = ''; var n = alleTreffer().length; nurKuenftig = a; artFilter = f; return n; }

    // --- Darstellung: Tabelle -------------------------------------------------
    function statusText(z) {
        if (z.fehler) return { t: z.fehler, k: 'ep-orange', w: 9 };
        if (!z.verlauf) return { t: z.status || (z.fund || z.mitOrt ? 'wartet …' : 'wird gesucht …'), k: '', w: 8 };
        if (z.ausfall) return { t: 'fällt aus', k: 'ep-rot', w: 7 };
        var s = Z.stand(z, Date.now());
        if (!s) return { t: '', k: '', w: 6 };
        if (s.art === 'vor') return { t: 'Abfahrt ' + s.naechster.name + ' ' + uhr(s.zeit), k: '', w: 2 };
        if (s.art === 'halt') return { t: 'Halt in ' + s.halt.name + ' bis ' + uhr(s.zeit), k: '', w: 1 };
        if (s.art === 'unterwegs') return { t: s.halt.name + ' → ' + s.naechster.name + ' (an ' + uhr(s.zeit) + ')', k: '', w: 1 };
        return { t: 'angekommen in ' + s.halt.name, k: 'ep-via', w: 5 };
    }

    function startZeit(z) { var h = z.halte && z.halte[0]; return (h && (h.ab || h.an)) || null; }
    function zielZeit(z) { var h = z.halte && z.halte[z.halte.length - 1]; return (h && (h.an || h.ab)) || null; }
    // Sortierzeit: Abfahrt am Start (Fahrplan, sonst erfasst), ersatzweise Ankunft
    function bezugZeit(z) { return startZeit(z) || z.ab || zielZeit(z) || z.an || null; }

    // Zelle "Abfahrt"/"Ankunft": Bahnhof und Zeit laut Fahrplan; erfasste Zeit, solange unbekannt oder abweichend
    function endZelle(z, art) {
        var h = z.halte && z.halte[art === 'ab' ? 0 : z.halte.length - 1], plan = art === 'ab' ? startZeit(z) : zielZeit(z), erf = z[art];
        var html = h ? esc(h.name) : '';
        var zeit = plan ? '<strong class="ep-mono">' + uhr(plan) + '</strong>' : erf ? '<span class="ep-via">ca. ' + uhr(erf) + '</span>' : '';
        if (z.abIstStart && plan && erf && Math.abs(plan - erf) > 45 * 60000) zeit += ' <span class="ep-orange" title="In der Liste erfasst: ' + uhr(erf) + '">(erfasst ' + uhr(erf) + ')</span>';
        return zeit + (html ? '<div>' + html + '</div>' : '');
    }

    function sortWert(z, feld) {
        switch (feld) {
            case 'gruppe': return norm(z.gruppe);
            case 'zug': return norm(z.kat) + ('00000' + z.nr).slice(-6);
            case 'ziel': var u = zielZeit(z) || z.an; return u ? u.getTime() : 9e15;
            case 'zeit': var t = bezugZeit(z); return t ? t.getTime() : 9e15;
            case 'versp': return z.fehler ? -999 : -(z.verspaetung || 0);
            case 'status': return statusText(z).w;
            case 'zustaendig': return norm(z.zustaendig);
            case 'reise': return z.reise ? -(z.reise.c * 1e6 + z.reise.b * 1e3 + z.reise.n) : 1;
        }
        return 0;
    }

    function zeichneTabelle() {
        var mitReise = zuege.some(function (z) { return z.reise; });
        var sicht = zuege.filter(sichtbar).sort(function (a, b) {
            var x = sortWert(a, sortierung.feld), y = sortWert(b, sortierung.feld);
            var r = x < y ? -1 : x > y ? 1 : a.i - b.i;
            return sortierung.auf ? r : -r;
        });
        function kopf(feld, titel) {
            return '<th class="ep-sortierbar' + (sortierung.feld === feld ? ' aktiv' : '') + '" data-sort="' + feld + '">' + titel +
                (sortierung.feld === feld ? (sortierung.auf ? ' ▲' : ' ▼') : '') + '</th>';
        }
        var html = '<table class="ep-tafel ep-vb-tabelle"><thead><tr>' + kopf('gruppe', 'Gruppe') + kopf('zug', 'Zug') + kopf('zeit', 'Abfahrt') + kopf('ziel', 'Ankunft') + kopf('versp', 'Versp.') + kopf('status', 'Status jetzt') + (mitReise ? kopf('reise', 'Reisende') : '') + kopf('zustaendig', 'Zuständig') + '<th>Bemerkung</th><th></th></tr></thead><tbody>';
        sicht.forEach(function (z) {
            var st = statusText(z);
            html += '<tr data-zug="' + z.i + '"' + (z.ausfall ? ' class="ep-ausfall"' : '') + '>' +
                '<td><span class="ep-zg-farbe" style="background:' + z.farbe + '"></span> ' + esc(z.gruppe || '–') +
                    (z.weitere && z.weitere.length ? '<div class="ep-via">+ ' + z.weitere.map(esc).join(', ') + '</div>' : '') + '</td>' +
                '<td><strong>' + esc(z.zug) + '</strong>' + (z.linie ? ' <span class="ep-linie">' + esc(z.linie) + '</span>' : '') +
                    (z.angabe && norm(z.angabe) !== norm(z.zug) ? '<div class="ep-via">CSV: ' + esc(z.angabe) + '</div>' : '') + '</td>' +
                '<td>' + endZelle(z, 'ab') + '</td><td>' + endZelle(z, 'an') + '</td>' +
                '<td class="ep-mono">' + (z.verlauf && !z.fehler ? (z.verspaetung > 0 ? '<span class="' + (z.verspaetung >= 5 ? 'ep-rot' : 'ep-orange') + '">+' + z.verspaetung + '</span>' : z.verspaetung < 0 ? z.verspaetung : '0') : '') + '</td>' +
                '<td class="' + st.k + '">' + esc(st.t) + '</td>' +
                (mitReise ? '<td>' + reiseZelle(z) + '</td>' : '') +
                '<td>' + esc(z.zustaendig) + '</td><td class="ep-via">' + (z.luftlinie ? '<span class="ep-orange">' + esc(z.luftlinie) + '</span><br>' : '') + bemerkungHtml(z) + '</td>' +
                '<td class="ep-vb-aktion">' + (z.verlauf ? '<button type="button" class="ep-bhf-knopf" data-zeige="' + z.i + '">Karte</button>' : '') +
                    (z.ort ? '<a class="ep-bhf-knopf" href="zuege.html?z=' + encodeURIComponent(z.zug) + '@' + encodeURIComponent(z.ort) + '" title="Einzeln in der Zugkarte">Details</a>' : '') + '</td></tr>';
        });
        $('ep-vbTabelle').innerHTML = sicht.length ? html + '</tbody></table>' : '<div class="empty-message">Keine Zugverbindungen' + (gruppeFilter || textFilter ? ' für diesen Filter' : ' für heute') + '.</div>';
        $('ep-vbTabKopf').textContent = 'Übersicht (' + sicht.length + (sicht.length !== echteZuege() ? ' von ' + echteZuege() : '') + ')';
    }

    function echteZuege() { return zuege.filter(function (z) { return !z.doppelt; }).length; }
    function reiseZelle(z) {
        if (!z.reise) return '';
        var r = z.reise;
        return '<strong>' + r.n.toLocaleString('de-DE') + '</strong>' + (r.b || r.c ? '<div class="ep-via">B ' + r.b + ' · C <span class="' + (r.c ? 'ep-rot' : '') + '">' + r.c + '</span></div>' : '') +
            (r.relevanz ? '<div><span class="ep-vb-relevanz ' + relevanzKlasse(r.relevanz) + '">' + esc(r.relevanz) + '</span></div>' : '');
    }
    function relevanzKlasse(t) { t = norm(t); return /hoch|rot|3|gross|groß/.test(t) ? 'hoch' : /mittel|gelb|2/.test(t) ? 'mittel' : ''; }
    function bemerkungHtml(z) {
        if (!z.reise) return esc(z.bemerkung);
        var r = z.reise, v = r.von, n = r.nach;
        return esc(r.text) + '<div>' + (v ? esc(v.name || '') + (v.zeit ? ' ' + uhr(v.zeit) : '') : '') + ' \u2192 ' + (n ? esc(n.name || '') + (n.zeit ? ' ' + uhr(n.zeit) : '') : '') + '</div>';
    }

    function zeichneTrefferListe() {
        var l = alleTreffer();
        $('ep-vbTrKopf').textContent = 'Begegnungen (' + l.length + ')';
        if (!l.length) { $('ep-vbTreffer').innerHTML = '<div class="empty-message">Keine Begegnungen' + (nurKuenftig ? ' ab jetzt' : '') + '.</div>'; return; }
        var html = '<table class="ep-tafel"><thead><tr><th>Uhrzeit</th><th>Züge</th><th>Art</th><th>Ort</th><th></th></tr></thead><tbody>';
        l.slice(0, 500).forEach(function (t) {
            html += '<tr data-lat="' + t.p[0] + '" data-lon="' + t.p[1] + '"><td class="ep-mono"><strong>' + uhr(t.t) + '</strong></td>' +
                '<td>' + chip(t.a) + ' ' + chip(t.b) + '</td><td>' + esc(t.art) + '</td><td>' + esc(Z.ortText(t.p)) + '</td>' +
                '<td><a class="ep-bhf-knopf" href="zuege.html?z=' + encodeURIComponent(t.a.zug) + '@' + encodeURIComponent(t.a.ort) + ',' + encodeURIComponent(t.b.zug) + '@' + encodeURIComponent(t.b.ort) + '">Zugkarte</a></td></tr>';
        });
        $('ep-vbTreffer').innerHTML = html + '</tbody></table>' + (l.length > 500 ? '<div class="ep-quelle">Die ersten 500 von ' + l.length + ' Begegnungen.</div>' : '');
    }
    function chip(z) { return '<span class="ep-zg-chip" style="border-color:' + z.farbe + ';color:' + z.farbe + '">' + esc(z.zug) + '</span>'; }

    // --- Karte -----------------------------------------------------------
    function zeichneLinien() {
        ebeneLinien.clearLayers();
        if (!zeigeLinien) return;
        zuege.forEach(function (z) {
            if (!z.verlauf || !sichtbar(z)) return;
            L.polyline(z.verlauf.map(function (p) { return [p[0], p[1]]; }), { color: z.farbe, weight: 2.5, opacity: z.luftlinie ? 0.8 : 0.55, dashArray: z.luftlinie ? '6 6' : null, interactive: false }).addTo(ebeneLinien);
        });
        // Ein- und Ausstiegsorte der Reisenden aus der CSV
        zuege.forEach(function (z) {
            if (!z.reise || !sichtbar(z)) return;
            [z.reise.von, z.reise.nach].forEach(function (o, k) {
                if (!o || !isFinite(o.lat) || !isFinite(o.lon)) return;
                L.circleMarker([o.lat, o.lon], { radius: 6, color: z.farbe, weight: 2, fillColor: k ? '#ffffff' : z.farbe, fillOpacity: 1 })
                    .addTo(ebeneLinien).bindTooltip((k ? 'Ankunft ' : 'Abfahrt ') + esc(o.name || '') + (o.zeit ? ' ' + uhr(o.zeit) : '') + '<br>' + esc(z.gruppe));
            });
        });
    }
    function zeichnePositionen() {
        ebenePos.clearLayers();
        var t = Date.now();
        zuege.forEach(function (z) {
            if (!z.verlauf || !sichtbar(z) || z.ausfall) return;
            var p = Z.position(z, t);
            if (!p) return;
            var st = statusText(z);
            L.marker(p, { icon: L.divIcon({ className: 'ep-zg-pos', html: '<span style="background:' + z.farbe + '">' + esc(z.zug) + (z.verspaetung >= 5 ? ' +' + z.verspaetung : '') + '</span>', iconSize: null }) })
                .addTo(ebenePos).bindTooltip('<strong>' + esc(z.zug) + '</strong> ' + esc(z.gruppe) + '<br>' + esc(st.t) + (z.verspaetung ? '<br>Verspätung ' + z.verspaetung + ' min' : ''));
        });
    }
    function zeichneTrefferKarte() {
        ebeneTreffer.clearLayers();
        if (!zeigeTreffer) return;
        var jetzt = Date.now();
        alleTreffer().forEach(function (t) {
            if (t.t.getTime() > jetzt + 3 * 3600000) return;
            // ohne Artfilter: in der Karte nur Begegnungen auf der Strecke, nicht die vielen in Knotenbahnhöfen
            if (!artFilter && (t.art === 'gemeinsamer Halt' || t.art === 'ein Zug steht')) return;
            L.marker(t.p, { icon: L.divIcon({ className: 'ep-zg-stern', html: '★', iconSize: [22, 22], iconAnchor: [11, 11] }) })
                .addTo(ebeneTreffer).bindTooltip(esc(t.a.zug) + ' × ' + esc(t.b.zug) + ' · ' + uhr(t.t) + ' Uhr<br>' + esc(t.art));
        });
    }

    function allesNeu() {
        zeichneKennzahlen(); zeichneTabelle(); zeichneTrefferListe();
        zeichneLinien(); zeichnePositionen(); zeichneTrefferKarte();
    }
    var neuGeplant = null;
    function spaeterNeu() { if (!neuGeplant) neuGeplant = setTimeout(function () { neuGeplant = null; allesNeu(); }, 400); }

    function zoomAufSichtbare() {
        var g = L.latLngBounds([]);
        zuege.forEach(function (z) { if (z.verlauf && sichtbar(z)) z.verlauf.forEach(function (p) { g.extend([p[0], p[1]]); }); });
        if (g.isValid()) karte.fitBounds(g, { padding: [20, 20] });
    }

    // --- Züge laden (Liste und CSV) ---------------------------------------
    var lauf = { fertig: 0, gesamt: 0, such: '' };
    function fortschritt() {
        var t = lauf.fertig < lauf.gesamt ? lauf.fertig + ' von ' + lauf.gesamt + ' Zügen geladen' + (lauf.such ? ' · ' + lauf.such : '') + ' …' : '';
        $('ep-vbFortschritt').textContent = t;
        if ($('ep-vbLadeInfo')) $('ep-vbLadeInfo').textContent = t;
    }
    var ersterZoom = false;
    function fertigMit(z) {
        lauf.fertig++; fortschritt();
        if (zuege.indexOf(z) < 0) return;                       // inzwischen entfernt (neue CSV)
        geoErgaenzen(z);
        // derselbe Zug zweimal (z. B. Liste und CSV, oder zwei Vereine im selben Zug): zusammenführen
        var gleich = z.fahrt && zuege.filter(function (y) { return y !== z && !y.doppelt && y.fahrt === z.fahrt && y.verlauf; })[0];
        if (gleich) zusammenfuehren(gleich, z);
        else if (z.verlauf) berechneTreffer(z);
        if (!ersterZoom && z.verlauf && sichtbar(z)) { ersterZoom = true; zoomAufSichtbare(); }
        spaeterNeu();
    }
    function zusammenfuehren(ziel, z) {
        z.doppelt = true;
        if (z.reise) {
            if (!ziel.reise) ziel.reiseVonCsv = true;
            if (!ziel.reise) ziel.reise = { n: 0, b: 0, c: 0, bg: 0, text: '', von: z.reise.von, nach: z.reise.nach, relevanz: '' };
            ['n', 'b', 'c', 'bg'].forEach(function (k) { ziel.reise[k] += z.reise[k]; });
            ziel.reise.text = [ziel.reise.text, z.reise.text].filter(Boolean).join(' | ');
            if (!ziel.reise.relevanz || relevanzKlasse(z.reise.relevanz) === 'hoch') ziel.reise.relevanz = z.reise.relevanz || ziel.reise.relevanz;
        }
        if (z.gruppe && z.gruppe !== ziel.gruppe && (ziel.weitere || []).indexOf(z.gruppe) < 0) {
            ziel.weitere = (ziel.weitere || []).concat(z.gruppe);
            ziel.suchtext = (ziel.suchtext || '') + ' ' + z.gruppe + ' ' + (z.suchtext || '');
        }
        if (z.zustaendig && (ziel.zustaendig || '').indexOf(z.zustaendig) < 0) ziel.zustaendig = [ziel.zustaendig, z.zustaendig].filter(Boolean).join(', ');
    }

    // Eintrag ohne Fahrplan: Luftlinie zwischen Abfahrts- und Ankunftsort der CSV
    function luftlinie(z, grund) {
        var v = z.reise && z.reise.von, n = z.reise && z.reise.nach;
        geoErgaenzen(z);
        if (!v || !n || !isFinite(v.lat) || !isFinite(n.lat) || !(v.zeit || n.zeit)) {
            z.fehler = grund + (v && n && isFinite(v.lat) && isFinite(n.lat) ? '' : ' – keine Geodaten in der CSV');
            return;
        }
        var ab = v.zeit, an = n.zeit, dauer = Math.max(15, G.abstandM([v.lat, v.lon], [n.lat, n.lon]) / 1000 / 70 * 60) * 60000;
        if (!ab) ab = new Date(an.getTime() - dauer);
        if (!an || an <= ab) an = new Date(ab.getTime() + dauer);
        z.halte = [{ name: v.name || 'Abfahrt', lat: v.lat, lon: v.lon, ab: ab }, { name: n.name || 'Ankunft', lat: n.lat, lon: n.lon, an: an }];
        z.bezug = 0; z.verspaetung = 0; z.start = z.halte[0].name; z.ziel = z.halte[1].name;
        z.verlauf = [[v.lat, v.lon, ab.getTime()], [n.lat, n.lon, an.getTime()]];
        z.luftlinie = grund + ' – Luftlinie nach CSV-Zeiten';
        z.status = '';
    }

    // Fehlende Geodaten der CSV ergänzen: aus dem Laufweg des gefundenen Zuges, sonst über den Ortsnamen
    function geoErgaenzen(z) {
        if (!z.reise) return;
        [z.reise.von, z.reise.nach].forEach(function (o) {
            if (!o || (isFinite(o.lat) && isFinite(o.lon)) || !o.name) return;
            var h = (z.halte || []).filter(function (x) { return isFinite(x.lat) && norm(x.name) === norm(o.name); })[0];
            var p = h ? [h.lat, h.lon] : Z.ortKoordinate(o.name);
            if (p && isFinite(p[0])) { o.lat = p[0]; o.lon = p[1]; o.geoErgaenzt = true; }
        });
    }

    function ladeZuege(liste) {
        lauf.gesamt += liste.length; fortschritt();
        var laeufe = [];
        function lade(z) { var p = Z.ladeLauf(z, spaeterNeu).then(function () { fertigMit(z); }); laeufe.push(p); return p; }
        // 1. ohne Fahrplan (andere Verkehrsmittel, anderer Tag): sofort als Luftlinie
        liste.filter(function (z) { return z.nurLuftlinie; }).forEach(function (z) { luftlinie(z, z.nurLuftlinie); fertigMit(z); });
        var bahn = liste.filter(function (z) { return !z.nurLuftlinie; });
        // 2. CSV: am Abfahrts-/Ankunftsort zur erfassten Zeit suchen (Zugnummer oder Linie wie "RE 1")
        var amOrt = Z.parallel(bahn.filter(function (z) { return z.orte; }), 4, function (z) {
            if (z.ohneNummer) return Z.findeVerbindung(z, z.orte[0], z.orte[1]).then(function (ok) { if (ok) return lade(z); });
            return Z.findeAnOrten(z, z.orte).then(function (ok) { if (ok) return lade(z); });
        });
        return amOrt.then(function () {
            // 3. noch offen: mit Bahnhof direkt, sonst an Knotenbahnhöfen (nur echte Zugnummern)
            var offen = bahn.filter(function (z) { return !z.fund && !z.verlauf && !z.fehler && (!z.orte || z.istZugnummer); });
            var mit = offen.filter(function (z) { return z.mitOrt; }), ohne = offen.filter(function (z) { return !z.mitOrt; });
            var suche = Z.sucheZuege(ohne, lade, function (t) { lauf.such = t; fortschritt(); }).then(function (nicht) {
                lauf.such = '';
                nicht.forEach(function (z) {
                    if (z.reise) luftlinie(z, 'In der DB-Auskunft nicht gefunden');
                    else z.fehler = 'nicht gefunden – ' + (z.ab || z.an ? 'Zeit prüfen' : 'Abfahrt oder Ankunft erfassen') + ' oder einen Bahnhof angeben';
                    fertigMit(z);
                });
            });
            // CSV-Einträge mit Linie, die am Ort nicht gefunden wurden
            bahn.filter(function (z) { return z.orte && !z.fund && !z.istZugnummer; }).forEach(function (z) {
                luftlinie(z, z.ohneNummer ? 'Keine Zugnummer/Linie in der CSV, keine direkte Verbindung zur erfassten Zeit gefunden'
                    : z.kat ? z.angabe + ' am Abfahrts-/Ankunftsort nicht gefunden' : 'Keine Zugnummer');
                fertigMit(z);
            });
            return Promise.all([suche, Z.parallel(mit, 4, lade)]);
        }).then(function () { return Promise.all(laeufe); }).then(function () { zoomAufSichtbare(); allesNeu(); });
    }

    // --- CSV (z. B. Reisebewegungen zu Sportereignissen) --------------------------
    // Spalten wie: Ereignis, Verein, Reisephase, Verkehrsmittel, Anzahl_Reisende, Anzahl_KatB, Anzahl_KatC,
    // Anzahl_Begleitkraefte, Relevanz, Strecke_oder_Objekt, Streckenbezeichnung, Abfahrtsort_Bezeichnung,
    // Abfahrtsdatum, Abfahrtsuhrzeit, Abfahrtsort_Geodaten_Laenge/_Breite, Abfahrtsort_Dienststelle, Ankunftsort_… .
    // Zug/Linie steht in Streckenbezeichnung (oder Strecke_oder_Objekt / Verkehrsmittel), z. B. "RE 4118" oder "RE 1".
    var csvStand = null;                       // { name, zeilen, tage, tag, andere }
    var KATEGORIEN = 'ICE|ECE|EC|IC|EN|NJ|FLX|TGV|RJX|RJ|IRE|RE|RB|S|TR|NX|VLX|MEX|HLB|ERB|VIA|MRB|RS|RT|STB|SE|DPN|DPF|D';
    var NAHVERKEHR = /^(IRE|RE|RB|S|TR|NX|VLX|MEX|HLB|ERB|VIA|MRB|RS|RT|STB|SE)$/;

    function csvZerlegen(text) {
        text = text.replace(/^﻿/, '');
        var erste = text.split(/\r?\n/)[0], trenner = ';';
        [',', '\t', '|'].forEach(function (t) { if (erste.split(t).length > erste.split(trenner).length) trenner = t; });
        var zeilen = [], feld = '', zeile = [], q = false;
        for (var i = 0; i < text.length; i++) {
            var c = text[i];
            if (q) {
                if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else q = false; }
                else feld += c;
            } else if (c === '"') q = true;
            else if (c === trenner) { zeile.push(feld); feld = ''; }
            else if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i++;
                zeile.push(feld); feld = '';
                if (zeile.some(function (x) { return x.trim(); })) zeilen.push(zeile);
                zeile = [];
            } else feld += c;
        }
        zeile.push(feld);
        if (zeile.some(function (x) { return x.trim(); })) zeilen.push(zeile);
        var kopf = (zeilen.shift() || []).map(function (k) { return norm(k).replace(/[^a-z0-9]/g, ''); });
        return zeilen.map(function (z) { var o = {}; kopf.forEach(function (k, i) { o[k] = (z[i] || '').trim(); }); return o; });
    }
    function zahl(t) { var n = parseInt(String(t || '').replace(/[^\d]/g, ''), 10); return isNaN(n) ? 0 : n; }
    function grad(t) { var n = parseFloat(String(t || '').replace(',', '.')); return isNaN(n) ? NaN : n; }
    function geo(lon, lat) {
        var x = grad(lon), y = grad(lat);
        if (isNaN(x) || isNaN(y)) return [NaN, NaN];
        if (x > 1000 && y > 1000) { var u = G.utmZuGrad(32, x > 1e6 ? x - 32e6 : x, y, false); return u ? [u.lat, u.lon] : [NaN, NaN]; }
        if (x > 45 && x < 56 && y > 4 && y < 16) { var h = x; x = y; y = h; }      // Länge/Breite vertauscht
        return [y, x];
    }
    function zugAngabe(r) {
        var quellen = [r.streckenbezeichnung, r.streckeoderobjekt, r.verkehrsmittel], re = new RegExp('(?:^|[^A-Za-z])(' + KATEGORIEN + ')\\s*-?\\s*(\\d{1,6})(?!\\d)', 'i');
        for (var i = 0; i < quellen.length; i++) {
            var t = String(quellen[i] || ''), m = t.match(re);
            if (m) return { kat: m[1].toUpperCase(), nr: m[2] };
            m = t.match(/(?:zug(?:nummer|nr)?\.?\s*:?\s*|^\s*)(\d{3,6})\s*$/i);
            if (m) return { kat: '', nr: m[1] };
        }
        return null;
    }
    function istBahn(r, p) { return !!p || /bahn|zug|\bdb\b|spnv|spfv|schiene|ice|regional/i.test(r.verkehrsmittel || ''); }
    function tagText(d) { return d ? ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + d.getFullYear() : ''; }

    function csvUebernehmen(text, name, still) {
        var zeilen = csvZerlegen(text);
        if (!zeilen.length || !('abfahrtsdatum' in zeilen[0] || 'ankunftsdatum' in zeilen[0])) {
            if (!still) alert('Die Datei hat nicht den erwarteten Aufbau (Spalten Abfahrtsdatum, Abfahrtsuhrzeit, … fehlen).');
            return false;
        }
        var tage = {};
        zeilen.forEach(function (r) { var t = tagText(tagVon(r.abfahrtsdatum || r.ankunftsdatum || r.ereignisdatum)); tage[t] = (tage[t] || 0) + 1; });
        var heute = tagText(new Date()), liste = Object.keys(tage).sort(function (a, b) { return tagVon(a) - tagVon(b); });
        var tag = tage[heute] ? heute : (liste.filter(function (t) { return tagVon(t) >= tagVon(heute); })[0] || liste[0]);
        csvStand = { name: name, zeilen: zeilen, tage: tage, liste: liste, tag: tag, andere: csvStand ? csvStand.andere : false };
        try { sessionStorage.setItem('ep-vb-csv', JSON.stringify({ name: name, text: text })); } catch (e) { /* zu groß o. ä. */ }
        csvAnwenden(still);
        return true;
    }
    function csvAusSitzung() { try { return JSON.parse(sessionStorage.getItem('ep-vb-csv') || 'null'); } catch (e) { return null; } }

    // CSV-Einträge (neu) in die Zugliste übernehmen: gewählter Tag, Bahn bzw. auch andere Verkehrsmittel
    function csvAnwenden(still) {
        zuege = zuege.filter(function (z) { return z.quelle !== 'csv'; });
        treffer = {};
        var neu = [];
        if (csvStand) {
            var heute = csvStand.tag === tagText(new Date());
            csvStand.zeilen.forEach(function (r) {
                var tagR = tagVon(r.abfahrtsdatum || r.ankunftsdatum || r.ereignisdatum);
                if (tagText(tagR) !== csvStand.tag) return;
                var p = zugAngabe(r), bahn = istBahn(r, p);
                if (!bahn && !csvStand.andere) return;
                var tagAn = r.ankunftsdatum ? tagVon(r.ankunftsdatum) : tagR;
                var ll1 = geo(r.abfahrtsortgeodatenlaenge, r.abfahrtsortgeodatenbreite), ll2 = geo(r.ankunftsortgeodatenlaenge, r.ankunftsortgeodatenbreite);
                var von = { name: r.abfahrtsortbezeichnung || r.abfahrtsortort, lat: ll1[0], lon: ll1[1], zeit: zeitVon(r.abfahrtsuhrzeit || String(r.abfahrtsdatum || '').split(/[ T]/)[1], tagR), art: 'ab' };
                var nach = { name: r.ankunftsortbezeichnung || r.ankunftsortort, lat: ll2[0], lon: ll2[1], zeit: zeitVon(r.ankunftsuhrzeit || String(r.ankunftsdatum || '').split(/[ T]/)[1], tagAn), art: 'an' };
                var b = zahl(r.anzahlkatb), c = zahl(r.anzahlkatc), n = zahl(r.anzahlreisende), bg = zahl(r.anzahlbegleitkraefte);
                var angabe = p ? (p.kat + ' ' + p.nr).trim() : (r.streckenbezeichnung || '');
                var z = {
                    quelle: 'csv', zug: p ? angabe : (r.verkehrsmittel || 'Reise'), angabe: angabe, kat: p ? p.kat : '', nr: p ? p.nr : '',
                    istZugnummer: !!p && !(NAHVERKEHR.test(p.kat) && p.nr.length <= 2),
                    ab: von.zeit, an: nach.zeit, orte: [von, nach], mitOrt: false,
                    gruppe: r.verein || r.ereignis || 'CSV',
                    zustaendig: [r.abfahrtsortdienststelle, r.ankunftsortdienststelle].filter(Boolean).filter(function (x, i, l) { return l.indexOf(x) === i; }).join(' → '),
                    bemerkung: '',
                    suchtext: [r.ereignis, r.liga, r.spieltag, r.ereignisort, r.reisephase, r.verkehrsmittel, r.relevanz, von.name, nach.name, angabe].join(' '),
                    reise: { n: n, b: b, c: c, bg: bg, relevanz: r.relevanz || '', von: von, nach: nach,
                        text: [r.reisephase, r.ereignis, bg ? bg + ' Begleitkräfte' : ''].filter(Boolean).join(' · ') }
                };
                if (!bahn) z.nurLuftlinie = r.verkehrsmittel || 'Anderes Verkehrsmittel';
                else if (!heute) z.nurLuftlinie = 'Fahrplan der DB nur für heute';
                else if (!p) { z.ohneNummer = true; z.angabe = 'ohne Zugnummer'; z.zug = 'Zug ?'; }
                neu.push(z);
            });
        }
        zuege = zuege.concat(neu);
        zuege.forEach(function (z) { if (z.quelle !== 'csv') { z.doppelt = false; z.box = null; z.weitere = null; z.suchtext = ''; if (z.reiseVonCsv) { z.reise = null; z.reiseVonCsv = false; } } });
        neuIndizieren();
        zuege.forEach(function (z) { if (z.verlauf && z.quelle !== 'csv') berechneTreffer(z); });
        csvInfo();
        allesNeu();
        return neu;
    }
    function csvInfo() {
        var info = $('ep-vbCsvInfo'), sel = $('ep-vbCsvTag');
        $('ep-vbCsvWeg').hidden = !csvStand; $('ep-vbCsvAndereL').hidden = !csvStand;
        if (!csvStand) { info.textContent = ''; sel.hidden = true; return; }
        var n = zuege.filter(function (z) { return z.quelle === 'csv'; }).length;
        info.textContent = csvStand.name + ': ' + n + ' Fahrten';
        sel.hidden = csvStand.liste.length < 2;
        sel.innerHTML = csvStand.liste.map(function (t) {
            return '<option value="' + t + '"' + (t === csvStand.tag ? ' selected' : '') + '>' + t + (t === tagText(new Date()) ? ' (heute)' : '') + ' – ' + csvStand.tage[t] + '</option>';
        }).join('');
        $('ep-vbCsvAndere').checked = !!csvStand.andere;
    }
    function csvNeuLaden() { var neu = csvAnwenden(); if (neu.length) ladeZuege(neu); }
    function csvDatei(datei) {
        if (!datei) return;
        var r = new FileReader();
        r.onload = function () {
            var buf = r.result, text;
            try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
            catch (e) { text = new TextDecoder('windows-1252').decode(buf); }      // Excel-CSV (ANSI)
            if (csvUebernehmen(text, datei.name)) ladeZuege(zuege.filter(function (z) { return z.quelle === 'csv'; }));
        };
        r.readAsArrayBuffer(datei);
    }
    function csvBedienung() {
        var eingabe = $('ep-vbCsvDatei');
        $('ep-vbCsvLaden').addEventListener('click', function () { eingabe.value = ''; eingabe.click(); });
        eingabe.addEventListener('change', function () { csvDatei(eingabe.files[0]); });
        $('ep-vbCsvWeg').addEventListener('click', function () {
            csvStand = null;
            try { sessionStorage.removeItem('ep-vb-csv'); } catch (e) { /* egal */ }
            csvAnwenden(); zoomAufSichtbare();
        });
        $('ep-vbCsvTag').addEventListener('change', function () { csvStand.tag = this.value; csvNeuLaden(); });
        $('ep-vbCsvAndere').addEventListener('change', function () { csvStand.andere = this.checked; csvNeuLaden(); });
        // Datei auf die Seite ziehen
        var root = $('ep-root');
        root.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') > -1) { e.preventDefault(); root.classList.add('ep-vb-ziehen'); } });
        root.addEventListener('dragleave', function (e) { if (e.target === root) root.classList.remove('ep-vb-ziehen'); });
        root.addEventListener('drop', function (e) {
            root.classList.remove('ep-vb-ziehen');
            if (!e.dataTransfer || !e.dataTransfer.files.length) return;
            e.preventDefault(); csvDatei(e.dataTransfer.files[0]);
        });
    }

    // --- Start -----------------------------------------------------------
    function start() {
        if (!$('ep-vbKarte')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); B.navAktiv(); }
        if (!window.L) { $('ep-vbKarte').innerHTML = '<div class="empty-message ep-bhf-warnung">Die Kartenbibliothek leaflet.js wurde nicht gefunden.</div>'; return; }
        karte = Z.neueKarte('ep-vbKarte');
        ebeneLinien = L.layerGroup().addTo(karte); ebeneTreffer = L.layerGroup().addTo(karte); ebenePos = L.layerGroup().addTo(karte);
        var g = location.search.match(/[?&]g=([^&#]*)/);
        if (g) { try { gruppeFilter = decodeURIComponent(g[1].replace(/\+/g, ' ')); } catch (e) { gruppeFilter = g[1]; } }
        $('ep-vbLinien').checked = zeigeLinien; $('ep-vbTrefferAn').checked = zeigeTreffer;

        $('ep-vbTabelle').innerHTML = '<div class="empty-message">Zugverbindungen werden geladen …</div>';
        Promise.all([ladeListe(), Z.ladeGrunddaten()]).then(function () {
            allesNeu();
            var csv = csvAusSitzung();
            if (csv) csvUebernehmen(csv.text, csv.name, true);
            return ladeZuege(zuege.slice());
        }).catch(function (e) {
            $('ep-vbTabelle').innerHTML = '<div class="empty-message ep-bhf-warnung">Zugverbindungen nicht verfügbar: ' + esc(e.message || e) + '</div>';
        });
        csvBedienung();

        // Bedienung
        $('ep-vbGruppe').addEventListener('change', function () {
            gruppeFilter = this.value;
            try { history.replaceState(null, '', location.pathname + (gruppeFilter ? '?g=' + encodeURIComponent(gruppeFilter) : '')); } catch (e) { /* file:// */ }
            allesNeu(); zoomAufSichtbare();
        });
        var verz = null;
        $('ep-vbFilter').addEventListener('input', function () { var v = this.value; clearTimeout(verz); verz = setTimeout(function () { textFilter = norm(v); allesNeu(); }, 200); });
        $('ep-vbLinien').addEventListener('change', function () { zeigeLinien = this.checked; B.speicherSchreib('ep-vb-linien', zeigeLinien); zeichneLinien(); });
        $('ep-vbTrefferAn').addEventListener('change', function () { zeigeTreffer = this.checked; B.speicherSchreib('ep-vb-treffer', zeigeTreffer); zeichneTrefferKarte(); });
        $('ep-vbKuenftig').addEventListener('change', function () { nurKuenftig = this.checked; zeichneTrefferListe(); });
        $('ep-vbArt').addEventListener('change', function () { artFilter = this.value; zeichneTrefferListe(); zeichneTrefferKarte(); });
        $('ep-vbAlle').addEventListener('click', zoomAufSichtbare);
        document.addEventListener('click', function (e) {
            var el = e.target.closest ? e.target.closest('[data-sort], [data-zeige], tr[data-lat]') : null;
            if (!el || !$('ep-root').contains(el) || e.target.closest('a')) return;
            if (el.hasAttribute('data-sort')) {
                var f = el.getAttribute('data-sort');
                sortierung = { feld: f, auf: sortierung.feld === f ? !sortierung.auf : true };
                B.speicherSchreib('ep-vb-sort', sortierung); zeichneTabelle();
            } else if (el.hasAttribute('data-zeige')) {
                var z = zuege[+el.getAttribute('data-zeige')], p = z && Z.position(z, Date.now());
                if (p) karte.setView(p, 12);
                else if (z && z.verlauf) karte.fitBounds(L.latLngBounds(z.verlauf.map(function (q) { return [q[0], q[1]]; })), { padding: [20, 20] });
                $('ep-vbKarte').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            } else {
                karte.setView([+el.getAttribute('data-lat'), +el.getAttribute('data-lon')], 13);
                $('ep-vbKarte').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        });

        // laufend: Positionen alle 15 s, Verspätungen jede Minute
        setInterval(function () { if (!document.hidden) { zeichnePositionen(); zeichneKennzahlen(); } }, 15000);
        setInterval(function () {
            if (document.hidden) return;
            Z.parallel(zuege.filter(function (z) { return !z.luftlinie && !z.doppelt; }), 4, function (z) {
                return Z.aktualisiereVerspaetung(z).then(function (geaendert) { if (geaendert) { z.box = null; berechneTreffer(z); } });
            }).then(allesNeu);
        }, 60000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
