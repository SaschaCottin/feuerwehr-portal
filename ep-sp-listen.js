/*
 * ep-sp-listen.js – lädt die Portaldaten (SharePoint) bzw. Datenbank.js (Doppelklick-Fassung).
 *
 * index.html, portal.html und suche.html binden diese Datei an Stelle von Datenbank.js ein:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *
 *   - Aufruf per Doppelklick (file://, DFS-Ablage)
 *     (ebenso auf GitHub Pages, *.github.io): es wird wie bisher Datenbank.js geladen,
 *     die Daten kommen aus den Daten_*.js. Die SharePoint-Einstellungen unten spielen keine Rolle.
 *   - Aufruf über SharePoint (http/https): die Daten werden direkt aus den SharePoint-Listen
 *     gelesen. Ein Export ist nicht nötig; Änderungen sind nach dem Neuladen sichtbar.
 *
 * Jeder Leser sieht nur die Listen, für die er in SharePoint Leserechte hat.
 * Zu einer Datenquelle gehören alle Listen, deren Titel mit dem "praefix" beginnt,
 * z. B. praefix 'Daten' -> "Daten_KO", "Daten TR", "Daten-SB" (nicht aber "Datenarchiv").
 *
 * Fehlersuche ohne Browser-Konsole: an die Adresse "#diagnose" anhängen, z. B.
 *     .../index.html#diagnose
 * Dann erscheint oben auf der Seite ein Kasten mit allen gefundenen Listen, Spalten und
 * HTTP-Antworten. Bei Problemen (keine Liste, keine Einträge, Fehler) erscheint er von selbst.
 *
 * ACHTUNG beim Bearbeiten der Konfiguration: Einträge in [ ... ] und { ... } durch Komma
 * trennen. Ein fehlendes Komma legt die ganze Datei lahm (die Seite zeigt das dann oben an).
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_SP_LISTEN = {
    // Adresse der SharePoint-Website (leer = automatisch aus der Seitenadresse ermitteln)
    webUrl: '/sites/Einsatzportal',

    // Datenquellen: je Quelle ein Namensanfang der Listen.
    //   name:    Name wie in window.epDaten (eigener Menüblock bzw. eigene Kachelgruppe)
    //   titel:   Überschrift der Kachelgruppe auf der Startseite
    //   praefix: alle Listen, deren Titel so beginnt, gehören zu dieser Quelle
    quellen: [
        { name: 'Einsatzportal', titel: 'Einsatzportal', praefix: 'Portaldaten' },
        { name: 'Daten',         titel: 'Daten',         praefix: 'Daten' }
        // ,{ name: 'Navigator', titel: 'Navigator', praefix: 'Navigator' }
    ],

    // Spalten der Webseite. "namen" = mögliche Namen der SharePoint-Spalte (Anzeigename
    // oder interner Name, Groß-/Kleinschreibung egal). Die erste passende Spalte gewinnt.
    spalten: [
        { feld: 'hauptmenue',   titel: 'Hauptmenue',   namen: ['hauptmenue', 'hauptmenü', 'menue', 'menü'] },
        { feld: 'kapitel',      titel: 'Kapitel',      namen: ['kapitel'] },
        { feld: 'thema',        titel: 'Thema',        namen: ['thema'] },
        { feld: 'anzeigetext',  titel: 'Anzeigetext',  namen: ['anzeigetext', 'Title', 'Titel'] },
        { feld: 'stichwoerter', titel: 'Stichwoerter', namen: ['stichwoerter', 'stichwörter', 'stichworte', 'schlagworte'] },
        { feld: 'typ',          titel: 'Typ',          namen: ['typ', 'dateityp', 'art'] },
        { feld: 'url',          titel: 'URL',          namen: ['url', 'link', 'pfad', 'adresse'] },
        { feld: 'sortierung',   titel: 'Sortierung',   namen: ['sortierung', 'sort', 'reihenfolge'] },
        { feld: 'aenderung',    titel: 'Aenderung',    namen: ['aenderung', 'änderung'] },
        { feld: 'grund',        titel: 'Grund',        namen: ['grund'] }
    ]
};

(function () {
    'use strict';

    // -----------------------------------------------------------------
    // Doppelklick-Fassung: wie bisher Datenbank.js laden
    // -----------------------------------------------------------------
    function ladeDatenbankJs() {
        var s = document.currentScript;
        var basis = (s && s.src) ? s.src.replace(/[^\/]*$/, '') : '';
        document.write('<script src="' + basis + 'Datenbank.js" ' +
            'onerror="console.warn(\'Einsatzportal - Datei fehlt: \' + this.src)"><\/script>');
    }

    // Lokale Zusatzeinstellungen (ep-lokal.js: Dienststellen, Menüreihenfolge, Kartenspalte).
    // Die Datei liegt nur im eigenen Ordner bzw. auf SharePoint und wird nicht veröffentlicht.
    (function () {
        if (/\.github\.io$/i.test(location.hostname)) return;
        var s = document.currentScript, basis = (s && s.src) ? s.src.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') : '';
        document.write('<script src="' + basis + 'ep-lokal.js" onerror="void 0"><\/script>');
    })();

    if ((location.protocol === 'file:' || /\.github\.io$/i.test(location.hostname))) {
        ladeDatenbankJs();
        return;
    }

    var K = EP_SP_LISTEN;
    var JSON_VERBOSE = 'application/json;odata=verbose';

    // Protokoll für die Anzeige auf der Seite
    var info = window.epLadeInfo = { web: '', zeilen: [], problem: false };
    function notiz(text, problem) {
        info.zeilen.push({ text: text, problem: !!problem });
        if (problem) info.problem = true;
    }

    function webUrl() {
        if (K.webUrl) return K.webUrl.replace(/\/$/, '');
        if (window._spPageContextInfo && _spPageContextInfo.webServerRelativeUrl) {
            return _spPageContextInfo.webServerRelativeUrl.replace(/\/$/, '');
        }
        var pfad = decodeURIComponent(location.pathname);
        var m = pfad.match(/^(.*?)\/(SiteAssets|Websiteobjekte|Shared Documents|Freigegebene Dokumente|Dokumente|SitePages|Websiteseiten|Lists)\//i);
        if (m) return m[1];
        return pfad.replace(/\/[^\/]*$/, '');   // Ordner der Seite
    }

    // Synchrone GET-Anfrage; liefert { d, status, fehler }
    function hole(url) {
        var x = new XMLHttpRequest();
        try {
            x.open('GET', url, false);
            x.setRequestHeader('Accept', JSON_VERBOSE);
            x.send(null);
        } catch (e) {
            return { d: null, status: 0, fehler: 'Abruf nicht möglich (' + (e.message || e) + ')' };
        }
        if (x.status < 200 || x.status >= 300) {
            var meldung = '';
            try { meldung = JSON.parse(x.responseText).error.message.value; } catch (e) { /* kein JSON */ }
            return { d: null, status: x.status, fehler: 'HTTP ' + x.status + (meldung ? ': ' + meldung : '') };
        }
        try {
            return { d: JSON.parse(x.responseText).d, status: x.status, fehler: '' };
        } catch (e) {
            return { d: null, status: x.status, fehler: 'Antwort ist kein SharePoint-JSON (keine SharePoint-Website unter dieser Adresse?)' };
        }
    }

    function holeAlle(url) {
        var erg = [], antwort = null;
        while (url) {
            antwort = hole(url);
            if (!antwort.d) return { liste: erg, fehler: antwort.fehler, status: antwort.status };
            Array.prototype.push.apply(erg, antwort.d.results || []);
            url = antwort.d.__next || null;
        }
        return { liste: erg, fehler: '', status: 200 };
    }

    function text(v) {
        if (v == null) return '';
        if (typeof v === 'object') {
            if (v.results) return v.results.map(text).join(';');
            if ('Url' in v) return v.Url || '';
            if ('Label' in v) return v.Label || '';
            if ('Title' in v) return v.Title || '';
            return '';
        }
        return String(v);
    }

    // Vergleichsform: klein, Umlaute ausgeschrieben, ohne Leer-/Sonderzeichen
    // (auch SharePoint-Kodierungen wie "_x00fc_" für ü werden aufgelöst)
    function norm(s) {
        s = String(s || '').replace(/_x([0-9a-f]{4})_/gi, function (a, h) { return String.fromCharCode(parseInt(h, 16)); });
        return s.toLowerCase()
            .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]/g, '');
    }

    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function standAus(iso) {
        var d = new Date(iso);
        if (isNaN(d)) return '';
        return zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes());
    }

    // Name der Eigenschaft im REST-Ergebnis (Felder mit "_" am Anfang heißen dort "OData_...")
    function restName(intern) { return /^_/.test(intern) ? 'OData_' + intern : intern; }

    // Spaltenzuordnung für eine Liste: feld der Webseite -> interner Name in SharePoint
    function ordneSpaltenZu(felder) {
        var zuordnung = {};
        K.spalten.forEach(function (s) {
            var namen = [s.feld].concat(s.namen || []).map(norm);
            var treffer = null;
            for (var i = 0; i < namen.length && !treffer; i++) {
                for (var j = 0; j < felder.length; j++) {
                    var f = felder[j];
                    if (norm(f.InternalName) === namen[i] || norm(f.Title) === namen[i] || norm(f.StaticName) === namen[i]) {
                        treffer = f; break;
                    }
                }
            }
            if (treffer) zuordnung[s.feld] = { intern: treffer.InternalName, anzeige: treffer.Title };
        });
        return zuordnung;
    }

    // -----------------------------------------------------------------
    // Laden
    // -----------------------------------------------------------------
    var web = info.web = webUrl();
    var api = web + '/_api/web';
    window.epDaten = window.epDaten || {};
    window.portalDaten = window.portalDaten || [];

    notiz('SharePoint-Website: ' + (web || '(Stamm)') + (K.webUrl ? ' (aus EP_SP_LISTEN.webUrl)' : ' (automatisch ermittelt)'));

    // Alle Listen, die der Benutzer sehen darf (SharePoint liefert nur diese)
    var abruf = holeAlle(api + '/lists?$select=Id,Title,Hidden,BaseType,ItemCount,LastItemModifiedDate&$top=1000');
    if (abruf.fehler) {
        notiz('Listen konnten nicht abgerufen werden: ' + abruf.fehler + ' – Adresse: ' + api + '/lists', true);
        if (abruf.status === 404) notiz('Stimmt die Adresse der Website (EP_SP_LISTEN.webUrl)?', true);
    }
    var listen = abruf.liste.filter(function (l) { return !l.Hidden && String(l.BaseType) !== '1'; });  // ohne Bibliotheken
    if (!abruf.fehler) notiz(listen.length + ' Listen sichtbar: ' + listen.map(function (l) { return l.Title; }).join(', '));

    K.quellen.forEach(function (q) {
        var praefix = q.praefix.toLowerCase();
        var passend = listen.filter(function (l) {
            var t = l.Title.toLowerCase();
            if (t.indexOf(praefix) !== 0) return false;
            var rest = t.substring(praefix.length);
            return rest === '' || /^[\s\-_–:]/.test(rest);   // "Daten_KO" ja, "Datenarchiv" nein
        }).sort(function (a, b) { return a.Title.localeCompare(b.Title); });

        if (!passend.length) {
            notiz('Quelle "' + q.name + '": keine Liste, deren Titel mit "' + q.praefix + '" beginnt.');
            return;
        }

        var daten = [], neueste = '';
        passend.forEach(function (l) {
            // Dienststelle aus dem Listennamen, z. B. "Portaldaten Wache Nord" -> "Wache Nord", "Daten_KO" -> "KO"
            var dienststelle = l.Title.substring(q.praefix.length).replace(/^[\s\-_–:]+/, '').trim();
            var listeApi = api + "/lists(guid'" + l.Id + "')";

            var felderAbruf = holeAlle(listeApi + '/fields?$select=InternalName,StaticName,Title,Hidden&$top=500');
            var felder = felderAbruf.liste.filter(function (f) { return !f.Hidden; });
            var zuordnung = ordneSpaltenZu(felder);

            var eintraegeAbruf = holeAlle(listeApi + '/items?$top=5000&$select=*');
            if (eintraegeAbruf.fehler) {
                notiz('Liste "' + l.Title + '": Einträge nicht lesbar – ' + eintraegeAbruf.fehler, true);
                return;
            }
            if (l.LastItemModifiedDate > neueste) neueste = l.LastItemModifiedDate;

            var anzahl = 0;
            eintraegeAbruf.liste.forEach(function (e) {
                if (String(e.FSObjType) === '1') return;   // Ordner überspringen
                var o = { id: (dienststelle || l.Title) + '-' + e.ID };
                K.spalten.forEach(function (s) {
                    var z = zuordnung[s.feld];
                    o[s.feld] = z ? text(e[restName(z.intern)]) : '';
                });
                if (!o.anzeigetext && e.Title) o.anzeigetext = text(e.Title);
                if (!o.hauptmenue && dienststelle) o.hauptmenue = dienststelle;
                o.dienststelle = dienststelle;
                daten.push(o);
                anzahl++;
            });

            var fehlend = K.spalten.filter(function (s) { return !zuordnung[s.feld]; })
                .map(function (s) { return s.feld; })
                .filter(function (f) { return f !== 'aenderung' && f !== 'grund'; });   // entfallen ohnehin
            notiz('Liste "' + l.Title + '" → Quelle "' + q.name + '": ' + anzahl + ' Einträge. Spalten: ' +
                K.spalten.filter(function (s) { return zuordnung[s.feld]; }).map(function (s) {
                    return s.feld + ' = ' + zuordnung[s.feld].anzeige + (zuordnung[s.feld].intern !== zuordnung[s.feld].anzeige ? ' [' + zuordnung[s.feld].intern + ']' : '');
                }).join(', ') +
                (fehlend.length ? '. Nicht gefunden: ' + fehlend.join(', ') : ''),
                anzahl === 0 || fehlend.indexOf('anzeigetext') > -1 || fehlend.indexOf('hauptmenue') > -1);
            if (felderAbruf.fehler) notiz('Spalten der Liste "' + l.Title + '" nicht lesbar – ' + felderAbruf.fehler, true);
            var ohneText = daten.filter(function (o) { return o.id.indexOf((dienststelle || l.Title) + '-') === 0 && !String(o.anzeigetext).trim(); }).length;
            if (ohneText) notiz('Liste "' + l.Title + '": ' + ohneText + ' Einträge ohne Anzeigetext (werden nicht angezeigt).');
        });

        var t = window.epDaten[q.name] = window.epDaten[q.name] || {
            titel: q.titel || q.name, tabelle: q.praefix, stand: '',
            spalten: [{ feld: 'id', titel: 'ID' }].concat(K.spalten.map(function (s) { return { feld: s.feld, titel: s.titel }; })),
            daten: []
        };
        t.stand = standAus(neueste) || t.stand;
        Array.prototype.push.apply(t.daten, daten);
        window.portalDaten = window.portalDaten.concat(daten);
    });

    var gesamt = window.portalDaten.length;
    if (!gesamt) notiz('Es wurden keine Einträge geladen. Prüfen: Listennamen (Präfix), Leserechte, Spaltennamen.', true);
    else notiz('Insgesamt ' + gesamt + ' Einträge geladen.');

    // Keine SharePoint-Website erreichbar (z. B. Ablage auf einem normalen Webserver): Datenbank.js versuchen
    if (abruf.fehler && !gesamt) {
        notiz('Ersatzweise wird Datenbank.js geladen (falls vorhanden).');
        ladeDatenbankJs();
    }

    // -----------------------------------------------------------------
    // Anzeige auf der Seite (bei Problemen oder mit #diagnose)
    // -----------------------------------------------------------------
    function zeigeInfo() {
        var erzwungen = /diagnose/i.test(location.hash + location.search);
        if (!erzwungen && !info.problem) return;
        if (document.getElementById('ep-ladeinfo')) return;

        function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
        var box = document.createElement('div');
        box.id = 'ep-ladeinfo';
        box.setAttribute('style', 'margin:10px;padding:10px 14px;border:2px solid ' + (info.problem ? '#c0392b' : '#2e7d32') +
            ';background:#fff;color:#222;font:13px/1.45 Segoe UI,Arial,sans-serif;border-radius:4px;position:relative;z-index:9999');
        box.innerHTML = '<strong>Einsatzportal – Laden der SharePoint-Listen' + (info.problem ? ' (Problem gefunden)' : '') + '</strong>' +
            '<ul style="margin:6px 0 0 18px;padding:0">' + info.zeilen.map(function (z) {
                return '<li' + (z.problem ? ' style="color:#c0392b"' : '') + '>' + esc(z.text) + '</li>';
            }).join('') + '</ul>' +
            '<div style="margin-top:6px;color:#666">Dieser Kasten erscheint bei Problemen oder mit „#diagnose“ am Ende der Adresse.</div>';
        document.body.insertBefore(box, document.body.firstChild);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zeigeInfo);
    else zeigeInfo();

    // wie Datenbank.js: navData und renderNav bereitstellen (ep-menue.js füllt und ersetzt sie)
    window.navData = window.navData || [];
    window.renderNav = window.renderNav || function (containerId) {
        var nav = document.getElementById(containerId || 'mainNav');
        if (!nav) return;
        var html = '';
        for (var i = 0; i < navData.length; i++) {
            if (navData[i].trenner) { html += '<span class="ep-nav-trenner"></span>\n'; continue; }
            html += '<a href="' + navData[i].url + '">' + navData[i].text + '</a>\n';
        }
        nav.innerHTML = html;
    };
})();
