/*
 * ep-quellen.js – Quellenverzeichnis nach Bundesländern (quellen.html)
 *
 * Zeigt je Bundesland Medien (überregional, regional, lokal), öffentliche Verwaltung und
 * Sicherheitsbehörden mit Webseite, Social-Media-Profilen und Nachrichten-Feeds.
 * Die Einträge stehen in Daten_Quellen.js (window.EP_QUELLEN) und lassen sich dort erweitern.
 *
 * Änderungen sichtbar machen:
 *   - Für Einträge mit Feed (tagesschau, RSS, Presseportal, Fediverse) ruft die Seite die neuesten
 *     Meldungen ab und zählt, wie viele seit dem letzten Besuch dazugekommen sind (orange Zahl).
 *     Was „gesehen“ ist, merkt sich der Browser (localStorage) – je Gerät und Browser getrennt.
 *     Beim allerersten Abruf eines Feeds gilt alles als gesehen, damit nicht alles „neu“ ist.
 *   - Neu ins Verzeichnis aufgenommene Einträge (Feld "neu") tragen 30 Tage lang ein Label.
 *   - Kategorien, Bundesländer und der Kopf zeigen die Summe der neuen Meldungen.
 *
 * Abrufe laufen im Browser, nur für das gewählte Bundesland, alle 15 Minuten neu.
 * Presseportal-Feeds laufen über den eigenen Cloudflare-Worker (werkzeuge/nina-proxy/worker.js),
 * weil presseportal.de keinen direkten Abruf aus Webseiten erlaubt.
 */
var EP_QUELLEN_KONFIG = {
    // Weiterleitung für Presseportal (wie in ep-regional.js)
    proxy: (window.EP_REGIONAL && window.EP_REGIONAL.proxy) || ['https://nina-proxy.sascha-cottin.workers.dev'],
    // Tagesschau-API (bund.dev): höchstens 60 Abrufe pro Stunde, nur nicht-kommerziell
    tagesschau: 'https://www.tagesschau.de/api2u',
    aktualisieren: 900,   // Sekunden, 0 = aus (nicht unter 600, Abruflimit der Tagesschau-API)
    zeitlimit: 15,        // Sekunden je Abruf
    meldungen: 3,         // so viele Überschriften je Eintrag zeigen
    neuTage: 30           // so lange gilt ein Eintrag als „neu im Verzeichnis“
};

