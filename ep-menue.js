/*
 * ep-menue.js – erzeugt das Hauptmenü des Einsatzportals aus den Daten.
 *
 * Wird NICHT vom Redaktionswerkzeug erzeugt und daher beim Export nicht überschrieben.
 * Einbindung in portal.html direkt NACH Datenbank.js:
 *     <script src="Datenbank.js"></script>
 *     <script src="ep-menue.js"></script>
 *
 * Auch die Kacheln der Startseite (index.html) werden aus diesen Menüeinträgen gebildet.
 *
 * Ablauf:
 *   - Jede Datenquelle in window.epDaten (Einsatzportal, Navigator, ...) bildet
 *     einen Menüblock; die Blöcke werden durch einen Trenner abgesetzt.
 *   - Jeder Wert der Spalte "hauptmenue" wird ein Menüpunkt (portal.html?d=...).
 *   - Enthält navData bereits Einträge (vom Redaktionswerkzeug gepflegt),
 *     werden diese unverändert verwendet.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
// Portalname: erscheint im Kopf, im Seitentitel (Browser-Tab) und in der Fußzeile aller Seiten.
// Hier den eigenen Namen eintragen, z. B. 'Freiwillige Feuerwehr Musterstadt'.
var EP_PORTAL = {
    name: 'Feuerwehr-Portal',
    // Zeile unter dem Namen im Kopf aller Seiten
    untertitel: 'Freiwillige Feuerwehr Koblenz – Einheit 39 Güls'
};

// Kurzform eines Menüwerts: Leerzeichen entfernen und ein Vorsatz aus EP_LOKAL.praefix
// (lokale Datei ep-lokal.js) abschneiden. Ohne lokale Datei bleibt der Wert sonst unverändert.
window.epHatPraefix = function (w) {
    var p = window.EP_LOKAL && window.EP_LOKAL.praefix;
    return !!p && new RegExp('^(' + p + ')\\s', 'i').test(String(w || '').trim());
};
window.epKurzform = function (w) {
    var p = window.EP_LOKAL && window.EP_LOKAL.praefix, s = String(w || '').trim();
    if (p) s = s.replace(new RegExp('^(' + p + ')\\s*', 'i'), '');
    return s.replace(/\s+/g, '');
};

var EP_MENUE = {
    // Menüpunkte vor bzw. nach den automatisch erzeugten Einträgen
    anfang: [
        { text: 'Startseite', url: 'index.html' }
    ],
    ende: [
        // --- Lage (Feuerwehr) ---
        // Alle wesentlichen Werte auf einen Blick (ep-dashboard.js)
        { text: 'Dashboard', url: 'dashboard.html' },
        // Übungsplan der Einheit als Liste und Kalender (Daten_Uebungsplan.js, ep-uebungsplan.js)
        { text: 'Übungsplan', url: 'uebungsplan.html' },
        // Warnungen des Bevölkerungsschutzes (NINA-Schnittstelle, ep-warnungen.js)
        { text: 'Warnlage', url: 'warnungen.html' },
        // Unwetterwarnungen und Vorhersage des DWD je Standort (ep-wetter.js)
        { text: 'Wetter', url: 'wetter.html' },
        // Autobahn-Meldungen, Pegel und Warnungen auf einen Blick (bund.dev, ep-lagebild.js)
        { text: 'Lagebild', url: 'lagebild.html' },
        // Einsatzkarte: Radar, Blitze, Warnungen, Hydranten, Feuerwachen (ep-karte.js)
        { text: 'Karte', url: 'karte.html' },
        // Gefahrstoff-Schnellsuche und Rechner (ep-hilfen.js)
        { text: 'Einsatzhilfen', url: 'hilfen.html' },
        // Nachrichten der tagesschau: Region und bundesweit (Tagesschau-API, ep-nachrichten.js)
        { text: 'Nachrichten', url: 'nachrichten.html' },
        // Eigene Internetseiten auf Neuigkeiten überwachen (Cloudflare-Worker, ep-ueberwachung.js)
        { text: 'Überwachung', url: 'ueberwachung.html' },
        // Medien, Verwaltung und Sicherheitsbehörden je Bundesland mit Social Media und Feeds (Daten_Quellen.js, ep-quellen.js)
        { text: 'Quellen', url: 'quellen.html' },
        // Bahnhöfe, Tafeln, Gleispläne, Strecken, Zugkarte und Zugverbindungen liegen unter "Bahn" (bahn.html)
        { text: 'Bahn', url: 'bahn.html' },
        // Luftlage: Hubschrauber/Flugzeuge live, Flugwetter, Drohnen-Geozonen (ep-dashboard-luft.js)
        { text: 'Luftverkehr', url: 'dashboard-luft.html' },
        // Reise- und Sicherheitshinweise des Auswärtigen Amts (ep-reisewarnungen.js)
        { text: 'Reisewarnungen', url: 'reisewarnungen.html' },
        { trenner: true },
        // --- Dokumente (Daten der Datenbanken) ---
        { text: 'Gesamtübersicht', url: 'portal.html' },
        { text: 'Globale Suche', url: 'suche.html' }
    ],

    // true = je Wert der Spalte "hauptmenue" (Dienststelle, Bereich ...) einen eigenen
    // Menüpunkt bzw. eine Startseiten-Kachel bilden. false = ausblenden (Feuerwehr-Fassung);
    // die Einträge bleiben über "Gesamtübersicht" und "Globale Suche" erreichbar.
    datenMenue: false,

    // Reihenfolge der Datenquellen (Name wie in window.epDaten).
    // Nicht aufgeführte Quellen werden hinten angehängt.
    quellen: ['Einsatzportal', 'Navigator'],

    // Gewünschte Reihenfolge der Menüpunkte. Nicht aufgeführte Werte folgen
    // in der Reihenfolge ihres ersten Auftretens in den Daten.
    reihenfolge: (window.EP_LOKAL && window.EP_LOKAL.reihenfolge) || [],

    // Optional andere Beschriftung im Menü, z. B. { 'Wache Nord': 'Nord' }
    beschriftung: {},

    // Werte der Spalte "hauptmenue", die keinen eigenen Menüpunkt erhalten
    ausblenden: ['alle', 'allgemein', 'alle/allgemein']
};

(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function rang(wert) {
        var liste = EP_MENUE.reihenfolge || [];
        for (var i = 0; i < liste.length; i++) {
            if (liste[i].toLowerCase() === wert.toLowerCase()) return i;
        }
        return liste.length;
    }

    // Menüeinträge aus window.epDaten bilden
    function baueMenue() {
        var daten = window.epDaten || {};
        var quellen = (EP_MENUE.quellen || []).filter(function (q) { return daten[q]; });
        Object.keys(daten).forEach(function (q) { if (quellen.indexOf(q) === -1) quellen.push(q); });

        var ausblenden = (EP_MENUE.ausblenden || []).map(function (a) { return a.toLowerCase(); });
        var schonDa = {};
        var menue = (EP_MENUE.anfang || []).slice();

        if (EP_MENUE.datenMenue === false) quellen = [];
        quellen.forEach(function (q) {
            var werte = [];
            (daten[q].daten || []).forEach(function (item) {
                var feld = String(item.hauptmenue || '').trim();
                if (ausblenden.indexOf(feld.toLowerCase()) > -1) return;
                // mehrere Einträge in einer Zelle (durch Komma getrennt) aufteilen
                feld.split(/\s*[,;|]\s*/).forEach(function (w) {
                    w = w.trim();
                    var k = w.toLowerCase();
                    if (!w || ausblenden.indexOf(k) > -1 || schonDa[k]) return;
                    schonDa[k] = true;
                    werte.push(w);
                });
            });
            if (!werte.length) return;

            // stabil sortieren: erst nach Vorgabe, dann nach erstem Auftreten
            werte = werte.map(function (w, i) { return { w: w, i: i }; })
                         .sort(function (a, b) { return (rang(a.w) - rang(b.w)) || (a.i - b.i); })
                         .map(function (x) { return x.w; });

            menue.push({ trenner: true });
            werte.forEach(function (w) {
                // quelle/wert werden von der Startseite (index.html) für die Kacheln genutzt
                menue.push({ text: esc(EP_MENUE.beschriftung[w] || w), url: 'portal.html?d=' + encodeURIComponent(w),
                             quelle: q, wert: w });
            });
        });

        if ((EP_MENUE.ende || []).length) {
            menue.push({ trenner: true });
            menue = menue.concat(EP_MENUE.ende);
        }
        return menue;
    }

    // navData nur füllen, wenn das Redaktionswerkzeug keine Einträge geliefert hat
    if (typeof navData === 'undefined' || !Array.isArray(navData) || navData.length === 0) {
        window.navData = baueMenue();
    } else if (EP_MENUE.datenMenue === false) {
        // vom Redaktionswerkzeug gelieferte Menüpunkte je Dienststelle/Bereich ebenfalls ausblenden
        window.navData = navData.filter(function (n) { return !/^portal\.html\?d=/i.test(n.url || ''); });
    }

    // renderNav ersetzen (die Fassung aus den Datendateien bleibt kompatibel,
    // ergänzt wird nur das Escaping der Links)
    window.renderNav = function (containerId) {
        var nav = document.getElementById(containerId || 'mainNav');
        if (!nav) return;
        var html = '', letzterTrenner = true;
        for (var i = 0; i < navData.length; i++) {
            var item = navData[i];
            if (item.trenner) {
                if (!letzterTrenner) { html += '<span class="ep-nav-trenner"></span>\n'; letzterTrenner = true; }
                continue;
            }
            html += '<a href="' + esc(item.url) + '">' + item.text + '</a>\n';
            letzterTrenner = false;
        }
        nav.innerHTML = html;
    };
})();

