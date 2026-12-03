/*
 * ep-sonne.js – Sonne, Dämmerung und Mond (Wetterseite, Abschnitt #ep-snInhalt)
 *
 * Wird vollständig im Browser berechnet (keine Schnittstelle, funktioniert offline).
 * Rechenweg nach den bekannten astronomischen Näherungsformeln (wie in der freien Bibliothek SunCalc,
 * Vladimir Agafonkin, BSD-Lizenz); Genauigkeit etwa ±1–2 Minuten.
 */
var EP_SONNE = {
    ort: 'Koblenz', lat: 50.3569, lon: 7.5890,
    tage: 3   // heute und die folgenden Tage
};

(function () {
    'use strict';
    var R = Math.PI / 180, TAG = 864e5, J1970 = 2440588, J2000 = 2451545, E = R * 23.4397;
    function zuJ(d) { return d.valueOf() / TAG - 0.5 + J1970; }
    function vonJ(j) { return new Date((j + 0.5 - J1970) * TAG); }
    function tage(d) { return zuJ(d) - J2000; }
    function rekt(l, b) { return Math.atan2(Math.sin(l) * Math.cos(E) - Math.tan(b) * Math.sin(E), Math.cos(l)); }
    function dekl(l, b) { return Math.asin(Math.sin(b) * Math.cos(E) + Math.cos(b) * Math.sin(E) * Math.sin(l)); }
    function hoehe(H, phi, dec) { return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)); }
    function sternzeit(d, lw) { return R * (280.16 + 360.9856235 * d) - lw; }
    function anomalie(d) { return R * (357.5291 + 0.98560028 * d); }
    function ekliptik(M) { return M + R * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + R * 102.9372 + Math.PI; }
    var J0 = 0.0009;

    function sonnenzeiten(datum, lat, lon) {
        var lw = R * -lon, phi = R * lat, d = tage(datum);
        var n = Math.round(d - J0 - lw / (2 * Math.PI));
        var ds = J0 + lw / (2 * Math.PI) + n;
        var M = anomalie(ds), L = ekliptik(M), dec = dekl(L, 0);
        var mittag = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
        function zeiten(winkel) {
            var w = Math.acos((Math.sin(winkel * R) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));
            if (isNaN(w)) return [null, null];
            var a = J0 + (w + lw) / (2 * Math.PI) + n;
            var unter = J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
            return [vonJ(mittag - (unter - mittag)), vonJ(unter)];
        }
        var s = zeiten(-0.833), b = zeiten(-6), na = zeiten(-12);
        return { auf: s[0], unter: s[1], mittag: vonJ(mittag), buergerAuf: b[0], buergerUnter: b[1], nautAuf: na[0], nautUnter: na[1] };
    }

    function mondKoord(d) {
        var L = R * (218.316 + 13.176396 * d), M = R * (134.963 + 13.064993 * d), F = R * (93.272 + 13.229350 * d);
        var l = L + R * 6.289 * Math.sin(M), b = R * 5.128 * Math.sin(F);
        return { ra: rekt(l, b), dec: dekl(l, b) };
    }
    function mondHoehe(datum, lat, lon) {
        var lw = R * -lon, phi = R * lat, d = tage(datum), c = mondKoord(d);
        var h = hoehe(sternzeit(d, lw) - c.ra, phi, c.dec);
        var hh = Math.max(h, 0);
        return h + 0.0002967 / Math.tan(hh + 0.00312536 / (hh + 0.08901179));
    }
    function mondzeiten(datum, lat, lon) {
        var t = new Date(datum); t.setHours(0, 0, 0, 0);
        function plus(h) { return new Date(t.valueOf() + h * 36e5); }
        var hc = 0.133 * R, h0 = mondHoehe(t, lat, lon) - hc, auf = null, unter = null;
        for (var i = 1; i <= 24; i += 2) {
            var h1 = mondHoehe(plus(i), lat, lon) - hc, h2 = mondHoehe(plus(i + 1), lat, lon) - hc;
            var a = (h0 + h2) / 2 - h1, b = (h2 - h0) / 2, xe = -b / (2 * a), ye = (a * xe + b) * xe + h1, D = b * b - 4 * a * h1, wurzeln = 0, x1 = 0, x2 = 0;
            if (D >= 0) {
                var dx = Math.sqrt(D) / (Math.abs(a) * 2);
                x1 = xe - dx; x2 = xe + dx;
                if (Math.abs(x1) <= 1) wurzeln++;
                if (Math.abs(x2) <= 1) wurzeln++;
                if (x1 < -1) x1 = x2;
            }
            if (wurzeln === 1) { if (h0 < 0) auf = i + x1; else unter = i + x1; }
            else if (wurzeln === 2) { auf = i + (ye < 0 ? x2 : x1); unter = i + (ye < 0 ? x1 : x2); }
            if (auf !== null && unter !== null) break;
            h0 = h2;
        }
        return { auf: auf !== null ? plus(auf) : null, unter: unter !== null ? plus(unter) : null };
    }
    function mondphase(datum) {
        var syn = 29.530588853, alter = ((zuJ(datum) - 2451550.1) % syn + syn) % syn;
        var licht = (1 - Math.cos(2 * Math.PI * alter / syn)) / 2;
        var namen = ['Neumond', 'zunehmende Sichel', 'erstes Viertel', 'zunehmender Mond', 'Vollmond', 'abnehmender Mond', 'letztes Viertel', 'abnehmende Sichel'];
        var symbole = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
        var k = Math.floor((alter / syn) * 8 + 0.5) % 8;
        return { name: namen[k], symbol: symbole[k], licht: licht, alter: alter };
    }

    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function uhr(d) { return d && !isNaN(d) ? zwei(d.getHours()) + ':' + zwei(d.getMinutes()) : '–'; }
    function dauer(a, b) { if (!a || !b) return '–'; var m = Math.round((b - a) / 6e4); return Math.floor(m / 60) + ' h ' + zwei(m % 60) + ' min'; }

    function zeichne() {
        var ziel = document.getElementById('ep-snInhalt');
        if (!ziel) return;
        var K = window.EP_SONNE, html = '';
        for (var i = 0; i < (K.tage || 3); i++) {
            var d = new Date(); d.setDate(d.getDate() + i); d.setHours(12, 0, 0, 0);
            var s = sonnenzeiten(d, K.lat, K.lon), m = mondzeiten(d, K.lat, K.lon), p = mondphase(d);
            var titel = i === 0 ? 'Heute' : i === 1 ? 'Morgen' : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()] + ' ' + zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.';
            html += '<div class="card ep-lb-karte"><div class="ep-wn-region-kopf"><span>' + titel + '</span><span class="ep-sn-mond" title="' + p.name + '">' + p.symbol + '</span></div>' +
                '<table class="ep-sn-tab"><tbody>' +
                '<tr><td>Bürgerliche Dämmerung</td><td>' + uhr(s.buergerAuf) + '</td></tr>' +
                '<tr><td><b>Sonnenaufgang</b></td><td><b>' + uhr(s.auf) + '</b></td></tr>' +
                '<tr><td>Sonnenhöchststand</td><td>' + uhr(s.mittag) + '</td></tr>' +
                '<tr><td><b>Sonnenuntergang</b></td><td><b>' + uhr(s.unter) + '</b></td></tr>' +
                '<tr><td>Ende bürgerl. Dämmerung (dunkel)</td><td>' + uhr(s.buergerUnter) + '</td></tr>' +
                '<tr><td>Tageslicht</td><td>' + dauer(s.buergerAuf, s.buergerUnter) + '</td></tr>' +
                '<tr><td>Mondaufgang / -untergang</td><td>' + uhr(m.auf) + ' / ' + uhr(m.unter) + '</td></tr>' +
                '<tr><td>Mond</td><td>' + p.name + ', ' + Math.round(p.licht * 100) + '&nbsp;% beleuchtet</td></tr>' +
                '</tbody></table></div>';
        }
        ziel.innerHTML = html;
        var o = document.getElementById('ep-snOrt'); if (o) o.textContent = K.ort;
    }

    window.epSonne = { sonnenzeiten: sonnenzeiten, mondzeiten: mondzeiten, mondphase: mondphase };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zeichne); else zeichne();
})();
