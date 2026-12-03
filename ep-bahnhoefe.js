/*
 * ep-bahnhoefe.js – Bahnhofsseite des Einsatzportals (bahnhof.html)
 *
 * Einbindung im <head> von bahnhof.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="ep-seitenleiste.js"></script>
 *     <script src="ep-bahnhoefe.js"></script>
 *
 * Daten der Bahnhöfe:
 *   - SharePoint (http/https): direkt aus der Liste "Bahnhöfe" (Name siehe Konfiguration).
 *   - Doppelklick (file://): aus Daten_Bahnhoefe.js im selben Ordner. Die Datei hat dasselbe
 *     Format wie die übrigen Daten_*.js (window.epDaten["Bahnhoefe"] = { daten: [...] }).
 *     Bindet Datenbank.js sie bereits ein, wird sie nicht ein zweites Mal geladen.
 *
 * Ankunfts- und Abfahrtstafeln:
 *   Live aus der offenen Fahrplanschnittstelle der DB (IRIS, ohne Anmeldung) anhand der
 *   EVA-Nummer: Zugnummer, Linie, Zeit, Verspätung, Gleis(-wechsel), Ausfall, Herkunft/Ziel.
 *   Die RL100 von Herkunft und Ziel stammt aus der Liste "Bahnhöfe"; fehlt ein Bahnhof dort,
 *   wird das Kürzel bei IRIS nachgeschlagen und im Browser zwischengespeichert.
 *   Ist IRIS aus dem Dienstnetz nicht erreichbar, zeigt die Seite stattdessen die Links
 *   aus den Spalten "ankunft" und "abfahrt" an.
 *
 * Streckendaten (zweite Quelle "Strecken", Liste bzw. Daten_Strecken.js):
 *   Eine Zeile je Betriebsstelle und Strecke mit Streckennummer, km, Netzbezirk, Netz, Region.
 *   Erscheint je Bahnhof unter "Strecken und Kilometrierung" und in der Übersicht als Suche.
 *   Über ?b=RL100 lassen sich auch Betriebsstellen aufrufen, die nicht in "Bahnhöfe" stehen.
 *   Die Bundesländer sind in der Seitenleiste filterbar (Auswahl wird im Browser gemerkt).
 *
 * Aufruf eines Bahnhofs: bahnhof.html?b=KKO   (RL100, EVA-Nummer oder Name)
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_BAHNHOF = {
    // Titel der SharePoint-Liste
    liste: 'Bahnhöfe',

    // Adresse der SharePoint-Website (leer = wie in ep-sp-listen.js bzw. automatisch)
    webUrl: '',

    // Doppelklick-Fassung: Datei und Name der Datenquelle in window.epDaten
    datei: 'Daten_Bahnhoefe.js',
    quelle: 'Bahnhoefe',

    // Fahrplanschnittstelle der DB (IRIS). Leer = keine Live-Tafeln, nur die Links.
    iris: 'https://iris.noncd.db.de/iris-tts/timetable',

    // Karte, wenn in der Spalte "karte" kein Link steht: Link aus lat/lon bilden.
    // Platzhalter {lat}, {lon}, {zoom}. Leer = ohne Link keine Karte. Beispiel:
    // 'https://mapproxy.xxxxxx.de/#map={zoom}/{lat}/{lon}&layers=TopPlusOpen%20(BKG)&overlays=10000000000000000000000000000'
    karteVorlage: '',
    karteZoom: 16,

    // Zeitraum der Tafeln in Minuten (Vorgabe, auf der Seite umschaltbar)
    zeitraum: 120,

    // Tafeln automatisch neu laden, in Sekunden (0 = aus)
    aktualisieren: 60,

    // Spalten der Liste: mögliche Namen (Anzeigename oder interner Name, Groß-/Kleinschreibung egal)
    felder: {
        name:       ['name', 'Title', 'titel', 'bahnhof'],
        eva:        ['eva', 'evanr', 'evanummer'],
        rl100:      ['rl100', 'ril100', 'ds100'],
        bundesland: ['bundesland', 'land'],
        strasse:    ['strasse', 'straße', 'adresse'],
        plz:        ['plz', 'postleitzahl'],
        ort:        ['ort', 'stadt'],
        lat:        ['lat', 'breite', 'latitude'],
        lon:        ['lon', 'lng', 'laenge', 'länge', 'longitude'],
        kartenlink: ['karte', 'kartenlink'].concat((window.EP_LOKAL && window.EP_LOKAL.kartenSpalten) || []),
        ankunft:    ['ankunft'],
        abfahrt:    ['abfahrt']
    },

    // Streckenkarte: Seite, Geometriedatei und Kartenhintergrund
    streckenseite: 'strecke.html',
    geometrie: 'Daten_Streckengeometrie.js',
    // Hintergrundkarte der Streckenkarte (Leaflet): Liste von Kartendiensten, der erste, der lädt, wird genommen.
    // typ 'xyz' (Kachel-URL mit {z}/{x}/{y}) oder 'wms' (url + layers).
    // Voreinstellung: TopPlusOpen des BKG (amtliche Karte des Bundes), ersatzweise OpenStreetMap.
    // Eigener MapProxy z. B.: { typ: 'wms', url: 'https://mapproxy.xxxxxx.de/service', layers: '…', attribution: 'BKG' }
    kacheln: [
        { typ: 'xyz', url: 'https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png',
          attribution: '© BKG (2026), <a href="https://www.govdata.de/dl-de/by-2-0" target="_blank" rel="noopener">dl-de/by-2-0</a>', maxNativeZoom: 18, maxZoom: 19 },
        { typ: 'xyz', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap-Mitwirkende', maxZoom: 19 }
    ],
    // Zusätzliche Ebenen der DB InfraGO (WMS, CC BY 4.0); leer = keine
    dbWms: 'https://geoviewer.deutschebahn.com/geoviewer-geoserver/DBInspire/wms',
    // Suchradius für "Koordinate -> Streckenpunkt" in Metern
    suchradius: 1000,

    // Bereich "Bahn" (bahn.html): Unterseiten in dieser Reihenfolge, auch als Leiste oben auf jeder Unterseite
    bahnSeiten: [
        { text: 'Bahnhöfe',        url: 'bahnhof.html',      kuerzel: 'BHF', info: 'Bahnhöfe und Betriebsstellen: Ankunfts- und Abfahrtstafel, Karte, Strecken, Favoriten' },
        { text: 'Tafeln',          url: 'tafeln.html',       kuerzel: 'TAF', info: 'Mehrere Ankunfts-/Abfahrtstafeln nebeneinander (z. B. Favoriten), mit Vollbild' },
        { text: 'Strecken',        url: 'strecke.html',      kuerzel: 'STR', info: 'Streckenkarte: ganze Strecke anzeigen, Koordinate in Strecke/km umrechnen und umgekehrt' },
        { text: 'Gleispläne',      url: 'gleisplan.html',    kuerzel: 'GLS', info: 'Gleiskarte je Bahnhof: Gleise, Weichen, Bahnsteige, Signale, Geschwindigkeit, Oberleitung, km-Marken' },
        { text: 'Bahn-Lage',       url: 'dashboard-bahn.html', kuerzel: 'LAGE', info: 'Lage-Dashboard: Ausfälle, Verspätungen, Baustellen- und Störungsmeldungen rund um Koblenz' },
        { text: 'Zugkarte',        url: 'zuege.html',        kuerzel: 'ZUG', info: 'Einzelne Züge verfolgen: Position, Laufweg, Begegnungen und Berührungspunkte' },
        { text: 'Zugverbindungen', url: 'verbindungen.html', kuerzel: 'ZV',  info: 'Viele Züge aus der Liste „Zugverbindungen“: Übersicht, Begegnungen, Karte' }
    ],

    // Dritte Quelle: Zugverbindungen für verbindungen.html (eine Zeile je Zug)
    verbindungen: {
        liste: 'Zugverbindungen',
        datei: 'Daten_Zugverbindungen.js',
        quelle: 'Zugverbindungen',
        felder: {
            zug:        ['zug', 'Title', 'zugnummer', 'name'],
            abfahrt:    ['abfahrt', 'ab', 'abfahrtszeit', 'uhrzeit', 'zeit'],
            ankunft:    ['ankunft', 'an', 'ankunftszeit'],
            bahnhof:    ['bahnhof', 'halt', 'rl100', 'ort'],
            datum:      ['datum', 'tag'],
            gruppe:     ['gruppe', 'anlass', 'einsatz'],
            zustaendig: ['zustaendig', 'zuständig', 'dienststelle'],
            bemerkung:  ['bemerkung', 'hinweis'],
            aktiv:      ['aktiv']
        },
        // Züge ohne Bahnhof werden an diesen Knoten gesucht ("RL100 EVA", wichtigste zuerst).
        // Findet sich ein Zug dort nicht, werden zusätzlich die Bahnhöfe der Liste "Bahnhöfe" durchsucht.
        suchbahnhoefe: [
            'KKO 8000206', 'FMZ 8000240', 'FF 8000105', 'FFLF 8070003', 'FFLU 8070004', 'FFS 8002041',
            'FW 8000250', 'FD 8000068', 'FH 8000150', 'FG 8000124', 'FFU 8000115', 'FKW 8003200',
            'FMBG 8000337', 'FFG 8000111', 'FL 8000229', 'FLIS 8003680', 'FMT 8000667', 'ESIE 8000046',
            'KK 8000207', 'KKDZ 8003368', 'KB 8000044', 'KNE 8000276', 'KAND 8000331', 'FBGK 8000039',
            'SBKN 8000021', 'FWOR 8000257', 'RL 8000236', 'RM 8000244', 'SKL 8000189', 'RN 8000275',
            'RLA 8000216', 'SHO 8000176', 'SSH 8000323', 'SNK 8000272', 'STR 8000134', 'SWIH 8000379',
            'SCOC 8001340', 'SGR 8000123', 'SIDO 8003040', 'SPS 8004822', 'FWR 8000383', 'FBHF 8000020',
            'KNL 8000278', 'FDIZ 8001457', 'KRE 8000310', 'SBY 8001267', 'SSLS 8005247', 'STM 8000154'
        ],
        suchStunden: 10           // so viele Stunden ab Abfahrt bzw. vor Ankunft wird gesucht
    },

    // Zweite Quelle: Strecken (eine Zeile je Betriebsstelle und Strecke, Verknüpfung über rl100).
    // Erzeugt aus den Open-Data-Infrastrukturdaten der DB InfraGO (Mobilithek, CC BY 4.0).
    strecken: {
        liste: 'Strecken',                 // SharePoint-Liste (leer = ohne Streckendaten)
        datei: 'Daten_Strecken.js',        // Doppelklick-Fassung
        quelle: 'Strecken',
        felder: {
            name:            ['name', 'Title', 'titel', 'betriebsstelle', 'bezeichnung'],
            rl100:           ['rl100', 'ril100', 'ds100', 'kuerzel'],
            art:             ['art'],
            streckennummer:  ['streckennummer', 'strecke', 'streckennr'],
            streckenname:    ['streckenname', 'streckenkurzname'],
            km:              ['km', 'kmlage', 'lagekilometer'],
            km_von:          ['km_von', 'kmvon'],
            km_bis:          ['km_bis', 'kmbis'],
            richtung:        ['richtung'],
            bundesland:      ['bundesland', 'land'],
            kreis:           ['kreis'],
            netzbezirk:      ['netzbezirk'],
            netz:            ['netz'],
            region:          ['region'],
            betriebszustand: ['betriebszustand', 'zustand'],
            lat:             ['lat', 'breite', 'latitude'],
            lon:             ['lon', 'lng', 'laenge', 'länge', 'longitude']
        }
    }
};

(function () {
    'use strict';

    var K = EP_BAHNHOF;

    // -----------------------------------------------------------------
    // Hilfsfunktionen
    // -----------------------------------------------------------------
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // Vergleichsform: klein, Umlaute ausgeschrieben, ohne Leer-/Sonderzeichen
    function norm(s) {
        s = String(s || '').replace(/_x([0-9a-f]{4})_/gi, function (a, h) { return String.fromCharCode(parseInt(h, 16)); });
        return s.toLowerCase()
            .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]/g, '');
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
        return String(v).trim();
    }

    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function uhr(d) { return zwei(d.getHours()) + ':' + zwei(d.getMinutes()); }
    function istLink(s) { return /^(https?:|file:|\/\/|\\\\)/i.test(String(s || '').trim()); }

    function speicherLies(k) { try { return JSON.parse(window.localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
    function speicherSchreib(k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* gesperrt */ } }

    // Datensatz (beliebige Spaltennamen) -> { name, eva, rl100, ... }
    function ordneZu(roh, namenVon, felder) {
        felder = felder || K.felder;
        var o = {};
        Object.keys(felder).forEach(function (feld) {
            var kandidaten = [feld].concat(felder[feld]).map(norm);
            o[feld] = '';
            for (var i = 0; i < kandidaten.length; i++) {
                var schluessel = namenVon(kandidaten[i]);
                if (schluessel != null && text(roh[schluessel]) !== '') { o[feld] = text(roh[schluessel]); break; }
            }
        });
        if ('rl100' in o) o.rl100 = o.rl100.toUpperCase();
        if ('eva' in o) o.eva = o.eva.replace(/\D/g, '');
        return o;
    }

    // -----------------------------------------------------------------
    // Laden der Bahnhofsliste
    // -----------------------------------------------------------------
    function ausEpDaten(quelle, liste) {
        quelle = quelle || K.quelle; liste = liste || K.liste;
        var d = window.epDaten || {};
        var gesucht = [norm(quelle), norm(liste)];
        for (var k in d) {
            if (d.hasOwnProperty(k) && gesucht.indexOf(norm(k)) > -1 && d[k] && Array.isArray(d[k].daten)) return d[k].daten;
        }
        return null;
    }

    var basisPfad = (document.currentScript && document.currentScript.src) ? document.currentScript.src.replace(/[^\/]*$/, '') : '';

    // Doppelklick-Fassung: Datendatei nachladen, falls Datenbank.js sie nicht schon eingebunden hat
    if ((location.protocol === 'file:' || /\.github\.io$/i.test(location.hostname)) && !ausEpDaten()) {
        document.write('<script src="' + basisPfad + encodeURI(K.datei) + '" ' +
            'onerror="window.epBahnhofDateiFehlt = true"><\/script>');
    }

    function webUrl() {
        if (K.webUrl) return K.webUrl.replace(/\/$/, '');
        if (window.epLadeInfo && window.epLadeInfo.web) return window.epLadeInfo.web;
        if (window.EP_SP_LISTEN && EP_SP_LISTEN.webUrl) return EP_SP_LISTEN.webUrl.replace(/\/$/, '');
        if (window._spPageContextInfo && _spPageContextInfo.webServerRelativeUrl) return _spPageContextInfo.webServerRelativeUrl.replace(/\/$/, '');
        return location.pathname.replace(/\/[^\/]*$/, '');
    }

    function holeJson(url) {
        return new Promise(function (ok, fehler) {
            var x = new XMLHttpRequest();
            x.open('GET', url, true);
            x.setRequestHeader('Accept', 'application/json;odata=verbose');
            x.onload = function () {
                if (x.status < 200 || x.status >= 300) {
                    var m = '';
                    try { m = JSON.parse(x.responseText).error.message.value; } catch (e) { /* kein JSON */ }
                    return fehler(new Error('HTTP ' + x.status + (m ? ': ' + m : '')));
                }
                try { ok(JSON.parse(x.responseText).d); } catch (e) { fehler(new Error('Antwort ist kein SharePoint-JSON')); }
            };
            x.onerror = function () { fehler(new Error('Abruf nicht möglich')); };
            x.send(null);
        });
    }

    function holeAlle(url, bisher) {
        bisher = bisher || [];
        return holeJson(url).then(function (d) {
            bisher = bisher.concat(d.results || []);
            return d.__next ? holeAlle(d.__next, bisher) : bisher;
        });
    }

    // Datensätze der Doppelklick-Fassung in Feldobjekte umsetzen
    function ausDatei(daten, felder) {
        return daten.map(function (roh) {
            var index = {};
            Object.keys(roh).forEach(function (k) { index[norm(k)] = k; });
            return ordneZu(roh, function (n) { return index[n]; }, felder);
        });
    }

    // SharePoint-Liste lesen und Spalten zuordnen
    function ladeListe(titel, felder) {
        var api = webUrl() + "/_api/web/lists/getbytitle('" + encodeURIComponent(titel.replace(/'/g, "''")) + "')";
        return holeAlle(api + '/fields?$select=InternalName,StaticName,Title,Hidden&$top=500').then(function (spalten) {
            var index = {};
            spalten.forEach(function (f) {
                [f.Title, f.InternalName, f.StaticName].forEach(function (n) {
                    var k = norm(n);
                    if (k && !(k in index)) index[k] = /^_/.test(f.InternalName) ? 'OData_' + f.InternalName : f.InternalName;
                });
            });
            return holeAlle(api + '/items?$top=5000&$select=*').then(function (eintraege) {
                return eintraege.filter(function (e) { return String(e.FSObjType) !== '1'; })
                    .map(function (e) { return ordneZu(e, function (n) { return index[n]; }, felder); });
            });
        }).catch(function (e) {
            throw new Error('Liste „' + titel + '“ auf ' + (webUrl() || '/') + ' nicht lesbar – ' + e.message);
        });
    }

    function ladeBahnhoefe() {
        if ((location.protocol === 'file:' || /\.github\.io$/i.test(location.hostname))) {
            var daten = ausEpDaten();
            if (!daten) {
                return Promise.reject(new Error(window.epBahnhofDateiFehlt
                    ? 'Die Datei ' + K.datei + ' fehlt im Ordner dieser Seite.'
                    : 'In ' + K.datei + ' wurden keine Bahnhöfe gefunden.'));
            }
            return Promise.resolve(ausDatei(daten, K.felder));
        }
        return ladeListe(K.liste, K.felder);
    }

    // Beliebige Quelle {liste, datei, quelle, felder}: SharePoint-Liste bzw. Datendatei nachladen
    function ladeQuelle(cfg) {
        if (!(location.protocol === 'file:' || /\.github\.io$/i.test(location.hostname))) return ladeListe(cfg.liste, cfg.felder);
        return new Promise(function (ok, fehler) {
            var vorhanden = ausEpDaten(cfg.quelle, cfg.liste);
            if (vorhanden) return ok(vorhanden);
            var el = document.createElement('script');
            el.src = basisPfad + encodeURI(cfg.datei);
            el.onload = function () {
                var d = ausEpDaten(cfg.quelle, cfg.liste);
                d ? ok(d) : fehler(new Error('In ' + cfg.datei + ' wurden keine Daten gefunden.'));
            };
            el.onerror = function () { fehler(new Error('Die Datei ' + cfg.datei + ' fehlt im Ordner dieser Seite.')); };
            document.head.appendChild(el);
        }).then(function (d) { return ausDatei(d, cfg.felder); });
    }

    // Strecken: erst bei Bedarf laden (Doppelklick-Fassung: Datei per <script> nachladen)
    var streckenPromise = null;
    function ladeStrecken() {
        var S = K.strecken;
        if (!S || !(S.liste || S.datei)) return Promise.resolve([]);
        if (streckenPromise) return streckenPromise;
        if ((location.protocol === 'file:' || /\.github\.io$/i.test(location.hostname))) {
            streckenPromise = new Promise(function (ok, fehler) {
                var vorhanden = ausEpDaten(S.quelle, S.liste);
                if (vorhanden) return ok(vorhanden);
                var el = document.createElement('script');
                el.src = basisPfad + encodeURI(S.datei);
                el.onload = function () {
                    var d = ausEpDaten(S.quelle, S.liste);
                    d ? ok(d) : fehler(new Error('In ' + S.datei + ' wurden keine Strecken gefunden.'));
                };
                el.onerror = function () { fehler(new Error('Die Datei ' + S.datei + ' fehlt im Ordner dieser Seite.')); };
                document.head.appendChild(el);
            }).then(function (d) { return ausDatei(d, S.felder); });
        } else {
            streckenPromise = ladeListe(S.liste, S.felder);
        }
        streckenPromise = streckenPromise.then(function (liste) {
            liste.forEach(function (z) {
                if (z.rl100 && z.name && !rl100Liste[norm(z.name)]) rl100Liste[norm(z.name)] = z.rl100;
            });
            return liste;
        }, function (e) { streckenPromise = null; throw e; });
        return streckenPromise;
    }

    // -----------------------------------------------------------------
    // Fahrplan (IRIS)
    // -----------------------------------------------------------------
    function holeXml(url) {
        return fetch(url, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        }).then(function (t) {
            var doc = new DOMParser().parseFromString(t, 'application/xml');
            if (doc.getElementsByTagName('parsererror').length) throw new Error('ungültige Antwort');
            return doc;
        });
    }

    // "yyMMddHHmm" -> Date
    function irisZeit(s) {
        if (!s || s.length < 10) return null;
        return new Date(2000 + +s.substr(0, 2), +s.substr(2, 2) - 1, +s.substr(4, 2), +s.substr(6, 2), +s.substr(8, 2));
    }

    function attr(el, n) { return el ? (el.getAttribute(n) || '') : ''; }

    // HIM-Meldungen einer Fahrt (<m t="h" cat="BAUARBEITEN" from="yyMMddHHmm" to="…">), doppelte ausgelassen
    function himVon(s) {
        var liste = [], gesehen = {};
        if (!s) return liste;
        Array.prototype.forEach.call(s.getElementsByTagName('m'), function (m) {
            if (attr(m, 't') !== 'h' || gesehen[attr(m, 'id')]) return;
            gesehen[attr(m, 'id')] = 1;
            liste.push({ id: attr(m, 'id'), kat: attr(m, 'cat') || 'Meldung', von: irisZeit(attr(m, 'from')), bis: irisZeit(attr(m, 'to')), prio: +attr(m, 'pr') || 0 });
        });
        return liste;
    }
    // Verspätungs-/Ausfallgründe an Ankunft oder Abfahrt (<m t="d" c="43">), neueste zuletzt
    function gruendeVon(c) {
        var liste = [];
        if (!c) return liste;
        Array.prototype.forEach.call(c.getElementsByTagName('m'), function (m) {
            var code = attr(m, 'c');
            if (attr(m, 't') === 'd' && code && liste.indexOf(code) < 0) liste.push(code);
        });
        return liste;
    }
    // Bedeutung der IRIS-Verspätungscodes (Liste aus Travel::Status::DE::IRIS, Stand DB-Fahrplan 12/2025); unbekannte als „Grund Nr. …“
    var GRUND = {
        1: 'Nähere Informationen in Kürze', 2: 'Polizeieinsatz', 3: 'Feuerwehreinsatz auf der Strecke', 4: 'Kurzfristiger Personalausfall',
        5: 'Ärztliche Versorgung eines Fahrgastes', 6: 'Betätigen der Notbremse', 7: 'Unbefugte Personen auf der Strecke',
        8: 'Notarzteinsatz auf der Strecke', 9: 'Streikauswirkungen', 10: 'Tiere auf der Strecke', 11: 'Unwetter',
        12: 'Warten auf ein verspätetes Schiff', 13: 'Pass- und Zollkontrolle', 14: 'Defekt am Bahnhof', 15: 'Beeinträchtigung durch Vandalismus',
        16: 'Entschärfung einer Fliegerbombe', 17: 'Beschädigung einer Brücke', 18: 'Umgestürzter Baum auf der Strecke',
        19: 'Unfall an einem Bahnübergang', 20: 'Tiere im Gleis', 21: 'Warten auf Anschlussreisende', 22: 'Witterungsbedingte Beeinträchtigungen',
        23: 'Betriebsstabilisierung', 24: 'Verspätung im Ausland', 25: 'Bereitstellung weiterer Wagen', 26: 'Abhängen von Wagen',
        27: 'Technische Störung am Bus', 28: 'Gegenstände auf der Strecke', 29: 'Ersatzverkehr mit Bus ist eingerichtet',
        30: 'Personalausfall im Stellwerk', 31: 'Bauarbeiten', 32: 'Längere Haltezeit am Bahnhof', 33: 'Defekt an der Oberleitung',
        34: 'Defekt an einem Signal', 35: 'Streckensperrung', 36: 'Technische Störung am Zug', 37: 'Kurzfristiger Fahrzeugausfall',
        38: 'Defekt an der Strecke', 39: 'Stau / Hohes Verkehrsaufkommen', 40: 'Defektes Stellwerk', 41: 'Defekt an einem Bahnübergang',
        42: 'Außerplanmäßige Geschwindigkeitsbeschränkung', 43: 'Verspätung eines vorausfahrenden Zuges',
        44: 'Warten auf einen entgegenkommenden Zug', 45: 'Vorfahrt eines anderen Zuges', 46: 'Vorfahrt eines anderen Zuges',
        47: 'Verspätete Bereitstellung', 48: 'Verspätung aus vorheriger Fahrt', 49: 'Kurzfristiger Personalausfall',
        50: 'Kurzfristige Erkrankung von Personal', 51: 'Verspätetes Personal aus vorheriger Fahrt', 52: 'Streik', 53: 'Unwetterauswirkungen',
        54: 'Verfügbarkeit der Gleise derzeit eingeschränkt', 55: 'Technischer Defekt an einem anderen Zug', 56: 'Laden der Antriebsbatterie',
        57: 'Zusätzlicher Halt', 58: 'Umleitung', 59: 'Schnee und Eis', 60: 'Witterungsbedingt verminderte Geschwindigkeit', 61: 'Defekte Tür',
        62: 'Behobener Defekt am Zug', 63: 'Technische Untersuchung am Zug', 64: 'Defekt an einer Weiche', 65: 'Erdrutsch', 66: 'Hochwasser',
        67: 'Behördliche Maßnahme', 68: 'Hohes Fahrgastaufkommen', 69: 'Zug verkehrt mit verminderter Geschwindigkeit',
        99: 'Verzögerungen im Betriebsablauf'
    };

    // eine Stunde des Sollfahrplans abrufen
    function planStunde(eva, d) {
        var tag = zwei(d.getFullYear() % 100) + zwei(d.getMonth() + 1) + zwei(d.getDate());
        return holeXml(K.iris + '/plan/' + eva + '/' + tag + '/' + zwei(d.getHours()));
    }

    function ladeTafeln(eva, minuten) {
        var jetzt = new Date();
        var start = new Date(jetzt.getTime() - 60 * 60000);  // Verspätete der letzten Stunde
        start.setMinutes(0, 0, 0);
        var ende = new Date(jetzt.getTime() + minuten * 60000);
        var stunden = [];
        for (var t = new Date(start); t <= ende; t = new Date(t.getTime() + 3600000)) stunden.push(t);

        var plaene = stunden.map(function (d) {
            return planStunde(eva, d).catch(function (e) { return { fehler: e }; });
        });
        var aenderungen = holeXml(K.iris + '/fchg/' + eva).catch(function () { return null; });

        return Promise.all(plaene.concat([aenderungen])).then(function (antworten) {
            var aend = antworten.pop();
            var gueltig = antworten.filter(function (a) { return a && !a.fehler; });
            if (!gueltig.length) throw (antworten[0] && antworten[0].fehler) || new Error('keine Antwort');

            // Änderungen (Ist-Zeiten, Gleiswechsel, Ausfälle) nach Fahrt-ID
            var aenderung = {};
            if (aend) {
                Array.prototype.forEach.call(aend.getElementsByTagName('s'), function (s) {
                    aenderung[attr(s, 'id')] = s;
                });
            }

            var fahrten = {};
            function nimm(s) {
                var id = attr(s, 'id');
                if (!id || fahrten[id]) return;
                var tl = s.getElementsByTagName('tl')[0];
                if (!tl) return;
                fahrten[id] = { s: s, tl: tl, ch: aenderung[id] || null };
            }
            gueltig.forEach(function (doc) { Array.prototype.forEach.call(doc.getElementsByTagName('s'), nimm); });
            // Zusatzfahrten, die nur in den Änderungen stehen
            Object.keys(aenderung).forEach(function (id) {
                var s = aenderung[id];
                if (!fahrten[id] && s.getElementsByTagName('tl')[0]) nimm(s);
            });

            var abfahrt = [], ankunft = [];
            Object.keys(fahrten).forEach(function (id) {
                var f = fahrten[id];
                ['dp', 'ar'].forEach(function (art) {
                    var p = f.s.getElementsByTagName(art)[0];
                    var c = f.ch ? f.ch.getElementsByTagName(art)[0] : null;
                    if (!p && !c) return;
                    var soll = irisZeit(attr(p, 'pt') || attr(c, 'pt'));
                    if (!soll) return;
                    var ist = irisZeit(attr(c, 'ct')) || soll;
                    var pfad = (attr(c, 'cpth') || attr(p, 'ppth') || attr(c, 'ppth')).split('|').filter(Boolean);
                    var kat = attr(f.tl, 'c'), nr = attr(f.tl, 'n');
                    var linie = attr(p, 'l') || attr(c, 'l');
                    if (linie && /^\d/.test(linie)) linie = kat + linie;   // S-Bahn: "1" -> "S1"
                    var gleisSoll = attr(p, 'pp'), gleisIst = attr(c, 'cp');
                    var zeile = {
                        id: id,
                        soll: soll, ist: ist,
                        verspaetung: Math.round((ist - soll) / 60000),
                        zug: (kat + ' ' + nr).trim(),
                        kat: kat,
                        fern: attr(f.tl, 'f') === 'F',
                        linie: (linie && linie.replace(/\s/g, '') !== (kat + nr)) ? linie : '',
                        bahnhof: art === 'dp' ? pfad[pfad.length - 1] || '' : pfad[0] || '',
                        via: art === 'dp' ? pfad.slice(0, -1) : pfad.slice(1),
                        gleis: gleisIst || gleisSoll,
                        gleisAlt: gleisIst && gleisIst !== gleisSoll ? gleisSoll : '',
                        ausfall: attr(c, 'cs') === 'c',
                        zusatz: attr(c, 'cs') === 'a',
                        // Meldungen aus den Änderungen: HIM (Baustellen, Störungen; nur Kategorie und Zeitraum)
                        // und Verspätungsgründe (Code-Nummer, Texte in epBahnhof.GRUND)
                        him: himVon(f.ch),
                        gruende: gruendeVon(c)
                    };
                    (art === 'dp' ? abfahrt : ankunft).push(zeile);
                });
            });

            var von = jetzt.getTime() - 2 * 60000, bis = ende.getTime();
            function imZeitraum(z) { return z.ist.getTime() >= von && z.soll.getTime() <= bis; }
            function sortiere(a, b) { return (a.ist - b.ist) || (a.soll - b.soll) || a.zug.localeCompare(b.zug); }
            return {
                abfahrt: abfahrt.filter(imZeitraum).sort(sortiere),
                ankunft: ankunft.filter(imZeitraum).sort(sortiere),
                stand: jetzt,
                station: attr(gueltig[0].documentElement, 'station')
            };
        });
    }

    // RL100 zu Bahnhofsnamen: Liste "Bahnhöfe" -> Zwischenspeicher -> IRIS
    var CACHE_KEY = 'ep-rl100-cache';
    var rl100Cache = speicherLies(CACHE_KEY) || {};
    var rl100Liste = {};
    var rl100Offen = {};
    var rl100Fehler = {};

    function rl100Von(name) {
        var k = norm(name);
        if (rl100Liste[k]) return rl100Liste[k];
        if (rl100Cache[k] != null) return rl100Cache[k];
        return null;
    }

    function stationSuchen(begriff) {
        return holeXml(K.iris + '/station/' + encodeURIComponent(begriff)).then(function (doc) {
            return Array.prototype.map.call(doc.getElementsByTagName('station'), function (s) {
                return { name: attr(s, 'name'), eva: attr(s, 'eva'), rl100: attr(s, 'ds100') };
            });
        });
    }

    function rl100Nachschlagen(namen) {
        var fehlend = namen.filter(function (n) {
            var k = norm(n);
            return n && rl100Von(n) === null && !rl100Offen[k] && !rl100Fehler[k];
        });
        var warteschlange = fehlend.slice();
        fehlend.forEach(function (n) { rl100Offen[norm(n)] = true; });
        function naechster() {
            var n = warteschlange.shift();
            if (!n) return Promise.resolve();
            // IRIS sucht nach Namensanfang; "/" ist in der Adresse nicht erlaubt ("Köln Messe/Deutz")
            return stationSuchen(n.split('/')[0].trim()).then(function (treffer) {
                var genau = treffer.filter(function (t) { return norm(t.name) === norm(n); })[0] ||
                            (treffer.length === 1 ? treffer[0] : null);
                rl100Cache[norm(n)] = genau ? genau.rl100 : '';
            }).catch(function () { rl100Fehler[norm(n)] = true; /* bis zum Neuladen der Seite nicht erneut fragen */ })
              .then(function () { delete rl100Offen[norm(n)]; return naechster(); });
        }
        var laeufe = [];
        for (var i = 0; i < Math.min(4, warteschlange.length); i++) laeufe.push(naechster());
        return Promise.all(laeufe).then(function () { speicherSchreib(CACHE_KEY, rl100Cache); });
    }

    // -----------------------------------------------------------------
    // Seite
    // -----------------------------------------------------------------
    var bahnhoefe = [];
    var aktuell = null;
    var zeitraum = +(speicherLies('ep-bhf-zeitraum') || K.zeitraum);
    var timer = null;
    var ladeNr = 0;
    var strecken = null;                                   // geladen bei Bedarf
    var laender = speicherLies('ep-bhf-laender') || [];   // gewählte Bundesländer (leer = alle)
    var nurInBetrieb = speicherLies('ep-bhf-inbetrieb') !== false;

    function passtLand(bl) { return !laender.length || laender.indexOf(bl || 'Ohne Bundesland') > -1; }

    function $(id) { return document.getElementById(id); }

    function parameter() {
        var m = location.search.match(/[?&]b=([^&#]*)/);
        if (!m) return '';
        try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return m[1]; }
    }

    function finde(wert) {
        var n = norm(wert);
        if (!n) return null;
        return bahnhoefe.filter(function (b) { return norm(b.rl100) === n; })[0] ||
               bahnhoefe.filter(function (b) { return b.eva && b.eva === wert.replace(/\D/g, ''); })[0] ||
               bahnhoefe.filter(function (b) { return norm(b.name) === n; })[0] || null;
    }

    // Betriebsstelle, die nicht in der Liste "Bahnhöfe" steht, aus den Streckendaten bilden
    function findeInStrecken(wert) {
        if (!strecken) return null;
        var n = norm(wert);
        var z = strecken.filter(function (x) { return norm(x.rl100) === n; })[0] ||
                strecken.filter(function (x) { return norm(x.name) === n; })[0];
        if (!z) return null;
        return { name: z.name, rl100: z.rl100, eva: '', bundesland: z.bundesland, strasse: '', plz: '',
                 ort: '', kreis: z.kreis, lat: z.lat, lon: z.lon, kartenlink: '', ankunft: '', abfahrt: '', art: z.art, ausStrecken: true };
    }

    function streckenVon(b) {
        if (!strecken || !b) return [];
        var r = norm(b.rl100), n = norm(b.name);
        return strecken.filter(function (z) { return r ? norm(z.rl100) === r : norm(z.name) === n; })
            .sort(function (a, c) { return (parseInt(a.streckennummer, 10) || 0) - (parseInt(c.streckennummer, 10) || 0); });
    }

    // Streckennummer als Link zur Streckenkarte (strecke.html), mit Betriebsstelle hervorgehoben
    function streckenLink(z) {
        if (!K.streckenseite) return '<strong>' + esc(z.streckennummer) + '</strong>';
        return '<a class="doc-link ep-str-link" href="' + esc(K.streckenseite) + '?s=' + encodeURIComponent(z.streckennummer) +
            (z.rl100 ? '&amp;b=' + encodeURIComponent(z.rl100) : '') + '" title="Strecke ' + esc(z.streckennummer) + ' in der Karte zeigen">' +
            esc(z.streckennummer) + '</a>';
    }

    function eindeutig(liste) {
        return liste.filter(function (w, i) { return w && liste.indexOf(w) === i; });
    }

    function schluesselVon(b) { return b.rl100 || b.eva || b.name; }

    function dateiVon(url) { return String(url || '').split(/[?#]/)[0].split('/').pop().toLowerCase(); }
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        var hier = dateiVon(location.pathname) || 'bahnhof.html';
        var seiten = (K.bahnSeiten || []), imBereich = hier === 'bahn.html' || seiten.some(function (x) { return dateiVon(x.url) === hier; });
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            var datei = dateiVon(a.getAttribute('href'));
            if (datei === hier || (imBereich && datei === 'bahn.html')) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
        // Leiste mit den Bahn-Seiten unter dem Hauptmenü (nicht auf der Bahn-Startseite selbst)
        if (imBereich && hier !== 'bahn.html' && seiten.length && !$('ep-bahnLeiste')) {
            nav.insertAdjacentHTML('afterend', '<nav class="ep-bahn-leiste" id="ep-bahnLeiste" aria-label="Bahn">' +
                '<a href="bahn.html" class="ep-bahn-start">Bahn</a>' + seiten.map(function (x) {
                    return '<a href="' + esc(x.url) + '"' + (dateiVon(x.url) === hier ? ' class="aktiv"' : '') + '>' + esc(x.text) + '</a>';
                }).join('') + '</nav>');
        }
    }

    // Vollbild für eine Leaflet-Karte: Knopf oben links; vergrößert den umgebenden Abschnitt (section/.card)
    function kartenVollbild(karte) {
        if (!window.L || !karte) return;
        var box = karte.getContainer(), huelle = (box.closest && box.closest('section, .card')) || box, an = false;
        function setze(wert, vomBrowser) {
            if (an === wert) return;
            an = wert;
            huelle.classList.toggle('ep-karte-voll', an);
            knopf.innerHTML = an ? '\u2715' : '\u26F6';
            knopf.title = an ? 'Vollbild beenden (Esc)' : 'Karte im Vollbild';
            var fs = document.fullscreenElement || document.webkitFullscreenElement;
            if (an && !fs) {
                var f = huelle.requestFullscreen || huelle.webkitRequestFullscreen;
                if (f) try { var r = f.call(huelle); if (r && r.catch) r.catch(function () {}); } catch (e) { /* nur Fensterfüllend */ }
            } else if (!an && fs && !vomBrowser) {
                var x = document.exitFullscreen || document.webkitExitFullscreen;
                if (x) try { var r2 = x.call(document); if (r2 && r2.catch) r2.catch(function () {}); } catch (e) { /* egal */ }
            }
            [150, 500, 1000].forEach(function (ms) { setTimeout(function () { karte.invalidateSize(); }, ms); });
        }
        var Steuer = L.Control.extend({
            options: { position: 'topleft' },
            onAdd: function () {
                var div = L.DomUtil.create('div', 'leaflet-bar ep-karte-vollknopf');
                knopf = L.DomUtil.create('a', '', div);
                knopf.href = '#'; knopf.setAttribute('role', 'button');
                L.DomEvent.disableClickPropagation(div);
                L.DomEvent.on(knopf, 'click', function (e) { L.DomEvent.preventDefault(e); setze(!an); });
                return div;
            }
        });
        var knopf;
        karte.addControl(new Steuer());
        knopf.innerHTML = '\u26F6'; knopf.title = 'Karte im Vollbild';
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && an) setze(false); });
        ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
            document.addEventListener(ev, function () {
                if (an && !(document.fullscreenElement || document.webkitFullscreenElement)) setze(false, true);
                else karte.invalidateSize();
            });
        });
    }

    // Bahn-Startseite (bahn.html): Kacheln der Unterseiten und Favoriten
    function bahnStart() {
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        $('ep-bahnKacheln').innerHTML = (K.bahnSeiten || []).map(function (x) {
            return '<a class="ep-kachel" href="' + esc(x.url) + '"><div class="ep-kachel-kopf">' +
                '<div class="ep-kachel-kuerzel' + (String(x.kuerzel || '').length > 3 ? ' ep-lang' : '') + '">' + esc(x.kuerzel || x.text.slice(0, 2)) + '</div>' +
                '<div><div class="ep-kachel-titel">' + esc(x.text) + '</div><div class="ep-kachel-untertitel">' + esc(x.info || '') + '</div></div>' +
                '<span class="ep-pfeil">\u2192</span></div></a>';
        }).join('');
        var fav = favoriten(), box = $('ep-bahnFavoriten');
        if (box) box.innerHTML = fav.length
            ? fav.map(function (f) {
                return '<a class="ep-bahn-fav" href="bahnhof.html?b=' + encodeURIComponent(f.k) + '">\u2605 ' + esc(f.n) +
                    (f.r ? ' <span class="ep-rl100 ep-rl100-klein">' + esc(f.r) + '</span>' : '') + '</a>';
            }).join('') + '<a class="ep-bahn-fav ep-bahn-fav-alle" href="tafeln.html">Alle Favoriten als Tafeln \u2192</a>'
            : '<div class="ep-bhf-leer">Noch keine Favoriten – auf der Seite Bahnhöfe mit dem Stern \u2606 hinzufügen.</div>';
        var form = $('ep-bahnSuche');
        if (form) form.addEventListener('submit', function (e) {
            e.preventDefault();
            var v = $('ep-bahnSucheFeld').value.trim();
            location.href = 'bahnhof.html' + (v ? '?b=' + encodeURIComponent(v) : '');
        });
    }

    // --- Favoriten (im Browser gespeichert, höchstens 15) ----------------
    var FAV_SCHLUESSEL = 'ep-bhf-favoriten', MAX_FAV = 15;
    function favoriten() { var f = speicherLies(FAV_SCHLUESSEL); return Array.isArray(f) ? f : []; }
    function istFavorit(k) { var n = norm(k); return favoriten().some(function (f) { return norm(f.k) === n; }); }

    function favKnopf(k, name, rl100) {
        var an = istFavorit(k);
        return '<button type="button" class="ep-fav-stern' + (an ? ' an' : '') + '" data-fav="' + esc(k) + '" data-name="' + esc(name) + '" data-rl100="' + esc(rl100 || '') + '"' +
            ' aria-pressed="' + an + '" title="' + (an ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten hinzufügen') + '">' + (an ? '\u2605' : '\u2606') + '</button>';
    }

    function schalteFavorit(k, name, rl100) {
        var liste = favoriten(), n = norm(k), pos = -1;
        liste.forEach(function (f, i) { if (norm(f.k) === n) pos = i; });
        if (pos > -1) liste.splice(pos, 1);
        else if (liste.length >= MAX_FAV) {
            zeichneFavoriten('Höchstens ' + MAX_FAV + ' Favoriten – bitte zuerst einen entfernen.');
            return;
        } else liste.push({ k: k, n: name, r: rl100 || '' });
        speicherSchreib(FAV_SCHLUESSEL, liste);
        zeichneFavoriten();
        Array.prototype.forEach.call(document.querySelectorAll('#ep-root [data-fav]'), function (b) {
            if (b.closest('#ep-bhfFavListe')) return;
            var an = istFavorit(b.getAttribute('data-fav'));
            b.classList.toggle('an', an); b.setAttribute('aria-pressed', String(an));
            b.textContent = an ? '\u2605' : '\u2606';
            b.title = an ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten hinzufügen';
        });
    }

    function verschiebeFavorit(k, richtung) {
        var liste = favoriten(), n = norm(k), i = -1;
        liste.forEach(function (f, j) { if (norm(f.k) === n) i = j; });
        var j = i + richtung;
        if (i < 0 || j < 0 || j >= liste.length) return;
        var h = liste[i]; liste[i] = liste[j]; liste[j] = h;
        speicherSchreib(FAV_SCHLUESSEL, liste);
        zeichneFavoriten();
    }

    function zeichneFavoriten(hinweis) {
        var box = $('ep-bhfFavListe');
        if (!box) return;
        var liste = favoriten();
        var html = '<div class="ep-fav-zahl">' + liste.length + ' von ' + MAX_FAV + '</div>';
        if (hinweis) html += '<div class="ep-fav-hinweis">' + esc(hinweis) + '</div>';
        if (!liste.length) {
            html += '<div class="ep-bhf-leer">Noch keine Favoriten. Mit dem Stern \u2606 bei einem Bahnhof oder einer Betriebsstelle hinzufügen.</div>';
        } else {
            html += '<ul class="ep-fav-liste">' + liste.map(function (f, i) {
                var aktiv = aktuell && norm(schluesselVon(aktuell)) === norm(f.k);
                return '<li class="' + (aktiv ? 'aktiv' : '') + '">' +
                    '<a href="bahnhof.html?b=' + encodeURIComponent(f.k) + '" data-bhf="' + esc(f.k) + '"><span>' + esc(f.n) + '</span>' +
                        (f.r ? '<span class="ep-rl100 ep-rl100-klein">' + esc(f.r) + '</span>' : '') + '</a>' +
                    '<span class="ep-fav-aktionen">' +
                      '<button type="button" data-fav-hoch="' + esc(f.k) + '" title="Nach oben"' + (i === 0 ? ' disabled' : '') + '>\u25B2</button>' +
                      '<button type="button" data-fav-runter="' + esc(f.k) + '" title="Nach unten"' + (i === liste.length - 1 ? ' disabled' : '') + '>\u25BC</button>' +
                      '<button type="button" data-fav="' + esc(f.k) + '" data-name="' + esc(f.n) + '" data-rl100="' + esc(f.r) + '" title="Entfernen" class="ep-fav-weg">\u00D7</button>' +
                    '</span></li>';
            }).join('') + '</ul>';
        }
        if (liste.length) html += '<a class="ep-bhf-knopf ep-bhf-knopf-voll ep-fav-alle" href="tafeln.html">Alle Favoriten als Tafeln</a>';
        box.innerHTML = html;
    }

    // --- Bundesland-Filter ----------------------------------------------
    function alleLaender() {
        var l = bahnhoefe.map(function (b) { return b.bundesland || 'Ohne Bundesland'; });
        if (strecken) l = l.concat(strecken.map(function (z) { return z.bundesland; }));
        return eindeutig(l).sort(function (a, b) { return a.localeCompare(b, 'de'); });
    }

    function baueLaenderFilter() {
        var box = $('ep-bhfLaender');
        if (!box) return;
        var alle = alleLaender();
        laender = laender.filter(function (l) { return alle.indexOf(l) > -1; });
        var titel = !laender.length ? 'alle' : laender.length <= 2 ? laender.join(', ') : laender.length + ' ausgewählt';
        var offen = box.querySelector('details') && box.querySelector('details').open;
        box.innerHTML = '<details class="ep-laender"' + (offen ? ' open' : '') + '><summary>Bundesländer: <strong>' + esc(titel) + '</strong></summary>' +
            '<div class="ep-laender-liste">' + alle.map(function (l) {
                return '<label><input type="checkbox" value="' + esc(l) + '"' + (laender.indexOf(l) > -1 ? ' checked' : '') + '> ' + esc(l) + '</label>';
            }).join('') + '</div>' +
            (laender.length ? '<button type="button" class="ep-laender-alle">Alle anzeigen</button>' : '') + '</details>';
    }

    function setzeLaender(neu) {
        laender = neu;
        speicherSchreib('ep-bhf-laender', laender);
        baueLaenderFilter();
        baueLeiste();
        if (!aktuell) { zeichneBahnhofTabelle(); zeichneSuche(); }
    }

    // --- Seitenleiste ---------------------------------------------------
    function baueLeiste() {
        var filter = norm(($('ep-bhfSuche') || {}).value || '');
        var gruppen = {};
        bahnhoefe.forEach(function (b) {
            if (!passtLand(b.bundesland) && b !== aktuell) return;
            if (filter && [b.name, b.rl100, b.eva, b.ort, b.bundesland].map(norm).join(' ').indexOf(filter) === -1) return;
            var g = b.bundesland || 'Ohne Bundesland';
            (gruppen[g] = gruppen[g] || []).push(b);
        });
        var namen = Object.keys(gruppen).sort(function (a, b) { return a.localeCompare(b, 'de'); });
        var html = '<a href="bahnhof.html" class="ep-alle-btn' + (aktuell ? '' : ' aktiv') + '" data-bhf="">Alle Bahnhöfe (Übersicht)</a>';
        if (!namen.length) html += '<div class="ep-bhf-leer">Kein Bahnhof gefunden.</div>';
        namen.forEach(function (g) {
            var offen = !!filter || namen.length === 1 || (aktuell && (aktuell.bundesland || 'Ohne Bundesland') === g);
            html += '<div class="ep-kapitel' + (offen ? ' offen' : '') + '"><div class="ep-kap-zeile">' +
                '<button type="button" class="ep-kap-pfeil" aria-expanded="' + offen + '" title="Auf-/zuklappen"><span class="ep-unsichtbar">' + esc(g) + ' auf-/zuklappen</span></button>' +
                '<a href="#" class="chapter-btn' + (offen ? ' offen' : '') + '" data-gruppe="1">' + esc(g) +
                ' <span class="ep-bhf-anzahl">' + gruppen[g].length + '</span></a></div><div class="ep-themen">';
            gruppen[g].sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); }).forEach(function (b) {
                html += '<a href="bahnhof.html?b=' + encodeURIComponent(schluesselVon(b)) + '" class="topic-btn ep-bhf-eintrag' +
                    (b === aktuell ? ' aktiv' : '') + '" data-bhf="' + esc(schluesselVon(b)) + '">' +
                    '<span>' + esc(b.name) + '</span>' + (b.rl100 ? '<span class="ep-rl100 ep-rl100-klein">' + esc(b.rl100) + '</span>' : '') + '</a>';
            });
            html += '</div></div>';
        });
        $('ep-bhfListe').innerHTML = html;
    }

    // --- Übersicht ohne gewählten Bahnhof -------------------------------
    function zeigeUebersicht() {
        document.title = window.epTitel ? epTitel('Bahnhöfe') : 'Feuerwehr-Portal - Bahnhöfe';
        var mitStrecken = !!(K.strecken && (K.strecken.liste || K.strecken.datei));
        var html =
            '<section class="ep-bhf-suche-gross">' +
              '<h2>Bahnhof oder Betriebsstelle suchen</h2>' +
              '<p>Name, RL100, EVA-Nummer' + (mitStrecken ? ', Streckennummer oder Netzbezirk' : ' oder Ort') + ' – Treffer erscheinen beim Tippen.</p>' +
              '<div class="ep-bhf-suchzeile">' +
                '<input type="search" id="ep-bhfHauptsuche" class="search-input" placeholder="z. B. Koblenz, KKO, 8000206' + (mitStrecken ? ', 3010' : '') + ' …" aria-label="Bahnhof oder Betriebsstelle suchen" autocomplete="off">' +
                (mitStrecken ? '<label class="ep-str-check"><input type="checkbox" id="ep-strBetrieb"' + (nurInBetrieb ? ' checked' : '') + '> nur in Betrieb</label>' : '') +
              '</div>' +
            '</section>' +
            '<div id="ep-suchErgebnis"></div>' +
            '<details class="card ep-bhf-karte ep-aufklapp" id="ep-bhfAlle">' +
              '<summary class="card-header" id="ep-bhfTabKopf">Alle Bahnhöfe</summary>' +
              '<div class="ep-tafel-scroll" id="ep-bhfTabelle"></div>' +
            '</details>';
        $('ep-bhfInhalt').innerHTML = html;
        zeichneBahnhofTabelle();
        zeichneSuche();

        var suche = $('ep-bhfHauptsuche'), verzoegerung = null;
        suche.addEventListener('input', function () { clearTimeout(verzoegerung); verzoegerung = setTimeout(zeichneSuche, 150); });
        suche.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            var erster = $('ep-suchErgebnis').querySelector('[data-bhf]');
            if (erster) { e.preventDefault(); waehle(erster.getAttribute('data-bhf'), true); }
        });
        try { suche.focus({ preventScroll: true }); } catch (e) { suche.focus(); }
        if (!mitStrecken) return;
        $('ep-strBetrieb').addEventListener('change', function () {
            nurInBetrieb = this.checked; speicherSchreib('ep-bhf-inbetrieb', nurInBetrieb); zeichneSuche();
        });
        ladeStrecken().then(function (liste) {
            strecken = liste;
            baueLaenderFilter();
            if (!aktuell) zeichneSuche();
        }).catch(function (e) {
            streckenFehler = e.message || String(e);
            if (!aktuell) zeichneSuche();
        });
    }

    var streckenFehler = '';

    // Gemeinsame Suche über Bahnhöfe und Betriebsstellen/Strecken
    function zeichneSuche() {
        var box = $('ep-suchErgebnis');
        if (!box) return;
        var worte = String(($('ep-bhfHauptsuche') || {}).value || '').split(/\s+/).map(norm).filter(Boolean);
        if (!worte.length) { box.innerHTML = ''; return; }
        var html = '';

        var bhf = bahnhoefe.filter(function (b) {
            if (!passtLand(b.bundesland)) return false;
            var text = ' ' + [b.name, b.rl100, b.eva, b.ort, b.plz, b.bundesland].map(norm).join(' ') + ' ';
            return worte.every(function (w) { return text.indexOf(w) > -1; });
        }).sort(function (a, b) {
            var ea = worte.indexOf(norm(a.rl100)) > -1 ? 0 : 1, eb = worte.indexOf(norm(b.rl100)) > -1 ? 0 : 1;
            return (ea - eb) || a.name.localeCompare(b.name, 'de');
        });
        if (bhf.length) {
            html += '<section class="card ep-bhf-karte"><div class="card-header ep-ohne-klick">Bahnhöfe (' + bhf.length + ')</div>' +
                '<div class="ep-tafel-scroll">' + bahnhofTabelle(bhf) + '</div></section>';
        }

        if (strecken) {
            html += '<section class="card ep-bhf-karte"><div class="card-header ep-ohne-klick">Betriebsstellen und Strecken</div>' +
                '<div class="ep-tafel-scroll" id="ep-strErgebnis"></div>' +
                '<div class="ep-quelle">Datenquelle: DB InfraGO AG, Infrastrukturdaten (Open Data, CC BY 4.0)</div></section>';
        } else if (K.strecken && (K.strecken.liste || K.strecken.datei)) {
            html += '<div class="empty-message">' + (streckenFehler ? 'Streckendaten nicht verfügbar: ' + esc(streckenFehler) : 'Streckendaten werden geladen …') + '</div>';
        }
        box.innerHTML = html;
        if (strecken) zeichneStreckensuche(worte, bhf.length);
        else if (!bhf.length && !(K.strecken && (K.strecken.liste || K.strecken.datei))) box.innerHTML = '<div class="empty-message">Keine Treffer.</div>';
    }

    function bahnhofTabelle(liste) {
        var html = '<table class="ep-tafel"><thead><tr><th class="ep-fav-spalte"></th><th>Bahnhof</th><th>RL100</th><th>EVA</th><th>Ort</th><th>Bundesland</th></tr></thead><tbody>';
        liste.forEach(function (b) {
            html += '<tr><td class="ep-fav-spalte">' + favKnopf(schluesselVon(b), b.name, b.rl100) + '</td>' +
                '<td><a class="doc-link" href="bahnhof.html?b=' + encodeURIComponent(schluesselVon(b)) + '" data-bhf="' + esc(schluesselVon(b)) + '">' + esc(b.name) + '</a></td>' +
                '<td>' + (b.rl100 ? '<span class="ep-rl100">' + esc(b.rl100) + '</span>' : '') + '</td>' +
                '<td class="ep-mono">' + esc(b.eva) + '</td><td>' + esc([b.plz, b.ort].filter(Boolean).join(' ')) + '</td><td>' + esc(b.bundesland) + '</td></tr>';
        });
        return html + '</tbody></table>';
    }

    function zeichneBahnhofTabelle() {
        var box = $('ep-bhfTabelle');
        if (!box) return;
        var liste = bahnhoefe.filter(function (b) { return passtLand(b.bundesland); })
            .sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); });
        $('ep-bhfTabKopf').textContent = 'Alle Bahnhöfe anzeigen (' + liste.length + (liste.length !== bahnhoefe.length ? ' von ' + bahnhoefe.length : '') + ')';
        box.innerHTML = liste.length ? bahnhofTabelle(liste)
            : '<div class="empty-message">Keine Bahnhöfe' + (laender.length ? ' in den gewählten Bundesländern' : '') + '.</div>';
    }

    // "67,0 + 80" -> 67080 (Meter); Bereichsangaben: Anfang
    function kmWert(t) {
        var m = String(t || '').match(/(-?\d+(?:,\d+)?)\s*\+\s*(-?\d+)/);
        return m ? Math.round(parseFloat(m[1].replace(',', '.')) * 1000) + parseInt(m[2], 10) : 1e12;
    }

    var MAX_TREFFER = 300;
    function zeichneStreckensuche(worte, bahnhofTreffer) {
        var box = $('ep-strErgebnis');
        if (!box || !strecken) return;
        var treffer = strecken.filter(function (z) {
            if (!passtLand(z.bundesland)) return false;
            if (nurInBetrieb && z.betriebszustand && norm(z.betriebszustand) !== 'inbetrieb') return false;
            if (!worte.length) return false;
            var text = ' ' + [z.name, z.rl100, z.streckennummer, z.streckenname, z.netzbezirk, z.netz, z.kreis, z.art].map(norm).join(' ') + ' ';
            return worte.every(function (w) { return text.indexOf(w) > -1; });
        });
        if (!treffer.length) {
            if (bahnhofTreffer) box.closest('section').remove();
            else box.innerHTML = '<div class="empty-message">Keine Treffer' + (laender.length ? ' in ' + esc(laender.join(', ')) : '') + '.</div>';
            return;
        }
        // exakte RL100-/Streckennummer-Treffer zuerst
        // Rangfolge: exakte RL100 zuerst, dann exakte Streckennummer (entlang der Strecke nach km), dann Name
        function rang(z) {
            return worte.indexOf(norm(z.rl100)) > -1 ? 0 : worte.indexOf(norm(z.streckennummer)) > -1 ? 1 : 2;
        }
        treffer.sort(function (a, b) {
            var ra = rang(a), rb = rang(b);
            if (ra !== rb) return ra - rb;
            if (ra === 1) return ((parseInt(a.streckennummer, 10) || 0) - (parseInt(b.streckennummer, 10) || 0)) || (kmWert(a.km) - kmWert(b.km));
            return a.name.localeCompare(b.name, 'de') || ((parseInt(a.streckennummer, 10) || 0) - (parseInt(b.streckennummer, 10) || 0));
        });
        var kopf = box.closest('section') && box.closest('section').querySelector('.card-header');
        if (kopf) kopf.textContent = 'Betriebsstellen und Strecken (' + treffer.length + ')';
        var html = '<table class="ep-tafel ep-str-tabelle"><thead><tr><th class="ep-fav-spalte"></th><th>Betriebsstelle</th><th>RL100</th><th>Strecke</th><th>km</th>' +
            '<th>Netzbezirk</th><th>Netz</th><th>Region</th><th>Bundesland</th></tr></thead><tbody>';
        treffer.slice(0, MAX_TREFFER).forEach(function (z) {
            var schl = z.rl100 || z.name;
            html += '<tr' + (norm(z.betriebszustand) !== 'inbetrieb' ? ' class="ep-str-ausser"' : '') + '>' +
                '<td class="ep-fav-spalte">' + favKnopf(schl, z.name, z.rl100) + '</td>' +
                '<td><a class="doc-link" href="bahnhof.html?b=' + encodeURIComponent(schl) + '" data-bhf="' + esc(schl) + '">' + esc(z.name) + '</a>' +
                    '<div class="ep-via">' + esc(z.art) + (norm(z.betriebszustand) !== 'inbetrieb' ? ' · ' + esc(z.betriebszustand) : '') + '</div></td>' +
                '<td>' + (z.rl100 ? '<span class="ep-rl100">' + esc(z.rl100) + '</span>' : '') + '</td>' +
                '<td>' + streckenLink(z) + '<div class="ep-via">' + esc(z.streckenname) + '</div></td>' +
                '<td class="ep-mono ep-km">' + esc(z.km) + (z.richtung ? '<div class="ep-via">' + esc(z.richtung) + '</div>' : '') + '</td>' +
                '<td>' + esc(z.netzbezirk) + '</td><td>' + esc(z.netz) + '</td><td>' + esc(z.region) + '</td><td>' + esc(z.bundesland) + '</td></tr>';
        });
        html += '</tbody></table>';
        if (treffer.length > MAX_TREFFER) html += '<div class="ep-quelle">' + treffer.length + ' Treffer, die ersten ' + MAX_TREFFER + ' werden angezeigt – Suche bitte eingrenzen.</div>';
        box.innerHTML = html;
    }

    // --- Ein Bahnhof ----------------------------------------------------
    // Kartenlink: Spalte "karte", sonst aus lat/lon und karteVorlage
    function kartenLink(b) {
        if (istLink(b.kartenlink)) return b.kartenlink.trim();
        var lat = String(b.lat).replace(',', '.'), lon = String(b.lon).replace(',', '.');
        if (!K.karteVorlage || !isFinite(parseFloat(lat)) || !isFinite(parseFloat(lon))) return '';
        return K.karteVorlage.replace(/\{lat\}/g, parseFloat(lat)).replace(/\{lon\}/g, parseFloat(lon))
            .replace(/\{zoom\}/g, K.karteZoom || 16);
    }

    function zeigeBahnhof(b) {
        document.title = window.epTitel ? epTitel(b.name) : 'Feuerwehr-Portal - ' + b.name;
        var karte = kartenLink(b);
        var adresse = [b.strasse, [b.plz, b.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
        var links = '';
        if (istLink(b.abfahrt)) links += '<a class="ep-bhf-knopf" href="' + esc(b.abfahrt) + '" target="_blank" rel="noopener">Abfahrtstafel extern</a>';
        if (istLink(b.ankunft)) links += '<a class="ep-bhf-knopf" href="' + esc(b.ankunft) + '" target="_blank" rel="noopener">Ankunftstafel extern</a>';
        if (karte) links += '<a class="ep-bhf-knopf ep-bhf-knopf-voll" href="' + esc(karte) + '" target="_blank" rel="noopener">Karte in neuem Fenster</a>';
        if (b.rl100) links += '<a class="ep-bhf-knopf" href="gleisplan.html?bf=' + encodeURIComponent(b.rl100) + '">Gleisplan</a>';

        var optionen = [60, 120, 180, 240].map(function (m) {
            return '<option value="' + m + '"' + (m === zeitraum ? ' selected' : '') + '>nächste ' + (m / 60) + ' Std.</option>';
        }).join('');

        var html =
            '<section class="ep-bhf-kopf ep-bhf-kopf-kompakt">' +
              '<div class="ep-bhf-kopfzeile">' +
                '<div class="ep-bhf-titelzeile">' +
                  favKnopf(schluesselVon(b), b.name, b.rl100) +
                  '<h2>' + esc(b.name) + '</h2>' +
                  (b.rl100 ? '<span class="ep-rl100 ep-rl100-gross" title="RL100">' + esc(b.rl100) + '</span>' : '') +
                '</div>' +
                (links ? '<div class="ep-bhf-links">' + links + '</div>' : '') +
              '</div>' +
              '<dl class="ep-bhf-daten">' +
                (b.eva ? '<div><dt>EVA-Nr.</dt><dd class="ep-mono">' + esc(b.eva) + '</dd></div>' : '') +
                (adresse ? '<div><dt>Adresse</dt><dd>' + esc(adresse) + '</dd></div>' : '') +
                (b.kreis ? '<div><dt>Kreis</dt><dd>' + esc(b.kreis) + '</dd></div>' : '') +
                (b.bundesland ? '<div><dt>Bundesland</dt><dd>' + esc(b.bundesland) + '</dd></div>' : '') +
                (b.lat && b.lon ? '<div><dt>Koordinaten</dt><dd class="ep-mono">' + esc(b.lat) + ', ' + esc(b.lon) + '</dd></div>' : '') +
                '<div id="ep-bhfOe" hidden></div>' +
              '</dl>' +
              (b.ausStrecken ? '<p class="ep-bhf-hinweis">' + esc(b.art || 'Betriebsstelle') + ' aus den Streckendaten – nicht in der Liste „' + esc(K.liste) + '“.</p>' : '') +
              '<div class="ep-bhf-steuerung">' +
                '<label for="ep-bhfZeitraum">Zeitraum</label>' +
                '<select id="ep-bhfZeitraum" class="search-input">' + optionen + '</select>' +
                '<input type="text" id="ep-bhfFilter" class="search-input" placeholder="Tafeln filtern: Zugnummer, Linie, Bahnhof, RL100 …">' +
                '<span class="ep-bhf-stand" id="ep-bhfStand"></span>' +
                '<button type="button" class="ep-bhf-knopf ep-bhf-knopf-voll" id="ep-bhfNeu">Aktualisieren</button>' +
              '</div>' +
            '</section>' +

            '<div class="ep-tafeln">' +
              tafelRahmen('abfahrt', 'Abfahrt', 'Nach') +
              tafelRahmen('ankunft', 'Ankunft', 'Von') +
            '</div>' +

            '<section class="card ep-karte-karte">' +
              '<div class="card-header ep-ohne-klick ep-karte-kopf"><span>Karte</span>' +
                (karte ? '<a href="' + esc(karte) + '" target="_blank" rel="noopener">In neuem Fenster öffnen &#8599;</a>' : '') +
              '</div>' +
              (karte
                ? '<iframe class="ep-karte" src="' + esc(karte) + '" title="Karte ' + esc(b.name) + '" loading="lazy"></iframe>' +
                  '<div class="ep-karte-hinweis">Bleibt die Karte leer, lässt der Kartendienst die Einbettung nicht zu – dann bitte „In neuem Fenster öffnen“.</div>'
                : '<div class="empty-message">Für diesen Bahnhof ist kein Kartenlink' + (K.karteVorlage ? ' und keine Koordinaten (lat/lon)' : '') + ' hinterlegt.</div>') +
            '</section>' +

            (K.strecken && (K.strecken.liste || K.strecken.datei)
              ? '<section class="card ep-bhf-karte ep-bhf-strecken"><div class="card-header ep-ohne-klick">Strecken und Kilometrierung</div>' +
                '<div id="ep-bhfStrecken"><div class="empty-message">Streckendaten werden geladen …</div></div></section>'
              : '');

        $('ep-bhfInhalt').innerHTML = html;

        $('ep-bhfZeitraum').addEventListener('change', function () {
            zeitraum = +this.value;
            speicherSchreib('ep-bhf-zeitraum', zeitraum);
            ladeUndZeige(b);
        });
        $('ep-bhfFilter').addEventListener('input', function () { zeichneTafeln(); });
        $('ep-bhfNeu').addEventListener('click', function () { ladeUndZeige(b); });

        ladeUndZeige(b);
        if ($('ep-bhfStrecken')) ladeStrecken().then(function (liste) {
            strecken = liste;
            if (aktuell === b) zeichneStreckenVon(b);
        }).catch(function (e) {
            if (aktuell === b && $('ep-bhfStrecken')) $('ep-bhfStrecken').innerHTML = '<div class="empty-message ep-bhf-warnung">Streckendaten nicht verfügbar: ' + esc(e.message || e) + '</div>';
        });
    }

    function zeichneStreckenVon(b) {
        var box = $('ep-bhfStrecken');
        if (!box) return;
        var zeilen = streckenVon(b);
        if (!zeilen.length) {
            box.innerHTML = '<div class="empty-message">Keine Streckendaten zu ' + esc(b.rl100 || b.name) + ' gefunden.</div>';
            return;
        }
        // Netzbezirk / Netz / Region zusätzlich im Kopf
        var oe = $('ep-bhfOe');
        if (oe) {
            var nb = eindeutig(zeilen.map(function (z) { return z.netzbezirk; })),
                nz = eindeutig(zeilen.map(function (z) { return z.netz; })),
                rg = eindeutig(zeilen.map(function (z) { return z.region; }));
            oe.outerHTML = (nb.length ? '<div><dt>Netzbezirk</dt><dd>' + esc(nb.join(', ')) + '</dd></div>' : '') +
                (nz.length ? '<div><dt>Netz</dt><dd>' + esc(nz.join(', ')) + '</dd></div>' : '') +
                (rg.length ? '<div><dt>Region</dt><dd>' + esc(rg.join(', ')) + '</dd></div>' : '');
        }
        var html = '<div class="ep-tafel-scroll"><table class="ep-tafel"><thead><tr><th>Strecke</th><th>Streckenname</th><th>km (Lage)</th><th>Bereich</th>' +
            '<th>Netzbezirk</th><th>Netz</th><th>Region</th></tr></thead><tbody>';
        zeilen.forEach(function (z) {
            html += '<tr' + (norm(z.betriebszustand) !== 'inbetrieb' ? ' class="ep-str-ausser"' : '') + '>' +
                '<td>' + streckenLink(z) + (z.richtung ? '<div class="ep-via">' + esc(z.richtung) + '</div>' : '') + '</td>' +
                '<td>' + esc(z.streckenname) + (norm(z.betriebszustand) !== 'inbetrieb' ? '<div class="ep-via">' + esc(z.betriebszustand) + '</div>' : '') + '</td>' +
                '<td class="ep-mono ep-km">' + esc(z.km) + '</td>' +
                '<td class="ep-mono ep-via">' + esc(z.km_von && z.km_bis ? z.km_von + ' – ' + z.km_bis : '') + '</td>' +
                '<td>' + esc(z.netzbezirk) + '</td><td>' + esc(z.netz) + '</td><td>' + esc(z.region) + '</td></tr>';
        });
        box.innerHTML = html + '</tbody></table></div>';
    }

    function tafelRahmen(art, titel, richtung) {
        return '<section class="card ep-tafel-karte ep-tafel-' + art + '">' +
            '<div class="card-header ep-ohne-klick"><span>' + titel + '</span><span class="ep-tafel-anzahl" id="ep-anzahl-' + art + '"></span></div>' +
            '<div class="ep-tafel-scroll" id="ep-tafel-' + art + '" data-richtung="' + richtung + '">' +
              '<div class="empty-message">Wird geladen …</div>' +
            '</div></section>';
    }

    var letzteTafeln = null;

    // Tafeln so hoch machen, dass beide vollständig ins Fenster passen (ohne die Seite zu scrollen)
    function passeTafelhoeheAn() {
        var boxen = document.querySelectorAll('#ep-root .ep-tafeln .ep-tafel-scroll');
        if (!boxen.length) return;
        var schmal = window.matchMedia && window.matchMedia('(max-width: 1100px)').matches;
        Array.prototype.forEach.call(boxen, function (box) {
            if (schmal) { box.style.maxHeight = ''; return; }
            var oben = box.getBoundingClientRect().top + (window.pageYOffset || 0);
            box.style.maxHeight = Math.max(280, window.innerHeight - oben - 16) + 'px';
        });
    }
    window.addEventListener('resize', passeTafelhoeheAn);

    function ladeUndZeige(b) {
        clearTimeout(timer);
        var nr = ++ladeNr;
        if (!K.iris) { zeigeOhneLive(b, 'Live-Tafeln sind in ep-bahnhoefe.js abgeschaltet (iris leer).'); return; }

        var evaPromise = b.eva ? Promise.resolve(b.eva)
            : b.rl100 ? stationSuchen(b.rl100).then(function (t) {
                  var genau = t.filter(function (s) { return s.rl100.toUpperCase() === b.rl100; })[0] || t[0];
                  if (!genau) throw new Error('RL100 ' + b.rl100 + ' bei der DB nicht gefunden');
                  return genau.eva;
              })
            : Promise.reject(new Error('Für diesen Bahnhof ist weder EVA-Nummer noch RL100 hinterlegt.'));

        $('ep-bhfStand').textContent = 'lädt …';
        evaPromise.then(function (eva) { return ladeTafeln(eva, zeitraum); }).then(function (t) {
            if (nr !== ladeNr || aktuell !== b) return;
            letzteTafeln = t;
            zeichneTafeln();
            $('ep-bhfStand').textContent = 'Stand ' + uhr(t.stand) + ' Uhr';
            $('ep-bhfStand').title = K.aktualisieren ? 'Die Tafeln werden alle ' + K.aktualisieren + ' Sekunden neu geladen.' : '';
            var namen = t.abfahrt.concat(t.ankunft).map(function (z) { return z.bahnhof; });
            rl100Nachschlagen(namen).then(function () { if (nr === ladeNr && aktuell === b) zeichneTafeln(); });
        }).catch(function (e) {
            if (nr !== ladeNr || aktuell !== b) return;
            letzteTafeln = null;
            zeigeOhneLive(b, 'Der Live-Fahrplan der DB ist nicht erreichbar (' + (e.message || e) + ').');
        }).then(function () {
            if (nr !== ladeNr || aktuell !== b || !K.aktualisieren) return;
            timer = setTimeout(function () {
                if (document.hidden) { document.addEventListener('visibilitychange', function nochmal() {
                    document.removeEventListener('visibilitychange', nochmal); if (aktuell === b) ladeUndZeige(b); });
                } else ladeUndZeige(b);
            }, K.aktualisieren * 1000);
        });
    }

    function zeigeOhneLive(b, grund) {
        $('ep-bhfStand').textContent = '';
        ['abfahrt', 'ankunft'].forEach(function (art) {
            var link = b[art];
            var titel = art === 'abfahrt' ? 'Abfahrtstafel' : 'Ankunftstafel';
            var inhalt = '<div class="ep-tafel-hinweis"><p>' + esc(grund) + '</p>';
            if (istLink(link)) inhalt += '<a class="ep-bhf-knopf ep-bhf-knopf-voll" href="' + esc(link) + '" target="_blank" rel="noopener">' + titel + ' öffnen</a>';
            else if (link) inhalt += '<p>' + esc(link) + '</p>';
            else inhalt += '<p>In der Liste ist für diesen Bahnhof kein Link zur ' + titel + ' hinterlegt.</p>';
            $('ep-tafel-' + art).innerHTML = inhalt + '</div>';
        });
    }

    function zeichneTafeln() {
        if (!letzteTafeln) return;
        var f = norm(($('ep-bhfFilter') || {}).value || '');
        ['abfahrt', 'ankunft'].forEach(function (art) {
            var box = $('ep-tafel-' + art);
            if (!box) return;
            var zeilen = letzteTafeln[art].filter(function (z) {
                if (!f) return true;
                return [z.zug, z.linie, z.bahnhof, rl100Von(z.bahnhof) || '', z.gleis].concat(z.via).map(norm).join(' ').indexOf(f) > -1;
            });
            if (!zeilen.length) {
                box.innerHTML = '<div class="empty-message">' + (f ? 'Keine Treffer für den Filter.' : 'Im gewählten Zeitraum keine ' + (art === 'abfahrt' ? 'Abfahrten' : 'Ankünfte') + '.') + '</div>';
                return;
            }
            var anz = $('ep-anzahl-' + art);
            if (anz) anz.textContent = zeilen.length + (art === 'abfahrt' ? ' Abfahrten' : ' Ankünfte');
            box.innerHTML = tafelHtml(zeilen, art, aktuell ? (aktuell.rl100 || aktuell.eva || aktuell.name) : '');
        });
        passeTafelhoeheAn();
    }

    // Tabelle einer Tafel (auch für tafeln.html)
    function tafelHtml(zeilen, art, ort) {
            var html = '<table class="ep-tafel ep-tafel-fest"><colgroup><col class="ep-sp-zeit"><col class="ep-sp-zug"><col><col class="ep-sp-gleis"></colgroup>' +
                '<thead><tr><th>Zeit</th><th>Zug</th><th>' + (art === 'abfahrt' ? 'Nach' : 'Von') + '</th><th class="ep-zentriert">Gleis</th></tr></thead><tbody>';
            zeilen.forEach(function (z) {
                var rl = rl100Von(z.bahnhof);
                var zeit = '<span class="ep-soll' + (z.verspaetung >= 1 && !z.ausfall ? ' ep-alt' : '') + '">' + uhr(z.soll) + '</span>';
                if (z.ausfall) zeit += '<span class="ep-hinweis ep-rot">fällt aus</span>';
                else if (z.verspaetung >= 1) zeit += '<span class="ep-ist ' + (z.verspaetung >= 5 ? 'ep-rot' : 'ep-orange') + '">' + uhr(z.ist) + ' <small>+' + z.verspaetung + '</small></span>';
                var viaText = z.via.length ? 'über ' + z.via.slice(art === 'abfahrt' ? 0 : -3).slice(0, 3).join(' · ') : '';
                var via = viaText ? '<div class="ep-via ep-einzeilig" title="' + esc(viaText) + '">' + esc(viaText) + '</div>' : '';
                var rlBadge = rl ? ' <span class="ep-rl100">' + esc(rl) + '</span>'
                    : (rl === '' || rl100Fehler[norm(z.bahnhof)] ? '' : ' <span class="ep-leer" title="RL100 wird nachgeschlagen">…</span>');
                html += '<tr class="' + (z.ausfall ? 'ep-ausfall' : '') + (z.fern ? ' ep-fern' : '') + '">' +
                    '<td class="ep-zeit">' + zeit + '</td>' +
                    '<td class="ep-zug"><strong>' + (ort ? '<a class="ep-zug-link" href="zuege.html?z=' + encodeURIComponent(z.zug) + '@' + encodeURIComponent(ort) + '" title="' + esc(z.zug) + ' in der Zugkarte zeigen">' + esc(z.zug) + '</a>' : esc(z.zug)) + '</strong>' + (z.linie ? '<span class="ep-linie">' + esc(z.linie) + '</span>' : '') +
                        (z.zusatz ? '<span class="ep-hinweis ep-orange">Zusatzzug</span>' : '') + '</td>' +
                    '<td class="ep-ziel"><div class="ep-ziel-zeile"><span class="ep-ziel-name" title="' + esc(z.bahnhof) + '">' + esc(z.bahnhof) + '</span>' + rlBadge + '</div>' + via + '</td>' +
                    '<td class="ep-zentriert ep-gleis' + (String(z.gleis).length > 3 ? ' ep-gleis-lang' : '') + '" title="Gleis ' + esc(z.gleis) + (z.gleisAlt ? ' (statt ' + esc(z.gleisAlt) + ')' : '') + '">' +
                        (z.gleisAlt ? '<span class="ep-rot"><strong>' + esc(z.gleis) + '</strong></span><span class="ep-alt ep-gleis-alt">' + esc(z.gleisAlt) + '</span>' : esc(z.gleis)) + '</td>' +
                    '</tr>';
            });
            return html + '</tbody></table>';
    }

    // --- Ablauf ---------------------------------------------------------
    function waehle(wert, verlauf) {
        var b = wert ? (finde(wert) || findeInStrecken(wert)) : null;
        // nicht in "Bahnhöfe": erst die Streckendaten laden, dann erneut suchen
        if (wert && !b && !strecken && K.strecken && (K.strecken.liste || K.strecken.datei)) {
            $('ep-bhfInhalt').innerHTML = '<div class="empty-message">Betriebsstelle wird gesucht …</div>';
            ladeStrecken().then(function (liste) { strecken = liste; baueLaenderFilter(); }, function () { strecken = []; })
                .then(function () { waehle(wert, verlauf); });
            return;
        }
        aktuell = b;
        letzteTafeln = null;
        clearTimeout(timer);
        ladeNr++;
        if (verlauf) {
            var ziel = location.pathname + (b ? '?b=' + encodeURIComponent(schluesselVon(b)) : '');
            try { history.pushState(null, '', ziel); } catch (e) { location.href = ziel; return; }
        }
        var bereich = $('ep-bereich');
        if (bereich) bereich.textContent = ' · Bahnhöfe' + (b ? ' · ' + b.name : '');
        baueLeiste();
        zeichneFavoriten();
        if (b) zeigeBahnhof(b);
        else {
            zeigeUebersicht();
            if (wert) $('ep-bhfInhalt').insertAdjacentHTML('afterbegin',
                '<div class="empty-message ep-bhf-warnung">Bahnhof bzw. Betriebsstelle „' + esc(wert) + '“ nicht gefunden.</div>');
        }
        var main = document.querySelector('#ep-root .db-main');
        if (verlauf && main && main.getBoundingClientRect().top < 0 && main.scrollIntoView) main.scrollIntoView({ block: 'start' });
    }

    function start() {
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }

        // Klicks in Seitenleiste und Übersicht ohne Neuladen
        document.addEventListener('click', function (e) {
            var f = e.target.closest ? e.target.closest('[data-fav], [data-fav-hoch], [data-fav-runter]') : null;
            if (f && $('ep-root').contains(f)) {
                e.preventDefault();
                if (f.hasAttribute('data-fav-hoch')) verschiebeFavorit(f.getAttribute('data-fav-hoch'), -1);
                else if (f.hasAttribute('data-fav-runter')) verschiebeFavorit(f.getAttribute('data-fav-runter'), 1);
                else schalteFavorit(f.getAttribute('data-fav'), f.getAttribute('data-name'), f.getAttribute('data-rl100'));
                return;
            }
            var a = e.target.closest ? e.target.closest('[data-bhf], [data-gruppe], .ep-kap-pfeil') : null;
            if (!a || !$('ep-root').contains(a)) return;
            if (a.classList.contains('ep-kap-pfeil') || a.hasAttribute('data-gruppe')) {
                e.preventDefault();
                var block = a.closest('.ep-kapitel');
                var offen = !block.classList.contains('offen');
                block.classList.toggle('offen', offen);
                var knopf = block.querySelector('.ep-kap-pfeil');
                if (knopf) knopf.setAttribute('aria-expanded', String(offen));
                return;
            }
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;   // neuer Tab bleibt möglich
            e.preventDefault();
            waehle(a.getAttribute('data-bhf'), true);
        });
        window.addEventListener('popstate', function () { waehle(parameter(), false); });
        var laenderBox = $('ep-bhfLaender');
        if (laenderBox) {
            laenderBox.addEventListener('change', function () {
                setzeLaender(Array.prototype.map.call(laenderBox.querySelectorAll('input:checked'), function (i) { return i.value; }));
            });
            laenderBox.addEventListener('click', function (e) {
                if (e.target.classList.contains('ep-laender-alle')) setzeLaender([]);
            });
        }
        $('ep-bhfSuche').addEventListener('input', baueLeiste);
        $('ep-bhfSuche').addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            var erster = $('ep-bhfListe').querySelector('.ep-bhf-eintrag');
            if (erster) { e.preventDefault(); waehle(erster.getAttribute('data-bhf'), true); }
        });

        zeichneFavoriten();
        ladeBahnhoefe().then(function (liste) {
            bahnhoefe = liste.filter(function (b) { return b.name; });
            bahnhoefe.forEach(function (b) { if (b.rl100) rl100Liste[norm(b.name)] = b.rl100; });
            baueLaenderFilter();
            waehle(parameter(), false);
        }).catch(function (e) {
            $('ep-bhfListe').innerHTML = '';
            $('ep-bhfInhalt').innerHTML = '<div class="empty-message ep-bhf-warnung">Bahnhöfe konnten nicht geladen werden: ' + esc(e.message || e) + '</div>';
        });
    }

    // Für andere Seiten (strecke.html) bereitstellen
    window.epBahnhof = {
        norm: norm, esc: esc, speicherLies: speicherLies, speicherSchreib: speicherSchreib,
        ladeStrecken: ladeStrecken, ladeBahnhoefe: ladeBahnhoefe, kartenLink: kartenLink,
        basisPfad: basisPfad, navAktiv: navAktiv, kartenVollbild: kartenVollbild,
        // für tafeln.html
        ladeQuelle: ladeQuelle, ladeTafeln: ladeTafeln, tafelHtml: tafelHtml, rl100Nachschlagen: rl100Nachschlagen, stationSuchen: stationSuchen,
        favoriten: favoriten, uhr: uhr, GRUND: GRUND,
        merkeBahnhoefe: function (liste) { liste.forEach(function (b) { if (b.rl100 && b.name) rl100Liste[norm(b.name)] = b.rl100; }); }
    };

    if (!document.getElementById('ep-bhfInhalt') && !document.getElementById('ep-bahnKacheln') && document.readyState !== 'loading') return;
    function startWennBahnhofsseite() {
        if (document.getElementById('ep-bhfInhalt')) start();
        else if (document.getElementById('ep-bahnKacheln')) bahnStart();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startWennBahnhofsseite);
    else startWennBahnhofsseite();
})();
