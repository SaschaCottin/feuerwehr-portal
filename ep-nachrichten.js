/*
 * ep-nachrichten.js – Nachrichten aus der Tagesschau-API (nachrichten.html)
 *
 * Einbindung im <head> von nachrichten.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="ep-nachrichten.js"></script>
 *     <script src="ep-regional.js"></script>      (regionale Quellen, optional)
 *
 * Datenquelle: Tagesschau-API von ARD-aktuell (dokumentiert auf https://tagesschau.api.bund.dev/),
 * öffentlich, ohne Anmeldung und ohne API-Schlüssel:
 *     /api2u/news/                    aktuelle Nachrichten bundesweit
 *     /api2u/news/?ressort=inland     nur ein Ressort (inland, ausland, wirtschaft, sport, investigativ, wissen)
 *     /api2u/news/?regions=11         Nachrichten aus einem Bundesland (1 = Baden-Württemberg … 16 = Thüringen)
 *
 * Nutzungsbedingungen (laut bund.dev): Nutzung nur für private, nicht-kommerzielle Zwecke,
 * höchstens 60 Abrufe pro Stunde. Die Seite zeigt daher nur Überschrift, Dachzeile und ersten Satz
 * mit Verweis auf den Artikel auf tagesschau.de, keine Bilder oder Videos (urheberrechtlich geschützt),
 * und ruft selten ab: je Aktualisierung 1 Abruf bundesweit + 1 je eingeschaltetem Bundesland. Bei 15 Minuten Takt und 3 Bundesländern sind das 16 Abrufe pro Stunde.
 *
 * Seite nachrichten.html: EINE gemeinsame Liste aller Meldungen, unabhängig von der Quelle,
 * nach Zeit sortiert (neueste oben). Darin stehen die tagesschau-Nachrichten (bundesweit und aus den
 * eingeschalteten Bundesländern) und die regionalen Meldungen aus ep-regional.js (Polizei,
 * Stadt Koblenz/Feuerwehr, SWR). Jede Meldung trägt Kategorie und Quelle als Label.
 *
 * Die Abfragen laufen im Browser. Die Adressen aus "api" werden der Reihe nach probiert; die erste,
 * die antwortet, wird für den Rest des Seitenbesuchs verwendet. Fällt die Schnittstelle aus
 * (z. B. Firewall/Proxy im Dienstnetz oder fehlende CORS-Freigabe), zeigt jeder Abschnitt einen Hinweis.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_NACHRICHTEN = {
    api: ['https://www.tagesschau.de/api2u'],

    // Bundesländer, deren tagesschau-Nachrichten in die Liste kommen (Nummer laut Tagesschau-API).
    // aktiv: false = zunächst ausgeblendet, per Schalter auf der Seite zuschaltbar.
    regionen: [
        { nr: 11, name: 'Rheinland-Pfalz' },
        { nr: 12, name: 'Saarland' },
        { nr: 7,  name: 'Hessen', aktiv: false }
    ],
    // Der bundesweite Abruf enthält auch Regionalmeldungen aller Länder. Meldungen dieser Bundesländer (Nummern)
    // dort weglassen, Eilmeldungen ausgenommen. 10 = Nordrhein-Westfalen
    ausblenden: [10],

    webseite: 'https://www.tagesschau.de/',

    // Automatisch neu laden, in Sekunden (0 = aus). Nicht unter 600 stellen (Abruflimit 60/Stunde).
    aktualisieren: 900,
    // Zeitlimit je Abruf in Sekunden
    zeitlimit: 15,
    // So viele Meldungen zunächst zeigen (Rest per Knopf "weitere anzeigen")
    zeilen: 40
};

(function () {
    'use strict';

    var K = window.EP_NACHRICHTEN;
    function $(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function zeit(iso) {
        if (!iso) return '';
        var d = new Date(iso);
        if (isNaN(d)) return '';
        var heute = new Date(), gestern = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() - 1);
        var uhr = zwei(d.getHours()) + ':' + zwei(d.getMinutes());
        if (d.toDateString() === heute.toDateString()) return 'heute ' + uhr;
        if (d.toDateString() === gestern.toDateString()) return 'gestern ' + uhr;
        return zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '. ' + uhr;
    }

    function speicherLies(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
    function speicherSchreib(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* gesperrt */ } }

    // Nur Links auf http(s) übernehmen
    function sichereUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }

    // -----------------------------------------------------------------
    // Abruf mit Zeitlimit und Ersatzadressen
    // -----------------------------------------------------------------
    function holeJsonVon(url) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, (K.zeitlimit || 15) * 1000) : null;
        return fetch(url, { signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (timer) clearTimeout(timer);
            if (!r.ok) { var f = new Error(r.status === 429 ? 'zu viele Abrufe, bitte später erneut' : 'HTTP ' + r.status); f.status = r.status; throw f; }
            return r.json();
        }, function (e) {
            if (timer) clearTimeout(timer);
            throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar');
        });
    }

    var apiNr = null;
    function hole(pfad) {
        var liste = K.api || [];
        var folge = liste.map(function (x, i) { return i; });
        if (apiNr !== null) folge = [apiNr].concat(folge.filter(function (i) { return i !== apiNr; }));
        var letzter = null;
        function versuch(k) {
            if (k >= folge.length) return Promise.reject(letzter || new Error('keine Schnittstelle eingestellt'));
            var i = folge[k];
            return holeJsonVon(liste[i] + pfad).then(function (d) { apiNr = i; return d; }, function (e) {
                if (e.status) { apiNr = i; throw e; }
                letzter = e;
                return versuch(k + 1);
            });
        }
        return versuch(0);
    }

    // Antwort in einheitliche Einträge umwandeln (nur Text, keine Bilder/Videos)
    function eintraege(j) {
        var roh = (j && (j.news || [])) || [];
        var gesehen = {};
        return roh.map(function (n) {
            var url = sichereUrl(n.shareURL) || sichereUrl(n.detailsweb);
            if (!n || !n.title) return null;
            var schluessel = n.externalId || n.sophoraId || url || n.title;
            if (gesehen[schluessel]) return null;
            gesehen[schluessel] = true;
            return {
                titel: String(n.title),
                dach: n.topline ? String(n.topline) : '',
                satz: n.firstSentence ? String(n.firstSentence) : '',
                zeit: n.date || '',
                url: url,
                ressort: n.ressort ? String(n.ressort) : '',
                eil: n.breakingNews === true,
                region: n.regionId || 0,
                video: n.type === 'video'
            };
        }).filter(Boolean).sort(function (a, b) { return String(b.zeit).localeCompare(String(a.zeit)); });
    }

    var RESSORT_NAME = { inland: 'Inland', ausland: 'Ausland', wirtschaft: 'Wirtschaft', sport: 'Sport', investigativ: 'Investigativ', wissen: 'Wissen', video: 'Video' };

    // -----------------------------------------------------------------
    // Gemeinsame Liste: alle Quellen untereinander, neueste oben
    //   - tagesschau bundesweit (Kategorie "Bundesweit")
    //   - tagesschau aus den eingeschalteten Bundesländern (Kategorie "Medien")
    //   - Polizei, Stadt/Feuerwehr, SWR aus ep-regional.js (window.epRegional)
    // -----------------------------------------------------------------
    var KAT_FARBE = { Polizei: '#0f766e', Feuerwehr: '#b91c1c', Verwaltung: '#7c3aed', Medien: '#1d4ed8', Bundesweit: '#475569' };
    var KATS = ['Polizei', 'Feuerwehr', 'Verwaltung', 'Medien', 'Bundesweit'];
    var GESEHEN_KEY = 'ep-regional-gesehen';
    var R = function () { return window.epRegional || null; };

    var daten = { bund: null, regionen: {}, regional: null };   // jeweils Liste einheitlicher Einträge
    var fehler = {};                                            // Quellenname -> Fehlertext
    var filter = { kat: speicherLies('ep-nachrichten-kat') || '', text: '' };
    if (filter.kat && KATS.indexOf(filter.kat) === -1) filter.kat = '';
    var zeilenZahl = K.zeilen || 40;
    var zuletztGesehen = 0;

    // tagesschau-Eintrag -> gemeinsames Format
    function ausTagesschau(m, kat, quelle) {
        return { titel: m.titel, dach: m.dach, satz: m.satz, zeit: new Date(m.zeit), url: m.url, eil: m.eil, video: m.video,
            kategorie: kat, quelle: quelle + (kat === 'Bundesweit' && RESSORT_NAME[m.ressort] ? ' · ' + RESSORT_NAME[m.ressort] : '') };
    }
    // ep-regional-Meldung -> gemeinsames Format
    function ausRegional(m) {
        return { titel: m.titel, dach: '', satz: m.text || '', zeit: m.zeit, url: m.url, eil: false, video: false,
            kategorie: m.quelle.kategorie, quelle: m.quelle.name };
    }

    function alleMeldungen() {
        var alle = [], gesehen = {};
        function dazu(liste) {
            (liste || []).forEach(function (m) {
                if (!m || !m.titel || isNaN(m.zeit)) return;
                var k = String(m.url || m.titel).toLowerCase();
                if (gesehen[k]) return;
                gesehen[k] = true;
                alle.push(m);
            });
        }
        // Regionale Quellen zuerst, damit ein Artikel, der auch bundesweit läuft, sein Regionallabel behält
        dazu(daten.regional);
        regionen.forEach(function (r) { if (r.aktiv) dazu(daten.regionen[r.nr]); });
        dazu(daten.bund);
        alle.sort(function (a, b) { return b.zeit - a.zeit; });
        return alle;
    }

    function markiere(t) {
        var r = R();
        if (!r || !r.signal) return esc(t);
        return esc(t).replace(new RegExp(r.signal.source, 'gi'), function (w) { return '<mark>' + w + '</mark>'; });
    }
    function istSignal(m) { var r = R(); return !!(r && r.signal && m.kategorie !== 'Bundesweit' && r.signal.test(m.titel)); }

    function zeile(m) {
        var titel = markiere(m.titel);
        var neu = zuletztGesehen && m.zeit.getTime() > zuletztGesehen;
        var satz = m.satz.length > 260 ? m.satz.slice(0, 257) + ' …' : m.satz;
        return '<li class="ep-wn-zeile ep-nr-zeile ep-rg-zeile' + (m.eil ? ' ep-nr-zeile-eil' : '') + (istSignal(m) ? ' ep-rg-signal' : '') + '">' +
            '<div class="ep-nr-kopf">' +
                '<span class="ep-rg-kat" style="background:' + (KAT_FARBE[m.kategorie] || '#475569') + '">' + esc(m.kategorie) + '</span>' +
                '<span class="ep-nr-dach">' + esc(m.quelle) + (m.dach ? ' – ' + esc(m.dach) : '') + '</span>' +
                (m.eil ? '<span class="ep-nr-eil">Eilmeldung</span>' : '') +
                (neu ? '<span class="ep-nr-eil ep-rg-neu">neu</span>' : '') +
            '</div>' +
            '<div class="ep-nr-titel">' + (m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener">' + titel + '</a>' : titel) + '</div>' +
            (satz ? '<div class="ep-nr-satz">' + esc(satz) + '</div>' : '') +
            '<div class="ep-wn-meta">' + esc(zeit(m.zeit)) + (m.video ? ' · Video' : '') + '</div></li>';
    }

    // -----------------------------------------------------------------
    // Status und Hinweise
    // -----------------------------------------------------------------
    var status = { bund: null, region: null, regional: null };
    var NAMEN = { bund: 'tagesschau bundesweit', region: 'tagesschau Region', regional: 'Polizei · Stadt · SWR' };
    function zeichneStatus() {
        $('ep-nrStatus').innerHTML = Object.keys(status).map(function (k) {
            var s = status[k];
            if (s === 'aus') return '';
            var kl = s === null ? 'laedt' : s === 'ok' ? 'ok' : s === 'teil' ? 'teil' : 'fehler';
            var txt = s === null ? 'lädt …' : s === 'ok' ? 'verbunden' : s === 'teil' ? 'teilweise' : 'nicht erreichbar';
            return '<span class="ep-lb-status ' + kl + '">' + NAMEN[k] + ': ' + txt + '</span>';
        }).join('');
    }
    function zeichneHinweis() {
        var namen = Object.keys(fehler);
        if (!namen.length) { $('ep-nrHinweis').innerHTML = ''; return; }
        var proxy = (window.EP_REGIONAL && window.EP_REGIONAL.quellen || []).some(function (q) { return q.proxy && fehler[q.name]; });
        $('ep-nrHinweis').innerHTML = '<div class="ep-wn-hinweis ep-bhf-warnung">Nicht erreichbar: ' +
            namen.map(function (k) { return '<b>' + esc(k) + '</b> (' + esc(fehler[k]) + ')'; }).join(', ') + '.' +
            (proxy ? ' Die Polizeimeldungen laufen über die Weiterleitung (Cloudflare-Worker, Route /presseportal) – siehe werkzeuge/nina-proxy/ANLEITUNG.md.' : '') +
            ' Die übrigen Quellen werden trotzdem angezeigt.</div>';
    }

    // -----------------------------------------------------------------
    // Eilmeldungen (zusätzlich oben hervorgehoben)
    // -----------------------------------------------------------------
    function zeichneEil() {
        var eil = alleMeldungen().filter(function (m) { return m.eil; });
        var box = $('ep-nrEil');
        box.hidden = !eil.length;
        box.innerHTML = eil.length ? '<ul class="ep-wn-liste">' + eil.map(zeile).join('') + '</ul>' : '';
    }

    // -----------------------------------------------------------------
    // Bundesländer (tagesschau) zu- und abschalten
    // -----------------------------------------------------------------
    var regionen = (K.regionen || []).map(function (r) { return { nr: r.nr, name: r.name, aktiv: r.aktiv !== false }; });
    (function () {
        var an = speicherLies('ep-nachrichten-regionen');
        if (an === null) return;
        var liste = an ? an.split(',') : [];
        regionen.forEach(function (r) { r.aktiv = liste.indexOf(String(r.nr)) !== -1; });
    })();

    function zeichneRegionAuswahl() {
        $('ep-nrRegionAuswahl').innerHTML = '<span class="ep-nr-auswahl-titel">tagesschau aus:</span>' + regionen.map(function (r, i) {
            return '<label class="ep-wn-region-schalter' + (r.aktiv ? ' aktiv' : '') + '">' +
                '<input type="checkbox" data-nr="' + i + '"' + (r.aktiv ? ' checked' : '') + '> ' + esc(r.name) + '</label>';
        }).join('');
    }

    // -----------------------------------------------------------------
    // Liste zeichnen
    // -----------------------------------------------------------------
    function zeichneFilter(alle) {
        var zahl = {};
        alle.forEach(function (m) { zahl[m.kategorie] = (zahl[m.kategorie] || 0) + 1; });
        $('ep-nrFilter').innerHTML = [''].concat(KATS).filter(function (k) { return !k || zahl[k] || k === filter.kat; }).map(function (k) {
            return '<button type="button" class="ep-wn-quelle' + (filter.kat === k ? ' aktiv' : '') + '" data-kat="' + esc(k) + '" aria-pressed="' + (filter.kat === k) + '">' +
                esc(k || 'Alle') + '<span class="ep-wn-quelle-zahl">' + (k ? zahl[k] || 0 : alle.length) + '</span></button>';
        }).join('');
    }

    var geladen = false;
    function zeichneListe() {
        var alle = alleMeldungen();
        zeichneFilter(alle);
        var box = $('ep-nrListe');
        var t = filter.text.toLowerCase();
        var liste = alle.filter(function (m) {
            return (!filter.kat || m.kategorie === filter.kat) &&
                (!t || (m.titel + ' ' + m.dach + ' ' + m.satz + ' ' + m.quelle).toLowerCase().indexOf(t) !== -1);
        });
        $('ep-nrTreffer').textContent = alle.length ? liste.length + (liste.length === 1 ? ' Meldung' : ' Meldungen') : '';
        if (!liste.length) {
            box.innerHTML = '<div class="empty-message">' + (!geladen ? 'Wird geladen …' : (t || filter.kat) ? 'Keine Meldung passt zum Filter.' : 'Keine aktuellen Meldungen.') + '</div>';
            return;
        }
        var html = '<ul class="ep-wn-liste">' + liste.slice(0, zeilenZahl).map(zeile).join('') + '</ul>';
        if (liste.length > zeilenZahl) html += '<button type="button" class="ep-bhf-knopf ep-nr-mehr" id="ep-nrMehr">' + (liste.length - zeilenZahl) + ' weitere anzeigen</button>';
        box.innerHTML = html;
    }
    function zeichneAlles() { zeichneListe(); zeichneEil(); zeichneHinweis(); zeichneStatus(); }

    // -----------------------------------------------------------------
    // Laden
    // -----------------------------------------------------------------
    function ladeBund() {
        status.bund = null; zeichneStatus();
        return hole('/news/').then(function (j) {
            daten.bund = eintraege(j).filter(function (m) { return m.eil || (K.ausblenden || []).indexOf(m.region) === -1; }).map(function (m) { return ausTagesschau(m, 'Bundesweit', 'tagesschau'); });
            delete fehler['tagesschau bundesweit'];
            status.bund = 'ok';
        }, function (e) {
            fehler['tagesschau bundesweit'] = e.message;
            status.bund = 'fehler';
        }).then(zeichneAlles);
    }

    function ladeRegionen(nurFehlende) {
        var aktiv = regionen.filter(function (r) { return r.aktiv; });
        regionen.forEach(function (r) { if (!r.aktiv) delete fehler['tagesschau ' + r.name]; });
        if (!aktiv.length) { status.region = 'aus'; zeichneAlles(); return Promise.resolve(); }
        var zuLaden = aktiv.filter(function (r) { return !nurFehlende || !daten.regionen[r.nr]; });
        if (!zuLaden.length) { zeichneAlles(); return Promise.resolve(); }
        status.region = null; zeichneStatus();
        return Promise.all(zuLaden.map(function (r) {
            return hole('/news/?regions=' + encodeURIComponent(r.nr)).then(function (j) {
                daten.regionen[r.nr] = eintraege(j).map(function (m) { return ausTagesschau(m, 'Medien', 'tagesschau ' + r.name); });
                delete fehler['tagesschau ' + r.name];
            }, function (e) {
                delete daten.regionen[r.nr];
                fehler['tagesschau ' + r.name] = e.message;
            });
        })).then(function () {
            var gut = aktiv.filter(function (r) { return daten.regionen[r.nr]; }).length;
            status.region = gut === aktiv.length ? 'ok' : gut === 0 ? 'fehler' : 'teil';
            zeichneAlles();
        });
    }

    function ladeRegional() {
        var r = R();
        if (!r) { status.regional = 'aus'; return Promise.resolve(); }
        status.regional = null; zeichneStatus();
        return r.ladeAlle().then(function (erg) {
            daten.regional = erg.meldungen.map(ausRegional);
            var namen = Object.keys(erg.status), gut = 0;
            namen.forEach(function (k) {
                if (erg.status[k] === 'ok') { gut++; delete fehler[k]; } else fehler[k] = erg.status[k];
            });
            status.regional = gut === namen.length ? 'ok' : gut === 0 ? 'fehler' : 'teil';
        }, function (e) {
            status.regional = 'fehler';
            fehler['Regionale Quellen'] = e.message || String(e);
        }).then(zeichneAlles);
    }

    function ladeAlles() {
        $('ep-nrStand').textContent = 'wird geladen …';
        daten.regionen = {};
        Promise.all([ladeBund(), ladeRegionen(false), ladeRegional()]).then(function () {
            geladen = true;
            zeichneAlles();
            var d = new Date();
            $('ep-nrStand').textContent = 'Stand ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
            speicherSchreib(GESEHEN_KEY, String(Date.now()));
        });
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)nachrichten\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-nrListe')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        zuletztGesehen = +speicherLies(GESEHEN_KEY) || 0;
        zeichneRegionAuswahl();
        zeichneAlles();

        // Steuerung oben ein- und ausblenden (Zustand wird im Browser gemerkt)
        var hauptteil = document.querySelector('main.ep-nr'), knopf = $('ep-nrSteuerKnopf');
        function steuerung(zu) {
            if (!hauptteil || !knopf) return;
            hauptteil.classList.toggle('ep-nr-steuerung-zu', zu);
            knopf.textContent = zu ? 'Steuerung einblenden ▼' : 'Steuerung ausblenden ▲';
            knopf.setAttribute('aria-expanded', String(!zu));
        }
        steuerung(speicherLies('ep-nachrichten-steuerung') === 'zu');
        if (knopf) knopf.addEventListener('click', function () {
            var zu = !hauptteil.classList.contains('ep-nr-steuerung-zu');
            steuerung(zu);
            speicherSchreib('ep-nachrichten-steuerung', zu ? 'zu' : 'auf');
        });

        $('ep-nrRegionAuswahl').addEventListener('change', function (e) {
            var nr = e.target.getAttribute('data-nr');
            if (nr === null) return;
            regionen[+nr].aktiv = e.target.checked;
            speicherSchreib('ep-nachrichten-regionen', regionen.filter(function (r) { return r.aktiv; }).map(function (r) { return r.nr; }).join(','));
            zeichneRegionAuswahl();
            ladeRegionen(true);
        });
        $('ep-nrFilter').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-kat]') : null;
            if (!b) return;
            filter.kat = b.getAttribute('data-kat');
            speicherSchreib('ep-nachrichten-kat', filter.kat);
            zeilenZahl = K.zeilen || 40;
            zeichneListe();
        });
        $('ep-nrSuche').addEventListener('input', function () { filter.text = this.value.trim(); zeilenZahl = K.zeilen || 40; zeichneListe(); });
        $('ep-nrListe').addEventListener('click', function (e) {
            if (e.target && e.target.id === 'ep-nrMehr') { zeilenZahl += K.zeilen || 40; zeichneListe(); }
        });
        $('ep-nrNeuLaden').addEventListener('click', ladeAlles);

        ladeAlles();
        var takt = Math.max(K.aktualisieren || 0, 0);
        if (takt > 0) setInterval(function () { if (!document.hidden) ladeAlles(); }, Math.max(takt, 600) * 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
