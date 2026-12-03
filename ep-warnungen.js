/*
 * ep-warnungen.js – Warnlage des Bevölkerungsschutzes (warnungen.html)
 *
 * Einbindung im <head> von warnungen.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="leaflet.js"></script>      (optional, für die Karte in der Detailansicht)
 *     <script src="ep-warnungen.js"></script>
 *
 * Datenquelle: NINA-Schnittstelle des Bundesamts für Bevölkerungsschutz und
 * Katastrophenhilfe (BBK), dokumentiert auf https://nina.api.bund.dev/ (bund.dev).
 * Öffentlich, ohne Anmeldung und ohne API-Schlüssel. Abgerufen werden:
 *   - /dashboard/{ARS}.json       Warnungen je Landkreis/kreisfreie Stadt (Abschnitt "Regionen")
 *   - /{quelle}/mapData.json      alle aktuellen Warnungen je Warnsystem (Abschnitt "Bundesweit")
 *   - /warnings/{id}.json         Volltext einer Warnung (Detailansicht)
 *   - /warnings/{id}.geojson      Warngebiet für die Karte (Detailansicht)
 *
 * Die Abfrage läuft im Browser. Es werden der Reihe nach die Adressen aus "api" probiert;
 * die erste, die antwortet, wird für den Rest des Seitenbesuchs verwendet. Der zweite
 * Eintrag ist der CORS-Proxy von bund.dev – nützlich, falls der Browser die direkte
 * Abfrage bei warnung.bund.de wegen fehlender CORS-Freigabe blockiert.
 * Ist keine Adresse erreichbar (z. B. Firewall im Dienstnetz), zeigt die Seite einen
 * Hinweis und den Link zur Warnkarte auf warnung.bund.de.
 *
 * Aufruf mit eigener Regionsauswahl: warnungen.html?ars=071110000000,072110000000
 *
 * Fehlersuche ohne Browser-Konsole: an die Adresse "#diagnose" anhängen, z. B.
 *     .../warnungen.html#diagnose
 * Dann prüft die Seite jede Adresse aus "api" einzeln und zeigt, ob der Server
 * gar nicht erreichbar ist (Firewall/Proxy) oder ob nur der Browser die Antwort
 * sperrt (CORS). Bei einem Totalausfall erscheint dieser Kasten von selbst.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_WARNUNGEN = {
    // Adressen der NINA-Schnittstelle, in dieser Reihenfolge probiert (ohne "/" am Ende)
    api: [
        // eigene Weiterleitung (Cloudflare Worker, siehe werkzeuge/nina-proxy) – gibt die Daten für Browser frei
        'https://nina-proxy.sascha-cottin.workers.dev/api31',
        'https://warnung.bund.de/api31',
        'https://nina.api.proxy.bund.dev/api31'
    ],

    // Regionen für den Abschnitt "Regionen": Amtlicher Regionalschlüssel (ARS) auf Kreisebene,
    // d. h. die ersten 5 Stellen des Schlüssels, danach "0000000" (12 Stellen insgesamt).
    // Schlüssel z. B. unter https://www.destatis.de (Gemeindeverzeichnis) nachschlagen.
    regionen: [
        { name: 'Koblenz',                   ars: '071110000000' },
        { name: 'Landkreis Mayen-Koblenz',   ars: '071370000000' },
        { name: 'Landkreis Neuwied',         ars: '071380000000' },
        { name: 'Westerwaldkreis',           ars: '071430000000' },
        { name: 'Rhein-Lahn-Kreis',          ars: '071410000000' },
        { name: 'Rhein-Hunsrück-Kreis',      ars: '071400000000' },
        { name: 'Landkreis Cochem-Zell',     ars: '071350000000' },
        { name: 'Landkreis Ahrweiler',       ars: '071310000000' }
    ],

    // Warnsysteme für den Abschnitt "Bundesweit" (Pfad in der Schnittstelle und Anzeigename)
    quellen: [
        { pfad: 'mowas',   name: 'MoWaS',     info: 'Modulares Warnsystem (Bund/Länder)' },
        { pfad: 'katwarn', name: 'KATWARN',   info: 'Warnungen über KATWARN' },
        { pfad: 'biwapp',  name: 'BIWAPP',    info: 'Bürger Info & Warn App' },
        { pfad: 'dwd',     name: 'DWD',       info: 'Unwetterwarnungen des Deutschen Wetterdienstes' },
        { pfad: 'lhp',     name: 'Hochwasser', info: 'Länderübergreifendes Hochwasserportal' },
        { pfad: 'police',  name: 'Polizei',   info: 'Meldungen der Polizei' }
    ],

    // Automatisch neu laden, in Sekunden (0 = aus)
    aktualisieren: 300,

    // Zeitlimit je Abruf in Sekunden
    zeitlimit: 15,

    // Bundesweite Liste: so viele Zeilen zunächst anzeigen (Rest über "Weitere anzeigen")
    zeilen: 50,

    // Hintergrundkarte der Detailansicht (erster Dienst, der lädt, wird genommen)
    kacheln: [
        { url: 'https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png',
          attribution: '© BKG (2026), <a href="https://www.govdata.de/dl-de/by-2-0" target="_blank" rel="noopener">dl-de/by-2-0</a>', maxNativeZoom: 18, maxZoom: 19 },
        { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap-Mitwirkende', maxZoom: 19 }
    ],

    // Link für den Fall, dass die Schnittstelle nicht erreichbar ist
    webseite: 'https://warnung.bund.de/meldungen'
};

(function () {
    'use strict';

    var K = window.EP_WARNUNGEN;
    function $(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // HTML aus der Schnittstelle als reinen Text mit Zeilenumbrüchen ausgeben (keine fremden Tags)
    function textMitUmbruch(s) {
        var t = String(s == null ? '' : s)
            .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
            .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n')
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
            .replace(/\n{3,}/g, '\n\n').trim();
        return esc(t).replace(/\n/g, '<br>');
    }

    function speicherLies(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
    function speicherSchreib(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* gesperrt */ } }

    // -----------------------------------------------------------------
    // Schwere, Meldungsart, Zeiten
    // -----------------------------------------------------------------
    var SCHWERE = {
        extreme:  { rang: 4, text: 'Extrem',    klasse: 'extrem' },
        severe:   { rang: 3, text: 'Hoch',      klasse: 'hoch' },
        moderate: { rang: 2, text: 'Mittel',    klasse: 'mittel' },
        minor:    { rang: 1, text: 'Gering',    klasse: 'gering' },
        unknown:  { rang: 0, text: 'Unbekannt', klasse: 'unbekannt' }
    };
    function schwere(s) { return SCHWERE[String(s || '').toLowerCase()] || SCHWERE.unknown; }
    function schwereBadge(s) {
        var x = schwere(s);
        return '<span class="ep-wn-schwere ' + x.klasse + '" title="Schwere: ' + esc(s || 'unbekannt') + '">' + x.text + '</span>';
    }
    function istEntwarnung(msgType) { return String(msgType || '').toLowerCase() === 'cancel'; }

    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function zeit(iso) {
        if (!iso) return '';
        var d = new Date(iso);
        if (isNaN(d)) return esc(iso);
        var heute = new Date(), gestern = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() - 1);
        var uhr = zwei(d.getHours()) + ':' + zwei(d.getMinutes());
        if (d.toDateString() === heute.toDateString()) return 'heute ' + uhr;
        if (d.toDateString() === gestern.toDateString()) return 'gestern ' + uhr;
        return zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + uhr;
    }

    // Anbieter aus der Meldungs-ID (mow., kat., bwp., dwd., lhp., pol.)
    function anbieterVonId(id) {
        var p = String(id || '').split('.')[0].toLowerCase();
        return { mow: 'MoWaS', kat: 'KATWARN', bwp: 'BIWAPP', biw: 'BIWAPP', dwd: 'DWD', dwdmap: 'DWD', lhp: 'Hochwasser', pol: 'Polizei' }[p] || '';
    }

    // -----------------------------------------------------------------
    // Abruf mit Zeitlimit und Ersatzadresse
    // -----------------------------------------------------------------
    var apiNr = null;               // Index der Adresse, die zuletzt geantwortet hat

    function holeJsonVon(basis, pfad) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, (K.zeitlimit || 15) * 1000) : null;
        return fetch(basis + pfad, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (timer) clearTimeout(timer);
            if (!r.ok) { var f = new Error('HTTP ' + r.status); f.status = r.status; throw f; }
            return r.json();
        }, function (e) {
            if (timer) clearTimeout(timer);
            throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar');
        });
    }

    // Probiert die Adressen der Reihe nach; 404 gilt als Antwort (nicht als Ausfall der Adresse)
    function holeJson(pfad) {
        var liste = K.api || [];
        var reihenfolge = liste.map(function (x, i) { return i; });
        if (apiNr !== null) reihenfolge = [apiNr].concat(reihenfolge.filter(function (i) { return i !== apiNr; }));
        var letzterFehler = null;
        function versuch(k) {
            if (k >= reihenfolge.length) return Promise.reject(letzterFehler || new Error('keine Schnittstelle eingestellt'));
            var nr = reihenfolge[k];
            return holeJsonVon(liste[nr], pfad).then(function (d) { apiNr = nr; return d; }, function (e) {
                if (e.status === 404) { apiNr = nr; throw e; }
                letzterFehler = e;
                return versuch(k + 1);
            });
        }
        return versuch(0);
    }

    // -----------------------------------------------------------------
    // Zustand
    // -----------------------------------------------------------------
    var regionen = [];              // [{ name, ars, aktiv }]
    var regionDaten = {};           // ars -> { liste } | { fehler }
    var quellDaten = {};            // pfad -> { liste } | { fehler }
    var filter = { quelle: '', schwere: 0, text: '' };
    var zeilenZahl = K.zeilen || 50;
    var timer = null, lauf = 0;
    var karte = null, karteEbene = null;

    function regionenAusAdresse() {
        var m = location.search.match(/[?&]ars=([^&#]*)/);
        if (!m) return null;
        return decodeURIComponent(m[1]).split(',').map(function (x) { return x.replace(/\D/g, ''); })
            .filter(function (x) { return x.length >= 5; })
            .map(function (x) { return (x.slice(0, 5) + '0000000').slice(0, 12); });
    }

    function initRegionen() {
        var ausAdresse = regionenAusAdresse();
        var aus = (speicherLies('ep-warnungen-aus') || '').split(',');
        regionen = (K.regionen || []).map(function (r) {
            return { name: r.name, ars: r.ars, aktiv: aus.indexOf(r.ars) === -1 };
        });
        if (ausAdresse) {
            regionen.forEach(function (r) { r.aktiv = ausAdresse.indexOf(r.ars) > -1; });
            ausAdresse.forEach(function (a) {
                if (!regionen.some(function (r) { return r.ars === a; })) regionen.push({ name: 'ARS ' + a, ars: a, aktiv: true });
            });
        }
    }

    // -----------------------------------------------------------------
    // Laden
    // -----------------------------------------------------------------
    function ladeAlles() {
        var meinLauf = ++lauf;
        $('ep-wnStand').textContent = 'Wird geladen …';
        $('ep-wnNeuLaden').disabled = true;

        var aktive = regionen.filter(function (r) { return r.aktiv; });
        var auftraege = aktive.map(function (r) {
            return holeJson('/dashboard/' + r.ars + '.json').then(function (d) {
                regionDaten[r.ars] = { liste: Array.isArray(d) ? d : [] };
            }, function (e) {
                // 404: für diese Region liegt keine Datei vor – das heißt "keine Warnungen"
                regionDaten[r.ars] = e.status === 404 ? { liste: [] } : { fehler: e.message };
            });
        }).concat((K.quellen || []).map(function (q) {
            return holeJson('/' + q.pfad + '/mapData.json').then(function (d) {
                quellDaten[q.pfad] = { liste: Array.isArray(d) ? d : [] };
            }, function (e) {
                quellDaten[q.pfad] = { fehler: e.message };
            });
        }));

        // Zwischenstände zeigen, sobald etwas da ist
        auftraege.forEach(function (p) { p.then(function () { if (meinLauf === lauf) zeichne(); }); });

        return Promise.all(auftraege).then(function () {
            if (meinLauf !== lauf) return;
            $('ep-wnNeuLaden').disabled = false;
            var alleFehler = Object.keys(quellDaten).length && Object.keys(quellDaten).every(function (k) { return quellDaten[k].fehler; }) &&
                             aktive.every(function (r) { return regionDaten[r.ars] && regionDaten[r.ars].fehler; });
            var jetzt = new Date();
            $('ep-wnStand').textContent = alleFehler ? 'Abruf fehlgeschlagen' : 'Stand ' + zwei(jetzt.getHours()) + ':' + zwei(jetzt.getMinutes()) + ' Uhr';
            $('ep-wnFehler').hidden = !alleFehler;
            if (alleFehler || /diagnose/i.test(location.hash)) diagnose();
            zeichne();
            planeNeuLaden();
        });
    }

    // -----------------------------------------------------------------
    // Diagnose: Firewall/Proxy oder CORS?
    //   1. normaler Abruf (wie die Seite)          -> klappt: alles in Ordnung
    //   2. Abruf im Modus "no-cors" (Antwort ist für die Seite unlesbar,
    //      kommt aber nur an, wenn der Server erreichbar ist)
    //        -> klappt: Server erreichbar, der Browser sperrt nur das Lesen (CORS)
    //        -> scheitert: Server nicht erreichbar (Firewall, Proxy, Adresse gesperrt)
    // -----------------------------------------------------------------
    var diagnoseLaeuft = false;
    function diagnose() {
        if (diagnoseLaeuft) return;
        diagnoseLaeuft = true;
        var box = $('ep-wnDiagnose');
        box.hidden = false;
        box.innerHTML = '<strong>Diagnose</strong> wird ausgeführt …';
        var pfad = '/mowas/mapData.json';
        function mitZeit(p) {
            var t0 = Date.now();
            return p.then(function (r) { return { ok: true, r: r, ms: Date.now() - t0 }; },
                          function (e) { return { ok: false, fehler: (e && (e.name + ': ' + e.message)) || 'Fehler', ms: Date.now() - t0 }; });
        }
        var pruefungen = (K.api || []).map(function (basis) {
            return mitZeit(fetch(basis + pfad, { cache: 'no-store' })).then(function (a) {
                if (a.ok) return { basis: basis, stufe: a.r.ok ? 'ok' : 'http', text: a.r.ok ? 'erreichbar, Daten lesbar' : 'Server antwortet mit HTTP ' + a.r.status };
                return mitZeit(fetch(basis + pfad, { cache: 'no-store', mode: 'no-cors' })).then(function (b) {
                    if (b.ok) return { basis: basis, stufe: 'cors', text: 'Server erreichbar, aber der Browser sperrt die Antwort (CORS). Meldung: ' + a.fehler };
                    return { basis: basis, stufe: 'netz', text: 'nicht erreichbar nach ' + Math.round(b.ms / 100) / 10 + ' s (Firewall, Proxy oder Adresse gesperrt). Meldung: ' + b.fehler };
                });
            });
        });
        Promise.all(pruefungen).then(function (erg) {
            diagnoseLaeuft = false;
            var farbe = { ok: '#166534', http: '#92400e', cors: '#92400e', netz: '#b91c1c' };
            var html = '<strong>Diagnose der Schnittstelle</strong> (Seite: ' + esc(location.protocol + '//' + location.host) + ', Browser: ' + esc(navigator.userAgent.replace(/^.*\)\s*/, '')) + ')' +
                '<ul>' + erg.map(function (x) {
                    return '<li><a class="doc-link" href="' + esc(x.basis + pfad) + '" target="_blank" rel="noopener">' + esc(x.basis) + '</a>: ' +
                        '<span style="color:' + farbe[x.stufe] + '">' + esc(x.text) + '</span></li>';
                }).join('') + '</ul>';
            var stufen = erg.map(function (x) { return x.stufe; });
            if (stufen.indexOf('ok') > -1) html += 'Mindestens eine Adresse funktioniert.';
            else if (stufen.indexOf('cors') > -1) html += '<b>Ergebnis:</b> Die Server sind erreichbar, der Browser darf die Antwort aber nicht lesen (CORS). Abhilfe: Abruf über einen eigenen Proxy bzw. eine Zwischenablage der Daten.';
            else html += '<b>Ergebnis:</b> Kein Server erreichbar. Vermutlich sperren Firewall oder Proxy des Dienstnetzes diese Adressen. ' +
                'Test: Link oben anklicken. Öffnet er sich im Browser auch nicht, ist die Adresse im Dienstnetz gesperrt.';
            box.innerHTML = html;
        });
    }

    function planeNeuLaden() {
        if (timer) clearTimeout(timer);
        if (K.aktualisieren > 0) timer = setTimeout(function () { if (!document.hidden) ladeAlles(); else planeNeuLaden(); }, K.aktualisieren * 1000);
    }

    // -----------------------------------------------------------------
    // Darstellung: Regionen
    // -----------------------------------------------------------------
    function zeichneRegionAuswahl() {
        $('ep-wnRegionAuswahl').innerHTML = regionen.map(function (r, i) {
            return '<label class="ep-wn-region-schalter' + (r.aktiv ? ' aktiv' : '') + '">' +
                '<input type="checkbox" data-nr="' + i + '"' + (r.aktiv ? ' checked' : '') + '> ' + esc(r.name) + '</label>';
        }).join('');
    }

    function warnZeile(w) {
        // w: { id, titel, schwere, zeit, anbieter, entwarnung }
        return '<li class="ep-wn-zeile' + (w.entwarnung ? ' ep-wn-entwarnung' : '') + '">' +
            '<button type="button" class="ep-wn-eintrag" data-id="' + esc(w.id) + '">' +
            schwereBadge(w.schwere) +
            '<span class="ep-wn-titel">' + (w.entwarnung ? '<strong>Entwarnung:</strong> ' : '') + esc(w.titel || '(ohne Titel)') + '</span>' +
            '<span class="ep-wn-meta">' + esc(w.anbieter) + (w.anbieter && w.zeit ? ' · ' : '') + esc(zeit(w.zeit)) + '</span>' +
            '</button></li>';
    }

    function sortiere(liste) {
        return liste.sort(function (a, b) {
            return (schwere(b.schwere).rang - schwere(a.schwere).rang) || (String(b.zeit || '') > String(a.zeit || '') ? 1 : -1);
        });
    }

    function zeichneRegionen() {
        var aktive = regionen.filter(function (r) { return r.aktiv; });
        if (!aktive.length) {
            $('ep-wnRegionen').innerHTML = '<div class="empty-message">Keine Region ausgewählt.</div>';
            return;
        }
        $('ep-wnRegionen').innerHTML = aktive.map(function (r) {
            var d = regionDaten[r.ars], inhalt, zahl = '';
            if (!d) inhalt = '<div class="ep-wn-leer">Wird geladen …</div>';
            else if (d.fehler) inhalt = '<div class="ep-wn-leer ep-wn-fehlertext">Abruf fehlgeschlagen (' + esc(d.fehler) + ')</div>';
            else if (!d.liste.length) inhalt = '<div class="ep-wn-leer ep-wn-ok">&#10003; Keine aktuellen Warnungen</div>';
            else {
                var liste = sortiere(d.liste.map(function (x) {
                    var p = (x.payload && x.payload.data) || {};
                    return { id: x.id || (x.payload && x.payload.id), titel: (x.i18nTitle && x.i18nTitle.de) || p.headline,
                             schwere: p.severity, zeit: x.sent || x.startDate, anbieter: p.provider ? anbieterName(p.provider) : anbieterVonId(x.id),
                             entwarnung: istEntwarnung(p.msgType) };
                }));
                zahl = '<span class="ep-wn-zahl ' + schwere(liste[0].schwere).klasse + '">' + liste.length + '</span>';
                inhalt = '<ul class="ep-wn-liste">' + liste.map(warnZeile).join('') + '</ul>';
            }
            return '<div class="card ep-wn-region"><div class="ep-wn-region-kopf"><span>' + esc(r.name) + '</span>' + zahl + '</div>' + inhalt + '</div>';
        }).join('');
    }

    function anbieterName(p) {
        var k = String(p).toLowerCase();
        return { mowas: 'MoWaS', katwarn: 'KATWARN', biwapp: 'BIWAPP', dwd: 'DWD', lhp: 'Hochwasser', police: 'Polizei' }[k] || p;
    }

    // -----------------------------------------------------------------
    // Darstellung: Bundesweit
    // -----------------------------------------------------------------
    function zeichneQuellen() {
        var gesamt = 0;
        var knoepfe = (K.quellen || []).map(function (q) {
            var d = quellDaten[q.pfad], zahl;
            if (!d) zahl = '…';
            else if (d.fehler) zahl = '!';
            else { zahl = d.liste.length; gesamt += zahl; }
            return '<button type="button" class="ep-wn-quelle' + (filter.quelle === q.pfad ? ' aktiv' : '') + (d && d.fehler ? ' fehler' : '') +
                '" data-quelle="' + esc(q.pfad) + '" title="' + esc(q.info + (d && d.fehler ? ' – Abruf fehlgeschlagen: ' + d.fehler : '')) + '">' +
                esc(q.name) + ' <span class="ep-wn-quelle-zahl">' + zahl + '</span></button>';
        });
        $('ep-wnQuellen').innerHTML = '<button type="button" class="ep-wn-quelle' + (filter.quelle ? '' : ' aktiv') + '" data-quelle="">Alle <span class="ep-wn-quelle-zahl">' +
            gesamt + '</span></button>' + knoepfe.join('');
    }

    function zeichneBundesweit() {
        var quellen = (K.quellen || []).filter(function (q) { return !filter.quelle || filter.quelle === q.pfad; });
        var liste = [], laedt = false, fehler = [];
        quellen.forEach(function (q) {
            var d = quellDaten[q.pfad];
            if (!d) { laedt = true; return; }
            if (d.fehler) { fehler.push(q.name); return; }
            d.liste.forEach(function (x) {
                liste.push({ id: x.id, titel: x.i18nTitle && x.i18nTitle.de, schwere: x.severity, zeit: x.startDate,
                             anbieter: q.name, entwarnung: istEntwarnung(x.type) });
            });
        });
        var text = filter.text.toLowerCase();
        liste = liste.filter(function (w) {
            return schwere(w.schwere).rang >= filter.schwere && (!text || String(w.titel || '').toLowerCase().indexOf(text) > -1);
        });
        sortiere(liste);

        var html = '';
        if (fehler.length) html += '<div class="ep-wn-hinweis">Nicht abrufbar: ' + esc(fehler.join(', ')) + '</div>';
        if (!liste.length && fehler.length < quellen.length) html += '<div class="empty-message">' + (laedt ? 'Wird geladen …' : 'Keine Warnungen für diese Auswahl.') + '</div>';
        else {
            html += '<ul class="ep-wn-liste">' + liste.slice(0, zeilenZahl).map(warnZeile).join('') + '</ul>';
            if (liste.length > zeilenZahl) html += '<div class="ep-wn-mehr"><button type="button" class="ep-bhf-knopf" id="ep-wnMehr">Weitere ' +
                Math.min(K.zeilen || 50, liste.length - zeilenZahl) + ' anzeigen (' + (liste.length - zeilenZahl) + ' ausgeblendet)</button></div>';
        }
        $('ep-wnBundesweit').innerHTML = html;
        $('ep-wnTreffer').textContent = liste.length + ' Warnung' + (liste.length === 1 ? '' : 'en');
    }

    function zeichne() {
        zeichneRegionen();
        zeichneQuellen();
        zeichneBundesweit();
    }

    // -----------------------------------------------------------------
    // Detailansicht
    // -----------------------------------------------------------------
    function parameter(info, name) {
        var p = (info.parameter || []).filter(function (x) { return x && String(x.valueName).toLowerCase() === name.toLowerCase(); })[0];
        return p ? p.value : '';
    }

    function oeffneDetail(id) {
        var box = $('ep-wnDetail');
        box.hidden = false;
        document.body.classList.add('ep-wn-offen');
        $('ep-wnDetailInhalt').innerHTML = '<div class="empty-message">Wird geladen …</div>';
        $('ep-wnDetailSchliessen').focus();
        var pfad = '/warnings/' + encodeURIComponent(id);

        holeJson(pfad + '.json').then(function (w) {
            if ($('ep-wnDetail').hidden) return;
            var info = (w.info || []).filter(function (i) { return /^de/i.test(i.language || 'de'); })[0] || (w.info || [])[0] || {};
            var gebiete = [];
            (info.area || []).forEach(function (a) { if (a.areaDesc) a.areaDesc.split(/\s*,\s*/).forEach(function (g) { if (g && gebiete.indexOf(g) === -1) gebiete.push(g); }); });
            var hinweise = info.instruction || parameter(info, 'instructionText');
            var absender = info.senderName || parameter(info, 'sender_langname') || w.sender || '';
            var daten = [
                ['Warnsystem', anbieterVonId(w.identifier || id)],
                ['Absender', absender],
                ['Ereignis', info.event],
                ['Gesendet', zeit(w.sent)],
                ['Gültig ab', zeit(info.onset || info.effective)],
                ['Gültig bis', zeit(info.expires)],
                ['Dringlichkeit', info.urgency]
            ].filter(function (x) { return x[1]; });

            $('ep-wnDetailInhalt').innerHTML =
                '<div class="ep-wn-detail-kopf">' + schwereBadge(info.severity) +
                (istEntwarnung(w.msgType) ? ' <span class="ep-wn-schwere entwarnung">Entwarnung</span>' : '') +
                '<h3>' + esc(info.headline || '(ohne Titel)') + '</h3></div>' +
                '<dl class="ep-wn-daten">' + daten.map(function (x) { return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl>' +
                (info.description ? '<h4>Beschreibung</h4><p class="ep-wn-text">' + textMitUmbruch(info.description) + '</p>' : '') +
                (hinweise ? '<h4>Handlungsempfehlungen</h4><p class="ep-wn-text">' + textMitUmbruch(hinweise) + '</p>' : '') +
                (gebiete.length ? '<h4>Betroffene Gebiete</h4><p class="ep-wn-gebiete">' + gebiete.map(esc).join(' · ') + '</p>' : '') +
                '<div id="ep-wnKarte" class="ep-wn-karte"></div>' +
                '<div class="ep-quelle">Quelle: BBK, NINA-Schnittstelle (warnung.bund.de)' +
                (/^https?:\/\//i.test(info.web || '') ? ' · <a class="doc-link" href="' + esc(info.web) + '" target="_blank" rel="noopener">Weitere Informationen</a>' : '') +
                ' · Meldungs-ID ' + esc(w.identifier || id) + '</div>';
            zeigeKarte(pfad + '.geojson');
        }, function (e) {
            $('ep-wnDetailInhalt').innerHTML = '<div class="empty-message ep-bhf-warnung">Die Warnung konnte nicht geladen werden (' + esc(e.message) + ').<br>' +
                '<a class="doc-link" href="' + esc(K.webseite) + '" target="_blank" rel="noopener">Auf warnung.bund.de öffnen</a></div>';
        });
    }

    function schliesseDetail() {
        $('ep-wnDetail').hidden = true;
        document.body.classList.remove('ep-wn-offen');
        if (karte) { karte.remove(); karte = null; }
    }

    function zeigeKarte(pfad) {
        var el = $('ep-wnKarte');
        if (!el) return;
        if (!window.L) { el.hidden = true; return; }
        if (karte) { karte.remove(); karte = null; }
        el.innerHTML = '<div class="ep-wn-leer">Warngebiet wird geladen …</div>';
        holeJson(pfad).then(function (geo) {
            if (!$('ep-wnKarte') || $('ep-wnDetail').hidden) return;
            el.innerHTML = '';
            karte = L.map(el, { scrollWheelZoom: false }).setView([51.1, 10.4], 6);
            var dienste = (K.kacheln || []).filter(function (x) { return x && x.url; });
            (function grund(nr) {
                if (!dienste[nr]) return;
                var kc = dienste[nr], ok = false, fehler = 0;
                var e = L.tileLayer(kc.url, { attribution: kc.attribution || '', maxZoom: kc.maxZoom || 19, maxNativeZoom: kc.maxNativeZoom || kc.maxZoom || 19 });
                e.on('tileload', function () { ok = true; });
                e.on('tileerror', function () { if (!ok && ++fehler >= 3 && nr + 1 < dienste.length) { karte.removeLayer(e); grund(nr + 1); } });
                e.addTo(karte);
            })(0);
            karteEbene = L.geoJSON(geo, { style: { color: '#b91c1c', weight: 2, fillColor: '#ef4444', fillOpacity: 0.2 } }).addTo(karte);
            var grenzen = karteEbene.getBounds();
            if (grenzen.isValid()) karte.fitBounds(grenzen, { padding: [12, 12], maxZoom: 12 });
            L.control.scale({ imperial: false }).addTo(karte);
            if (window.epBahnhof && window.epBahnhof.kartenVollbild) window.epBahnhof.kartenVollbild(karte);
        }, function () {
            if ($('ep-wnKarte')) $('ep-wnKarte').hidden = true;   // ohne Warngebiet keine Karte
        });
    }

    // -----------------------------------------------------------------
    // Menü markieren, Ereignisse, Start
    // -----------------------------------------------------------------
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)warnungen\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-wnRegionen')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        $('ep-wnWebseite').href = K.webseite;
        initRegionen();
        zeichneRegionAuswahl();
        zeichne();

        $('ep-wnRegionAuswahl').addEventListener('change', function (e) {
            var nr = e.target.getAttribute('data-nr');
            if (nr === null) return;
            regionen[+nr].aktiv = e.target.checked;
            speicherSchreib('ep-warnungen-aus', regionen.filter(function (r) { return !r.aktiv; }).map(function (r) { return r.ars; }).join(','));
            zeichneRegionAuswahl();
            var r = regionen[+nr];
            if (r.aktiv && !regionDaten[r.ars]) ladeAlles(); else zeichneRegionen();
        });
        $('ep-wnQuellen').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-quelle]') : null;
            if (!b) return;
            filter.quelle = b.getAttribute('data-quelle');
            zeilenZahl = K.zeilen || 50;
            zeichneQuellen(); zeichneBundesweit();
        });
        $('ep-wnSchwere').addEventListener('change', function () { filter.schwere = +this.value; zeilenZahl = K.zeilen || 50; zeichneBundesweit(); });
        $('ep-wnSuche').addEventListener('input', function () { filter.text = this.value.trim(); zeilenZahl = K.zeilen || 50; zeichneBundesweit(); });
        $('ep-wnNeuLaden').addEventListener('click', ladeAlles);

        document.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('.ep-wn-eintrag, #ep-wnMehr, #ep-wnDetailSchliessen, .ep-wn-detail-hintergrund') : null;
            if (!t) return;
            if (t.id === 'ep-wnMehr') { zeilenZahl += K.zeilen || 50; zeichneBundesweit(); }
            else if (t.id === 'ep-wnDetailSchliessen' || t.classList.contains('ep-wn-detail-hintergrund')) schliesseDetail();
            else oeffneDetail(t.getAttribute('data-id'));
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && !$('ep-wnDetail').hidden && !document.querySelector('#ep-root .ep-karte-voll')) schliesseDetail();
        });

        ladeAlles();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
