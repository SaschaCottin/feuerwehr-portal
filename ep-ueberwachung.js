/*
 * ep-ueberwachung.js – Seitenüberwachung (ueberwachung.html)
 *
 * Einbindung im <head> von ueberwachung.html NACH ep-sp-listen.js und ep-menue.js.
 *
 * Die Überwachung selbst läuft im Cloudflare-Worker "seiten-monitor" (werkzeuge/seiten-monitor), auch wenn
 * das Portal nicht geöffnet ist. Diese Seite zeigt die Ergebnisse (neueste oben) und dient zum Eintragen,
 * Ändern, Löschen und Sofortprüfen. Dafür ist das Kennwort des Workers nötig; es bleibt nur bis zum
 * Schließen des Browser-Tabs gespeichert.
 *
 * Gelesene Ergebnisse werden ausgeblendet (Klick auf die Überschrift, ✓ oder "Alle als gelesen markieren").
 * Das merkt sich nur der jeweilige Browser; "Gelesene anzeigen" holt sie zurück.
 *
 * Im Dashboard (dashboard.html, Feld ep-dbUeberwachung) erscheinen die neuesten Ergebnisse; dort NACH
 * ep-dashboard.js einbinden.
 */

// =====================================================================
// KONFIGURATION
// =====================================================================
var EP_UEBERWACHUNG = {
    // Adresse des Workers (ohne Schrägstrich am Ende)
    api: 'https://seiten-monitor.sascha-cottin.workers.dev',
    // Abstände in Minuten (müssen zu INTERVALLE in worker.js passen), 0 = nur bei Bedarf
    intervalle: [[30, 'alle 30 Minuten'], [60, 'jede Stunde'], [180, 'alle 3 Stunden'], [360, 'alle 6 Stunden'], [720, 'alle 12 Stunden'], [1440, 'einmal am Tag'], [0, 'nur bei Bedarf']],
    standard: 180,
    // Anzeige automatisch neu laden, in Sekunden
    aktualisieren: 300,
    // So viele Ergebnisse zunächst zeigen
    zeilen: 40,
    // So viele Ergebnisse im Dashboard
    dashboard: 50
};

