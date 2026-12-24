/*
 * ep-uebungsplan.js – Übungsplan als Liste und Monatskalender (uebungsplan.html)
 *
 * Einbindung im <head> von uebungsplan.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="Daten_Uebungsplan.js"></script>
 *     <script src="ep-uebungsplan.js"></script>
 *
 * Die Termine stehen in Daten_Uebungsplan.js (EP_UEBUNGSPLAN). Alles wird im Browser
 * berechnet, es gibt keine Abrufe aus dem Netz – die Seite funktioniert auch offline
 * und per Doppelklick.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_UP_EINSTELLUNG = {
    // Verantwortliche (Namen) anzeigen? false = Namen auf der Seite und im Export ausblenden
    zeigeVerantwortliche: true,
    // Ansicht beim ersten Besuch: 'liste' oder 'kalender' (danach merkt sich der Browser die Auswahl)
    standardAnsicht: 'liste',
    // Dauer eines Termins mit Uhrzeit im Kalender-Export, in Minuten
    dauerMinuten: 120,
    // Beschriftung und Reihenfolge der Arten (Farben in uebungsplan.html)
    arten: {
        uebung:        'Übung',
        dienst:        'Dienst',
        veranstaltung: 'Veranstaltung',
        bereitschaft:  'Bereitschaftswoche'
    }
};

(function () {
    'use strict';

    var CFG = EP_UP_EINSTELLUNG;
    var PLAN = window.EP_UEBUNGSPLAN || { termine: [] };
    var MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    var TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    var TAGE_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
    var SPEICHER = 'ep-uebungsplan';

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function datum(iso) { var t = String(iso).split('-'); return new Date(+t[0], +t[1] - 1, +t[2]); }
    function iso(d) { return d.getFullYear() + '-' + zwei(d.getMonth() + 1) + '-' + zwei(d.getDate()); }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function heute() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    function plusTage(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
    function kurzDatum(d) { return zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.'; }

    // Einstellungen im Browser merken (localStorage kann gesperrt sein, z. B. per Doppelklick im Edge)
    var zustand = { ansicht: CFG.standardAnsicht, vergangene: false, arten: {}, suche: '', monat: null, tag: null };
    try {
        var g = JSON.parse(localStorage.getItem(SPEICHER) || '{}');
        if (g.ansicht === 'liste' || g.ansicht === 'kalender') zustand.ansicht = g.ansicht;
        if (typeof g.vergangene === 'boolean') zustand.vergangene = g.vergangene;
        if (g.arten && typeof g.arten === 'object') zustand.arten = g.arten;
    } catch (x) {}
    function merken() {
        try { localStorage.setItem(SPEICHER, JSON.stringify({ ansicht: zustand.ansicht, vergangene: zustand.vergangene, arten: zustand.arten })); } catch (x) {}
    }

    // Termine aufbereiten und sortieren
    var termine = (PLAN.termine || []).map(function (t, i) {
        var von = datum(t.von), bis = t.bis ? datum(t.bis) : von;
        return {
            nr: i, von: von, bis: bis, mehrtaegig: bis > von, zeit: t.zeit || '', thema: t.thema || '',
            hinweis: t.hinweis || '', wer: CFG.zeigeVerantwortliche ? (t.wer || '') : '',
            art: CFG.arten[t.art] ? t.art : 'uebung', korrigiert: t.korrigiert || ''
        };
    }).sort(function (a, b) { return (a.von - b.von) || a.zeit.localeCompare(b.zeit); });

    function vorbei(t) { return t.bis < heute(); }
    function artAn(a) { return zustand.arten[a] !== false; }
    function passt(t) {
        if (!artAn(t.art)) return false;
        var q = zustand.suche.trim().toLowerCase();
        if (q && (t.thema + ' ' + t.hinweis + ' ' + t.wer + ' ' + CFG.arten[t.art]).toLowerCase().indexOf(q) === -1) return false;
        return true;
    }
    function naechster() {
        var h = heute();
        for (var i = 0; i < termine.length; i++) if (termine[i].bis >= h && artAn(termine[i].art)) return termine[i];
        return null;
    }

    function zeitraumText(t, lang) {
        var w = lang ? TAGE_LANG : TAGE;
        if (!t.mehrtaegig) return w[t.von.getDay()] + ', ' + kurzDatum(t.von) + t.von.getFullYear();
        return w[t.von.getDay()] + ', ' + kurzDatum(t.von) + ' – ' + w[t.bis.getDay()] + ', ' + kurzDatum(t.bis) + t.bis.getFullYear();
    }
    function zeitText(t) { return t.zeit ? t.zeit + ' Uhr' : (t.mehrtaegig ? 'ganztägig' : 'Uhrzeit folgt'); }

    // ---------------------------------------------------------------
    // Kalender-Export (.ics)
    // ---------------------------------------------------------------
    function icsText(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
    function icsDatum(d) { return d.getFullYear() + zwei(d.getMonth() + 1) + zwei(d.getDate()); }
    function icsFalten(z) {   // Zeilen über 75 Zeichen falten (RFC 5545)
        var aus = [];
        while (z.length > 74) { aus.push(z.substring(0, 74)); z = ' ' + z.substring(74); }
        aus.push(z);
        return aus.join('\r\n');
    }
    function icsTermin(t) {
        var z = ['BEGIN:VEVENT', 'UID:uebungsplan-' + icsDatum(t.von) + '-' + t.nr + '@feuerwehr-portal',
                 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')];
        if (t.zeit && !t.mehrtaegig) {
            var hm = t.zeit.split(':'), start = new Date(t.von.getFullYear(), t.von.getMonth(), t.von.getDate(), +hm[0], +hm[1]);
            var ende = new Date(start.getTime() + CFG.dauerMinuten * 60000);
            var f = function (d) { return icsDatum(d) + 'T' + zwei(d.getHours()) + zwei(d.getMinutes()) + '00'; };
            z.push('DTSTART;TZID=Europe/Berlin:' + f(start), 'DTEND;TZID=Europe/Berlin:' + f(ende));
        } else {
            z.push('DTSTART;VALUE=DATE:' + icsDatum(t.von), 'DTEND;VALUE=DATE:' + icsDatum(plusTage(t.bis, 1)));
        }
        var beschr = [t.hinweis, t.wer ? 'Verantwortlich: ' + t.wer : '', t.zeit && t.mehrtaegig ? 'Uhrzeit: ' + t.zeit + ' Uhr' : ''].filter(Boolean).join('\n');
        z.push('SUMMARY:' + icsText(t.thema));
        if (beschr) z.push('DESCRIPTION:' + icsText(beschr));
        if (PLAN.ort && t.art !== 'bereitschaft') z.push('LOCATION:' + icsText(PLAN.ort));
        z.push('CATEGORIES:' + icsText(CFG.arten[t.art]), 'END:VEVENT');
        return z.map(icsFalten).join('\r\n');
    }
    function icsHerunterladen(liste, name) {
        var text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Feuerwehr-Portal//Uebungsplan//DE', 'CALSCALE:GREGORIAN',
                    'X-WR-CALNAME:' + icsText(PLAN.titel || 'Übungsplan'),
                    'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
                    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
                    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
                    'END:VTIMEZONE']
            .concat(liste.map(icsTermin)).concat(['END:VCALENDAR']).join('\r\n');
        var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
        if (window.navigator.msSaveOrOpenBlob) { window.navigator.msSaveOrOpenBlob(blob, name); return; }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }

    // ---------------------------------------------------------------
    // Bausteine
    // ---------------------------------------------------------------
    function artMarke(t) { return '<span class="ep-up-art ep-up-art-' + t.art + '">' + esc(CFG.arten[t.art]) + '</span>'; }

    function eintragHtml(t, nt) {
        var kl = 'ep-up-eintrag ep-up-r-' + t.art + (vorbei(t) ? ' ep-up-vorbei' : '') + (t === nt ? ' ep-up-naechster' : '');
        return '<li class="' + kl + '">'
             + '<div class="ep-up-datum" aria-hidden="true"><span class="ep-up-wt">' + TAGE[t.von.getDay()] + '</span>'
             + '<span class="ep-up-tag">' + t.von.getDate() + '</span><span class="ep-up-mon">' + MONATE[t.von.getMonth()].substring(0, 3) + '</span></div>'
             + '<div class="ep-up-inhalt">'
             + '<div class="ep-up-zeile1">' + (t === nt ? '<span class="ep-up-marke-naechster">Nächster Termin</span>' : '')
             + '<span class="ep-up-wann">' + esc(zeitraumText(t, true)) + ' · ' + esc(zeitText(t)) + '</span></div>'
             + '<div class="ep-up-thema">' + esc(t.thema) + '</div>'
             + (t.hinweis ? '<div class="ep-up-hinweis">' + esc(t.hinweis) + '</div>' : '')
             + '<div class="ep-up-fuss">' + artMarke(t)
             + (t.wer ? '<span class="ep-up-wer">Verantwortlich: ' + esc(t.wer) + '</span>' : '')
             + (t.korrigiert ? '<span class="ep-up-korr" title="Datum im Plan offensichtlich verschrieben und hier berichtigt">' + esc(t.korrigiert) + '</span>' : '')
             + '</div></div>'
             + '<button type="button" class="ep-up-ics" data-nr="' + t.nr + '" title="Diesen Termin in den eigenen Kalender übernehmen (.ics)">Kalender</button>'
             + '</li>';
    }

    // ---------------------------------------------------------------
    // Listenansicht
    // ---------------------------------------------------------------
    function zeigeListe() {
        var nt = naechster();
        var liste = termine.filter(function (t) { return passt(t) && (zustand.vergangene || !vorbei(t)); });
        var ausgeblendet = termine.filter(function (t) { return passt(t) && vorbei(t); }).length;
        if (!liste.length) {
            $('ep-upListe').innerHTML = '<div class="empty-message">Keine Termine' +
                (zustand.suche ? ' zur Suche „' + esc(zustand.suche) + '“' : '') + '.' +
                (!zustand.vergangene && ausgeblendet ? ' ' + ausgeblendet + ' vergangene Termine sind ausgeblendet.' : '') + '</div>';
            return;
        }
        var html = '', monat = '';
        liste.forEach(function (t) {
            var m = MONATE[t.von.getMonth()] + ' ' + t.von.getFullYear();
            if (m !== monat) {
                if (monat) html += '</ul>';
                html += '<h3 class="ep-up-monat">' + esc(m) + '</h3><ul class="ep-up-liste">';
                monat = m;
            }
            html += eintragHtml(t, nt);
        });
        html += '</ul>';
        if (!zustand.vergangene && ausgeblendet) html += '<p class="ep-up-info">' + ausgeblendet + ' vergangene Termine ausgeblendet.</p>';
        $('ep-upListe').innerHTML = html;
    }

    // ---------------------------------------------------------------
    // Kalenderansicht
    // ---------------------------------------------------------------
    function termineAm(d) {
        return termine.filter(function (t) { return passt(t) && t.von <= d && t.bis >= d; });
    }
    function startMonat() {
        // aktueller Monat; liegt der ganze Plan in der Zukunft/Vergangenheit, dann sein erster/letzter Monat
        var h = heute();
        if (!termine.length) return new Date(h.getFullYear(), h.getMonth(), 1);
        var erster = termine[0].von, letzter = termine[termine.length - 1].bis;
        var d = h < erster ? erster : h > letzter ? letzter : h;
        return new Date(d.getFullYear(), d.getMonth(), 1);
    }

    function zeigeKalender() {
        var m = zustand.monat, h = heute();
        $('ep-upMonatTitel').textContent = MONATE[m.getMonth()] + ' ' + m.getFullYear();
        var erster = (m.getDay() + 6) % 7;           // Montag = 0
        var start = plusTage(m, -erster);
        var html = '<div class="ep-up-kopfzeile">' + ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(function (t) { return '<div>' + t + '</div>'; }).join('') + '</div><div class="ep-up-raster">';
        for (var i = 0; i < 42; i++) {
            var d = plusTage(start, i);
            if (i >= 35 && d.getMonth() !== m.getMonth()) break;   // sechste Zeile nur bei Bedarf
            var am = termineAm(d), anders = d.getMonth() !== m.getMonth();
            var kl = 'ep-up-zelle' + (anders ? ' ep-up-anders' : '') + (+d === +h ? ' ep-up-heute' : '') +
                     (zustand.tag && +d === +zustand.tag ? ' ep-up-gewaehlt' : '') + (am.length ? ' ep-up-hat' : '') +
                     (d.getDay() === 0 || d.getDay() === 6 ? ' ep-up-we' : '');
            html += '<button type="button" class="' + kl + '" data-tag="' + iso(d) + '" aria-label="' + esc(TAGE_LANG[d.getDay()] + ', ' + kurzDatum(d) + d.getFullYear() + (am.length ? ': ' + am.map(function (t) { return t.thema; }).join(', ') : '')) + '">'
                  + '<span class="ep-up-zahl">' + d.getDate() + '</span>';
            am.forEach(function (t) {
                var teil = !t.mehrtaegig ? '' : +d === +t.von ? ' ep-up-anfang' : +d === +t.bis ? ' ep-up-ende' : ' ep-up-mitte';
                var zeigeText = !t.mehrtaegig || +d === +t.von || d.getDay() === 1;
                html += '<span class="ep-up-chip ep-up-c-' + t.art + teil + (vorbei(t) ? ' ep-up-vorbei' : '') + '" title="' + esc(t.thema + (t.zeit ? ', ' + t.zeit + ' Uhr' : '')) + '">'
                      + (zeigeText ? (t.zeit && !t.mehrtaegig ? '<b>' + esc(t.zeit) + '</b> ' : '') + esc(t.thema) : '&nbsp;') + '</span>';
            });
            html += '</button>';
        }
        html += '</div>';
        $('ep-upRaster').innerHTML = html;
        zeigeTag();
    }

    function zeigeTag() {
        var box = $('ep-upTag');
        var d = zustand.tag;
        if (!d || d.getMonth() !== zustand.monat.getMonth() || d.getFullYear() !== zustand.monat.getFullYear()) {
            // ohne Auswahl: alle Termine des Monats
            var m = zustand.monat, ende = new Date(m.getFullYear(), m.getMonth() + 1, 0);
            var imMonat = termine.filter(function (t) { return passt(t) && t.von <= ende && t.bis >= m; });
            box.innerHTML = '<h3 class="ep-up-monat">Termine im ' + esc(MONATE[m.getMonth()]) + ' <span>' + imMonat.length + '</span></h3>' +
                (imMonat.length ? '<ul class="ep-up-liste">' + imMonat.map(function (t) { return eintragHtml(t, naechster()); }).join('') + '</ul>'
                                : '<div class="empty-message">Keine Termine in diesem Monat.</div>');
            return;
        }
        var am = termineAm(d);
        box.innerHTML = '<h3 class="ep-up-monat">' + esc(TAGE_LANG[d.getDay()] + ', ' + kurzDatum(d) + d.getFullYear()) +
            ' <button type="button" class="ep-bhf-knopf ep-up-klein" id="ep-upTagZu">Ganzer Monat</button></h3>' +
            (am.length ? '<ul class="ep-up-liste">' + am.map(function (t) { return eintragHtml(t, naechster()); }).join('') + '</ul>'
                       : '<div class="empty-message">An diesem Tag keine Termine.</div>');
    }

    // ---------------------------------------------------------------
    // Steuerung
    // ---------------------------------------------------------------
    function zeigeNaechsten() {
        var nt = naechster(), el = $('ep-upNaechster');
        if (!nt) { el.innerHTML = ''; el.hidden = true; return; }
        var tage = Math.round((nt.von - heute()) / 86400000);
        var wann = nt.von <= heute() ? (nt.mehrtaegig ? 'läuft gerade' : 'heute') : tage === 1 ? 'morgen' : 'in ' + tage + ' Tagen';
        el.hidden = false;
        el.innerHTML = '<span class="ep-up-n-titel">Nächster Termin <b>' + esc(wann) + '</b></span>'
                     + '<span class="ep-up-n-text">' + esc(zeitraumText(nt, true)) + ' · ' + esc(zeitText(nt)) + ' – <b>' + esc(nt.thema) + '</b>'
                     + (nt.wer ? ' (' + esc(nt.wer) + ')' : '') + '</span>';
    }

    function zeige() {
        var k = zustand.ansicht === 'kalender';
        $('ep-upAnsichtListe').setAttribute('aria-pressed', String(!k));
        $('ep-upAnsichtKalender').setAttribute('aria-pressed', String(k));
        $('ep-upListeBereich').hidden = k;
        $('ep-upKalenderBereich').hidden = !k;
        $('ep-upVergangeneFeld').hidden = k;
        zeigeNaechsten();
        if (k) zeigeKalender(); else zeigeListe();
    }

    function baueFilter() {
        $('ep-upArten').innerHTML = Object.keys(CFG.arten).map(function (a) {
            var n = termine.filter(function (t) { return t.art === a; }).length;
            if (!n) return '';
            return '<label class="ep-up-filter ep-up-f-' + a + '"><input type="checkbox" data-art="' + a + '"' + (artAn(a) ? ' checked' : '') + '>'
                 + '<i class="ep-up-farbe" aria-hidden="true"></i>' + esc(CFG.arten[a]) + ' <span>' + n + '</span></label>';
        }).join('');
    }

    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)uebungsplan\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-upListe')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        if (PLAN.titel) $('ep-upTitel').textContent = PLAN.titel;
        $('ep-upStand').textContent = termine.length + ' Termine · ' + (PLAN.stand || '');
        $('ep-upHinweise').innerHTML = (PLAN.hinweise || []).map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('');
        zustand.monat = startMonat();
        $('ep-upVergangene').checked = zustand.vergangene;
        baueFilter();

        $('ep-upAnsichtListe').addEventListener('click', function () { zustand.ansicht = 'liste'; merken(); zeige(); });
        $('ep-upAnsichtKalender').addEventListener('click', function () { zustand.ansicht = 'kalender'; merken(); zeige(); });
        $('ep-upVergangene').addEventListener('change', function () { zustand.vergangene = this.checked; merken(); zeige(); });
        $('ep-upArten').addEventListener('change', function (e) {
            var a = e.target.getAttribute('data-art');
            if (!a) return;
            zustand.arten[a] = e.target.checked; merken(); zeige();
        });
        $('ep-upSuche').addEventListener('input', function () { zustand.suche = this.value; zeige(); });
        $('ep-upZurueck').addEventListener('click', function () { zustand.monat = new Date(zustand.monat.getFullYear(), zustand.monat.getMonth() - 1, 1); zustand.tag = null; zeigeKalender(); });
        $('ep-upVor').addEventListener('click', function () { zustand.monat = new Date(zustand.monat.getFullYear(), zustand.monat.getMonth() + 1, 1); zustand.tag = null; zeigeKalender(); });
        $('ep-upHeute').addEventListener('click', function () {
            var h = heute(); zustand.monat = new Date(h.getFullYear(), h.getMonth(), 1); zustand.tag = h; zeigeKalender();
        });
        $('ep-upRaster').addEventListener('click', function (e) {
            var z = e.target.closest('[data-tag]');
            if (!z) return;
            var d = datum(z.getAttribute('data-tag'));
            if (d.getMonth() !== zustand.monat.getMonth()) zustand.monat = new Date(d.getFullYear(), d.getMonth(), 1);
            zustand.tag = zustand.tag && +zustand.tag === +d ? null : d;
            zeigeKalender();
        });
        $('ep-upKalenderBereich').addEventListener('click', function (e) {
            if (e.target.id === 'ep-upTagZu') { zustand.tag = null; zeigeKalender(); }
        });
        // Pfeiltasten blättern im Kalender
        document.addEventListener('keydown', function (e) {
            if (zustand.ansicht !== 'kalender' || /input|textarea|select/i.test(e.target.tagName)) return;
            if (e.key === 'ArrowLeft') $('ep-upZurueck').click();
            if (e.key === 'ArrowRight') $('ep-upVor').click();
        });
        // Kalender-Export: einzelner Termin bzw. alle sichtbaren
        document.addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('.ep-up-ics');
            if (!b) return;
            var t = termine.filter(function (x) { return x.nr === +b.getAttribute('data-nr'); })[0];
            if (t) icsHerunterladen([t], 'Uebung-' + iso(t.von) + '.ics');
        });
        $('ep-upIcsAlle').addEventListener('click', function () {
            var liste = termine.filter(function (t) { return passt(t) && !vorbei(t); });
            if (!liste.length) { alert('Keine kommenden Termine für die gewählten Filter.'); return; }
            icsHerunterladen(liste, 'Uebungsplan.ics');
        });
        zeige();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