(function () {
    'use strict';

    var K = EP_QUELLEN_KONFIG;
    var D = window.EP_QUELLEN || { laender: [], kategorien: [] };
    var SPEICHER = 'ep-quellen-';
    function $(id) { return document.getElementById(id); }
    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function sicher(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
    function textAus(html) { var d = document.createElement('div'); d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' '); return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
    function lies(k, vorgabe) { try { var v = localStorage.getItem(SPEICHER + k); return v == null ? vorgabe : JSON.parse(v); } catch (e) { return vorgabe; } }
    function schreib(k, v) { try { localStorage.setItem(SPEICHER + k, JSON.stringify(v)); } catch (e) {} }
    function klein(s) { return String(s || '').toLowerCase(); }

    // ---- Zustand ----
    var gesehen = lies('gesehen', {});          // Feed-Schlüssel -> Zeit (ms) der neuesten gesehenen Meldung
    var zu = lies('zu', {});                     // Kategorie -> eingeklappt
    var feedDaten = {};                          // Feed-Schlüssel -> { meldungen:[], fehler:'', zeit:ms }
    var landNeu = lies('landneu', {});           // Land-Id -> Zahl neuer Meldungen beim letzten Abruf
    var aktivLand = lies('land', D.start || 'rp');
    var aktivKat = 'alle';
    var suche = '';
    var stand = null;

    function landVon(id) { for (var i = 0; i < D.laender.length; i++) if (D.laender[i].id === id) return D.laender[i]; return D.laender[0]; }
    function katVon(id) { for (var i = 0; i < D.kategorien.length; i++) if (D.kategorien[i].id === id) return D.kategorien[i]; return { id: id, name: id, farbe: '#555' }; }
    function feedSchluessel(f) { return f.art === 'tagesschau' ? 'ts:' + f.region : f.art + ':' + f.url; }

    function istNeuImVerzeichnis(e) {
        if (!e.neu) return false;
        var t = Date.parse(e.neu);
        return !isNaN(t) && Date.now() - t < K.neuTage * 864e5;
    }

    // ---- Abruf ----
    function hole(url, alsText) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var t = ctrl ? setTimeout(function () { ctrl.abort(); }, K.zeitlimit * 1000) : null;
        return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (t) clearTimeout(t);
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return alsText ? r.text() : r.json();
        }, function (e) { if (t) clearTimeout(t); throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar'); });
    }
    function holeVonProxy(pfad) {
        var i = 0;
        function v(letzter) {
            if (i >= K.proxy.length) return Promise.reject(letzter || new Error('keine Weiterleitung'));
            return hole(K.proxy[i++] + pfad, true).then(null, v);
        }
        return v();
    }
    function leseRss(xml) {
        var doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) throw new Error('Feed nicht lesbar');
        function kind(el, n) { var x = el.getElementsByTagName(n)[0]; return x ? x.textContent : ''; }
        var items = doc.getElementsByTagName('item');
        if (items.length) return Array.prototype.map.call(items, function (it) {
            return { titel: kind(it, 'title'), url: kind(it, 'link'), zeit: new Date(kind(it, 'pubDate') || kind(it, 'dc:date')) };
        });
        return Array.prototype.map.call(doc.getElementsByTagName('entry'), function (it) {
            var l = it.getElementsByTagName('link')[0];
            return { titel: kind(it, 'title'), url: l ? l.getAttribute('href') : '', zeit: new Date(kind(it, 'updated') || kind(it, 'published')) };
        });
    }
    function ladeFeed(f) {
        var p;
        if (f.art === 'tagesschau') {
            p = hole(K.tagesschau + '/news/' + (f.region ? '?regions=' + encodeURIComponent(f.region) : '')).then(function (j) {
                return ((j && j.news) || []).map(function (n) {
                    return { titel: n.title || '', url: n.shareURL || n.detailsweb || '', zeit: new Date(n.date) };
                });
            });
        } else if (f.art === 'rss') {
            p = (f.proxy ? holeVonProxy(f.url) : hole(f.url, true)).then(leseRss);
        } else if (f.art === 'fediverse') {
            p = hole(f.url).then(function (liste) {
                return (liste || []).map(function (s) {
                    var erste = String(s.content || '').split(/<br\s*\/?>|<\/p>\s*<p>/i).map(textAus).filter(Boolean)[0] || '';
                    var link = (String(s.content || '').match(/href="(https?:\/\/[^"]+)"/) || [])[1];
                    return { titel: erste.slice(0, 200), url: link || s.url, zeit: new Date(s.created_at) };
                });
            });
        } else p = Promise.reject(new Error('unbekannte Art'));
        return p.then(function (liste) {
            return liste.filter(function (m) { return m.titel && !isNaN(m.zeit); })
                .map(function (m) { m.titel = textAus(m.titel).replace(/^POL-[A-Z]+:\s*/, ''); m.url = sicher(m.url); return m; })
                .sort(function (a, b) { return b.zeit - a.zeit; });
        });
    }

    var laeuft = false;
    function ladeLand(id) {
        var land = landVon(id), feeds = [];
        land.eintraege.forEach(function (e) { (e.feeds || []).forEach(function (f) { feeds.push(f); }); });
        if (!feeds.length) { stand = new Date(); zeichne(); return Promise.resolve(); }
        laeuft = true; zeigeStatus();
        return Promise.all(feeds.map(function (f) {
            var k = feedSchluessel(f), alt = feedDaten[k];
            return ladeFeed(f).then(function (liste) {
                var neueste = liste.length ? liste[0].zeit.getTime() : 0;
                // erster Abruf: alles gilt als gesehen
                if (gesehen[k] == null) gesehen[k] = neueste;
                // seit dem letzten Abruf in dieser Sitzung neu dazugekommen -> kurz aufleuchten
                var frisch = alt && alt.meldungen && alt.meldungen.length ? alt.meldungen[0].zeit.getTime() : null;
                feedDaten[k] = { meldungen: liste, fehler: '', zeit: Date.now(), frischAb: frisch };
            }, function (err) {
                feedDaten[k] = { meldungen: (alt && alt.meldungen) || [], fehler: err.message || 'Fehler', zeit: Date.now() };
            });
        })).then(function () {
            schreib('gesehen', gesehen);
            laeuft = false; stand = new Date();
            if (aktivLand === id) zeichne();
        });
    }

    // ---- Zählen ----
    function neuInFeed(f) {
        var k = feedSchluessel(f), d = feedDaten[k];
        if (!d || !d.meldungen.length) return 0;
        var g = gesehen[k] || 0, n = 0;
        d.meldungen.forEach(function (m) { if (m.zeit.getTime() > g) n++; });
        return n;
    }
    function neuInEintrag(e) { return (e.feeds || []).reduce(function (s, f) { return s + neuInFeed(f); }, 0); }
    function alsGelesen(eintraege) {
        eintraege.forEach(function (e) {
            (e.feeds || []).forEach(function (f) {
                var k = feedSchluessel(f), d = feedDaten[k];
                if (d && d.meldungen.length) gesehen[k] = Math.max(gesehen[k] || 0, d.meldungen[0].zeit.getTime());
            });
        });
        schreib('gesehen', gesehen);
        zeichne();
    }

    // ---- Suche ----
    function passt(e, q) {
        if (!q) return true;
        var heu = klein([e.name, e.typ, e.ort, e.web].concat((e.links || []).map(function (l) { return l[0]; })).join(' '));
        return q.split(/\s+/).every(function (w) { return heu.indexOf(w) > -1; });
    }

    // ---- Darstellung ----
    function zeitText(d) {
        var min = Math.round((Date.now() - d.getTime()) / 60000);
        if (min < 1) return 'gerade eben';
        if (min < 60) return 'vor ' + min + ' Min.';
        if (min < 24 * 60) return 'vor ' + Math.round(min / 60) + ' Std.';
        return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    }
    function linkArt(text) {
        var t = klein(text);
        if (t.indexOf('facebook') > -1) return 'fb';
        if (t.indexOf('instagram') > -1) return 'ig';
        if (/^x\b|twitter/.test(t)) return 'x';
        if (t.indexOf('tiktok') > -1) return 'tt';
        if (t.indexOf('whatsapp') > -1) return 'wa';
        if (t.indexOf('rss') > -1) return 'rss';
        return '';
    }

    function feedHtml(f) {
        var k = feedSchluessel(f), d = feedDaten[k];
        var name = f.art === 'tagesschau' ? 'tagesschau-API' : f.art === 'fediverse' ? 'Fediverse' : f.proxy ? 'Presseportal' : 'RSS';
        if (!d) return '<div class="ep-qv-feed"><span class="ep-qv-feedart">' + esc(name) + '</span> <span class="ep-qv-leise">' + (laeuft ? 'wird geladen …' : 'noch nicht geladen') + '</span></div>';
        var g = gesehen[k] || 0, html = '<div class="ep-qv-feed">';
        html += '<span class="ep-qv-feedart">' + esc(name) + '</span> ';
        if (d.fehler) html += '<span class="ep-qv-fehler" title="Der Feed ließ sich nicht abrufen (z. B. Firewall im Dienstnetz oder fehlende Freigabe der Webseite).">nicht abrufbar: ' + esc(d.fehler) + '</span>';
        else if (d.meldungen.length) html += '<span class="ep-qv-leise">letzte Meldung ' + esc(zeitText(d.meldungen[0].zeit)) + '</span>';
        else html += '<span class="ep-qv-leise">keine Meldungen</span>';
        if (f.hinweis) html += ' <span class="ep-qv-leise">(' + esc(f.hinweis) + ')</span>';
        if (d.meldungen.length) {
            html += '<ul class="ep-qv-meldungen">' + d.meldungen.slice(0, K.meldungen).map(function (m) {
                var t = m.zeit.getTime(), neu = t > g, frisch = d.frischAb != null && t > d.frischAb;
                var titel = m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener">' + esc(m.titel) + '</a>' : esc(m.titel);
                return '<li class="' + (neu ? 'neu' : '') + (frisch ? ' frisch' : '') + '"><time>' + esc(zeitText(m.zeit)) + '</time> ' + titel + '</li>';
            }).join('') + '</ul>';
        }
        return html + '</div>';
    }

    function karteHtml(e, idx) {
        var kat = katVon(e.kat), neu = neuInEintrag(e), web = sicher(e.web);
        var html = '<article class="ep-qv-karte' + (neu ? ' hat-neu' : '') + '" data-i="' + idx + '">';
        html += '<div class="ep-qv-kopf"><span class="ep-qv-typ" style="background:' + esc(kat.farbe) + '">' + esc(e.typ || kat.name) + '</span>';
        if (istNeuImVerzeichnis(e)) html += '<span class="ep-qv-label-neu" title="Seit ' + esc(e.neu) + ' im Verzeichnis">neu im Verzeichnis</span>';
        if (neu) html += '<button type="button" class="ep-qv-zahl" data-gelesen="' + idx + '" title="Als gelesen markieren">' + neu + ' neu ✓</button>';
        html += '</div>';
        html += '<h3>' + (web ? '<a href="' + esc(web) + '" target="_blank" rel="noopener">' + esc(e.name) + '</a>' : esc(e.name)) + '</h3>';
        if (e.ort) html += '<div class="ep-qv-ort">' + esc(e.ort) + '</div>';
        var links = (web ? [['Webseite', web]] : []).concat((e.links || []).filter(function (l) { return sicher(l[1]); }));
        if (links.length) html += '<div class="ep-qv-links">' + links.map(function (l) {
            var a = linkArt(l[0]);
            return '<a class="ep-qv-link' + (a ? ' ' + a : '') + '" href="' + esc(l[1]) + '" target="_blank" rel="noopener">' + esc(l[0]) + '</a>';
        }).join('') + '</div>';
        (e.feeds || []).forEach(function (f) { html += feedHtml(f); });
        return html + '</article>';
    }

    function zeichneLaender() {
        $('ep-qvLaender').innerHTML = D.laender.map(function (l) {
            var n = l.id === aktivLand ? landNeuJetzt() : (landNeu[l.id] || 0);
            return '<button type="button" class="ep-wn-quelle' + (l.id === aktivLand ? ' aktiv' : '') + '" data-land="' + esc(l.id) + '">' + esc(l.name) +
                (n ? ' <span class="ep-qv-zahl-klein">' + n + '</span>' : '') + '</button>';
        }).join('');
        var sel = $('ep-qvLandWahl');
        if (sel) sel.innerHTML = D.laender.map(function (l) {
            var n = l.id === aktivLand ? landNeuJetzt() : (landNeu[l.id] || 0);
            return '<option value="' + esc(l.id) + '"' + (l.id === aktivLand ? ' selected' : '') + '>' + esc(l.name) + (n ? ' (' + n + ' neu)' : '') + '</option>'; }).join('');
    }
    function landNeuJetzt() { return landVon(aktivLand).eintraege.reduce(function (s, e) { return s + neuInEintrag(e); }, 0); }

    function zeichne() {
        var land = landVon(aktivLand), q = klein(suche).trim();
        var n = landNeuJetzt();
        landNeu[aktivLand] = n; schreib('landneu', landNeu);
        zeichneLaender();

        // Kategorie-Schalter
        var proKat = {};
        land.eintraege.forEach(function (e) { if (passt(e, q)) proKat[e.kat] = (proKat[e.kat] || 0) + 1; });
        $('ep-qvKat').innerHTML = [{ id: 'alle', name: 'Alle' }].concat(D.kategorien).map(function (k) {
            var z = k.id === 'alle' ? Object.keys(proKat).reduce(function (s, x) { return s + proKat[x]; }, 0) : (proKat[k.id] || 0);
            return '<button type="button" class="ep-wn-quelle' + (k.id === aktivKat ? ' aktiv' : '') + '" data-kat="' + esc(k.id) + '">' + esc(k.name) +
                '<span class="ep-wn-quelle-zahl">' + z + '</span></button>';
        }).join('');

        // Abschnitte je Kategorie
        var html = '', treffer = 0;
        D.kategorien.forEach(function (k) {
            if (aktivKat !== 'alle' && aktivKat !== k.id) return;
            var liste = [];
            land.eintraege.forEach(function (e, i) { if (e.kat === k.id && passt(e, q)) liste.push({ e: e, i: i }); });
            if (!liste.length) return;
            treffer += liste.length;
            // Einträge mit neuen Meldungen zuerst, sonst Reihenfolge der Datei
            liste.sort(function (a, b) { return (neuInEintrag(b.e) ? 1 : 0) - (neuInEintrag(a.e) ? 1 : 0) || a.i - b.i; });
            var neuK = liste.reduce(function (s, x) { return s + neuInEintrag(x.e); }, 0);
            var offen = q ? true : !zu[k.id];
            html += '<details class="ep-qv-abschnitt" data-kat="' + esc(k.id) + '"' + (offen ? ' open' : '') + '>' +
                '<summary style="border-left-color:' + esc(k.farbe) + '"><span class="ep-qv-titel">' + esc(k.name) + '</span>' +
                '<span class="ep-wn-quelle-zahl">' + liste.length + '</span>' +
                (neuK ? '<span class="ep-qv-zahl-klein" title="neue Meldungen seit dem letzten Besuch">' + neuK + ' neu</span>' : '') + '</summary>' +
                '<div class="ep-qv-raster">' + liste.map(function (x) { return karteHtml(x.e, x.i); }).join('') + '</div></details>';
        });
        if (!treffer) {
            var anderswo = q ? D.laender.filter(function (l) { return l.id !== aktivLand && l.eintraege.some(function (e) { return passt(e, q); }); }) : [];
            html = '<div class="card"><div class="empty-message">Keine Einträge' + (q ? ' zu „' + esc(suche) + '“' : '') + ' in ' + esc(land.name) + '.' +
                (anderswo.length ? '<br>Treffer in: ' + anderswo.map(function (l) { return '<button type="button" class="ep-bhf-knopf" data-land="' + esc(l.id) + '">' + esc(l.name) + '</button>'; }).join(' ') : '') + '</div></div>';
        }
        $('ep-qvListe').innerHTML = html;
        $('ep-qvTreffer').textContent = treffer + ' Einträge in ' + land.name;
        zeigeStatus();
    }

    function zeigeStatus() {
        var n = landNeuJetzt();
        var t = laeuft ? 'Feeds werden geladen …' : stand ? 'Feeds geprüft ' + stand.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : '';
        $('ep-qvStand').textContent = t;
        var b = $('ep-qvNeuGesamt');
        b.hidden = !n;
        b.textContent = n + ' neue Meldung' + (n === 1 ? '' : 'en') + ' seit dem letzten Besuch – alle als gelesen markieren';
        var fehler = 0, gesamt = 0;
        landVon(aktivLand).eintraege.forEach(function (e) { (e.feeds || []).forEach(function (f) { gesamt++; var d = feedDaten[feedSchluessel(f)]; if (d && d.fehler) fehler++; }); });
        $('ep-qvHinweis').innerHTML = fehler && !laeuft ? '<div class="ep-qv-warnung">' + fehler + ' von ' + gesamt + ' Feeds ließen sich nicht abrufen. Die Links funktionieren trotzdem; ' +
            'im Dienstnetz sperrt oft die Firewall solche Abrufe.</div>' : '';
        document.title = (n ? '(' + n + ') ' : '') + (window.EP_PORTAL ? EP_PORTAL.name : 'Feuerwehr-Portal') + ' - Quellen';
    }

    function waehleLand(id) {
        aktivLand = landVon(id).id; schreib('land', aktivLand);
        zeichne();
        ladeLand(aktivLand);
    }

    // ---- Start ----
    document.addEventListener('DOMContentLoaded', function () {
        if (!$('ep-qvListe')) return;
        if (typeof renderNav === 'function') {
            renderNav('ep-mainNav');
            Array.prototype.forEach.call(document.querySelectorAll('#ep-mainNav a'), function (a) {
                if (/(^|\/)quellen\.html$/i.test((a.getAttribute('href') || '').split(/[?#]/)[0])) a.className = (a.className ? a.className + ' ' : '') + 'aktiv';
            });
        }
        if (!D.laender.length) { $('ep-qvListe').innerHTML = '<div class="card"><div class="empty-message">Daten_Quellen.js fehlt oder ist fehlerhaft.</div></div>'; return; }
        $('ep-qvDatenStand').textContent = D.stand ? 'Verzeichnis geprüft am ' + D.stand.split('-').reverse().join('.') : '';
        aktivLand = landVon(aktivLand).id;

        document.addEventListener('click', function (ev) {
            var el = ev.target.closest ? ev.target.closest('[data-land],[data-kat],[data-gelesen]') : null;
            if (!el || !$('ep-root').contains(el)) return;
            if (el.hasAttribute('data-gelesen')) { ev.preventDefault(); alsGelesen([landVon(aktivLand).eintraege[+el.getAttribute('data-gelesen')]]); return; }
            if (el.tagName === 'DETAILS') return;
            if (el.hasAttribute('data-land')) { if (el.getAttribute('data-land') !== aktivLand) { if (suche) { /* Suche behalten */ } waehleLand(el.getAttribute('data-land')); } return; }
            if (el.hasAttribute('data-kat') && el.tagName === 'BUTTON') { aktivKat = el.getAttribute('data-kat'); zeichne(); }
        });
        // Auf- und Zuklappen merken
        $('ep-qvListe').addEventListener('toggle', function (ev) {
            var d = ev.target; if (!d || d.tagName !== 'DETAILS' || suche) return;
            zu[d.getAttribute('data-kat')] = !d.open; schreib('zu', zu);
        }, true);
        $('ep-qvLandWahl').addEventListener('change', function () { waehleLand(this.value); });
        $('ep-qvSuche').addEventListener('input', function () { suche = this.value; zeichne(); });
        $('ep-qvNeuLaden').addEventListener('click', function () { ladeLand(aktivLand); });
        $('ep-qvNeuGesamt').addEventListener('click', function () { alsGelesen(landVon(aktivLand).eintraege); });
        $('ep-qvAlleAuf').addEventListener('click', function () { zu = {}; schreib('zu', zu); zeichne(); });
        $('ep-qvAlleZu').addEventListener('click', function () { D.kategorien.forEach(function (k) { zu[k.id] = true; }); schreib('zu', zu); zeichne(); });

        zeichne();
        ladeLand(aktivLand);
        if (K.aktualisieren > 0) setInterval(function () { if (!document.hidden) ladeLand(aktivLand); }, Math.max(600, K.aktualisieren) * 1000);
    });
})();
