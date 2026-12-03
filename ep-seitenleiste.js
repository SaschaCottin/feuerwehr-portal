/*
 * ep-seitenleiste.js – macht die Seitenleiste (.db-sidebar) auf- und zuklappbar.
 *
 * Einbindung im <head> (nach ep-menue.js) von portal.html und suche.html:
 *     <script src="ep-seitenleiste.js"></script>
 *
 * Verhalten:
 *   - Breite Fenster: Klick auf die Überschrift klappt die Leiste zu einem schmalen
 *     Streifen zusammen; der Inhalt nutzt dann die volle Breite. Die Wahl wird im
 *     Browser gespeichert (falls erlaubt).
 *   - Schmale Fenster / Smartphone (bis 1100 px): Leiste startet zugeklappt, damit
 *     Suchfeld und Inhalt sofort sichtbar sind. Nach Auswahl eines Kapitels, Themas
 *     oder Filters klappt sie wieder zu und springt zum Inhalt.
 */
(function () {
    'use strict';

    var SPEICHER_SCHLUESSEL = 'ep-seitenleiste-zu';
    var SCHMAL = '(max-width: 1100px)';    // wie der Umbruch in style-sp.css

    function istSchmal() { return window.matchMedia && window.matchMedia(SCHMAL).matches; }

    function lies() {
        try { return window.localStorage.getItem(SPEICHER_SCHLUESSEL) === '1'; } catch (e) { return false; }
    }
    function speichere(zu) {
        try { window.localStorage.setItem(SPEICHER_SCHLUESSEL, zu ? '1' : '0'); } catch (e) { /* z. B. gesperrt */ }
    }

    function init() {
        var leiste = document.querySelector('#ep-root .db-sidebar');
        if (!leiste) return;
        var titel = leiste.querySelector('h3');
        if (!titel) return;

        // Überschrift wird zum Knopf (Text bleibt erhalten)
        var text = titel.textContent.trim();
        if (!leiste.id) leiste.id = 'ep-seitenleiste';
        titel.innerHTML = '';
        var knopf = document.createElement('button');
        knopf.type = 'button';
        knopf.className = 'ep-leiste-knopf';
        knopf.setAttribute('aria-controls', leiste.id);
        knopf.innerHTML = '<span class="ep-leiste-text"></span><span class="ep-leiste-pfeil" aria-hidden="true"></span>';
        knopf.firstChild.textContent = text;
        titel.appendChild(knopf);

        function setze(zu, merken) {
            leiste.classList.toggle('ep-zu', zu);
            knopf.setAttribute('aria-expanded', String(!zu));
            knopf.title = (zu ? text + ' einblenden' : text + ' ausblenden');
            if (merken && !istSchmal()) speichere(zu);
        }

        // Startzustand
        setze(istSchmal() ? true : lies(), false);

        knopf.addEventListener('click', function () {
            setze(!leiste.classList.contains('ep-zu'), true);
        });

        // Wechsel zwischen breit und schmal (Fenster vergrößern/verkleinern, Gerät drehen)
        if (window.matchMedia) {
            var mq = window.matchMedia(SCHMAL);
            var wechsel = function () { setze(mq.matches ? true : lies(), false); };
            if (mq.addEventListener) mq.addEventListener('change', wechsel);
            else if (mq.addListener) mq.addListener(wechsel);
        }

        // Schmal: nach einer Auswahl in der Leiste zuklappen und zum Inhalt springen
        leiste.addEventListener('click', function (e) {
            if (!istSchmal()) return;
            // (das Portal baut die Leiste beim Klick neu auf; der Link ist dann
            //  schon aus der Seite entfernt, deshalb kein contains()-Test)
            var a = e.target.closest ? e.target.closest('a') : null;
            if (!a) return;
            setTimeout(function () {
                setze(true, false);
                var main = document.querySelector('#ep-root .db-main');
                if (main && main.scrollIntoView) main.scrollIntoView({ block: 'start' });
            }, 0);
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