// =====================================================================
// PORTALNAME in Kopf, Seitentitel und Fußzeile übernehmen (EP_PORTAL.name)
// =====================================================================
window.epTitel = function (zusatz) {
    var n = (window.EP_PORTAL && EP_PORTAL.name) || 'Feuerwehr-Portal';
    return zusatz ? n + ' - ' + zusatz : n;
};
(function () {
    'use strict';
    function epKopf() {
        var n = window.epTitel();
        var h = document.getElementById('ep-headerTitle');
        if (h) h.textContent = n;
        var s = document.querySelectorAll('.ep-portalname');
        for (var i = 0; i < s.length; i++) s[i].textContent = n;
        var u = document.querySelectorAll('.ep-untertitel');
        if (window.EP_PORTAL && EP_PORTAL.untertitel) for (var k = 0; k < u.length; k++) u[k].textContent = EP_PORTAL.untertitel;
        if (n !== 'Feuerwehr-Portal') document.title = document.title.replace('Feuerwehr-Portal', n);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', epKopf);
    else epKopf();
})();

// Offline-Kopie / App-Installation (nur über https, z. B. GitHub Pages; nicht per Doppelklick oder auf SharePoint)
(function () {
    if (!('serviceWorker' in navigator) || location.protocol !== 'https:' || !/\.github\.io$/i.test(location.hostname)) return;
    window.addEventListener('load', function () {
        var s = document.querySelector('script[src*="ep-menue.js"]');
        var basis = s ? s.src.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') : './';
        navigator.serviceWorker.register(basis + 'sw.js').catch(function () {});
    });
})();
