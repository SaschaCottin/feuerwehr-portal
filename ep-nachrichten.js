/*
 * ep-nachrichten.js – Nachrichten aus der Tagesschau-API (nachrichten.html)
 *
 * Einbindung im <head> von nachrichten.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="ep-nachrichten.js"></script>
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
 * und ruft selten ab: je Aktualisierung 1 Abruf bundesweit + 1 je eingeschaltetem Bundesland,
 * Ressorts erst beim Anklicken. Bei 15 Minuten Takt und 3 Bundesländern sind das 16 Abrufe pro Stunde.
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

    // Bundesländer für "Aus der Region" (Nummer laut Tagesschau-API).
    // aktiv: false = zunächst ausgeblendet, per Schalter auf der Seite zuschaltbar.
    regionen: [
        { nr: 11, name: 'Rheinland-Pfalz' },
        { nr: 10, name: 'Nordrhein-Westfalen', aktiv: false },
        { nr: 7,  name: 'Hessen', aktiv: false }
    ],

    // Ressorts für den Abschnitt "Bundesweit" (pfad: Wert für ?ressort=, leer = alle)
    ressorts: [
        { pfad: '',             name: 'Alle' },
        { pfad: 'inland',       name: 'Inland' },
        { pfad: 'ausland',      name: 'Ausland' },
        { pfad: 'wirtschaft',   name: 'Wirtschaft' },
        { pfad: 'investigativ', name: 'Investigativ' },
        { pfad: 'wissen',       name: 'Wissen' },
        { pfad: 'sport',        name: 'Sport' }
    ],

    webseite: 'https://www.tagesschau.de/',

    // Automatisch neu laden, in Sekunden (0 = aus). Nicht unter 600 stellen (Abruflimit 60/Stunde).
    aktualisieren: 900,
    // Zeitlimit je Abruf in Sekunden
    zeitlimit: 15,
    // So viele Nachrichten je Bundesland zunächst zeigen (Rest aufklappbar)
    meldungen: 6,
    // So viele Nachrichten bundesweit zunächst zeigen
    zeilen: 30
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
                video: n.type === 'video'
            };
        }).filter(Boolean).sort(function (a, b) { return String(b.zeit).localeCompare(String(a.zeit)); });
    }

    var RESSORT_NAME = {};
    (K.ressorts || []).forEach(function (r) { if (r.pfad) RESSORT_NAME[r.pfad] = r.name; });

    function zeile(m, mitRessort) {
        var titel = esc(m.titel);
        var kopf = (m.eil ? '<span class="ep-nr-eil">Eilmeldung</span>' : '') +
            (m.dach ? '<span class="ep-nr-dach">' + esc(m.dach) + '</span>' : '');
        var meta = esc(zeit(m.zeit)) +
            (mitRessort && RESSORT_NAME[m.ressort] ? ' · ' + esc(RESSORT_NAME[m.ressort]) : '') +
            (m.video ? ' · Video' : '');
        return '<li class="ep-wn-zeile ep-nr-zeile' + (m.eil ? ' ep-nr-zeile-eil' : '') + '">' +
            (kopf ? '<div class="ep-nr-kopf">' + kopf + '</div>' : '') +
            '<div class="ep-nr-titel">' + (m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener">' + titel + '</a>' : titel) + '</div>' +
            (m.satz ? '<div class="ep-nr-satz">' + esc(m.satz) + '</div>' : '') +
            '<div class="ep-wn-meta">' + meta + '</div></li>';
    }

    // -----------------------------------------------------------------
    // Status je Quelle für die Übersicht oben
    // -----------------------------------------------------------------
    var status = { bund: null, region: null };
    var NAMEN = { bund: 'Bundesweit', region: 'Region' };
    function zeichneStatus() {
        $('ep-nrStatus').innerHTML = Object.keys(status).map(function (k) {
            var s = status[k];
            if (s === 'aus') return '';
            var kl = s === null ? 'laedt' : s === 'ok' ? 'ok' : s === 'teil' ? 'teil' : 'fehler';
            var txt = s === null ? 'lädt …' : s === 'ok' ? 'verbunden' : s === 'teil' ? 'teilweise' : 'nicht erreichbar';
            return '<span class="ep-lb-status ' + kl + '">' + NAMEN[k] + ': ' + txt + '</span>';
        }).join('');
    }
    function hinweis(text) {
        return '<div class="ep-wn-hinweis ep-bhf-warnung">' + esc(text) +
            ' Die Nachrichten sind weiterhin auf <a class="doc-link" href="' + esc(K.webseite) + '" target="_blank" rel="noopener">tagesschau.de</a> abrufbar.</div>';
    }
    var NICHT_ERREICHBAR = 'Die Tagesschau-Schnittstelle ist von diesem Rechner aus nicht erreichbar (z. B. Firewall oder Proxy im Dienstnetz).';

    // -----------------------------------------------------------------
    // Eilmeldungen (aus allen geladenen Listen)
    // -----------------------------------------------------------------
    var bundCache = {};          // ressort-pfad -> Einträge
    var regionDaten = {};        // nr -> Einträge
    function zeichneEil() {
        var alle = [], gesehen = {};
        Object.keys(bundCache).forEach(function (k) { alle = alle.concat(bundCache[k] || []); });
        Object.keys(regionDaten).forEach(function (k) { alle = alle.concat(regionDaten[k] || []); });
        var eil = alle.filter(function (m) {
            if (!m.eil || gesehen[m.url || m.titel]) return false;
            gesehen[m.url || m.titel] = true;
            return true;
        });
        var box = $('ep-nrEil');
        box.hidden = !eil.length;
        box.innerHTML = eil.length ? '<ul class="ep-wn-liste">' + eil.map(function (m) { return zeile(m, true); }).join('') + '</ul>' : '';
    }

    // -----------------------------------------------------------------
    // Aus der Region
    // -----------------------------------------------------------------
    var regionen = (K.regionen || []).map(function (r) { return { nr: r.nr, name: r.name, aktiv: r.aktiv !== false }; });
    (function () {
        var an = speicherLies('ep-nachrichten-regionen');
        if (an === null) return;
        var liste = an ? an.split(',') : [];
        regionen.forEach(function (r) { r.aktiv = liste.indexOf(String(r.nr)) !== -1; });
    })();

    function zeichneRegionAuswahl() {
        $('ep-nrRegionAuswahl').innerHTML = regionen.map(function (r, i) {
            return '<label class="ep-wn-region-schalter' + (r.aktiv ? ' aktiv' : '') + '">' +
                '<input type="checkbox" data-nr="' + i + '"' + (r.aktiv ? ' checked' : '') + '> ' + esc(r.name) + '</label>';
        }).join('');
    }

    function zeichneRegion(i, r, liste) {
        var kopf = '<div class="ep-wn-region-kopf"><span>' + esc(r.name) + '</span><span class="ep-wn-zahl">' + liste.length + '</span></div>';
        if (!liste.length) return kopf + '<div class="ep-wn-leer">Keine aktuellen Nachrichten.</div>';
        var max = K.meldungen || 6;
        var html = kopf + '<ul class="ep-wn-liste">' + liste.slice(0, max).map(function (m) { return zeile(m, false); }).join('') + '</ul>';
        if (liste.length > max) {
            html += '<details class="ep-lb-weitere"><summary>' + (liste.length - max) + ' weitere anzeigen</summary><ul class="ep-wn-liste">' +
                liste.slice(max).map(function (m) { return zeile(m, false); }).join('') + '</ul></details>';
        }
        return html;
    }

    var regionFehler = {};
    function zeichneRegionen() {
        var aktiv = regionen.filter(function (r) { return r.aktiv; });
        if (!aktiv.length) {
            $('ep-nrRegionen').innerHTML = '<div class="card"><div class="ep-wn-leer">Kein Bundesland eingeschaltet.</div></div>';
            return;
        }
        $('ep-nrRegionen').innerHTML = aktiv.map(function (r, i) {
            var inhalt;
            if (regionFehler[r.nr]) {
                inhalt = '<div class="ep-wn-region-kopf"><span>' + esc(r.name) + '</span><span class="ep-wn-zahl">–</span></div>' +
                    '<div class="ep-wn-leer ep-wn-fehlertext">Nicht abrufbar (' + esc(regionFehler[r.nr]) + ').</div>';
            } else if (regionDaten[r.nr]) {
                inhalt = zeichneRegion(i, r, regionDaten[r.nr]);
            } else {
                inhalt = '<div class="ep-wn-region-kopf"><span>' + esc(r.name) + '</span><span class="ep-wn-zahl">…</span></div><div class="ep-wn-leer">Wird geladen …</div>';
            }
            return '<div class="card ep-lb-karte">' + inhalt + '</div>';
        }).join('');
    }

    function ladeRegionen(nurFehlende) {
        var aktiv = regionen.filter(function (r) { return r.aktiv && (!nurFehlende || !regionDaten[r.nr]); });
        if (!regionen.some(function (r) { return r.aktiv; })) { status.region = 'aus'; zeichneStatus(); zeichneRegionen(); return Promise.resolve(); }
        if (!nurFehlende) { regionDaten = {}; regionFehler = {}; }
        zeichneRegionen();
        if (!aktiv.length) return Promise.resolve();
        status.region = null; zeichneStatus();
        var ok = 0;
        return Promise.all(aktiv.map(function (r) {
            return hole('/news/?regions=' + encodeURIComponent(r.nr)).then(function (j) {
                ok++;
                delete regionFehler[r.nr];
                regionDaten[r.nr] = eintraege(j);
            }, function (e) {
                regionFehler[r.nr] = e.message;
            });
        })).then(function () {
            var gesamt = regionen.filter(function (r) { return r.aktiv; }).length;
            var gut = regionen.filter(function (r) { return r.aktiv && regionDaten[r.nr]; }).length;
            status.region = gut === gesamt ? 'ok' : gut === 0 ? 'fehler' : 'teil';
            zeichneStatus();
            zeichneRegionen();
            $('ep-nrRegionHinweis').innerHTML = gut === 0 && ok === 0 ? hinweis(NICHT_ERREICHBAR) : '';
            zeichneEil();
        });
    }

    // -----------------------------------------------------------------
    // Bundesweit (Ressort-Filter und Textfilter)
    // -----------------------------------------------------------------
    var filter = { ressort: speicherLies('ep-nachrichten-ressort') || '', text: '' };
    if (!(K.ressorts || []).some(function (r) { return r.pfad === filter.ressort; })) filter.ressort = '';
    var bundFehler = {};
    var zeilenZahl = K.zeilen || 30;

    function zeichneRessorts() {
        $('ep-nrRessorts').innerHTML = (K.ressorts || []).map(function (r) {
            var n = bundCache[r.pfad];
            return '<button type="button" class="ep-wn-quelle' + (r.pfad === filter.ressort ? ' aktiv' : '') + (bundFehler[r.pfad] ? ' fehler' : '') +
                '" data-ressort="' + esc(r.pfad) + '" aria-pressed="' + (r.pfad === filter.ressort) + '">' + esc(r.name) +
                (n ? '<span class="ep-wn-quelle-zahl">' + n.length + '</span>' : '') + '</button>';
        }).join('');
    }

    function zeichneBund() {
        var box = $('ep-nrBund');
        var r = filter.ressort;
        if (bundFehler[r]) {
            box.innerHTML = hinweis(r ? 'Das Ressort konnte nicht geladen werden (' + bundFehler[r] + ').' : NICHT_ERREICHBAR + ' (' + bundFehler[r] + ')');
            $('ep-nrTreffer').textContent = '';
            return;
        }
        var liste = bundCache[r];
        if (!liste) { box.innerHTML = '<div class="empty-message">Wird geladen …</div>'; $('ep-nrTreffer').textContent = ''; return; }
        var t = filter.text.toLowerCase();
        if (t) liste = liste.filter(function (m) { return (m.titel + ' ' + m.dach + ' ' + m.satz).toLowerCase().indexOf(t) !== -1; });
        $('ep-nrTreffer').textContent = liste.length + (liste.length === 1 ? ' Nachricht' : ' Nachrichten');
        if (!liste.length) { box.innerHTML = '<div class="empty-message">' + (t ? 'Keine Nachricht passt zum Filter.' : 'Keine aktuellen Nachrichten.') + '</div>'; return; }
        var html = '<ul class="ep-wn-liste">' + liste.slice(0, zeilenZahl).map(function (m) { return zeile(m, !r); }).join('') + '</ul>';
        if (liste.length > zeilenZahl) html += '<button type="button" class="ep-bhf-knopf ep-nr-mehr" id="ep-nrMehr">' + (liste.length - zeilenZahl) + ' weitere anzeigen</button>';
        box.innerHTML = html;
    }

    function ladeBund(ressort, erzwingen) {
        if (!erzwingen && bundCache[ressort]) { zeichneRessorts(); zeichneBund(); return Promise.resolve(); }
        if (!ressort) { status.bund = null; zeichneStatus(); }
        delete bundFehler[ressort];
        zeichneRessorts(); zeichneBund();
        return hole('/news/' + (ressort ? '?ressort=' + encodeURIComponent(ressort) : '')).then(function (j) {
            bundCache[ressort] = eintraege(j);
            if (!ressort) { status.bund = 'ok'; zeichneStatus(); }
        }, function (e) {
            bundFehler[ressort] = e.message;
            if (!ressort) { status.bund = 'fehler'; zeichneStatus(); }
        }).then(function () { zeichneRessorts(); zeichneBund(); zeichneEil(); });
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function ladeAlles() {
        $('ep-nrStand').textContent = 'wird geladen …';
        // Ressort-Zwischenspeicher verwerfen; nur "Alle" und das gewählte Ressort neu laden
        bundCache = {};
        bundFehler = {};
        var auftraege = [ladeBund('', true), ladeRegionen(false)];
        if (filter.ressort) auftraege.push(ladeBund(filter.ressort, true));
        Promise.all(auftraege).then(function () {
            var d = new Date();
            $('ep-nrStand').textContent = 'Stand ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
        });
    }

    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)nachrichten\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-nrBund')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        zeichneRegionAuswahl();
        zeichneRessorts();

        $('ep-nrRegionAuswahl').addEventListener('change', function (e) {
            var nr = e.target.getAttribute('data-nr');
            if (nr === null) return;
            regionen[+nr].aktiv = e.target.checked;
            speicherSchreib('ep-nachrichten-regionen', regionen.filter(function (r) { return r.aktiv; }).map(function (r) { return r.nr; }).join(','));
            zeichneRegionAuswahl();
            ladeRegionen(true);
        });
        $('ep-nrRessorts').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-ressort]') : null;
            if (!b) return;
            filter.ressort = b.getAttribute('data-ressort');
            speicherSchreib('ep-nachrichten-ressort', filter.ressort);
            zeilenZahl = K.zeilen || 30;
            ladeBund(filter.ressort, false);
        });
        $('ep-nrSuche').addEventListener('input', function () { filter.text = this.value.trim(); zeilenZahl = K.zeilen || 30; zeichneBund(); });
        $('ep-nrBund').addEventListener('click', function (e) {
            if (e.target && e.target.id === 'ep-nrMehr') { zeilenZahl += K.zeilen || 30; zeichneBund(); }
        });
        $('ep-nrNeuLaden').addEventListener('click', ladeAlles);

        ladeAlles();
        var takt = Math.max(K.aktualisieren || 0, 0);
        if (takt > 0) setInterval(function () { if (!document.hidden) ladeAlles(); }, Math.max(takt, 600) * 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
