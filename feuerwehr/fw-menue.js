/*
 * fw-menue.js – Hauptmenü und Startseiten-Kacheln des Feuerwehr-Portals.
 * Einbindung in jeder Seite im Ordner feuerwehr/:  <script src="fw-menue.js"></script>
 * Seiten mit fertig: false erscheinen auf der Startseite als "(folgt)" und nicht im Menü.
 */
var FW_PORTAL = {
    // Name im Kopf der Seiten – hier eigene Feuerwehr / Gemeinde eintragen
    name: 'Feuerwehr-Portal',
    untertitel: 'Lage- und Informationsseiten',

    seiten: [
        { text: 'Startseite', url: 'index.html', start: false, fertig: true },
        { text: 'Unwetter', url: 'unwetter.html', kuerzel: 'DWD', fertig: false,
          untertitel: 'Unwetterwarnungen des DWD: Sturm, Gewitter, Starkregen, Glätte' },
        { text: 'Pegel & Hochwasser', url: 'pegel.html', kuerzel: 'PEGEL', fertig: false,
          untertitel: 'Wasserstände (Pegelonline) und Hochwassermeldungen' },
        { text: 'Waldbrandgefahr', url: 'waldbrand.html', kuerzel: 'WBI', fertig: false,
          untertitel: 'Waldbrand- und Graslandfeuerindex des DWD' },
        { text: 'Warnlage', url: 'warnungen.html', kuerzel: 'WARN', fertig: false,
          untertitel: 'NINA: MoWaS, KATWARN, BIWAPP, DWD und Hochwasser' },
        { text: 'Verkehr', url: 'verkehr.html', kuerzel: 'BAB', fertig: false,
          untertitel: 'Autobahn: Sperrungen, Baustellen und Verkehrsmeldungen' },
        { text: 'Nachrichten', url: 'nachrichten.html', kuerzel: 'NEWS', fertig: false,
          untertitel: 'tagesschau: Region und bundesweit' }
    ]
};

(function () {
    'use strict';
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    var aktuell = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

    window.fwMenue = function (id) {
        var nav = document.getElementById(id || 'ep-mainNav');
        if (!nav) return;
        nav.innerHTML = FW_PORTAL.seiten.filter(function (s) { return s.fertig; }).map(function (s) {
            return '<a href="' + esc(s.url) + '"' + (s.url.toLowerCase() === aktuell ? ' class="active"' : '') + '>' + esc(s.text) + '</a>';
        }).join('\n');
    };

    window.fwKacheln = function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = '<div class="ep-kacheln">' + FW_PORTAL.seiten.filter(function (s) { return s.start !== false; }).map(function (s) {
            return '<a class="ep-kachel ep-kachel-extra' + (s.fertig ? '' : ' fw-folgt') + '" href="' + esc(s.fertig ? s.url : '#') + '">'
                 + '<div class="ep-kachel-kopf"><div class="ep-kachel-kuerzel' + (s.kuerzel.length > 3 ? ' ep-lang' : '') + '">' + esc(s.kuerzel) + '</div>'
                 + '<div><div class="ep-kachel-titel">' + esc(s.text) + '</div>'
                 + '<div class="ep-kachel-untertitel">' + esc(s.untertitel || '') + '</div></div></div></a>';
        }).join('') + '</div>';
    };

    window.fwKopf = function () {
        var t = document.getElementById('ep-headerTitle'), u = document.getElementById('fw-untertitel');
        if (t) t.textContent = FW_PORTAL.name;
        if (u) u.textContent = FW_PORTAL.untertitel;
    };
})();
