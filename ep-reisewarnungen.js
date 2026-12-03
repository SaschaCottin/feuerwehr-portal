/*
 * ep-reisewarnungen.js – Reisewarnungen des Auswärtigen Amts (reisewarnungen.html)
 *
 * Einbindung im <head> von reisewarnungen.html NACH ep-sp-listen.js und ep-menue.js:
 *     <script src="ep-sp-listen.js"></script>
 *     <script src="ep-menue.js"></script>
 *     <script src="ep-reisewarnungen.js"></script>
 *
 * Datenquelle (öffentlich, ohne Anmeldung und ohne API-Schlüssel, dokumentiert auf bund.dev):
 *   Reisewarnungen-API des Auswärtigen Amts (https://travelwarning.api.bund.dev/)
 *     /travelwarning              alle Länder mit Warnstatus (Reisewarnung, Teilreisewarnung,
 *                                 situationsbedingte Warnung bzw. Teilwarnung) und Änderungsdatum
 *     /travelwarning/{contentId}  Reise- und Sicherheitshinweise eines Landes im Volltext (HTML)
 *
 * Die Abfragen laufen im Browser. Die Adressen aus "api" werden der Reihe nach probiert; die
 * erste, die antwortet, wird für den Rest des Seitenbesuchs verwendet. Ist keine erreichbar
 * (Firewall/Proxy im Dienstnetz oder fehlende CORS-Freigabe), zeigt die Seite einen Hinweis
 * mit Link zur Webseite des Auswärtigen Amts und eine Diagnose.
 *
 * Fehlersuche ohne Browser-Konsole: an die Adresse "#diagnose" anhängen, z. B.
 *     .../reisewarnungen.html#diagnose
 * Direkt ein Land öffnen: reisewarnungen.html?land=FR (ISO-Ländercode, zwei oder drei Buchstaben)
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_REISEWARNUNGEN = {
    // Schnittstellenadressen (ohne "/travelwarning" am Ende), werden der Reihe nach probiert
    // zuerst die eigene Weiterleitung (Cloudflare Worker, siehe werkzeuge/nina-proxy) – das Auswärtige Amt
    // gibt seine Schnittstelle nicht für Browserabrufe frei (keine CORS-Freigabe)
    api: ['https://nina-proxy.sascha-cottin.workers.dev/opendata', 'https://www.auswaertiges-amt.de/opendata'],

    // Länder, die oben als eigene Kacheln erscheinen (ISO-Code, zwei Buchstaben).
    // Voreinstellung: Nachbarstaaten Deutschlands.
    merkliste: ['FR', 'LU', 'BE', 'NL', 'CH', 'AT', 'CZ', 'PL', 'DK'],

    // "Zuletzt geändert": so viele Länder zeigen, deren Hinweise sich in so vielen Tagen geändert haben
    neueste: 8,
    neuTage: 7,

    // Automatisch neu laden, in Sekunden (0 = aus). Die Daten ändern sich selten.
    aktualisieren: 1800,
    // Zeitlimit je Abruf in Sekunden
    zeitlimit: 20,

    // Webseite des Auswärtigen Amts (Link bei Ausfall der Schnittstelle)
    webseite: 'https://www.auswaertiges-amt.de/de/ReiseUndSicherheit'
};

(function () {
    'use strict';

    var K = window.EP_REISEWARNUNGEN;
    function $(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }

    // Zeitstempel der Schnittstelle: Sekunden (oder Millisekunden) seit 1970
    function alsDatum(t) {
        if (t == null || t === '') return null;
        var n = Number(t);
        var d = isNaN(n) ? new Date(t) : new Date(n < 1e12 ? n * 1000 : n);
        return isNaN(d) ? null : d;
    }
    function datum(t, mitUhr) {
        var d = alsDatum(t);
        if (!d) return '';
        return zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.' + d.getFullYear() +
            (mitUhr ? ' ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) : '');
    }
    function normal(s) {
        return String(s || '').toLowerCase()
            .replace(/[äÄ]/g, 'a').replace(/[öÖ]/g, 'o').replace(/[üÜ]/g, 'u').replace(/ß/g, 'ss');
    }

    // -----------------------------------------------------------------
    // Warnstufen (Reihenfolge = Rang, höchste zuerst)
    // -----------------------------------------------------------------
    var STUFEN = [
        { id: 'warnung',   feld: 'warning',              name: 'Reisewarnung',                    kurz: 'Reisewarnung',      klasse: 'extrem' },
        { id: 'teil',      feld: 'partialWarning',       name: 'Teilreisewarnung',                kurz: 'Teilreisewarnung',  klasse: 'hoch' },
        { id: 'lage',      feld: 'situationWarning',     name: 'Situationsbedingte Warnung',      kurz: 'Situationsbedingt', klasse: 'mittel' },
        { id: 'lageteil',  feld: 'situationPartWarning', name: 'Situationsbedingte Teilwarnung',  kurz: 'Situativ, teilweise', klasse: 'gering' },
        { id: 'keine',     feld: null,                   name: 'Reise- und Sicherheitshinweise',  kurz: 'Hinweise',          klasse: '' }
    ];
    function stufeVon(l) {
        for (var i = 0; i < STUFEN.length - 1; i++) if (l[STUFEN[i].feld] === true) return i;
        return STUFEN.length - 1;
    }
    function badge(rang) {
        var s = STUFEN[rang];
        return '<span class="ep-wn-schwere ep-rw-stufe ' + s.klasse + '" title="' + esc(s.name) + '">' + esc(s.kurz) + '</span>';
    }

    // -----------------------------------------------------------------
    // Abruf mit Zeitlimit und Ersatzadressen
    // -----------------------------------------------------------------
    function holeJsonVon(url) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, (K.zeitlimit || 20) * 1000) : null;
        return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (timer) clearTimeout(timer);
            if (!r.ok) { var f = new Error('HTTP ' + r.status); f.status = r.status; throw f; }
            return r.json();
        }, function (e) {
            if (timer) clearTimeout(timer);
            throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar');
        });
    }

    var apiNr = null;
    function hole(pfad) {
        var liste = K.api || [];
        var folge = liste.map(function (x, i) { return i; });
        if (apiNr !== null) folge = [apiNr].concat(folge.filter(function (i) { return i !== apiNr; }));
        var letzter = null;
        function versuch(k) {
            if (k >= folge.length) return Promise.reject(letzter || new Error('keine Schnittstelle eingestellt'));
            var i = folge[k];
            return holeJsonVon(liste[i] + pfad).then(function (d) { apiNr = i; return d; }, function (e) {
                if (e.status === 404) { apiNr = i; throw e; }
                letzter = e;
                return versuch(k + 1);
            });
        }
        return versuch(0);
    }

    // Antwort { response: { lastModified, contentList: [ids], <id>: {...}, ... } } in eine Liste umwandeln
    function eintraege(json) {
        var r = (json && json.response) || json || {};
        var ids = Array.isArray(r.contentList) ? r.contentList : Object.keys(r).filter(function (k) {
            return k !== 'lastModified' && k !== 'contentList' && r[k] && typeof r[k] === 'object';
        });
        return ids.map(function (id) {
            var l = r[id];
            if (!l || typeof l !== 'object') return null;
            l.id = String(id);
            return l;
        }).filter(Boolean);
    }

    // -----------------------------------------------------------------
    // Zustand
    // -----------------------------------------------------------------
    var laender = [];      // aufbereitete Länder
    var filterStufe = 'warn';  // 'alle', 'warn' (alle mit Warnung) oder eine Stufen-id
    var timer = null;

    function aufbereiten(l) {
        var name = l.countryName || String(l.title || '').split(':')[0] || l.id;
        return {
            id: l.id, name: name, iso2: String(l.countryCode || '').toUpperCase(), iso3: String(l.iso3CountryCode || '').toUpperCase(),
            titel: l.title || name, rang: stufeVon(l), geaendert: l.lastModified, gueltig: l.effective,
            suche: normal([name, l.title, l.countryCode, l.iso3CountryCode].join(' '))
        };
    }

    // -----------------------------------------------------------------
    // Laden
    // -----------------------------------------------------------------
    function ladeAlles() {
        $('ep-rwStand').textContent = 'wird geladen …';
        return hole('/travelwarning').then(function (json) {
            laender = eintraege(json).map(aufbereiten).filter(function (l) { return l.name; });
            if (!laender.length) throw new Error('Antwort enthält keine Länder');
            laender.sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); });
            $('ep-rwFehler').hidden = true;
            var d = new Date();
            var r = (json && json.response) || {};
            $('ep-rwStand').textContent = 'Stand ' + zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr' +
                (r.lastModified ? ' · Daten vom ' + datum(r.lastModified, true) : '');
            zeichneAlles();
            if (/diagnose/i.test(location.hash)) diagnose();
            oeffneAusAdresse();
        }, function (e) {
            $('ep-rwStand').textContent = 'nicht abrufbar (' + e.message + ')';
            $('ep-rwFehler').hidden = false;
            if (!laender.length) {
                var leer = '<div class="ep-wn-leer ep-wn-fehlertext">Nicht abrufbar (' + esc(e.message) + ').</div>';
                $('ep-rwZahlen').innerHTML = '';
                $('ep-rwMerkliste').innerHTML = '<div class="card ep-rw-voll">' + leer + '</div>';
                $('ep-rwNeu').innerHTML = leer;
                $('ep-rwListe').innerHTML = leer;
                $('ep-rwStufen').innerHTML = '';
            }
            diagnose();
        }).then(planeNeuLaden);
    }

    function planeNeuLaden() {
        if (timer) clearTimeout(timer);
        if (K.aktualisieren > 0) timer = setTimeout(function () { if (!document.hidden) ladeAlles(); else planeNeuLaden(); }, K.aktualisieren * 1000);
    }

    // -----------------------------------------------------------------
    // Darstellung
    // -----------------------------------------------------------------
    function zeichneAlles() {
        zeichneZahlen();
        zeichneMerkliste();
        zeichneNeu();
        zeichneStufen();
        zeichneListe();
    }

    function anzahl(rang) { return laender.filter(function (l) { return l.rang === rang; }).length; }

    function zeichneZahlen() {
        $('ep-rwZahlen').innerHTML = STUFEN.slice(0, 4).map(function (s, i) {
            return '<button type="button" class="card ep-rw-zahl" data-stufe="' + s.id + '">' +
                '<span class="ep-rw-zahl-wert ' + s.klasse + '">' + anzahl(i) + '</span>' +
                '<span class="ep-rw-zahl-name">' + esc(s.name) + '</span></button>';
        }).join('');
    }

    function zeile(l, mitDatum) {
        return '<li class="ep-wn-zeile"><button type="button" class="ep-wn-eintrag" data-id="' + esc(l.id) + '">' +
            badge(l.rang) +
            '<span class="ep-wn-titel"><strong>' + esc(l.name) + '</strong>' +
            (l.titel && l.titel.indexOf(':') > -1 ? '<span class="ep-rw-untertitel">' + esc(l.titel.split(':').slice(1).join(':').trim()) + '</span>' : '') + '</span>' +
            '<span class="ep-wn-meta">' + (mitDatum !== false ? 'geändert ' + esc(datum(l.geaendert)) : '') + '</span>' +
            '</button></li>';
    }

    function findeLand(code) {
        code = String(code || '').toUpperCase();
        for (var i = 0; i < laender.length; i++) {
            if (laender[i].iso2 === code || laender[i].iso3 === code || laender[i].id === code) return laender[i];
        }
        return null;
    }

    function zeichneMerkliste() {
        var liste = (K.merkliste || []);
        if (!liste.length) { $('ep-rwMerkAbschnitt').hidden = true; return; }
        $('ep-rwMerkliste').innerHTML = liste.map(function (code) {
            var l = findeLand(code);
            if (!l) return '<div class="card ep-rw-land"><div class="ep-rw-land-name">' + esc(code) + '</div><div class="ep-wn-meta">nicht in den Daten</div></div>';
            return '<button type="button" class="card ep-rw-land stufe-' + STUFEN[l.rang].id + '" data-id="' + esc(l.id) + '">' +
                '<span class="ep-rw-land-name">' + esc(l.name) + '</span>' + badge(l.rang) +
                '<span class="ep-wn-meta">geändert ' + esc(datum(l.geaendert)) + '</span></button>';
        }).join('');
    }

    function zeichneNeu() {
        var grenze = Date.now() - (K.neuTage || 7) * 86400000;
        var neu = laender.filter(function (l) { var d = alsDatum(l.geaendert); return d && d.getTime() >= grenze; })
            .sort(function (a, b) { return alsDatum(b.geaendert) - alsDatum(a.geaendert); })
            .slice(0, K.neueste || 8);
        $('ep-rwNeuTage').textContent = '(letzte ' + (K.neuTage || 7) + ' Tage)';
        $('ep-rwNeu').innerHTML = neu.length
            ? '<ul class="ep-wn-liste">' + neu.map(function (l) { return zeile(l); }).join('') + '</ul>'
            : '<div class="ep-wn-leer">Keine Änderungen in diesem Zeitraum.</div>';
    }

    function zeichneStufen() {
        var knoepfe = [{ id: 'warn', name: 'Mit Warnung', n: laender.filter(function (l) { return l.rang < 4; }).length }]
            .concat(STUFEN.map(function (s, i) { return { id: s.id, name: s.name, n: anzahl(i) }; }))
            .concat([{ id: 'alle', name: 'Alle Länder', n: laender.length }]);
        $('ep-rwStufen').innerHTML = knoepfe.map(function (k) {
            return '<button type="button" class="ep-wn-quelle' + (k.id === filterStufe ? ' aktiv' : '') + '" data-stufe="' + k.id + '" aria-pressed="' + (k.id === filterStufe) + '">' +
                esc(k.name) + '<span class="ep-wn-quelle-zahl">' + k.n + '</span></button>';
        }).join('');
    }

    function zeichneListe() {
        var q = normal($('ep-rwSuche').value).trim();
        var liste = laender.filter(function (l) {
            if (q) return l.suche.indexOf(q) > -1;   // Suche gilt immer für alle Länder
            if (filterStufe === 'alle') return true;
            if (filterStufe === 'warn') return l.rang < 4;
            return STUFEN[l.rang].id === filterStufe;
        }).sort(function (a, b) { return (a.rang - b.rang) || a.name.localeCompare(b.name, 'de'); });
        $('ep-rwTreffer').textContent = laender.length ? liste.length + ' von ' + laender.length + ' Ländern' : '';
        $('ep-rwListe').innerHTML = liste.length
            ? (q && filterStufe !== 'alle' ? '<div class="ep-wn-hinweis ep-bhf-warnung">Die Suche umfasst alle Länder, unabhängig vom gewählten Warnstatus.</div>' : '') +
              '<ul class="ep-wn-liste">' + liste.map(function (l) { return zeile(l); }).join('') + '</ul>'
            : '<div class="ep-wn-leer">Keine Länder gefunden.</div>';
    }

    // -----------------------------------------------------------------
    // Detailansicht
    // -----------------------------------------------------------------
    // Volltext der Schnittstelle (HTML) auf einfache, sichere Elemente reduzieren
    var ERLAUBT = { P: 1, BR: 1, UL: 1, OL: 1, LI: 1, STRONG: 1, B: 1, EM: 1, I: 1, A: 1, H2: 'h4', H3: 'h4', H4: 'h5', H5: 'h5', H6: 'h5',
                    TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, TD: 1, TH: 1, BLOCKQUOTE: 1 };
    var WEG = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, IMG: 1, SVG: 1, FORM: 1, INPUT: 1, BUTTON: 1, NOSCRIPT: 1, LINK: 1, META: 1 };
    function sichererText(html) {
        var doc;
        try { doc = new DOMParser().parseFromString('<div>' + String(html || '') + '</div>', 'text/html'); } catch (e) { return '<p>' + esc(html) + '</p>'; }
        function knoten(n) {
            if (n.nodeType === 3) return esc(n.nodeValue);
            if (n.nodeType !== 1) return '';
            var tag = n.tagName.toUpperCase();
            if (WEG[tag]) return '';
            var innen = Array.prototype.map.call(n.childNodes, knoten).join('');
            var ziel = ERLAUBT[tag];
            if (!ziel) return tag === 'DIV' || tag === 'SECTION' ? innen + ' ' : innen;
            var t = ziel === 1 ? tag.toLowerCase() : ziel;
            if (t === 'a') {
                var href = String(n.getAttribute('href') || '').trim();
                if (/^\//.test(href)) href = 'https://www.auswaertiges-amt.de' + href;
                if (!/^(https?:|mailto:)/i.test(href)) return innen;
                return '<a class="doc-link" href="' + esc(href) + '" target="_blank" rel="noopener">' + innen + '</a>';
            }
            if (t === 'br') return '<br>';
            return '<' + t + '>' + innen + '</' + t + '>';
        }
        return knoten(doc.body.firstChild || doc.body);
    }

    var detailNr = 0;
    function oeffne(id) {
        var l = laender.filter(function (x) { return x.id === String(id); })[0];
        if (!l) return;
        var nr = ++detailNr;
        $('ep-rwDetail').hidden = false;
        document.body.classList.add('ep-wn-offen');
        var kopf = '<div class="ep-wn-detail-kopf">' + badge(l.rang) + '<h3>' + esc(l.titel) + '</h3></div>' +
            '<dl class="ep-wn-daten">' +
            '<div><dt>Warnstatus</dt><dd>' + esc(STUFEN[l.rang].name) + '</dd></div>' +
            (l.gueltig ? '<div><dt>Gültig seit</dt><dd>' + esc(datum(l.gueltig, true)) + '</dd></div>' : '') +
            (l.geaendert ? '<div><dt>Zuletzt geändert</dt><dd>' + esc(datum(l.geaendert, true)) + '</dd></div>' : '') +
            (l.iso2 ? '<div><dt>Ländercode</dt><dd>' + esc(l.iso2 + (l.iso3 ? ' / ' + l.iso3 : '')) + '</dd></div>' : '') +
            '</dl>';
        $('ep-rwDetailInhalt').innerHTML = kopf + '<div class="ep-wn-leer">Volltext wird geladen …</div>';
        $('ep-rwDetailSchliessen').focus();
        hole('/travelwarning/' + encodeURIComponent(l.id)).then(function (json) {
            if (nr !== detailNr) return;
            var e = eintraege(json).filter(function (x) { return x.id === l.id; })[0] || eintraege(json)[0] || {};
            $('ep-rwDetailInhalt').innerHTML = kopf +
                (e.content ? '<div class="ep-rw-text">' + sichererText(e.content) + '</div>' : '<div class="ep-wn-leer">Kein Volltext vorhanden.</div>') +
                '<div class="ep-rw-quelle">Quelle: Auswärtiges Amt, Reise- und Sicherheitshinweise (ohne Gewähr). ' +
                '<a class="doc-link" href="' + esc(K.webseite) + '" target="_blank" rel="noopener">auswaertiges-amt.de</a></div>';
        }, function (err) {
            if (nr !== detailNr) return;
            $('ep-rwDetailInhalt').innerHTML = kopf + '<div class="ep-wn-hinweis ep-bhf-warnung">Der Volltext ist nicht abrufbar (' + esc(err.message) + '). ' +
                'Die Hinweise stehen auch auf <a class="doc-link" href="' + esc(K.webseite) + '" target="_blank" rel="noopener">auswaertiges-amt.de</a>.</div>';
        });
    }

    function schliesse() {
        detailNr++;
        $('ep-rwDetail').hidden = true;
        document.body.classList.remove('ep-wn-offen');
    }

    var adresseGeoeffnet = false;
    function oeffneAusAdresse() {
        if (adresseGeoeffnet) return;
        adresseGeoeffnet = true;
        var m = location.search.match(/[?&]land=([^&#]+)/i);
        var l = m && findeLand(decodeURIComponent(m[1]));
        if (l) oeffne(l.id);
    }

    // -----------------------------------------------------------------
    // Diagnose: Firewall/Proxy oder CORS? (wie warnungen.html)
    // -----------------------------------------------------------------
    var diagnoseLaeuft = false;
    function diagnose() {
        if (diagnoseLaeuft) return;
        diagnoseLaeuft = true;
        var box = $('ep-rwDiagnose');
        box.hidden = false;
        box.innerHTML = '<strong>Diagnose</strong> wird ausgeführt …';
        var pfad = '/travelwarning';
        function mitZeit(p) {
            var t0 = Date.now();
            return p.then(function (r) { return { ok: true, r: r, ms: Date.now() - t0 }; },
                          function (e) { return { ok: false, fehler: (e && (e.name + ': ' + e.message)) || 'Fehler', ms: Date.now() - t0 }; });
        }
        Promise.all((K.api || []).map(function (basis) {
            return mitZeit(fetch(basis + pfad, { cache: 'no-store' })).then(function (a) {
                if (a.ok) return { basis: basis, stufe: a.r.ok ? 'ok' : 'http', text: a.r.ok ? 'erreichbar, Daten lesbar' : 'Server antwortet mit HTTP ' + a.r.status };
                return mitZeit(fetch(basis + pfad, { cache: 'no-store', mode: 'no-cors' })).then(function (b) {
                    if (b.ok) return { basis: basis, stufe: 'cors', text: 'Server erreichbar, aber der Browser sperrt die Antwort (CORS). Meldung: ' + a.fehler };
                    return { basis: basis, stufe: 'netz', text: 'nicht erreichbar nach ' + Math.round(b.ms / 100) / 10 + ' s (Firewall, Proxy oder Adresse gesperrt). Meldung: ' + b.fehler };
                });
            });
        })).then(function (erg) {
            diagnoseLaeuft = false;
            var farbe = { ok: '#166534', http: '#92400e', cors: '#92400e', netz: '#b91c1c' };
            var html = '<strong>Diagnose der Schnittstelle</strong> (Seite: ' + esc(location.protocol + '//' + location.host) + ')' +
                '<ul>' + erg.map(function (x) {
                    return '<li><a class="doc-link" href="' + esc(x.basis + pfad) + '" target="_blank" rel="noopener">' + esc(x.basis + pfad) + '</a>: ' +
                        '<span style="color:' + farbe[x.stufe] + '">' + esc(x.text) + '</span></li>';
                }).join('') + '</ul>';
            var stufen = erg.map(function (x) { return x.stufe; });
            if (stufen.indexOf('ok') > -1) html += 'Mindestens eine Adresse funktioniert.';
            else if (stufen.indexOf('cors') > -1) html += '<b>Ergebnis:</b> Der Server ist erreichbar, der Browser darf die Antwort aber nicht lesen (CORS). Abhilfe: Abruf über einen eigenen Proxy bzw. eine Zwischenablage der Daten.';
            else html += '<b>Ergebnis:</b> Kein Server erreichbar. Vermutlich sperren Firewall oder Proxy des Dienstnetzes diese Adresse. ' +
                'Test: Link oben anklicken. Öffnet er sich im Browser auch nicht, ist die Adresse im Dienstnetz gesperrt.';
            box.innerHTML = html;
        });
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function navAktiv() {
        var nav = $('ep-mainNav');
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
            if (/(^|\/)reisewarnungen\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
        });
    }

    function setzeFilter(id) {
        filterStufe = id;
        $('ep-rwSuche').value = '';
        zeichneStufen();
        zeichneListe();
    }

    function start() {
        if (!$('ep-rwListe')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); navAktiv(); }
        $('ep-rwNeuLaden').addEventListener('click', ladeAlles);
        $('ep-rwSuche').addEventListener('input', zeichneListe);
        $('ep-rwStufen').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-stufe]') : null;
            if (b) setzeFilter(b.getAttribute('data-stufe'));
        });
        $('ep-rwZahlen').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-stufe]') : null;
            if (!b) return;
            setzeFilter(b.getAttribute('data-stufe'));
            $('ep-rwListeAbschnitt').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        document.addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-id]') : null;
            if (b && !$('ep-rwDetail').contains(b)) oeffne(b.getAttribute('data-id'));
        });
        $('ep-rwDetailSchliessen').addEventListener('click', schliesse);
        $('ep-rwDetail').querySelector('.ep-wn-detail-hintergrund').addEventListener('click', schliesse);
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('ep-rwDetail').hidden) schliesse(); });
        ladeAlles();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
