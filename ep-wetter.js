/*
 * ep-wetter.js – Wetter des Deutschen Wetterdienstes (wetter.html)
 *
 * Einbindung im <head> von wetter.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="ep-wetter.js"></script>
 *
 * Datenquelle: Schnittstelle der DWD-App "WarnWetter", dokumentiert auf https://dwd.api.bund.dev/
 * (bund.dev). Öffentlich, ohne Anmeldung und ohne API-Schlüssel. Abgerufen werden:
 *   - /stationOverviewExtended?stationIds=...   Vorhersage je Wetterstation (stündlich und 10 Tage)
 *   - /gemeinde_warnings_v2.json                 alle aktuellen amtlichen Wetterwarnungen mit Warngebiet;
 *                                                die Seite prüft, ob ein Ort im Warngebiet liegt
 *
 * Die Abfragen laufen im Browser. Je Quelle werden die Adressen aus "api" der Reihe nach probiert;
 * die erste, die antwortet, wird für den Rest des Seitenbesuchs verwendet. Für die Vorhersage ist
 * der zweite Eintrag der CORS-Proxy von bund.dev – nützlich, falls der Browser die direkte Abfrage
 * bei app-prod-ws.warnwetter.de wegen fehlender CORS-Freigabe blockiert. Die Warnungen liegen bei
 * Amazon S3 und sind für Browserabrufe freigegeben (CORS geprüft am 03.12.2026).
 * Fällt eine Quelle aus (z. B. Firewall/Proxy im Dienstnetz), zeigt nur ihr Teil einen Hinweis.
 *
 * Eigene Orte: unten in "orte" eintragen. Die Stationskennung steht im MOSMIX-Stationskatalog
 * des DWD (https://www.dwd.de/DE/leistungen/met_verfahren_mosmix/mosmix_stationskatalog.cfg),
 * Spalte "id". Breite/Länge in Dezimalgrad (für die Zuordnung der Warnungen).
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_WETTER = {
    vorhersage: {
        // zuerst die eigene Weiterleitung (Cloudflare Worker, siehe werkzeuge/nina-proxy) – gibt die Daten für Browser frei
        api: ['https://nina-proxy.sascha-cottin.workers.dev/v30', 'https://app-prod-ws.warnwetter.de/v30', 'https://dwd.api.proxy.bund.dev/v30'],
        webseite: 'https://www.dwd.de/DE/wetter/vorhersage_aktuell/vorhersage_node.html',
        // Ersatz, falls der Browser die DWD-Abfrage sperrt (CORS): Open-Meteo mit dem DWD-Modell ICON.
        // Freigegeben für Browserabrufe, ohne Anmeldung (https://open-meteo.com, CC BY 4.0). Leer = kein Ersatz.
        ersatz: 'https://api.open-meteo.com/v1/forecast'
    },
    warnungen: {
        api: ['https://s3.eu-central-1.amazonaws.com/app-prod-static.warnwetter.de/v16'],
        webseite: 'https://www.wettergefahren.de/'
    },

    // Orte (Reihenfolge = Anzeige): Name, DWD-Stationskennung, Station (Anzeige), Koordinaten des Orts
    orte: [
        { name: 'Koblenz',                 station: '10515', stationName: 'Koblenz-Bendorf',        lat: 50.3569, lon: 7.5890 },
        { name: 'Neuwied',                 station: 'K2247', stationName: 'Neuwied-Wollendorf',     lat: 50.4285, lon: 7.4613 },
        { name: 'Mayen',                   station: 'K250',  stationName: 'Mayen',                  lat: 50.3279, lon: 7.2226 },
        { name: 'Bad Neuenahr-Ahrweiler',  station: 'K038',  stationName: 'Bad Neuenahr-Ahrweiler', lat: 50.5448, lon: 7.1137 },
        { name: 'Montabaur',               station: 'K282',  stationName: 'Montabaur',              lat: 50.4375, lon: 7.8256 },
        { name: 'Simmern (Hunsrück)',      station: 'K471',  stationName: 'Simmern-Wahlbach',       lat: 49.9810, lon: 7.5230 }
    ],

    // Vorhersage: so viele Tage und so viele Stunden (in 3-Stunden-Schritten) zeigen
    tage: 7,
    stunden: 24,

    // Automatisch neu laden, in Sekunden (0 = aus)
    aktualisieren: 600,
    // Zeitlimit je Abruf in Sekunden
    zeitlimit: 15
};

(function () {
    'use strict';

    var K = window.EP_WETTER;
    var FEHLT = 32767; // Kennwert des DWD für "kein Wert"
    function $(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    var WOTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    function uhr(d) { return zwei(d.getHours()) + ':' + zwei(d.getMinutes()); }
    function zeit(ms) {
        if (ms == null) return '';
        var d = new Date(ms);
        if (isNaN(d)) return '';
        var heute = new Date(), morgen = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() + 1);
        if (d.toDateString() === heute.toDateString()) return 'heute ' + uhr(d);
        if (d.toDateString() === morgen.toDateString()) return 'morgen ' + uhr(d);
        return WOTAG[d.getDay()] + ' ' + zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '. ' + uhr(d);
    }
    // Werte des DWD sind meist Zehntel (0,1 °C, 0,1 mm, 0,1 km/h); "kein Wert" = ±32767
    function wert(v, teiler) {
        if (v == null || v === '' || Math.abs(v) >= FEHLT) return null;
        return v / (teiler || 10);
    }
    function grad(v) { var x = wert(v); return x == null ? '–' : Math.round(x) + '°'; }
    function zahl(x, stellen) { return x == null ? '–' : x.toFixed(stellen || 0).replace('.', ','); }

    // -----------------------------------------------------------------
    // Wettersymbole (Symbolnummern der DWD-App)
    // -----------------------------------------------------------------
    var SYMBOL = {
        1: ['☀', 'sonnig'], 2: ['🌤', 'leicht bewölkt'], 3: ['⛅', 'bewölkt'], 4: ['☁', 'bedeckt'],
        5: ['🌫', 'Nebel'], 6: ['🌫', 'Nebel, Reifglätte'], 7: ['🌦', 'leichter Regen'], 8: ['🌧', 'Regen'],
        9: ['🌧', 'starker Regen'], 10: ['🌧', 'leichter gefrierender Regen'], 11: ['🌧', 'gefrierender Regen'],
        12: ['🌨', 'Schneeregen'], 13: ['🌨', 'starker Schneeregen'], 14: ['🌨', 'leichter Schneefall'],
        15: ['🌨', 'Schneefall'], 16: ['❄', 'starker Schneefall'], 17: ['🌨', 'Graupel/Hagel'],
        18: ['🌦', 'Regenschauer'], 19: ['🌧', 'starke Regenschauer'], 20: ['🌨', 'Schneeregenschauer'],
        21: ['🌨', 'starke Schneeregenschauer'], 22: ['🌨', 'Schneeschauer'], 23: ['❄', 'starke Schneeschauer'],
        24: ['🌨', 'Graupelschauer'], 25: ['🌨', 'starke Graupelschauer'], 26: ['⛈', 'Gewitter'],
        27: ['⛈', 'Gewitter mit Regen'], 28: ['⛈', 'starkes Gewitter mit Regen'], 29: ['⛈', 'Gewitter mit Hagel'],
        30: ['⛈', 'starkes Gewitter mit Hagel'], 31: ['💨', 'Sturmböen']
    };
    function symbol(nr, klein, nacht) {
        var s = SYMBOL[nr];
        if (nacht && nr === 1) s = ['🌙', 'klar'];
        else if (nacht && nr === 2) s = ['☁', 'leicht bewölkt'];
        if (!s) return '<span class="ep-wt-sym' + (klein ? ' klein' : '') + '">–</span>';
        return '<span class="ep-wt-sym' + (klein ? ' klein' : '') + '" title="' + esc(s[1]) + '" aria-label="' + esc(s[1]) + '">' + s[0] + '</span>';
    }
    function symbolText(nr, nacht) { return nacht && nr === 1 ? 'klar' : SYMBOL[nr] ? SYMBOL[nr][1] : ''; }
    // Nacht? Aus der Reihe "isDay" der Vorhersage, sonst grob nach Uhrzeit
    function istNacht(f, t) {
        var tag = reihe(f, 'isDay', t);
        if (tag === true || tag === false) return !tag;
        var h = new Date(t).getHours();
        return h < 7 || h >= 18;
    }

    // Warnstufen der DWD-App: 1 Vorabinformation, 2 Wetterwarnung, 3 markant, 4 Unwetter, 5 extremes Unwetter
    var STUFE = {
        1: ['Vorabinfo', ''], 2: ['Warnung', 'gering'], 3: ['Markant', 'mittel'],
        4: ['Unwetter', 'hoch'], 5: ['Extrem', 'extrem']
    };
    function stufe(w) {
        if (w.isVorabinfo) return STUFE[1];
        return STUFE[w.level] || (w.level > 5 ? ['Hitze', 'mittel'] : ['Hinweis', '']);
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
                    letzter = e;
                    return versuch(k + 1);
                });
            }
            return versuch(0);
        };
    }
    var holeVorhersage = abrufer(K.vorhersage), holeWarnungen = abrufer(K.warnungen);

    // Status je Quelle für die Übersicht oben
    var status = { vorhersage: null, warnungen: null };
    var NAMEN = { vorhersage: 'Vorhersage', warnungen: 'Wetterwarnungen' };
    function zeichneStatus() {
        $('ep-wtStatus').innerHTML = Object.keys(status).map(function (k) {
            var s = status[k];
            var kl = s === null ? 'laedt' : s === 'ok' ? 'ok' : s === 'teil' ? 'teil' : 'fehler';
            var txt = s === null ? 'lädt …' : s === 'ok' ? 'verbunden' : s === 'teil' ? 'teilweise' : 'nicht erreichbar';
            return '<span class="ep-lb-status ' + kl + '">' + NAMEN[k] + ': ' + txt + '</span>';
        }).join('');
    }
    function hinweis(text, link, linkText) {
        return '<div class="ep-wn-hinweis ep-bhf-warnung">' + esc(text) +
            (link ? ' Alternativ: <a class="doc-link" href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(linkText) + '</a>.' : '') + '</div>';
    }

    // -----------------------------------------------------------------
    // Karten je Ort (Gerüst; Warnungen und Vorhersage füllen ihre Teile)
    // -----------------------------------------------------------------
    function baueKarten() {
        $('ep-wtOrte').innerHTML = K.orte.map(function (o, i) {
            return '<div class="card ep-wt-karte" id="ep-wtO' + i + '">' +
                '<div class="ep-wn-region-kopf"><span>' + esc(o.name) + '</span><span class="ep-wn-zahl" id="ep-wtZ' + i + '" title="Wetterwarnungen">…</span></div>' +
                '<div class="ep-wt-warn" id="ep-wtW' + i + '"></div>' +
                '<div class="ep-wt-vh" id="ep-wtV' + i + '"><div class="ep-wn-leer">Vorhersage wird geladen …</div></div>' +
                '<div class="ep-wt-station" id="ep-wtS' + i + '">Station ' + esc(o.stationName || o.station) + ' (' + esc(o.station) + ')</div>' +
                '</div>';
        }).join('');
    }

    // -----------------------------------------------------------------
    // Wetterwarnungen: Ort im Warngebiet?
    // -----------------------------------------------------------------
    // polygon: [Breite, Länge, Breite, Länge, …]
    function imPolygon(lat, lon, p) {
        var innen = false;
        for (var i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
            var yi = p[i], xi = p[i + 1], yj = p[j], xj = p[j + 1];
            if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) innen = !innen;
        }
        return innen;
    }
    function trifft(w, o) {
        return (w.regions || []).some(function (r) {
            var p = r.polygon;
            if (!p && r.polygonGeometry && r.polygonGeometry.coordinates) {
                p = [];
                (r.polygonGeometry.coordinates[0] || []).forEach(function (c) { p.push(c[1], c[0]); });
            }
            return p && p.length >= 6 && imPolygon(o.lat, o.lon, p);
        });
    }

    function warnZeile(w) {
        var s = stufe(w);
        var text = w.descriptionText || w.description || '';
        var rat = w.instruction || '';
        return '<li class="ep-wn-zeile"><details class="ep-lb-meldung"><summary>' +
            '<span class="ep-wn-schwere ' + s[1] + '">' + esc(s[0]) + '</span>' +
            '<span class="ep-wn-titel">' + esc(w.event || w.headLine) + '</span>' +
            '<span class="ep-wn-meta">' + esc(zeit(w.start)) + (w.end ? ' – ' + esc(zeit(w.end)) : '') + '</span></summary>' +
            '<div class="ep-lb-text"><b>' + esc(w.headLine) + '</b>' + (text ? '<br>' + esc(text).replace(/\n/g, '<br>') : '') +
            (rat ? '<br><br>' + esc(rat).replace(/\n/g, '<br>') : '') + '</div></details></li>';
    }

    function ladeWarnungen() {
        status.warnungen = null; zeichneStatus();
        K.orte.forEach(function (o, i) { $('ep-wtZ' + i).textContent = '…'; $('ep-wtZ' + i).className = 'ep-wn-zahl'; });
        return holeWarnungen('/gemeinde_warnings_v2.json').then(function (d) {
            var jetzt = Date.now();
            var alle = ((d && d.warnings) || []).filter(function (w) { return !w.end || w.end > jetzt; });
            K.orte.forEach(function (o, i) {
                var liste = alle.filter(function (w) { return trifft(w, o); }).sort(function (a, b) {
                    return (b.level || 0) - (a.level || 0) || (a.start || 0) - (b.start || 0);
                });
                var z = $('ep-wtZ' + i);
                z.textContent = liste.length;
                z.className = 'ep-wn-zahl' + (liste.length ? ' ' + (stufe(liste[0])[1] || 'gering') : '');
                z.title = liste.length ? liste.length + ' Wetterwarnung(en)' : 'keine Wetterwarnung';
                $('ep-wtW' + i).innerHTML = liste.length
                    ? '<ul class="ep-wn-liste">' + liste.map(warnZeile).join('') + '</ul>'
                    : '<div class="ep-wt-keine ep-wn-ok">Keine Wetterwarnung.</div>';
            });
            zeichneDeutschland(alle);
            status.warnungen = 'ok'; zeichneStatus();
            $('ep-wtWarnHinweis').innerHTML = '';
        }, function (e) {
            K.orte.forEach(function (o, i) {
                $('ep-wtZ' + i).textContent = '–';
                $('ep-wtW' + i).innerHTML = '<div class="ep-wt-keine ep-wn-fehlertext">Warnungen nicht abrufbar (' + esc(e.message) + ').</div>';
            });
            $('ep-wtDeutschland').innerHTML = '';
            status.warnungen = 'fehler'; zeichneStatus();
            $('ep-wtWarnHinweis').innerHTML = hinweis('Die Wetterwarnungen des DWD sind von diesem Rechner aus nicht erreichbar (z. B. Firewall oder Proxy im Dienstnetz).',
                K.warnungen.webseite, 'wettergefahren.de');
        });
    }

    function zeichneDeutschland(alle) {
        var reihen = [5, 4, 3, 2].map(function (l) {
            var n = alle.filter(function (w) { return !w.isVorabinfo && w.level === l; }).length;
            return n ? '<span class="ep-wn-schwere ' + STUFE[l][1] + '">' + n + ' ' + STUFE[l][0] + '</span>' : '';
        }).filter(Boolean).join(' ');
        var vorab = alle.filter(function (w) { return w.isVorabinfo; }).length;
        $('ep-wtDeutschland').innerHTML = 'Deutschlandweit ' + (alle.length ? alle.length + ' Warnmeldungen: ' + reihen +
            (vorab ? ' <span class="ep-wn-schwere">' + vorab + ' Vorabinfo</span>' : '') : 'keine Wetterwarnungen.') +
            ' <a class="doc-link" href="' + esc(K.warnungen.webseite) + '" target="_blank" rel="noopener">Warnkarte</a>';
    }

    // -----------------------------------------------------------------
    // Vorhersage je Station
    // -----------------------------------------------------------------
    function ladeVorhersage() {
        status.vorhersage = null; zeichneStatus();
        var ids = K.orte.map(function (o) { return o.station; }).join(',');
        return holeVorhersage('/stationOverviewExtended?stationIds=' + encodeURIComponent(ids)).then(function (d) {
            var ok = 0;
            K.orte.forEach(function (o, i) {
                var s = d && d[o.station];
                if (s && (s.forecast1 || s.days)) { ok++; zeichneVorhersage(i, s); }
                else $('ep-wtV' + i).innerHTML = '<div class="ep-wn-leer ep-wn-fehlertext">Keine Vorhersage für Station ' + esc(o.station) + '.</div>';
            });
            status.vorhersage = ok === K.orte.length ? 'ok' : ok ? 'teil' : 'fehler'; zeichneStatus();
            $('ep-wtVhHinweis').innerHTML = '';
        }, function (e) {
            if (K.vorhersage.ersatz) return ladeOpenMeteo().catch(function () { return fehler(e); });
            return fehler(e);
        });
        function fehler(e) {
            K.orte.forEach(function (o, i) {
                $('ep-wtV' + i).innerHTML = '<div class="ep-wn-leer ep-wn-fehlertext">Vorhersage nicht abrufbar (' + esc(e.message) + ').</div>';
            });
            status.vorhersage = 'fehler'; zeichneStatus();
            $('ep-wtVhHinweis').innerHTML = hinweis('Die Vorhersage des DWD ist von diesem Rechner aus nicht erreichbar (z. B. Firewall oder Proxy im Dienstnetz).',
                K.vorhersage.webseite, 'dwd.de');
        }
    }

    // -----------------------------------------------------------------
    // Ersatz-Vorhersage über Open-Meteo (DWD-Modell ICON), umgerechnet ins Format der DWD-App
    // -----------------------------------------------------------------
    // WMO-Wettercode -> Symbolnummer der DWD-App
    var WMO = { 0: 1, 1: 2, 2: 3, 3: 4, 45: 5, 48: 6, 51: 7, 53: 7, 55: 8, 56: 10, 57: 11, 61: 7, 63: 8, 65: 9,
                66: 10, 67: 11, 71: 14, 73: 15, 75: 16, 77: 17, 80: 18, 81: 18, 82: 19, 85: 22, 86: 23,
                95: 26, 96: 29, 99: 30 };
    function zehntel(liste) { return (liste || []).map(function (v) { return v == null ? FEHLT : Math.round(v * 10); }); }

    function ladeOpenMeteo() {
        var url = K.vorhersage.ersatz +
            '?latitude=' + K.orte.map(function (o) { return o.lat; }).join(',') +
            '&longitude=' + K.orte.map(function (o) { return o.lon; }).join(',') +
            '&models=icon_seamless&timezone=Europe%2FBerlin&forecast_days=' + Math.min(Math.max(K.tage || 7, 1), 7) +
            '&hourly=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation,relative_humidity_2m,is_day' +
            '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max';
        return holeJsonVon(url).then(function (d) {
            var liste = Array.isArray(d) ? d : [d];
            K.orte.forEach(function (o, i) {
                var r = liste[i] || {}, h = r.hourly || {}, t = r.daily || {};
                if (!h.time || !h.time.length) {
                    $('ep-wtV' + i).innerHTML = '<div class="ep-wn-leer ep-wn-fehlertext">Keine Vorhersage für ' + esc(o.name) + '.</div>';
                    return;
                }
                var s = {
                    forecast1: {
                        start: new Date(h.time[0]).getTime(), timeStep: 3600000,
                        temperature: zehntel(h.temperature_2m),
                        icon: (h.weather_code || []).map(function (c) { return WMO[c]; }),
                        windSpeed: zehntel(h.wind_speed_10m), windGust: zehntel(h.wind_gusts_10m),
                        precipitationTotal: zehntel(h.precipitation), humidity: zehntel(h.relative_humidity_2m),
                        isDay: (h.is_day || []).map(function (x) { return x === 1; })
                    },
                    days: (t.time || []).map(function (tag, k) {
                        return { dayDate: tag, icon: WMO[(t.weather_code || [])[k]],
                                 temperatureMin: zehntel(t.temperature_2m_min)[k], temperatureMax: zehntel(t.temperature_2m_max)[k],
                                 precipitation: zehntel(t.precipitation_sum)[k], windGust: zehntel(t.wind_gusts_10m_max)[k] };
                    })
                };
                zeichneVorhersage(i, s);
                var st = $('ep-wtS' + i);
                if (st) st.innerHTML = 'Vorhersage: DWD-Modell ICON über <a class="doc-link" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (DWD-App-Schnittstelle gesperrt)';
            });
            status.vorhersage = 'ok'; zeichneStatus();
            $('ep-wtVhHinweis').innerHTML = '';
        });
    }

    // Wert einer Stundenreihe zum Zeitpunkt t (ms)
    function reihe(f, feld, t) {
        if (!f || !f[feld] || !f.start || !f.timeStep) return null;
        var k = Math.floor((t - f.start) / f.timeStep);
        return k >= 0 && k < f[feld].length ? f[feld][k] : null;
    }

    // Wind: stündliche Werte, falls vorhanden; die DWD-App liefert stündlich keinen Wind,
    // dann die Tageswerte von heute ("bis ...")
    function windText(wind, boe, s) {
        if (wind != null || boe != null) return 'Wind ' + zahl(wind) + ' km/h, Böen ' + zahl(boe) + ' km/h';
        var heute = new Date(), tag = (s.days || []).filter(function (d) {
            return new Date(d.dayDate + 'T12:00:00').toDateString() === heute.toDateString();
        })[0];
        var tw = tag ? wert(tag.windSpeed) : null, tb = tag ? wert(tag.windGust) : null;
        if (tw == null && tb == null) return 'Wind –';
        return 'Wind heute bis ' + zahl(tw) + ' km/h, Böen bis ' + zahl(tb) + ' km/h';
    }

    function zeichneVorhersage(i, s) {
        var f = s.forecast1, jetzt = Date.now(), html = '';
        if (f && f.start) {
            var t = reihe(f, 'temperature', jetzt), ic = reihe(f, 'icon', jetzt);
            var boe = wert(reihe(f, 'windGust', jetzt)), wind = wert(reihe(f, 'windSpeed', jetzt));
            var nied = wert(reihe(f, 'precipitationTotal', jetzt));
            var feucht = wert(reihe(f, 'humidity', jetzt));
            var nacht = istNacht(f, jetzt);
            html += '<div class="ep-wt-jetzt">' + symbol(ic, false, nacht) +
                '<div class="ep-wt-temp">' + grad(t) + '</div>' +
                '<div class="ep-wt-lage"><b>' + esc(symbolText(ic, nacht) || 'aktuell') + '</b>' +
                '<span>' + windText(wind, boe, s) + '</span>' +
                '<span>Niederschlag ' + zahl(nied, 1) + ' mm/h' + (feucht != null ? ', Feuchte ' + zahl(feucht) + ' %' : '') + '</span></div></div>';
            // nächste Stunden in 3-Stunden-Schritten
            var std = [], basis = Math.ceil(jetzt / 3600000) * 3600000;
            for (var h = 0; h < (K.stunden || 24); h += 3) {
                var tt = basis + h * 3600000;
                var tv = reihe(f, 'temperature', tt);
                if (tv == null) continue;
                std.push('<div class="ep-wt-std"><span class="ep-wt-std-zeit">' + zwei(new Date(tt).getHours()) + ' Uhr</span>' +
                    symbol(reihe(f, 'icon', tt), true, istNacht(f, tt)) + '<b>' + grad(tv) + '</b></div>');
            }
            if (std.length) html += '<div class="ep-wt-stunden">' + std.join('') + '</div>';
        }
        var tage = (s.days || []).slice(0, K.tage || 7);
        if (tage.length) {
            html += '<table class="card-table ep-lb-tabelle ep-wt-tage"><thead><tr><th>Tag</th><th></th><th class="r">min</th><th class="r">max</th>' +
                '<th class="r">Regen</th><th class="r">Böen</th></tr></thead><tbody>' +
                tage.map(function (t) {
                    var d = new Date(t.dayDate + 'T12:00:00'), heute = new Date();
                    var name = d.toDateString() === heute.toDateString() ? 'Heute' : WOTAG[d.getDay()] + ' ' + zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.';
                    var boe = wert(t.windGust), regen = wert(t.precipitation);
                    return '<tr' + (boe != null && boe >= 75 ? ' class="hoch"' : '') + '><td>' + esc(name) + '</td><td>' + symbol(t.icon, true) + '</td>' +
                        '<td class="r">' + grad(t.temperatureMin) + '</td><td class="r"><b>' + grad(t.temperatureMax) + '</b></td>' +
                        '<td class="r">' + zahl(regen, 1) + '&nbsp;mm</td><td class="r">' + zahl(boe) + '&nbsp;km/h</td></tr>';
                }).join('') + '</tbody></table>';
        }
        $('ep-wtV' + i).innerHTML = html || '<div class="ep-wn-leer">Keine Vorhersagewerte.</div>';
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function ladeAlles() {
        $('ep-wtStand').textContent = 'wird geladen …';
        Promise.all([ladeWarnungen(), ladeVorhersage()]).then(function () {
            $('ep-wtStand').textContent = 'Stand ' + uhr(new Date()) + ' Uhr';
        });
    }

    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)wetter\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function start() {
        if (!$('ep-wtOrte')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        baueKarten();
        $('ep-wtNeuLaden').addEventListener('click', ladeAlles);
        ladeAlles();
        if (K.aktualisieren > 0) setInterval(function () { if (!document.hidden) ladeAlles(); }, K.aktualisieren * 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
