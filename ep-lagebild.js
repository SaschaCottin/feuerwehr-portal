/*
 * ep-lagebild.js – Lagebild Verkehr & Gewässer (lagebild.html)
 *
 * Einbindung im <head> von lagebild.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="ep-lagebild.js"></script>
 *
 * Datenquellen (alle öffentlich, ohne Anmeldung und ohne API-Schlüssel, dokumentiert auf bund.dev):
 *   - Autobahn GmbH (https://autobahn.api.bund.dev/):
 *       /{Autobahn}/services/warning   Verkehrsmeldungen (Stau, Gefahren)
 *       /{Autobahn}/services/closure   Sperrungen
 *   - PEGELONLINE der WSV (https://pegel-online.api.bund.dev/):
 *       /stations.json?waters=...      Pegel eines Gewässers mit aktuellem Wasserstand
 *   - NINA des BBK (https://nina.api.bund.dev/):
 *       /{quelle}/mapData.json         Anzahl aktueller Warnungen je Warnsystem (Details: warnungen.html)
 *
 * Die Abfragen laufen im Browser. Je Quelle werden die Adressen aus "api" der Reihe nach probiert;
 * die erste, die antwortet, wird für den Rest des Seitenbesuchs verwendet. Fällt eine Quelle aus
 * (z. B. Firewall/Proxy im Dienstnetz oder fehlende CORS-Freigabe), zeigt nur ihr Abschnitt einen
 * Hinweis; die übrigen Abschnitte laden unabhängig weiter.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_LAGEBILD = {
    autobahn: {
        api: ['https://verkehr.autobahn.de/o/autobahn'],
        // Autobahnen im Zuständigkeitsbereich (Reihenfolge = Anzeige)
        strassen: ['A3', 'A48', 'A61', 'A565', 'A571'],
        // Nur Meldungen in diesem Umkreis zeigen (Mittelpunkt Koblenz, Radius in km; km: 0 = alle)
        umkreis: { lat: 50.3569, lon: 7.5890, km: 60 },
        // Dienste je Autobahn: Pfad und Bezeichnung
        dienste: [
            { pfad: 'warning', name: 'Meldung', feld: 'warning' },
            { pfad: 'closure', name: 'Sperrung', feld: 'closure' },
            { pfad: 'roadworks', name: 'Baustelle', feld: 'roadworks' }
        ],
        webseite: 'https://verkehr.autobahn.de/'
    },
    pegel: {
        api: ['https://www.pegelonline.wsv.de/webservices/rest-api/v2'],
        // Gewässer in Großbuchstaben, wie in PEGELONLINE geschrieben
        gewaesser: ['RHEIN', 'MOSEL', 'LAHN'],
        // Optional nur einen Abschnitt zeigen (Fluss-km von, bis); ohne Angabe: alle Pegel des Gewässers
        // Rhein: Mainz bis Bonn (Koblenz liegt bei Rhein-km 591)
        abschnitt: { 'RHEIN': [495, 660] },
        webseite: 'https://www.pegelonline.wsv.de/gast/start'
    },
    nina: {
        api: ['https://nina-proxy.sascha-cottin.workers.dev/api31', 'https://warnung.bund.de/api31', 'https://nina.api.proxy.bund.dev/api31'],
        quellen: [
            { pfad: 'mowas',  name: 'MoWaS' },
            { pfad: 'dwd',    name: 'DWD-Unwetter' },
            { pfad: 'lhp',    name: 'Hochwasser' },
            { pfad: 'police', name: 'Polizei' }
        ],
        webseite: 'https://warnung.bund.de/meldungen'
    },

    // Hochwassermeldedienst Rheinland-Pfalz (Landesamt für Umwelt): Warnstufen je Einzugsgebiet und
    // Landespegel an kleineren Flüssen (Ahr, Wied, Nette ...), die PEGELONLINE nicht enthält.
    // Die Schnittstelle ist nicht für Browser freigegeben – Abruf über die eigene Weiterleitung (Worker).
    hochwasserRlp: {
        api: ['https://nina-proxy.sascha-cottin.workers.dev/hwrlp/api/v1'],
        // Warnregionen (Nummern laut hochwasser.rlp.de), Reihenfolge = Anzeige
        gebiete: [31, 28, 29, 30, 105, 106, 201, 26, 401, 16],
        // Flussgebiete, deren Pegel alle gezeigt werden (8 = Ahr, 10 = Wied) ...
        flussgebiete: [8, 10],
        // ... sowie einzelne weitere Pegel (Nette: Nettegut, Wernerseck; Brohlbach: Zerwasmühle)
        pegel: [27140500, 27140205, 27170909],
        webseite: 'https://www.hochwasser.rlp.de/'
    },

    // Gamma-Ortsdosisleistung (ODL) des Bundesamts für Strahlenschutz: Messsonden im Umkreis
    strahlung: {
        api: ['https://www.imis.bfs.de/ogc/opendata/ows'],
        lat: 50.3569, lon: 7.5890, km: 40,   // Mittelpunkt Koblenz, Radius
        anzahl: 10,                          // so viele nächstgelegene Sonden zeigen
        webseite: 'https://odlinfo.bfs.de/'
    },

    // Wasserstandsvorhersage (Lagebild und Dashboard Hochwasser). id = Name oder Nummer bei PEGELONLINE (Messwerte, Hochwassermarken); Vorhersage je Pegel:
    //   ohne weitere Angabe  WSV (PEGELONLINE, Zeitreihe "WV") – nur wenige Rheinpegel
    //   hvz: '<Nummer>'      Hochwasservorhersagezentrale RLP, über die Weiterleitung aus hochwasserRlp (Mosel)
    //   nurMessung: true     für diesen Pegel gibt es keine Vorhersage, nur Messwerte zeigen
    pegelVorhersage: {
        api: ['https://www.pegelonline.wsv.de/webservices/rest-api/v2'],
        pegel: [
            { id: 'KOBLENZ', name: 'Koblenz (Rhein)' },
            { id: '26500100', name: 'Trier (Mosel)', hvz: '26500100' },
            { id: '26900400', name: 'Cochem (Mosel)', hvz: '26900400' },
            { id: '26900900', name: 'Koblenz (Mosel)', nurMessung: true }
        ],
        rueckblick: 'P2D',   // gemessene Werte der letzten 2 Tage dazu zeigen
        webseite: 'https://www.pegelonline.wsv.de/'
    },

    // Feuerwetter-Index (FWI) des Europäischen Waldbrand-Informationssystems EFFIS (Copernicus), Tageswerte als Karte;
    // die Gefahrenklasse wird aus der Farbe am Standort abgelesen (heute und die folgenden Tage)
    feuerwetter: {
        wms: 'https://maps.effis.emergency.copernicus.eu/effis',
        layer: 'mf010.fwi',
        lat: 50.3569, lon: 7.5890, ort: 'Koblenz',
        tage: 6,
        webseite: 'https://forest-fire.emergency.copernicus.eu/apps/effis_current_situation/',
        dwd: 'https://www.dwd.de/DE/leistungen/waldbrandgef/waldbrandgef.html'
    },

    // Automatisch neu laden, in Sekunden (0 = aus)
    aktualisieren: 300,
    // Zeitlimit je Abruf in Sekunden
    zeitlimit: 15,
    // Je Autobahn so viele Meldungen zunächst zeigen (Rest aufklappbar)
    meldungen: 5
};

(function () {
    'use strict';

    var K = window.EP_LAGEBILD;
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
        return zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + uhr;
    }

    // -----------------------------------------------------------------
    // Abruf mit Zeitlimit und Ersatzadressen (je Quelle)
    // -----------------------------------------------------------------
    function holeJsonVon(url) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, (K.zeitlimit || 15) * 1000) : null;
        return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (timer) clearTimeout(timer);
            if (!r.ok) { var f = new Error('HTTP ' + r.status); f.status = r.status; throw f; }
            return r.json();
        }, function (e) {
            if (timer) clearTimeout(timer);
            throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar');
        });
    }

    function abrufer(quelle) {
        var nr = null;
        return function (pfad) {
            var liste = quelle.api || [];
            var folge = liste.map(function (x, i) { return i; });
            if (nr !== null) folge = [nr].concat(folge.filter(function (i) { return i !== nr; }));
            var letzter = null;
            function versuch(k) {
                if (k >= folge.length) return Promise.reject(letzter || new Error('keine Schnittstelle eingestellt'));
                var i = folge[k];
                return holeJsonVon(liste[i] + pfad).then(function (d) { nr = i; return d; }, function (e) {
                    if (e.status === 404) { nr = i; throw e; }
                    letzter = e;
                    return versuch(k + 1);
                });
            }
            return versuch(0);
        };
    }
    var holeAutobahn = abrufer(K.autobahn), holePegel = abrufer(K.pegel), holeNina = abrufer(K.nina);
    var holeHwRlp = abrufer(K.hochwasserRlp), holeOdl = abrufer(K.strahlung), holeVorhersage = abrufer(K.pegelVorhersage);
    // auch für das Dashboard Hochwasser (ep-dashboard-lagen.js)
    K.holePrognose = holePrognose;
    K.hoechsterWert = hoechster;

    // Status je Quelle für die Übersicht oben
    var status = { autobahn: null, pegel: null, vorhersage: null, hwrlp: null, feuer: null, nina: null, odl: null };
    var NAMEN = { autobahn: 'Autobahn', pegel: 'Pegel', vorhersage: 'Pegelvorhersage', hwrlp: 'Hochwasser RLP', feuer: 'Feuerwetter',
                  nina: 'Warnlage', odl: 'Strahlung' };
    function zeichneStatus() {
        $('ep-lbStatus').innerHTML = Object.keys(status).map(function (k) {
            var s = status[k];
            var kl = s === null ? 'laedt' : s === 'ok' ? 'ok' : s === 'teil' ? 'teil' : 'fehler';
            var txt = s === null ? 'lädt …' : s === 'ok' ? 'verbunden' : s === 'teil' ? 'teilweise' : 'nicht erreichbar';
            return '<span class="ep-lb-status ' + kl + '">' + NAMEN[k] + ': ' + txt + '</span>';
        }).join('');
    }
    function setzeStatus(k, ok, gesamt) {
        status[k] = ok === gesamt ? 'ok' : ok === 0 ? 'fehler' : 'teil';
        zeichneStatus();
    }
    function hinweis(text, link, linkText) {
        return '<div class="ep-wn-hinweis ep-bhf-warnung">' + esc(text) +
            (link ? ' Alternativ: <a class="doc-link" href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(linkText) + '</a>.' : '') + '</div>';
    }

    // -----------------------------------------------------------------
    // Autobahn
    // -----------------------------------------------------------------
    // Meldung im Umkreis (EP_LAGEBILD.autobahn.umkreis)? Ohne Koordinate: zeigen
    function imUmkreis(m) {
        var u = K.autobahn.umkreis, c = m && m.coordinate;
        if (!u || !u.km || !c) return true;
        var lat = parseFloat(c.lat), lon = parseFloat(c.long != null ? c.long : c.lon);
        if (isNaN(lat) || isNaN(lon)) return true;
        var r = Math.PI / 180, dLat = (lat - u.lat) * r, dLon = (lon - u.lon) * r;
        var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(u.lat * r) * Math.cos(lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 12742 * Math.asin(Math.sqrt(h)) <= u.km;
    }

    function ladeAutobahn() {
        var A = K.autobahn, ok = 0, gesamt = A.strassen.length;
        $('ep-lbAutobahn').innerHTML = A.strassen.map(function (s, i) {
            return '<div class="card ep-lb-karte" id="ep-lbA' + i + '"><div class="ep-wn-region-kopf"><span>' + esc(s) +
                '</span><span class="ep-wn-zahl">…</span></div><div class="ep-wn-leer">Wird geladen …</div></div>';
        }).join('');
        status.autobahn = null; zeichneStatus();
        return Promise.all(A.strassen.map(function (strasse, i) {
            return Promise.all(A.dienste.map(function (d) {
                return holeAutobahn('/' + encodeURIComponent(strasse) + '/services/' + d.pfad).then(function (j) {
                    return (j && j[d.feld] || []).filter(imUmkreis).map(function (m) { m._art = d.name; return m; });
                });
            })).then(function (teile) {
                ok++;
                // Reihenfolge: Sperrungen, Meldungen, Baustellen; innerhalb jeweils die neuesten zuerst
                var RANG = { 'Sperrung': 0, 'Meldung': 1, 'Baustelle': 2 };
                var liste = [].concat.apply([], teile).sort(function (a, b) {
                    return ((RANG[a._art] || 0) - (RANG[b._art] || 0)) ||
                        String(b.startTimestamp || '').localeCompare(String(a.startTimestamp || ''));
                });
                zeichneStrasse(i, strasse, liste);
            }, function (e) {
                $('ep-lbA' + i).innerHTML = '<div class="ep-wn-region-kopf"><span>' + esc(strasse) + '</span><span class="ep-wn-zahl">–</span></div>' +
                    '<div class="ep-wn-leer ep-wn-fehlertext">Nicht abrufbar (' + esc(e.message) + ').</div>';
            });
        })).then(function () {
            setzeStatus('autobahn', ok, gesamt);
            $('ep-lbAutobahnHinweis').innerHTML = ok === 0
                ? hinweis('Die Schnittstelle der Autobahn GmbH ist von diesem Rechner aus nicht erreichbar (z. B. Firewall oder Proxy im Dienstnetz).', A.webseite, 'verkehr.autobahn.de')
                : '';
        });
    }

    function zeichneStrasse(i, strasse, liste) {
        function zahlArt(a) { return liste.filter(function (m) { return m._art === a; }).length; }
        var sperr = zahlArt('Sperrung'), bau = zahlArt('Baustelle'), meld = liste.length - sperr - bau;
        var kopf = '<div class="ep-wn-region-kopf"><span>' + esc(strasse) + '</span><span class="ep-wn-zahl' + (sperr + meld ? ' mittel' : '') +
            '" title="' + meld + ' Meldungen, ' + sperr + ' Sperrungen, ' + bau + ' Baustellen">' + liste.length + '</span></div>';
        if (!liste.length) { $('ep-lbA' + i).innerHTML = kopf + '<div class="ep-wn-leer ep-wn-ok">Keine Meldungen.</div>'; return; }
        var max = K.meldungen || 5;
        function zeile(m) {
            var text = (m.description || []).filter(function (x) { return x && String(x).trim(); }).join('\n');
            return '<li class="ep-wn-zeile"><details class="ep-lb-meldung"><summary>' +
                '<span class="ep-lb-art ' + (m._art === 'Sperrung' ? 'sperrung' : m._art === 'Baustelle' ? 'baustelle' : 'meldung') + '">' + esc(m._art) + '</span>' +
                '<span class="ep-wn-titel">' + esc(m.title) + '<span class="ep-lb-richtung">' + esc(String(m.subtitle || '').trim()) + '</span></span>' +
                '<span class="ep-wn-meta">' + esc(zeit(m.startTimestamp)) + '</span></summary>' +
                (text ? '<div class="ep-lb-text">' + esc(text).replace(/\n/g, '<br>') + '</div>' : '') + '</details></li>';
        }
        var html = kopf + '<ul class="ep-wn-liste">' + liste.slice(0, max).map(zeile).join('') + '</ul>';
        if (liste.length > max) {
            html += '<details class="ep-lb-weitere"><summary>' + (liste.length - max) + ' weitere anzeigen</summary><ul class="ep-wn-liste">' +
                liste.slice(max).map(zeile).join('') + '</ul></details>';
        }
        $('ep-lbA' + i).innerHTML = html;
    }

    // -----------------------------------------------------------------
    // Pegel
    // -----------------------------------------------------------------
    var LAGE = { low: 'niedrig', normal: 'normal', high: 'hoch', unknown: '–', commented: '–', 'out-dated': 'veraltet' };
    function trend(t) { return t > 0 ? '<span class="ep-lb-trend steigt">&#8599; steigt</span>' : t < 0 ? '<span class="ep-lb-trend">&#8600; fällt</span>' : '<span class="ep-lb-trend">&#8594; gleich</span>'; }

    function ladePegel() {
        var P = K.pegel, ok = 0, gesamt = P.gewaesser.length;
        $('ep-lbPegel').innerHTML = P.gewaesser.map(function (g, i) {
            return '<div class="card ep-lb-karte" id="ep-lbP' + i + '"><div class="ep-wn-region-kopf"><span>' + esc(g.charAt(0) + g.slice(1).toLowerCase()) +
                '</span></div><div class="ep-wn-leer">Wird geladen …</div></div>';
        }).join('');
        status.pegel = null; zeichneStatus();
        return Promise.all(P.gewaesser.map(function (g, i) {
            var name = g.charAt(0) + g.slice(1).toLowerCase();
            return holePegel('/stations.json?waters=' + encodeURIComponent(g) + '&includeTimeseries=true&includeCurrentMeasurement=true').then(function (st) {
                ok++;
                var zeilen = (st || []).map(function (s) {
                    var w = (s.timeseries || []).filter(function (t) { return t.shortname === 'W'; })[0];
                    var c = w && w.currentMeasurement;
                    return c ? { n: s.shortname || s.longname, km: s.km, v: c.value, ts: c.timestamp, tr: c.trend, lage: c.stateMnwMhw, hsw: c.stateNswHsw } : null;
                }).filter(Boolean).filter(function (z) {
                    var ab = (P.abschnitt || {})[g];
                    return !ab || z.km == null || (z.km >= ab[0] && z.km <= ab[1]);
                }).sort(function (a, b) { return (a.km || 0) - (b.km || 0); });
                var hoch = zeilen.filter(function (z) { return z.lage === 'high' || z.hsw === 'high'; }).length;
                var kopf = '<div class="ep-wn-region-kopf"><span>' + esc(name) + '</span><span class="ep-wn-zahl' + (hoch ? ' hoch' : '') +
                    '" title="' + zeilen.length + ' Pegel' + (hoch ? ', ' + hoch + ' mit hohem Wasserstand' : '') + '">' + zeilen.length + '</span></div>';
                if (!zeilen.length) { $('ep-lbP' + i).innerHTML = kopf + '<div class="ep-wn-leer">Keine aktuellen Messwerte.</div>'; return; }
                $('ep-lbP' + i).innerHTML = kopf + '<div class="ep-lb-scroll"><table class="card-table ep-lb-tabelle"><thead><tr><th>Pegel</th><th class="r">km</th><th class="r">Stand</th><th>Trend</th><th>Lage</th><th>Messung</th></tr></thead><tbody>' +
                    zeilen.map(function (z) {
                        var lage = esc(LAGE[z.lage] || z.lage || '–') + (z.hsw === 'high' ? ' <span class="ep-wn-schwere hoch" title="Höchster Schifffahrtswasserstand überschritten">HSW</span>' : '');
                        return '<tr' + (z.lage === 'high' || z.hsw === 'high' ? ' class="hoch"' : '') + '><td>' + esc(z.n) + '</td><td class="r">' + esc(z.km == null ? '' : Math.round(z.km * 10) / 10) +
                            '</td><td class="r"><b>' + esc(z.v) + '</b>&nbsp;cm</td><td>' + trend(z.tr) + '</td><td>' + lage + '</td><td class="ep-wn-meta">' + esc(zeit(z.ts)) + '</td></tr>';
                    }).join('') + '</tbody></table></div>';
            }, function (e) {
                $('ep-lbP' + i).innerHTML = '<div class="ep-wn-region-kopf"><span>' + esc(name) + '</span></div><div class="ep-wn-leer ep-wn-fehlertext">Nicht abrufbar (' + esc(e.message) + ').</div>';
            });
        })).then(function () {
            setzeStatus('pegel', ok, gesamt);
            $('ep-lbPegelHinweis').innerHTML = ok === 0
                ? hinweis('PEGELONLINE ist von diesem Rechner aus nicht erreichbar (z. B. Firewall oder Proxy im Dienstnetz).', P.webseite, 'pegelonline.wsv.de')
                : '';
        });
    }

    // -----------------------------------------------------------------
    // Warnlage kompakt (NINA)
    // -----------------------------------------------------------------
    var SCHWERE = [['extreme', 'Extrem', 'extrem'], ['severe', 'Hoch', 'hoch'], ['moderate', 'Mittel', 'mittel'], ['minor', 'Gering', 'gering']];
    function ladeNina() {
        var N = K.nina, ok = 0, gesamt = N.quellen.length;
        $('ep-lbNina').innerHTML = N.quellen.map(function (q, i) {
            return '<a class="card ep-lb-nina" id="ep-lbN' + i + '" href="warnungen.html"><div class="ep-lb-nina-name">' + esc(q.name) + '</div><div class="ep-lb-nina-zahl">…</div><div class="ep-lb-nina-schwere"></div></a>';
        }).join('');
        status.nina = null; zeichneStatus();
        return Promise.all(N.quellen.map(function (q, i) {
            var el = $('ep-lbN' + i);
            return holeNina('/' + q.pfad + '/mapData.json').then(function (liste) {
                ok++;
                liste = liste || [];
                el.querySelector('.ep-lb-nina-zahl').textContent = liste.length;
                el.querySelector('.ep-lb-nina-schwere').innerHTML = SCHWERE.map(function (s) {
                    var n = liste.filter(function (w) { return String(w.severity || '').toLowerCase() === s[0]; }).length;
                    return n ? '<span class="ep-wn-schwere ' + s[2] + '">' + n + ' ' + s[1] + '</span>' : '';
                }).join(' ') || '<span class="ep-wn-ok">keine</span>';
            }, function (e) {
                el.querySelector('.ep-lb-nina-zahl').textContent = '–';
                el.querySelector('.ep-lb-nina-schwere').innerHTML = '<span class="ep-wn-fehlertext">nicht abrufbar (' + esc(e.message) + ')</span>';
            });
        })).then(function () {
            setzeStatus('nina', ok, gesamt);
            $('ep-lbNinaHinweis').innerHTML = ok === 0
                ? hinweis('Die NINA-Schnittstelle ist von diesem Rechner aus nicht erreichbar (z. B. Firewall oder Proxy im Dienstnetz).', N.webseite, 'warnung.bund.de')
                : '';
        });
    }

    // -----------------------------------------------------------------
    // Hochwasser Rheinland-Pfalz (hochwasser.rlp.de)
    // -----------------------------------------------------------------
    var hwKonfig = null; // Stammdaten (Namen, Farben) – einmal je Seitenbesuch laden
    // Farbe des Pegels -> [Bezeichnung, Stufe für die Hervorhebung]
    var HW_FARBE = {
        '#5b105b': ['HW 100 – extreme Hochwassergefahr', 'extrem'], '#8a2d87': ['HW 50 – sehr hohe Hochwassergefahr', 'extrem'],
        '#de0a14': ['HW 20 – hohe Hochwassergefahr', 'hoch'], '#f8ae64': ['HW 10 – mittlere Hochwassergefahr', 'mittel'],
        '#f3e600': ['HW 2 – mäßige Hochwassergefahr', 'gering'], '#44a016': ['über Mittelwasser', ''],
        '#0000ff': ['unter Mittelwasser', ''], '#00c8ff': ['unter mittl. Niedrigwasser', ''],
        '#999999': ['nicht klassifiziert', ''], '#f0f0f0': ['kein aktueller Messwert', '']
    };
    function hwPunkt(farbe) {
        return '<span class="ep-lb-hw-punkt" style="background:' + esc(/^#[0-9a-f]{3,6}$/i.test(farbe || '') ? farbe : '#999999') + '"></span>';
    }

    function ladeHwRlp() {
        var H = K.hochwasserRlp;
        if (!H || !$('ep-lbHwRlp')) return Promise.resolve();
        status.hwrlp = null; zeichneStatus();
        var konfig = hwKonfig ? Promise.resolve(hwKonfig) : holeHwRlp('/config').then(function (c) { hwKonfig = c; return c; });
        return Promise.all([konfig, holeHwRlp('/index')]).then(function (r) {
            var c = r[0] || {}, d = r[1] || {};
            var klassen = c.alertclasses || {}, regionen = d.alertregions || {}, stamm = c.measurementsite || {};
            var aktuell = d.measurementSites || {}, fluesse = c.rivers || {};
            // Warnregionen
            var karten = (H.gebiete || []).map(function (id) {
                var reg = regionen[id], kl = reg ? klassen[reg.alertClassId] || {} : {};
                var name = (reg && reg.name) || (c.alertregions && c.alertregions[id] && c.alertregions[id].name) || ('Gebiet ' + id);
                return '<div class="card ep-lb-hw-gebiet" style="border-left-color:' + esc(kl.color || '#999999') + '">' +
                    '<div class="ep-lb-hw-name">' + esc(name.replace(/-Einzugsgebiet$/, '')) + '</div>' +
                    '<div class="ep-lb-hw-stufe">' + hwPunkt(kl.color) + esc(kl.name || 'keine Angabe') + (reg && reg.preAlert ? ' <b>(Vorwarnung)</b>' : '') + '</div>' +
                    (reg && reg.until ? '<div class="ep-wn-meta">gültig bis ' + esc(zeit(reg.until)) + '</div>' : '') + '</div>';
            }).join('');
            // Pegel: alle Pegel der gewählten Flussgebiete + Einzelpegel
            var nummern = [];
            (H.flussgebiete || []).forEach(function (fg) {
                var ra = (c.riverareas || {})[fg];
                if (ra && ra.rivers) Object.keys(ra.rivers).forEach(function (r) {
                    (ra.rivers[r].measurementSites || []).forEach(function (n) { nummern.push(String(n)); });
                });
            });
            (H.pegel || []).forEach(function (n) { if (nummern.indexOf(String(n)) === -1) nummern.push(String(n)); });
            var zeilen = nummern.map(function (n) {
                var s = stamm[n] || {}, a = aktuell[n] || {};
                var fluss = (s.rivers || []).map(function (r) { return fluesse[r] && fluesse[r].name; }).filter(Boolean)[0] || '';
                var f = String(a.legendColor || '').toLowerCase(), info = HW_FARBE[f] || ['', ''];
                return '<tr' + (info[1] && info[1] !== 'gering' ? ' class="hoch"' : '') + '><td>' + esc(fluss) + '</td><td>' + esc(s.name || n) + '</td>' +
                    '<td class="r"><b>' + esc(a.yLast == null ? '–' : a.yLast) + '</b>&nbsp;cm</td>' +
                    '<td>' + hwPunkt(f) + esc(info[0] || '–') + '</td><td class="ep-wn-meta">' + esc(zeit(a.xLast)) + '</td></tr>';
            }).join('');
            $('ep-lbHwRlp').innerHTML =
                '<div class="ep-lb-hw-raster">' + karten + '</div>' +
                '<div class="card ep-lb-karte"><div class="ep-wn-region-kopf"><span>Landespegel (Ahr, Wied, Nette, Brohlbach)</span>' +
                '<span class="ep-wn-zahl">' + nummern.length + '</span></div><div class="ep-lb-scroll"><table class="card-table ep-lb-tabelle">' +
                '<thead><tr><th>Gewässer</th><th>Pegel</th><th class="r">Stand</th><th>Einstufung</th><th>Messung</th></tr></thead><tbody>' +
                zeilen + '</tbody></table></div>' +
                '<div class="ep-wt-station">Quelle: <a class="doc-link" href="' + esc(H.webseite) + '" target="_blank" rel="noopener">Hochwassermeldedienst Rheinland-Pfalz</a> (LfU)</div></div>';
            status.hwrlp = 'ok'; zeichneStatus();
            $('ep-lbHwRlpHinweis').innerHTML = '';
        }, function (e) {
            $('ep-lbHwRlp').innerHTML = '';
            status.hwrlp = 'fehler'; zeichneStatus();
            $('ep-lbHwRlpHinweis').innerHTML = hinweis('Der Hochwassermeldedienst Rheinland-Pfalz ist nicht erreichbar (' + e.message + ').', H.webseite, 'hochwasser.rlp.de');
        });
    }

    // -----------------------------------------------------------------
    // Strahlung: Gamma-Ortsdosisleistung (BfS)
    // -----------------------------------------------------------------
    function entfernung(lat1, lon1, lat2, lon2) {
        var r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
        var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 12742 * Math.asin(Math.sqrt(h));
    }
    function ladeOdl() {
        var O = K.strahlung;
        if (!O || !$('ep-lbOdl')) return Promise.resolve();
        status.odl = null; zeichneStatus();
        var dLat = O.km / 111, dLon = O.km / (111 * Math.cos(O.lat * Math.PI / 180));
        var bbox = [O.lon - dLon, O.lat - dLat, O.lon + dLon, O.lat + dLat].map(function (x) { return x.toFixed(3); }).join(',');
        return holeOdl('?service=WFS&version=1.1.0&request=GetFeature&typeName=opendata:odlinfo_odl_1h_latest' +
            '&outputFormat=application/json&srsName=EPSG:4326&bbox=' + bbox + ',EPSG:4326').then(function (d) {
            var liste = ((d && d.features) || []).map(function (f) {
                var p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [];
                return { name: p.name, plz: p.plz, wert: p.value, ende: p.end_measure, aktiv: p.site_status === 1,
                         km: c.length > 1 ? entfernung(O.lat, O.lon, c[1], c[0]) : 999 };
            }).filter(function (s) { return s.km <= O.km; }).sort(function (a, b) { return a.km - b.km; }).slice(0, O.anzahl || 10);
            var html = '<div class="card ep-lb-karte"><div class="ep-wn-region-kopf"><span>Messsonden im Umkreis von ' + O.km + ' km</span>' +
                '<span class="ep-wn-zahl">' + liste.length + '</span></div>';
            if (!liste.length) html += '<div class="ep-wn-leer">Keine Messwerte im Umkreis.</div>';
            else html += '<div class="ep-lb-scroll"><table class="card-table ep-lb-tabelle"><thead><tr><th>Messort</th><th class="r">Entfernung</th>' +
                '<th class="r">ODL</th><th>Messung (1 h)</th></tr></thead><tbody>' +
                liste.map(function (s) {
                    var w = typeof s.wert === 'number' ? s.wert.toFixed(3).replace('.', ',') : '–';
                    return '<tr><td>' + esc(s.name) + (s.aktiv ? '' : ' <span class="ep-wn-meta">(außer Betrieb)</span>') + '</td>' +
                        '<td class="r">' + Math.round(s.km) + '&nbsp;km</td><td class="r"><b>' + w + '</b>&nbsp;µSv/h</td>' +
                        '<td class="ep-wn-meta">' + esc(zeit(s.ende)) + '</td></tr>';
                }).join('') + '</tbody></table></div>';
            html += '<div class="ep-wt-station">Natürliche Strahlung in Deutschland meist 0,05 bis 0,18 µSv/h. Quelle: ' +
                '<a class="doc-link" href="' + esc(O.webseite) + '" target="_blank" rel="noopener">BfS ODL-Info</a></div></div>';
            $('ep-lbOdl').innerHTML = html;
            status.odl = 'ok'; zeichneStatus();
            $('ep-lbOdlHinweis').innerHTML = '';
        }, function (e) {
            $('ep-lbOdl').innerHTML = '';
            status.odl = 'fehler'; zeichneStatus();
            $('ep-lbOdlHinweis').innerHTML = hinweis('Das Messnetz des Bundesamts für Strahlenschutz ist nicht erreichbar (' + e.message + ').', O.webseite, 'odlinfo.bfs.de');
        });
    }

    // -----------------------------------------------------------------
    // Wasserstandsvorhersage (PEGELONLINE "WV" bzw. Hochwasservorhersagezentrale RLP) als Diagramm
    // -----------------------------------------------------------------
    var MARKEN = { MW: 'Mittelwasser', M_I: 'Hochwassermarke I', M_II: 'Hochwassermarke II' };

    function diagramm(gemessen, vorhersage, marken) {
        var B = 640, H = 200, l = 44, r = 10, o = 10, u = 26;
        var alle = gemessen.concat(vorhersage);
        if (!alle.length) return '';
        var t0 = Math.min.apply(null, alle.map(function (p) { return p.t; })), t1 = Math.max.apply(null, alle.map(function (p) { return p.t; }));
        var werte = alle.map(function (p) { return p.w; });
        var markenSicht = marken.filter(function (m) { return m.w <= Math.max.apply(null, werte) * 1.35; });
        var w0 = Math.min.apply(null, werte.concat(markenSicht.map(function (m) { return m.w; }))), w1 = Math.max.apply(null, werte.concat(markenSicht.map(function (m) { return m.w; })));
        var pad = Math.max(10, (w1 - w0) * 0.12); w0 = Math.max(0, w0 - pad); w1 += pad;
        function x(t) { return l + (t - t0) / Math.max(1, t1 - t0) * (B - l - r); }
        function y(w) { return o + (1 - (w - w0) / Math.max(1, w1 - w0)) * (H - o - u); }
        function linie(pkt) { return pkt.map(function (p, i) { return (i ? 'L' : 'M') + x(p.t).toFixed(1) + ',' + y(p.w).toFixed(1); }).join(''); }
        var s = '<svg class="ep-lb-diagramm" viewBox="0 0 ' + B + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Wasserstand und Vorhersage">';
        // Achse: Werte
        for (var k = 0; k <= 4; k++) {
            var wv = w0 + (w1 - w0) * k / 4, yy = y(wv);
            s += '<line x1="' + l + '" x2="' + (B - r) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" class="gitter"/>' +
                 '<text x="' + (l - 4) + '" y="' + (yy + 3).toFixed(1) + '" class="achse" text-anchor="end">' + Math.round(wv) + '</text>';
        }
        // Achse: Tage (Mitternacht)
        var d = new Date(t0); d.setHours(24, 0, 0, 0);
        for (; d.getTime() < t1; d.setDate(d.getDate() + 1)) {
            var xx = x(d.getTime());
            s += '<line x1="' + xx.toFixed(1) + '" x2="' + xx.toFixed(1) + '" y1="' + o + '" y2="' + (H - u) + '" class="gitter"/>' +
                 '<text x="' + (xx + 3).toFixed(1) + '" y="' + (H - 8) + '" class="achse">' + ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()] + ' ' + zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.</text>';
        }
        markenSicht.forEach(function (m) {
            var yy = y(m.w);
            s += '<line x1="' + l + '" x2="' + (B - r) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" class="marke ' + m.k + '"/>' +
                 '<text x="' + (B - r - 2) + '" y="' + (yy - 3).toFixed(1) + '" class="achse marke-text" text-anchor="end">' + esc(m.name) + ' ' + m.w + ' cm</text>';
        });
        var jetzt = Date.now();
        if (jetzt > t0 && jetzt < t1) s += '<line x1="' + x(jetzt).toFixed(1) + '" x2="' + x(jetzt).toFixed(1) + '" y1="' + o + '" y2="' + (H - u) + '" class="jetzt"/>';
        if (gemessen.length) s += '<path d="' + linie(gemessen) + '" class="gemessen"/>';
        var vh = vorhersage.filter(function (p) { return p.typ === 'forecast'; }), sch = vorhersage.filter(function (p) { return p.typ !== 'forecast'; });
        if (vh.length) s += '<path d="' + linie(vh) + '" class="vorhersage"/>';
        if (sch.length) s += '<path d="' + linie((vh.length ? [vh[vh.length - 1]] : []).concat(sch)) + '" class="abschaetzung"/>';
        return s + '</svg>';
    }

    // Vorhersage eines Pegels -> { punkte, stand, obergrenze (90-%-Wert), ab (Vorhersage erst ab diesem Stand), hinweis, quelle }
    function holePrognose(pg) {
        if (pg.nurMessung) return Promise.resolve({ punkte: [], hinweis: 'Für diesen Pegel gibt es keine amtliche Vorhersage.' });
        if (!pg.hvz) {
            return holeVorhersage('/stations/' + encodeURIComponent(pg.id) + '/WV/measurements.json').then(function (d) {
                d = d || [];
                return { punkte: d.map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value, typ: p.type }; }),
                         stand: d.length ? d[0].initialized : null, quelle: 'WSV' };
            });
        }
        return holeHwRlp('/measurement-site/' + encodeURIComponent(pg.hvz)).then(function (d) {
            var v = (d && d.W && d.W.predictions) || {}, text = String((d && d.hint && d.hint.text) || '').replace(/<[^>]*>/g, ' ').trim();
            function reihe(l) {
                return (l || []).filter(function (p) { return typeof p.y === 'number'; })
                    .map(function (p) { return { t: new Date(p.x).getTime(), w: Math.round(p.y), typ: 'forecast' }; });
            }
            var punkte = reihe(v.p50), ab = /ab einem Wasserstand von (\d+)\s*cm/.exec(text);
            if (!punkte.length) throw new Error('keine Vorhersagewerte');
            return { punkte: punkte, obergrenze: reihe(v.p90), stand: v.time, ab: ab ? +ab[1] : null, hinweis: text, quelle: 'HVZ Rheinland-Pfalz' };
        }).then(null, function (e) {
            // Messwerte trotzdem zeigen
            return { punkte: [], fehler: 'Vorhersage der HVZ Rheinland-Pfalz nicht abrufbar (' + e.message + ').' };
        });
    }
    function hoechster(punkte) {
        var ab = Date.now() - 36e5;
        return (punkte || []).filter(function (p) { return p.typ === 'forecast' && p.t >= ab; })
            .reduce(function (m, p) { return !m || p.w > m.w ? p : m; }, null);
    }

    function ladeVorhersage() {
        var V = K.pegelVorhersage;
        if (!V || !$('ep-lbVorhersage')) return Promise.resolve();
        status.vorhersage = null; zeichneStatus();
        var ok = 0;
        return Promise.all(V.pegel.map(function (pg) {
            var id = encodeURIComponent(pg.id);
            return Promise.all([
                holePrognose(pg),
                holeVorhersage('/stations/' + id + '/W/measurements.json?start=' + (V.rueckblick || 'P2D')).then(null, function () { return []; }),
                holeVorhersage('/stations/' + id + '/W.json?includeCharacteristicValues=true').then(null, function () { return {}; })
            ]).then(function (r) {
                var prog = r[0], vorh = prog.punkte;
                if (!prog.fehler) ok++;
                var gem = (r[1] || []).map(function (p) { return { t: new Date(p.timestamp).getTime(), w: p.value }; });
                var marken = ((r[2] && r[2].characteristicValues) || []).filter(function (c) { return MARKEN[c.shortname]; })
                    .map(function (c) { return { k: c.shortname.toLowerCase().replace('_', ''), name: MARKEN[c.shortname], w: c.value }; });
                var akt = gem.length ? gem[gem.length - 1] : null;
                var max = hoechster(vorh), oben = hoechster(prog.obergrenze);
                // Stauregulierte Pegel: unterhalb von "ab" ist die Vorhersage nur eine konstante Linie ohne Aussage
                var unterAb = !!(max && prog.ab && max.w <= prog.ab);
                var trend = akt && max && !unterAb ? (max.w - akt.w) : null;
                var stoerung = !akt && r[2] && r[2].comment ? r[2].comment.shortDescription : '';
                var mI = marken.filter(function (m) { return m.k === 'mi'; })[0];
                var warn = mI && max && max.w >= mI.w;
                return '<div class="card ep-lb-karte"><div class="ep-wn-region-kopf"><span>' + esc(pg.name) + '</span>' +
                    (warn ? '<span class="ep-wn-zahl" style="background:#b71c1c;color:#fff">HW-Marke I</span>' : '') + '</div>' +
                    '<div class="ep-lb-vh-werte">' +
                    (akt ? '<span>Aktuell <b>' + akt.w + ' cm</b> <span class="ep-wn-meta">(' + esc(zeit(new Date(akt.t).toISOString())) + ')</span></span>' : '') +
                    (!akt ? '<span class="ep-wn-fehlertext">Keine aktuellen Messwerte' + (stoerung ? ': ' + esc(stoerung) : '') + '</span>' : '') +
                    (unterAb ? '<span>Vorhersage <b>nicht über ' + prog.ab + ' cm</b></span>' : max ? '<span>Höchster Vorhersagewert <b>' + max.w + ' cm</b> <span class="ep-wn-meta">(' + esc(zeit(new Date(max.t).toISOString()) || tagZeit(max.t)) + ')</span></span>' : '') +
                    (oben && oben.w > (prog.ab || 0) ? '<span>Obere Grenze (90 %) <b>' + oben.w + ' cm</b></span>' : '') +
                    (trend != null ? '<span>Tendenz <b>' + (trend > 5 ? '↗ steigend' : trend < -5 ? '↘ fallend' : '→ gleichbleibend') + '</b></span>' : '') +
                    '</div>' + diagramm(gem, vorh, marken) +
                    '<div class="ep-wt-station">' + (gem.length ? '<span class="ep-lb-vh-leg gemessen"></span> gemessen' : '') +
                    (vorh.length ? ' &nbsp; <span class="ep-lb-vh-leg vorhersage"></span> Vorhersage' : '') +
                    (vorh.some(function (p) { return p.typ !== 'forecast'; }) ? ' &nbsp; <span class="ep-lb-vh-leg abschaetzung"></span> Abschätzung (unsicher)' : '') +
                    (vorh.length ? ' &middot; Vorhersage ' + esc(prog.quelle) + (prog.stand ? ' vom ' + esc(tagZeit(new Date(prog.stand).getTime())) : '') : '') + '</div>' +
                    (prog.fehler ? '<div class="ep-wt-station ep-wn-fehlertext">' + esc(prog.fehler) + '</div>' : '') +
                    (prog.hinweis ? '<div class="ep-wt-station">' + esc(prog.hinweis) + '</div>' : '') + '</div>';
            }, function (e) {
                return '<div class="card ep-lb-karte"><div class="ep-wn-region-kopf"><span>' + esc(pg.name) + '</span></div>' +
                    '<div class="ep-wn-leer ep-wn-fehlertext">Keine Vorhersage abrufbar (' + esc(e.message) + ').</div></div>';
            });
        })).then(function (teile) {
            $('ep-lbVorhersage').innerHTML = teile.join('');
            setzeStatus('vorhersage', ok, V.pegel.length);
            $('ep-lbVorhersageHinweis').innerHTML = ok ? '' : hinweis('Die Wasserstandsvorhersage ist nicht erreichbar.', V.webseite, 'pegelonline.wsv.de');
        });
    }
    function tagZeit(ms) {
        var d = new Date(ms);
        if (isNaN(d)) return '';
        return ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()] + ' ' + zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '. ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
    }

    // -----------------------------------------------------------------
    // Feuerwetter (EFFIS): Farbe der Karte am Standort -> Gefahrenklasse
    // -----------------------------------------------------------------
    var FWI_KLASSEN = [
        { rgb: [156, 255, 192], name: 'gering', bereich: 'unter 11,2' },
        { rgb: [205, 226, 78], name: 'mäßig', bereich: '11,2 – 21,3' },
        { rgb: [230, 172, 0], name: 'hoch', bereich: '21,3 – 38' },
        { rgb: [217, 112, 16], name: 'sehr hoch', bereich: '38 – 50' },
        { rgb: [173, 6, 14], name: 'extrem', bereich: '50 – 70' },
        { rgb: [58, 0, 21], name: 'sehr extrem', bereich: 'über 70' }
    ];
    function fwiTag(F, datum) {
        return new Promise(function (ok, fehler) {
            var d = 0.2, url = F.wms + '?service=WMS&version=1.1.1&request=GetMap&layers=' + encodeURIComponent(F.layer) +
                '&styles=&srs=EPSG:4326&bbox=' + [F.lon - d, F.lat - d, F.lon + d, F.lat + d].map(function (v) { return v.toFixed(3); }).join(',') +
                '&width=9&height=9&format=image/png&transparent=true&time=' + datum;
            var img = new Image();
            img.crossOrigin = 'anonymous';
            var timer = setTimeout(function () { img.src = ''; fehler(new Error('Zeitüberschreitung')); }, 20000);
            img.onload = function () {
                clearTimeout(timer);
                try {
                    var c = document.createElement('canvas'); c.width = 9; c.height = 9;
                    var g = c.getContext('2d'); g.drawImage(img, 0, 0);
                    var p = g.getImageData(4, 4, 1, 1).data;
                    if (p[3] < 128) return ok(null);   // keine Daten für diesen Tag
                    var beste = null, abst = 1e9;
                    FWI_KLASSEN.forEach(function (k, i) {
                        var a = Math.pow(k.rgb[0] - p[0], 2) + Math.pow(k.rgb[1] - p[1], 2) + Math.pow(k.rgb[2] - p[2], 2);
                        if (a < abst) { abst = a; beste = i; }
                    });
                    ok(abst < 3000 ? beste : null);
                } catch (e) { fehler(new Error('Bild nicht auswertbar')); }
            };
            img.onerror = function () { clearTimeout(timer); fehler(new Error('nicht erreichbar')); };
            img.src = url;
        });
    }
    function ladeFeuerwetter() {
        var F = K.feuerwetter;
        if (!F || !$('ep-lbFeuer')) return Promise.resolve();
        status.feuer = null; zeichneStatus();
        var tage = [];
        for (var i = 0; i < (F.tage || 6); i++) { var d = new Date(); d.setDate(d.getDate() + i); tage.push(d); }
        function iso(d) { return d.getFullYear() + '-' + zwei(d.getMonth() + 1) + '-' + zwei(d.getDate()); }
        return Promise.all(tage.map(function (d) { return fwiTag(F, iso(d)).then(null, function (e) { return e; }); })).then(function (erg) {
            var gueltig = erg.filter(function (x) { return typeof x === 'number'; }).length;
            if (!gueltig) {
                var f = erg.filter(function (x) { return x instanceof Error; })[0];
                $('ep-lbFeuer').innerHTML = '';
                status.feuer = 'fehler'; zeichneStatus();
                $('ep-lbFeuerHinweis').innerHTML = hinweis('Der Feuerwetter-Index ist nicht abrufbar' + (f ? ' (' + f.message + ')' : '') + '.', F.webseite, 'EFFIS');
                return;
            }
            var html = '<div class="card ep-lb-karte"><div class="ep-wn-region-kopf"><span>Feuerwetter-Index (FWI) für ' + esc(F.ort) + '</span></div>' +
                '<div class="ep-lb-fwi-tage">' + tage.map(function (d, i) {
                    var k = typeof erg[i] === 'number' ? FWI_KLASSEN[erg[i]] : null;
                    var hell = k && erg[i] <= 2;
                    return '<div class="ep-lb-fwi-tag"' + (k ? ' style="background:rgb(' + k.rgb.join(',') + ');color:' + (hell ? '#222' : '#fff') + '"' : '') + '>' +
                        '<div class="ep-lb-fwi-datum">' + (i === 0 ? 'heute' : i === 1 ? 'morgen' : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()] + ' ' + zwei(d.getDate()) + '.') + '</div>' +
                        '<div class="ep-lb-fwi-stufe">' + (k ? esc(k.name) : '–') + '</div>' +
                        '<div class="ep-lb-fwi-wert">' + (k ? 'FWI ' + esc(k.bereich) : 'keine Vorhersage') + '</div></div>';
                }).join('') + '</div>' +
                '<div class="ep-wt-station">Gefahr, dass sich ein Feuer in der Vegetation entzündet und ausbreitet (Wetterbedingungen, nicht die Brände selbst). ' +
                'Quelle: <a class="doc-link" href="' + esc(F.webseite) + '" target="_blank" rel="noopener">EFFIS / Copernicus</a>; amtlich für Deutschland: ' +
                '<a class="doc-link" href="' + esc(F.dwd) + '" target="_blank" rel="noopener">Waldbrandgefahrenindex des DWD</a> (März bis Oktober).</div></div>';
            $('ep-lbFeuer').innerHTML = html;
            status.feuer = 'ok'; zeichneStatus();
            $('ep-lbFeuerHinweis').innerHTML = '';
        });
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function ladeAlles() {
        $('ep-lbStand').textContent = 'wird geladen …';
        Promise.all([ladeAutobahn(), ladePegel(), ladeVorhersage(), ladeHwRlp(), ladeFeuerwetter(), ladeNina(), ladeOdl()]).then(function () {
            var d = new Date();
            $('ep-lbStand').textContent = 'Stand ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
        });
    }

    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)lagebild\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-lbAutobahn')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        $('ep-lbNeuLaden').addEventListener('click', ladeAlles);
        ladeAlles();
        if (K.aktualisieren > 0) setInterval(function () { if (!document.hidden) ladeAlles(); }, K.aktualisieren * 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