(function () {
    'use strict';

    var K = window.EP_UEBERWACHUNG, MODI = { artikel: 'Neue Artikel', text: 'Textänderungen' };
    var KENNWORT = 'ep-ueberwachung-kennwort', GESEHEN = 'ep-ueberwachung-gesehen';
    var daten = null, fehler = '', zeilen = K.zeilen, filter = { seite: '', text: '' }, laeuft = {}, zuletzt = 0;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function zeit(ms) {
        if (!ms) return '–';
        var d = new Date(ms), h = new Date(), uhr = zwei(d.getHours()) + ':' + zwei(d.getMinutes()) + ' Uhr';
        var tage = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(h.getFullYear(), h.getMonth(), h.getDate())) / 864e5);
        return (tage === 0 ? 'heute' : tage === -1 ? 'gestern' : tage === 1 ? 'morgen' : zwei(d.getDate()) + '.' + zwei(d.getMonth() + 1) + '.' + d.getFullYear()) + ' ' + uhr;
    }
    function link(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }
    function lies(sp, k) { try { return sp().getItem(k); } catch (e) { return null; } }
    function merke(sp, k, w) { try { if (w === null) sp().removeItem(k); else sp().setItem(k, w); } catch (e) { /* gesperrt */ } }
    function sitzung() { return window.sessionStorage; }
    function dauerhaft() { return window.localStorage; }
    function kennwort() { return lies(sitzung, KENNWORT) || ''; }

    function rufe(art, pfad, inhalt, kw) {
        var kopf = {};
        if (art !== 'GET') kopf.Authorization = 'Bearer ' + encodeURIComponent(kw || kennwort());
        if (inhalt) kopf['Content-Type'] = 'application/json';
        return fetch(K.api + pfad, { method: art, headers: kopf, cache: 'no-store', body: inhalt ? JSON.stringify(inhalt) : undefined }).then(function (r) {
            return r.json().then(null, function () { return {}; }).then(function (d) {
                if (r.ok) return d;
                if (r.status === 401) { merke(sitzung, KENNWORT, null); zeichneZugang(); zeichneSeiten(); }
                throw new Error(d.fehler || 'HTTP ' + r.status);
            });
        }, function () { throw new Error('Der Überwachungsdienst ist nicht erreichbar.'); });
    }

    // -----------------------------------------------------------------
    // Gelesen (nur in diesem Browser gespeichert, gemeinsam für Überwachungsseite und Dashboard)
    // -----------------------------------------------------------------
    var GELESEN = 'ep-ueberwachung-gelesen', ZEIGEN = 'ep-ueberwachung-gelesene-zeigen';
    var gelesen = {}, zeigeGelesene = false;
    function liesGelesen() {
        gelesen = {};
        try { JSON.parse(lies(dauerhaft, GELESEN) || '[]').forEach(function (id) { gelesen[id] = true; }); } catch (e) { /* unlesbar: neu beginnen */ }
        zeigeGelesene = lies(dauerhaft, ZEIGEN) === 'ja';
    }
    function setzeGelesen(ids, ja) {
        liesGelesen();   // Stand anderer Tabs übernehmen
        ids.forEach(function (id) { if (ja) gelesen[id] = true; else delete gelesen[id]; });
        // nur merken, was der Dienst noch liefert
        var da = {};
        daten.meldungen.forEach(function (m) { da[m.id] = true; });
        merke(dauerhaft, GELESEN, JSON.stringify(Object.keys(gelesen).filter(function (id) { return da[id]; }).map(Number)));
        zeichneListen();
    }
    function offen(liste) { return liste.filter(function (m) { return !gelesen[m.id]; }); }
    function zeichneListen() { if ($('ep-ueListe')) zeichneErgebnisse(); zeichneDashboard(); }
    function haken(m) {
        var g = !!gelesen[m.id], t = g ? 'Als ungelesen markieren' : 'Als gelesen markieren';
        return '<button type="button" class="ep-ue-haken" data-ue-haken="' + m.id + '" aria-pressed="' + g + '" title="' + t + '" aria-label="' + t + ': ' + esc(m.titel) + '">' + (g ? '↺' : '✓') + '</button>';
    }
    // Bedienzeile über der Liste
    function gelesenLeiste(liste) {
        var n = offen(liste).length, g = liste.length - n;
        return '<span>' + n + ' ungelesen' + (g ? ', ' + g + ' gelesen' : '') + '</span>' +
            '<button type="button" data-ue-alle' + (n ? '' : ' disabled') + '>Alle als gelesen markieren</button>' +
            '<button type="button" data-ue-zeigen aria-pressed="' + zeigeGelesene + '"' + (g || zeigeGelesene ? '' : ' disabled') + '>' + (zeigeGelesene ? 'Gelesene ausblenden' : 'Gelesene anzeigen') + '</button>';
    }
    function gelesenBedienung() {
        liesGelesen();
        function artikelKlick(e) {
            var a = e.target.closest && e.target.closest('a[data-ue-id]');
            // erst nach dem Öffnen neu zeichnen
            if (a && (e.type === 'click' || e.button === 1)) setTimeout(function () { setzeGelesen([+a.getAttribute('data-ue-id')], true); }, 150);
        }
        document.addEventListener('click', artikelKlick);
        document.addEventListener('auxclick', artikelKlick);
        document.addEventListener('click', function (e) {
            var k = e.target.closest && e.target.closest('[data-ue-haken],[data-ue-alle],[data-ue-zeigen]');
            if (!k || !daten) return;
            if (k.hasAttribute('data-ue-haken')) { var id = +k.getAttribute('data-ue-haken'); setzeGelesen([id], !gelesen[id]); }
            else if (k.hasAttribute('data-ue-alle')) setzeGelesen(($('ep-ueListe') ? gefiltert() : daten.meldungen).map(function (m) { return m.id; }), true);
            else { zeigeGelesene = !zeigeGelesene; merke(dauerhaft, ZEIGEN, zeigeGelesene ? 'ja' : null); zeichneListen(); }
        });
        // Änderung in einem anderen Tab
        window.addEventListener('storage', function (e) { if (e.key === GELESEN || e.key === ZEIGEN) { liesGelesen(); if (daten) zeichneListen(); } });
    }

    // -----------------------------------------------------------------
    // Ergebnisse
    // -----------------------------------------------------------------
    function name(id) {
        var s = (daten.seiten || []).filter(function (x) { return x.id === id; })[0];
        return s ? s.name : 'Seite';
    }
    function abschnitte(liste, klasse, wort) {
        return (liste || []).map(function (z) { return '<li class="' + klasse + '"><b>' + wort + '</b> ' + esc(z) + '</li>'; }).join('');
    }
    function zeile(m) {
        var u = link(m.url), t = m.text;
        return '<li class="ep-wn-zeile ep-nr-zeile' + (gelesen[m.id] ? ' ep-ue-gelesen' : '') + '">' + haken(m) + '<div class="ep-nr-kopf">' +
            '<span class="ep-rg-kat ep-ue-' + (m.art === 'text' ? 'text' : 'artikel') + '">' + (m.art === 'text' ? 'Textänderung' : 'Neuer Artikel') + '</span>' +
            '<span class="ep-nr-dach">' + esc(name(m.seite)) + '</span>' +
            (zuletzt && m.zeit > zuletzt ? '<span class="ep-nr-eil ep-rg-neu">neu</span>' : '') + '</div>' +
            '<div class="ep-nr-titel">' + (u ? '<a href="' + esc(u) + '" data-ue-id="' + m.id + '" target="_blank" rel="noopener noreferrer">' + esc(m.titel) + '</a>' : esc(m.titel)) + '</div>' +
            (t ? '<ul class="ep-ue-aenderung">' + abschnitte(t.neu, 'plus', 'Neu:') + abschnitte(t.weg, 'minus', 'Entfallen:') +
                (t.mehr ? '<li>und ' + (+t.mehr) + ' weitere Abschnitte</li>' : '') + '</ul>' : '') +
            '<div class="ep-wn-meta">entdeckt ' + esc(zeit(m.zeit)) + '</div></li>';
    }
    function gefiltert() {
        var wort = filter.text.toLowerCase();
        return daten.meldungen.filter(function (m) {
            return (!filter.seite || String(m.seite) === filter.seite) &&
                (!wort || (m.titel + ' ' + name(m.seite) + ' ' + (m.text ? (m.text.neu || []).concat(m.text.weg || []).join(' ') : '')).toLowerCase().indexOf(wort) > -1);
        });
    }
    function zeichneErgebnisse() {
        var box = $('ep-ueListe');
        if (!daten) { box.innerHTML = '<div class="empty-message">' + (fehler ? 'Keine Ergebnisse abrufbar.' : 'Wird geladen …') + '</div>'; $('ep-ueTreffer').textContent = ''; return; }
        var alle = gefiltert(), liste = zeigeGelesene ? alle : offen(alle);
        var leiste = $('ep-ueGelesen');
        if (!leiste) {   // ältere Fassung der Seite aus dem Zwischenspeicher des Browsers
            leiste = document.createElement('div');
            leiste.id = 'ep-ueGelesen'; leiste.className = 'ep-ue-gelesenleiste';
            box.parentNode.insertBefore(leiste, box);
        }
        leiste.innerHTML = alle.length ? gelesenLeiste(alle) : '';
        $('ep-ueTreffer').textContent = liste.length ? '(' + liste.length + ')' : '';
        if (!liste.length) {
            box.innerHTML = '<div class="empty-message">' + (!daten.seiten.length ? 'Noch keine Seite eingetragen.' :
                alle.length ? 'Alles gelesen.' :
                daten.meldungen.length ? 'Kein Ergebnis passt zum Filter.' : 'Noch nichts Neues. Gemeldet wird, was nach dem Eintragen einer Seite hinzukommt.') + '</div>';
            return;
        }
        box.innerHTML = '<ul class="ep-wn-liste">' + liste.slice(0, zeilen).map(zeile).join('') + '</ul>' +
            (liste.length > zeilen ? '<button type="button" class="ep-bhf-knopf ep-nr-mehr" id="ep-ueMehr">' + (liste.length - zeilen) + ' weitere anzeigen</button>' : '');
    }

    // -----------------------------------------------------------------
    // Überwachte Seiten
    // -----------------------------------------------------------------
    function auswahl(liste, wert) {
        return liste.map(function (x) { return '<option value="' + x[0] + '"' + (String(x[0]) === String(wert) ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('');
    }
    var MODUSLISTE = Object.keys(MODI).map(function (k) { return [k, MODI[k]]; });
    function text(liste, wert) { return (liste.filter(function (x) { return String(x[0]) === String(wert); })[0] || ['', wert])[1]; }

    function zeichneSeiten() {
        var box = $('ep-ueSeiten'), darf = !!kennwort();
        if (!daten) { box.innerHTML = '<div class="empty-message">' + (fehler ? 'Keine Seiten abrufbar.' : 'Wird geladen …') + '</div>'; return; }
        if (!daten.seiten.length) { box.innerHTML = '<div class="empty-message">Noch keine Seite eingetragen.</div>'; return; }
        box.innerHTML = daten.seiten.map(function (s) {
            var u = link(s.url), l = laeuft[s.id];
            return '<div class="ep-ue-seite" data-id="' + s.id + '"><div class="ep-ue-daten"><b>' + esc(s.name) + '</b>' +
                '<a class="doc-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.url) + '</a>' +
                '<span class="ep-wn-meta">Geprüft: ' + esc(zeit(s.geprueft)) + ' · Nächste: ' + (s.intervall ? esc(zeit(s.naechste)) : 'bei Bedarf') +
                (s.geaendert ? ' · Zuletzt Neues: ' + esc(zeit(s.geaendert)) : '') + (s.info ? ' · ' + esc(s.info) : '') + '</span>' +
                (s.fehler ? '<span class="ep-ue-fehler">' + esc(s.fehler) + '</span>' : '') + '</div>' +
                '<div class="ep-ue-aktion">' + (darf ?
                    '<select class="search-input" data-feld="modus" aria-label="Art der Überwachung für ' + esc(s.name) + '"' + (l ? ' disabled' : '') + '>' + auswahl(MODUSLISTE, s.modus) + '</select>' +
                    '<select class="search-input" data-feld="intervall" aria-label="Abstand für ' + esc(s.name) + '"' + (l ? ' disabled' : '') + '>' + auswahl(K.intervalle, s.intervall) + '</select>' +
                    '<button type="button" class="ep-bhf-knopf" data-tat="pruefen"' + (l ? ' disabled' : '') + '>' + (l ? 'Läuft …' : 'Jetzt prüfen') + '</button>' +
                    '<button type="button" class="ep-bhf-knopf" data-tat="loeschen"' + (l ? ' disabled' : '') + '>Löschen</button>'
                    : '<span class="ep-lb-status">' + esc(MODI[s.modus]) + '</span><span class="ep-lb-status">' + esc(text(K.intervalle, s.intervall)) + '</span>') +
                '</div></div>';
        }).join('');
    }
    function zeichneFilter() {
        $('ep-ueFilter').innerHTML = '<option value="">Alle Seiten</option>' + auswahl(((daten && daten.seiten) || []).map(function (s) { return [s.id, s.name]; }), filter.seite);
    }
    function zeichneZugang() {
        var darf = !!kennwort();
        $('ep-ueAnmelden').hidden = darf;
        $('ep-ueNeu').hidden = !darf;
        $('ep-ueAbmelden').hidden = !darf;
    }
    function hinweis(t, gut) {
        $('ep-ueHinweis').innerHTML = t ? '<div class="ep-wn-hinweis ' + (gut ? 'ep-ue-gut' : 'ep-bhf-warnung') + '">' + esc(t) + '</div>' : '';
    }

    // -----------------------------------------------------------------
    // Laden
    // -----------------------------------------------------------------
    function lade() {
        return rufe('GET', '/api/status').then(function (d) {
            daten = { seiten: d.seiten || [], meldungen: d.meldungen || [] };
            if (filter.seite && !daten.seiten.some(function (s) { return String(s.id) === filter.seite; })) filter.seite = '';
            fehler = '';
            $('ep-ueStand').textContent = 'Stand ' + zeit(Date.now()).replace('heute ', '');
            if (daten.meldungen.length) merke(dauerhaft, GESEHEN, String(daten.meldungen[0].zeit));
        }, function (e) {
            fehler = e.message;
            $('ep-ueStand').textContent = 'nicht erreichbar';
        }).then(function () {
            $('ep-ueDienst').innerHTML = fehler ? '<div class="ep-wn-hinweis ep-bhf-warnung">' + esc(fehler) + ' Falls der Worker noch nicht eingerichtet ist: Anleitung in werkzeuge/seiten-monitor/ANLEITUNG.md.</div>' : '';
            // eine gerade geöffnete Auswahl nicht unter der Hand neu zeichnen
            if (!$('ep-ueSeiten').contains(document.activeElement) || document.activeElement.disabled) zeichneSeiten();
            zeichneFilter(); zeichneErgebnisse();
        });
    }
    // Vorgang an einer Seite ausführen und danach alles neu laden
    function fuehreAus(id, versprechen, meldung) {
        laeuft[id] = true; hinweis(''); zeichneSeiten();
        return versprechen.then(function (d) { hinweis(meldung(d), !(d.seite && d.seite.fehler)); }, function (e) { hinweis(e.message); })
            .then(function () { delete laeuft[id]; return lade(); }).then(zeichneSeiten);
    }

    // -----------------------------------------------------------------
    // Start
    // -----------------------------------------------------------------
    function start() {
        if (!$('ep-ueListe')) return;
        if (typeof renderNav === 'function') {
            renderNav('ep-mainNav');
            Array.prototype.forEach.call($('ep-mainNav').querySelectorAll('a'), function (a) {
                if (/(^|\/)ueberwachung\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
            });
        }
        zuletzt = +lies(dauerhaft, GESEHEN) || 0;
        $('ep-ueModus').innerHTML = auswahl(MODUSLISTE, 'artikel');
        $('ep-ueIntervall').innerHTML = auswahl(K.intervalle, K.standard);
        zeichneZugang(); zeichneFilter(); zeichneSeiten(); zeichneErgebnisse();

        $('ep-ueAnmelden').addEventListener('submit', function (e) {
            e.preventDefault();
            var feld = $('ep-ueKennwort'), kw = feld.value;
            if (!kw) return;
            rufe('POST', '/api/anmelden', null, kw).then(function () {
                merke(sitzung, KENNWORT, kw); feld.value = ''; hinweis(''); zeichneZugang(); zeichneSeiten(); $('ep-ueUrl').focus();
            }, function (f) { hinweis(f.message); });
        });
        $('ep-ueAbmelden').addEventListener('click', function () { merke(sitzung, KENNWORT, null); hinweis(''); zeichneZugang(); zeichneSeiten(); });

        $('ep-ueNeu').addEventListener('submit', function (e) {
            e.preventDefault();
            var url = $('ep-ueUrl').value.trim(), knopf = $('ep-ueEintragen');
            if (!url) return;
            if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'https://' + url;
            knopf.disabled = true; knopf.textContent = 'Wird geprüft …'; hinweis('');
            rufe('POST', '/api/seiten', { url: url, name: $('ep-ueName').value.trim(), modus: $('ep-ueModus').value, intervall: +$('ep-ueIntervall').value }).then(function (d) {
                var s = d.seite || {};
                if (s.fehler) hinweis('„' + s.name + '“ ist eingetragen, die erste Prüfung ist aber fehlgeschlagen: ' + s.fehler);
                else hinweis('„' + s.name + '“ wird überwacht (' + s.info + ' erfasst). Gemeldet wird, was ab jetzt neu ist.', true);
                $('ep-ueUrl').value = ''; $('ep-ueName').value = '';
                return lade();
            }, function (f) { hinweis(f.message); }).then(function () { knopf.disabled = false; knopf.textContent = 'Überwachen'; });
        });

        function seiteZu(el) {
            var k = el.closest('[data-id]'), id = k && +k.getAttribute('data-id');
            return (daten ? daten.seiten : []).filter(function (s) { return s.id === id; })[0];
        }
        $('ep-ueSeiten').addEventListener('click', function (e) {
            var b = e.target.closest('[data-tat]'), s = b && seiteZu(b);
            if (!s) return;
            if (b.getAttribute('data-tat') === 'loeschen') {
                if (confirm('„' + s.name + '“ nicht mehr überwachen? Auch die bisherigen Ergebnisse dieser Seite werden gelöscht.'))
                    fuehreAus(s.id, rufe('DELETE', '/api/seiten/' + s.id), function () { return '„' + s.name + '“ wurde gelöscht.'; });
                return;
            }
            fuehreAus(s.id, rufe('POST', '/api/seiten/' + s.id + '/pruefen'), function (d) {
                return '„' + s.name + '“: ' + (d.seite.fehler ? d.seite.fehler : d.neu ? d.neu + (d.neu === 1 ? ' neues Ergebnis.' : ' neue Ergebnisse.') : 'nichts Neues.');
            });
        });
        $('ep-ueSeiten').addEventListener('change', function (e) {
            var feld = e.target.getAttribute('data-feld'), s = feld && seiteZu(e.target), d = {};
            if (!s) return;
            d[feld] = feld === 'intervall' ? +e.target.value : e.target.value;
            fuehreAus(s.id, rufe('PUT', '/api/seiten/' + s.id, d), function (r) {
                return '„' + s.name + '“: ' + (r.seite.fehler && feld === 'modus' ? r.seite.fehler : MODI[r.seite.modus] + ', ' + text(K.intervalle, r.seite.intervall) + '.');
            });
        });

        $('ep-ueFilter').addEventListener('change', function () { filter.seite = this.value; zeilen = K.zeilen; zeichneErgebnisse(); });
        $('ep-ueSuche').addEventListener('input', function () { filter.text = this.value.trim(); zeilen = K.zeilen; zeichneErgebnisse(); });
        $('ep-ueListe').addEventListener('click', function (e) { if (e.target.id === 'ep-ueMehr') { zeilen += K.zeilen; zeichneErgebnisse(); } });
        $('ep-ueNeuLaden').addEventListener('click', lade);

        lade();
        setInterval(function () { if (!document.hidden) lade(); }, Math.max(K.aktualisieren, 60) * 1000);
    }

    // Knöpfe mit data-ue-vollbild="<id>": nur diesen Bereich bildschirmfüllend zeigen, zurück mit Knopf oder Esc
    function vollbild() {
        var offen = null, knopf = null;
        function zu() {
            if (!offen) return;
            offen.classList.remove('ep-ue-voll'); knopf.textContent = knopf.getAttribute('data-text'); knopf.setAttribute('aria-pressed', 'false');
            offen = knopf = null;
        }
        document.addEventListener('click', function (e) {
            var k = e.target.closest && e.target.closest('[data-ue-vollbild]');
            if (!k) return;
            if (offen) { if (document.fullscreenElement === offen) document.exitFullscreen(); zu(); return; }
            offen = $(k.getAttribute('data-ue-vollbild')); knopf = k;
            k.setAttribute('data-text', k.textContent); k.textContent = '✕ Schließen'; k.setAttribute('aria-pressed', 'true');
            offen.classList.add('ep-ue-voll');
            // ohne echte Vollbildfunktion (z. B. iPhone) füllt der Bereich wenigstens das Browserfenster
            if (offen.requestFullscreen) offen.requestFullscreen().catch(function () {});
        });
        document.addEventListener('fullscreenchange', function () { if (document.fullscreenElement !== offen) zu(); });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape') zu(); });
    }

    // Feld im Dashboard: neueste Ergebnisse, wird mit dem Dashboard aktualisiert
    function zeichneDashboard() {
        var box = $('ep-dbUeberwachung');
        if (!box || !daten) return;
        var alle = daten.meldungen, liste = (zeigeGelesene ? alle : offen(alle)).slice(0, K.dashboard);
        box.innerHTML = (alle.length ? '<div class="ep-ue-gelesenleiste">' + gelesenLeiste(alle) + '</div>' : '') +
            (liste.length ? '<ul class="ep-db-liste">' + liste.map(function (m) {
                var u = link(m.url);
                return '<li' + (gelesen[m.id] ? ' class="ep-ue-gelesen"' : '') + '>' + haken(m) + (u ? '<a href="' + esc(u) + '" data-ue-id="' + m.id + '" target="_blank" rel="noopener noreferrer">' : '') + '<b>' + esc(m.titel) + '</b>' + (u ? '</a>' : '') +
                    '<span class="ep-wn-meta"> · ' + esc(name(m.seite)) + ' · ' + esc(zeit(m.zeit)) + '</span></li>';
            }).join('') + '</ul>' : '<div class="ep-db-leer">' + (alle.length ? 'Alles gelesen.' : daten.seiten.length ? 'Noch nichts Neues auf ' + daten.seiten.length + ' überwachten Seiten.' : 'Noch keine Seite eingetragen.') + '</div>');
    }
    function dashboard() {
        var B = window.epDb, box = $('ep-dbUeberwachung');
        if (!B || !box) return;
        B.zusatz.push(function () {
            return rufe('GET', '/api/status').then(function (d) {
                daten = { seiten: d.seiten || [], meldungen: d.meldungen || [] };
                zeichneDashboard();
            }, function () { box.innerHTML = '<div class="ep-db-leer">Überwachung nicht abrufbar.</div>'; });
        });
    }
    (function () {
        // vor dem Start des Dashboards anmelden, sobald das Feld vorhanden ist
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dashboard, true); else dashboard();
        vollbild();
        gelesenBedienung();
    })();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
