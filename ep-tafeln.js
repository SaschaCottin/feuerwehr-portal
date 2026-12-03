/*
 * ep-tafeln.js – mehrere Abfahrts-/Ankunftstafeln auf einer Seite (tafeln.html)
 *
 * Einbindung im <head> von tafeln.html NACH ep-bahnhoefe.js:
 *     <script src="ep-bahnhoefe.js"></script>
 *     <script src="ep-tafeln.js"></script>
 *
 * Auswahl der Bahnhöfe:
 *   - ohne Parameter: die Favoriten (Stern auf der Bahnhofsseite, im Browser gespeichert)
 *   - tafeln.html?b=KKO,FMZ,STR   eigene Auswahl (RL100, EVA-Nummer oder Name, mit Komma getrennt)
 * Bahnhöfe lassen sich auf der Seite hinzufügen, entfernen und als Favoriten übernehmen.
 * Die Tafeln laden sich alle 60 Sekunden neu (Einstellung "aktualisieren" in ep-bahnhoefe.js).
 * Höchstens MAX_TAFELN Bahnhöfe; bei mehr Favoriten werden die ersten angezeigt.
 * Vollbild: nur die Tafeln, bildschirmfüllend angeordnet, mit Uhr (Esc beendet).
 */
(function () {
    'use strict';

    var K = window.EP_BAHNHOF || {};
    var B = window.epBahnhof;
    if (!B) { console.error('ep-tafeln.js: ep-bahnhoefe.js muss vorher eingebunden sein.'); return; }
    var norm = B.norm, esc = B.esc;
    function $(id) { return document.getElementById(id); }

    var bahnhoefe = [];
    var auswahl = [];               // [{ k, n, r, eva }]
    var ausFavoriten = true;
    var ansicht = B.speicherLies('ep-tafeln-ansicht') || 'abfahrt';
    var zeilenZahl = +(B.speicherLies('ep-tafeln-zeilen') || 8);
    var minuten = 120;
    var timer = null, lauf = 0;
    var daten = {};                 // k -> { tafeln | fehler }
    var MAX_TAFELN = 10;
    var vollbild = false, uhrTimer = null;
    var mehrFavoriten = 0;          // Favoriten über MAX_TAFELN hinaus (nicht angezeigt)

    function parameterListe() {
        var m = location.search.match(/[?&]b=([^&#]*)/);
        if (!m) return null;
        var t = m[1];
        try { t = decodeURIComponent(t.replace(/\+/g, ' ')); } catch (e) { /* roh */ }
        return t.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    }

    function setzeAdresse() {
        var ziel = location.pathname + (ausFavoriten ? '' : '?b=' + auswahl.map(function (a) { return encodeURIComponent(a.r || a.k); }).join(','));
        try { history.replaceState(null, '', ziel); } catch (e) { /* file:// in manchen Browsern */ }
    }

    function findeBahnhof(wert) {
        var n = norm(wert), z = String(wert).replace(/\D/g, '');
        return bahnhoefe.filter(function (b) { return norm(b.rl100) === n; })[0] ||
               bahnhoefe.filter(function (b) { return b.eva && b.eva === z && z.length >= 6; })[0] ||
               bahnhoefe.filter(function (b) { return norm(b.name) === n; })[0] || null;
    }

    // Eintrag aus Favorit oder Eingabe bilden; EVA aus der Liste, sonst bei der DB nachschlagen
    function eintrag(k, name, rl100) {
        var b = findeBahnhof(rl100 || k) || findeBahnhof(name || k);
        return { k: b ? (b.rl100 || b.eva || b.name) : k, n: b ? b.name : (name || k), r: b ? b.rl100 : (rl100 || ''), eva: b ? b.eva : '' };
    }

    function ermittleEva(a) {
        if (a.eva) return Promise.resolve(a.eva);
        if (/^\d{7}$/.test(a.k)) return Promise.resolve(a.k);
        var begriff = a.r || a.n || a.k;
        return B.stationSuchen(begriff.split('/')[0].trim()).then(function (t) {
            var genau = t.filter(function (s) { return norm(s.rl100) === norm(a.r || a.k) || norm(s.name) === norm(a.n); })[0] || (t.length === 1 ? t[0] : null);
            if (!genau) throw new Error('bei der DB nicht gefunden');
            a.eva = genau.eva; if (!a.r) a.r = genau.rl100; if (!a.n || a.n === a.k) a.n = genau.name;
            return a.eva;
        });
    }

    // --- Darstellung ----------------------------------------------------
    function zeichneAuswahl() {
        var box = $('ep-tfAuswahl');
        box.innerHTML = auswahl.map(function (a) {
            return '<span class="ep-chip">' + esc(a.n) + (a.r ? ' <span class="ep-rl100 ep-rl100-klein">' + esc(a.r) + '</span>' : '') +
                '<button type="button" data-weg="' + esc(a.k) + '" title="Aus der Anzeige entfernen">×</button></span>';
        }).join('') || '<span class="ep-bhf-leer">Keine Bahnhöfe ausgewählt.</span>';
        if (ausFavoriten && mehrFavoriten) box.innerHTML += '<span class="ep-bhf-leer">+ ' + mehrFavoriten + ' weitere Favoriten (höchstens ' + MAX_TAFELN + ' Tafeln)</span>';
        $('ep-tfQuelle').textContent = ausFavoriten ? 'Favoriten' : 'eigene Auswahl';
        $('ep-tfFavLaden').hidden = ausFavoriten;
        $('ep-tfAlsFav').hidden = ausFavoriten || !auswahl.length;
        Array.prototype.forEach.call(document.querySelectorAll('[data-ansicht]'), function (k) {
            k.classList.toggle('active', k.getAttribute('data-ansicht') === ansicht);
        });
    }

    function zeichneRaster() {
        var raster = $('ep-tfRaster');
        if (!auswahl.length) {
            raster.innerHTML = '<div class="empty-message">' + (ausFavoriten
                ? 'Noch keine Favoriten. Auf der <a href="bahnhof.html">Bahnhofsseite</a> mit dem Stern ☆ Bahnhöfe merken – oder oben einen Bahnhof hinzufügen.'
                : 'Oben einen Bahnhof hinzufügen.') + '</div>';
            return;
        }
        raster.className = 'ep-mehrfach ep-ansicht-' + ansicht;
        if (!vollbild) raster.style.gridTemplateColumns = raster.style.gridTemplateRows = '';
        raster.innerHTML = auswahl.map(function (a) {
            return '<section class="card ep-mf-karte" data-k="' + esc(a.k) + '">' +
                '<div class="card-header ep-ohne-klick ep-mf-kopf">' +
                  '<a href="bahnhof.html?b=' + encodeURIComponent(a.r || a.k) + '" title="Bahnhofsseite öffnen">' + esc(a.n) + '</a>' +
                  (a.r ? '<span class="ep-rl100 ep-rl100-klein">' + esc(a.r) + '</span>' : '') +
                  '<button type="button" data-weg="' + esc(a.k) + '" title="Aus der Anzeige entfernen">×</button>' +
                '</div>' +
                '<div class="ep-mf-inhalt" id="ep-mf-' + esc(norm(a.k)) + '">' + inhalt(a) + '</div>' +
              '</section>';
        }).join('');
    }

    function inhalt(a) {
        var d = daten[a.k];
        if (!d) return '<div class="empty-message">Wird geladen …</div>';
        if (d.fehler) return '<div class="empty-message ep-bhf-warnung">' + esc(d.fehler) + '</div>';
        var arten = ansicht === 'beide' ? ['abfahrt', 'ankunft'] : [ansicht];
        return arten.map(function (art) {
            var zeilen = d.tafeln[art].slice(0, vollbild ? 30 : zeilenZahl);
            return '<div class="ep-mf-tafel ep-tafel-' + art + '">' +
                (arten.length > 1 ? '<div class="ep-mf-art">' + (art === 'abfahrt' ? 'Abfahrt' : 'Ankunft') + '</div>' : '') +
                (zeilen.length ? B.tafelHtml(zeilen, art, a.r || a.k)
                    : '<div class="empty-message">Keine ' + (art === 'abfahrt' ? 'Abfahrten' : 'Ankünfte') + ' in den nächsten ' + (minuten / 60) + ' Stunden.</div>') +
                '</div>';
        }).join('');
    }

    function zeichneEinen(a) {
        var box = $('ep-mf-' + norm(a.k));
        if (box) box.innerHTML = inhalt(a);
    }

    // --- Laden ----------------------------------------------------------
    function ladeAlle() {
        clearTimeout(timer);
        var nr = ++lauf, warteschlange = auswahl.slice();
        $('ep-tfStand').textContent = auswahl.length ? 'lädt …' : '';
        function naechster() {
            var a = warteschlange.shift();
            if (!a || nr !== lauf) return Promise.resolve();
            return ermittleEva(a).then(function (eva) { return B.ladeTafeln(eva, minuten); }).then(function (t) {
                daten[a.k] = { tafeln: t };
                var namen = t.abfahrt.slice(0, zeilenZahl).concat(t.ankunft.slice(0, zeilenZahl)).map(function (z) { return z.bahnhof; });
                B.rl100Nachschlagen(namen).then(function () { if (nr === lauf) zeichneEinen(a); });
            }).catch(function (e) {
                daten[a.k] = { fehler: 'Fahrplan nicht verfügbar (' + (e.message || e) + ').' };
            }).then(function () { if (nr === lauf) zeichneEinen(a); return naechster(); });
        }
        var laeufe = [];
        for (var i = 0; i < Math.min(3, warteschlange.length); i++) laeufe.push(naechster());
        Promise.all(laeufe).then(function () {
            if (nr !== lauf) return;
            var jetzt = new Date();
            $('ep-tfStand').textContent = auswahl.length ? 'Stand ' + B.uhr(jetzt) + ' Uhr' : '';
            if (vollbild) tickeUhr();
            if (K.aktualisieren) timer = setTimeout(function wieder() {
                if (document.hidden) { timer = setTimeout(wieder, 5000); return; }
                ladeAlle();
            }, K.aktualisieren * 1000);
        });
    }

    function neuAufbauen(laden) {
        setzeAdresse();
        zeichneAuswahl();
        zeichneRaster();
        if (laden) ladeAlle();
    }

    function auswahlAusFavoriten() {
        ausFavoriten = true;
        var fav = B.favoriten();
        mehrFavoriten = Math.max(0, fav.length - MAX_TAFELN);
        auswahl = fav.slice(0, MAX_TAFELN).map(function (f) { return eintrag(f.k, f.n, f.r); });
    }

    // --- Start ----------------------------------------------------------
    function start() {
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); B.navAktiv(); }

        B.ladeBahnhoefe().catch(function () { return []; }).then(function (liste) {
            bahnhoefe = liste.filter(function (b) { return b.name; });
            B.merkeBahnhoefe(bahnhoefe);
            $('ep-tfVorschlaege').innerHTML = bahnhoefe.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); })
                .map(function (b) { return '<option value="' + esc(b.rl100 || b.name) + '">' + esc(b.name) + '</option>'; }).join('');

            var p = parameterListe();
            if (p && p.length) { ausFavoriten = false; mehrFavoriten = 0; auswahl = p.slice(0, MAX_TAFELN).map(function (x) { return eintrag(x); }); }
            else auswahlAusFavoriten();
            $('ep-tfZeilen').value = String(zeilenZahl);
            neuAufbauen(true);
        });

        $('ep-tfForm').addEventListener('submit', function (e) {
            e.preventDefault();
            var wert = $('ep-tfNeu').value.trim();
            if (!wert) return;
            var a = eintrag(wert);
            if (auswahl.some(function (x) { return norm(x.k) === norm(a.k); })) { $('ep-tfNeu').value = ''; return; }
            if (auswahl.length >= MAX_TAFELN) { $('ep-tfHinweis').textContent = 'Höchstens ' + MAX_TAFELN + ' Tafeln auf einer Seite.'; return; }
            $('ep-tfHinweis').textContent = '';
            ausFavoriten = false;
            auswahl.push(a);
            $('ep-tfNeu').value = '';
            neuAufbauen(true);
        });
        $('ep-tfFavLaden').addEventListener('click', function () { auswahlAusFavoriten(); neuAufbauen(true); });
        $('ep-tfAlsFav').addEventListener('click', function () {
            B.speicherSchreib('ep-bhf-favoriten', auswahl.slice(0, 15).map(function (a) { return { k: a.r || a.k, n: a.n, r: a.r }; }));
            ausFavoriten = true;
            neuAufbauen(false);
            $('ep-tfHinweis').textContent = 'Als Favoriten gespeichert.';
        });
        $('ep-tfNeuLaden').addEventListener('click', ladeAlle);
        $('ep-tfZeilen').addEventListener('change', function () {
            zeilenZahl = +this.value; B.speicherSchreib('ep-tafeln-zeilen', zeilenZahl); zeichneRaster();
        });
        document.addEventListener('click', function (e) {
            var w = e.target.closest ? e.target.closest('[data-weg], [data-ansicht]') : null;
            if (!w) return;
            if (w.hasAttribute('data-ansicht')) {
                ansicht = w.getAttribute('data-ansicht'); B.speicherSchreib('ep-tafeln-ansicht', ansicht);
                zeichneAuswahl(); zeichneRaster();
                return;
            }
            var k = w.getAttribute('data-weg');
            auswahl = auswahl.filter(function (a) { return norm(a.k) !== norm(k); });
            ausFavoriten = false;
            neuAufbauen(false);
        });

        // Vollbild (Bedienelemente selbst anlegen, falls eine ältere tafeln.html im Ordner liegt)
        if (!$('ep-tfVollbild')) {
            var knopf = document.createElement('button');
            knopf.type = 'button'; knopf.id = 'ep-tfVollbild'; knopf.className = 'ep-bhf-knopf ep-bhf-knopf-voll';
            knopf.title = 'Nur die Tafeln, bildschirmfüllend'; knopf.textContent = '\u26F6 Vollbild';
            $('ep-tfNeuLaden').insertAdjacentElement('afterend', knopf);
        }
        if (!$('ep-tfVbLeiste')) {
            $('ep-tfRaster').insertAdjacentHTML('beforebegin',
                '<div class="ep-vb-leiste" id="ep-tfVbLeiste"><span class="ep-vb-titel">Abfahrts- und Ankunftstafeln</span>' +
                '<span class="ep-vb-uhr" id="ep-tfUhr"></span><span class="ep-bhf-stand" id="ep-tfVbStand"></span>' +
                '<button type="button" class="ep-bhf-knopf" id="ep-tfVollbildEnde">Vollbild beenden (Esc)</button></div>');
        }
        $('ep-tfVollbild').addEventListener('click', function () { setzeVollbild(true); });
        $('ep-tfVollbildEnde').addEventListener('click', function () { setzeVollbild(false); });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && vollbild) setzeVollbild(false); });
        ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
            document.addEventListener(ev, function () {
                if (vollbild && !(document.fullscreenElement || document.webkitFullscreenElement)) setzeVollbild(false, true);
            });
        });
        window.addEventListener('resize', function () { if (vollbild) ordneVollbild(); });
    }

    // --- Vollbild -------------------------------------------------------
    function setzeVollbild(an, vonBrowser) {
        var wurzel = $('ep-root');
        vollbild = an;
        wurzel.classList.toggle('ep-vollbild', an);
        if (an) {
            var el = document.documentElement, f = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
            if (f) { try { var r = f.call(el); if (r && r.catch) r.catch(function () { /* nicht erlaubt: Seite füllt trotzdem das Fenster */ }); } catch (e) { /* dito */ } }
            tickeUhr(); uhrTimer = setInterval(tickeUhr, 1000);
        } else {
            clearInterval(uhrTimer);
            if (!vonBrowser && (document.fullscreenElement || document.webkitFullscreenElement)) {
                var x = document.exitFullscreen || document.webkitExitFullscreen;
                if (x) { try { var r2 = x.call(document); if (r2 && r2.catch) r2.catch(function () {}); } catch (e) { /* egal */ } }
            }
        }
        zeichneRaster();
        setTimeout(ordneVollbild, 50);
    }

    function tickeUhr() {
        var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; };
        $('ep-tfUhr').textContent = z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds());
        $('ep-tfVbStand').textContent = $('ep-tfStand').textContent;
    }

    // Raster so wählen, dass alle Tafeln ins Fenster passen (Zellen etwa 4:3, möglichst groß)
    function ordneVollbild() {
        var raster = $('ep-tfRaster');
        if (!vollbild) { raster.style.gridTemplateColumns = raster.style.gridTemplateRows = ''; return; }
        var n = Math.max(1, auswahl.length), leiste = $('ep-tfVbLeiste').offsetHeight || 40;
        var W = window.innerWidth - 16, H = window.innerHeight - leiste - 16, best = null;
        for (var c = 1; c <= n; c++) {
            var r = Math.ceil(n / c), w = W / c, h = H / r;
            var wert = Math.min(w / 420, h / (ansicht === 'beide' ? 420 : 320));
            if (!best || wert > best.wert) best = { c: c, r: r, wert: wert };
        }
        raster.style.gridTemplateColumns = 'repeat(' + best.c + ', minmax(0, 1fr))';
        raster.style.gridTemplateRows = 'repeat(' + best.r + ', minmax(0, 1fr))';
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
