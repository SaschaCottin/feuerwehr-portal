/*
 * ep-regional.js – Regionale Meldungen und Behörden-Kanäle (nachrichten.html, Kachel im Dashboard)
 *
 * Regionale Meldungen aus
 *   - Lokalmedien (RSS):            SWR Aktuell Studio Koblenz, SWR Aktuell Rheinland-Pfalz
 *   - Polizei (Presseportal-RSS):   Präsidium, Direktionen und Verkehrsdirektion rund um Koblenz
 *   - Verwaltung (Fediverse):       Pressemeldungen der Stadt Koblenz (inoffizieller Bot auf kowelenz.social)
 * dazu eine Linkliste der Social-Media-Kanäle (Facebook, Instagram, …), die sich ohne Anmeldung
 * nicht auslesen lassen.
 *
 * Presseportal gibt seine Feeds nicht für Webseiten frei (kein CORS) – der Abruf läuft über den
 * eigenen Cloudflare-Worker (Route /presseportal, werkzeuge/nina-proxy/worker.js).
 * Weitere Quellen unten in EP_REGIONAL.quellen eintragen:
 *   art 'rss'      url = Adresse des RSS-Feeds (braucht CORS-Freigabe oder proxy: true)
 *   art 'fediverse' url = https://<server>/api/v1/accounts/<id>/statuses (Mastodon/Akkoma)
 *   art 'bluesky'  url = Handle, z. B. 'beispiel.bsky.social'
 */
var EP_REGIONAL = {
    proxy: ['https://nina-proxy.sascha-cottin.workers.dev'],
    quellen: [
        { name: 'SWR Studio Koblenz',        kategorie: 'Medien',     art: 'rss', url: 'https://www.swr.de/~rss/swraktuell/rheinland-pfalz/koblenz/index.xml' },
        { name: 'SWR Rheinland-Pfalz',       kategorie: 'Medien',     art: 'rss', url: 'https://www.swr.de/~rss/swraktuell/swraktuell-rp-100.xml', filter: true },
        { name: 'Polizeipräsidium Koblenz',  kategorie: 'Polizei',    art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117715.rss2' },
        { name: 'PD Koblenz',                kategorie: 'Polizei',    art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117712.rss2' },
        { name: 'Verkehrsdirektion Koblenz', kategorie: 'Polizei',    art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117713.rss2' },
        { name: 'PD Mayen',                  kategorie: 'Polizei',    art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117711.rss2' },
        { name: 'PD Neuwied',                kategorie: 'Polizei',    art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117709.rss2' },
        { name: 'PD Montabaur',              kategorie: 'Polizei',    art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117710.rss2' },
        { name: 'Stadt Koblenz (Presse)',    kategorie: 'Verwaltung', art: 'fediverse', url: 'https://kowelenz.social/api/v1/accounts/APKwSZYghTTCWqq5WC/statuses?limit=20&exclude_replies=true',
          hinweis: 'inoffizieller Bot, der die Pressemeldungen der Stadt weitergibt' }
    ],
    // Meldungen landesweiter Quellen (filter: true) nur mit einem dieser Orte zeigen
    orte: /koblenz|lahnstein|andernach|neuwied|mayen|bendorf|vallendar|boppard|bad ems|cochem|mosel|westerwald|hunsrück|eifel|rhein-lahn|mayen-koblenz|weißenthurm|mülheim-kärlich|lahn/i,
    // Schlagworte hervorheben
    signal: /brand|feuer(?!werkskörper)|explosion|unfall|verletzt|tote?n?|getötet|sperrung|gesperrt|evakuier|bombe|blindgänger|gefahrstoff|gasaustritt|gasgeruch|hochwasser|vermisst|großeinsatz|rettung|reanimation/i,
    stunden: 72,              // ältere Meldungen ausblenden
    // Social-Media-Kanäle (nur Links – Facebook, Instagram und X lassen sich ohne Anmeldung nicht auslesen)
    kanaele: [
        { name: 'Stadt Koblenz', links: [['Facebook', 'https://www.facebook.com/koblenz.stadt/'], ['Instagram', 'https://www.instagram.com/koblenz.stadt/'], ['Pressemeldungen', 'https://www.koblenz.de/']] },
        // Feuerwehr Koblenz: eigene Facebook-Seite, dazu die Kanäle der Stadt (X-Konto @FWKoblenz seit 09/2025 eingestellt)
        { name: 'Feuerwehr Koblenz', links: [['Facebook', 'https://www.facebook.com/profile.php?id=192480860772701'],
            ['Pressemitteilungen', 'https://www.koblenz.de/rathaus/verwaltung/feuerwehr/pressemitteilungen-amt-37/pressemitteilungen-2026/'],
            ['Facebook (Stadt)', 'https://www.facebook.com/koblenz.stadt/'], ['Instagram (Stadt)', 'https://www.instagram.com/koblenz.stadt/'],
            ['Webseite', 'https://www.koblenz.de/rathaus/verwaltung/feuerwehr'], ['X (Archiv bis 2025)', 'https://x.com/FWKoblenz']] },
        { name: 'Freiwillige Feuerwehr Koblenz – Einheiten', links: [
            ['Güls (Facebook)', 'https://www.facebook.com/p/Freiwillige-Feuerwehr-Koblenz-G%C3%BCls-61566196283225/'],
            ['Karthause (Facebook)', 'https://www.facebook.com/feuerwehrkarthause/'], ['Karthause (Instagram)', 'https://www.instagram.com/feuerwehr_koblenz_karthause/'],
            ['Ehrenbreitstein', 'https://www.facebook.com/FFEhrenbreitstein/'], ['Horchheim', 'https://www.facebook.com/people/Freiwillige-Feuerwehr-Koblenz-Horchheim/100064801386624/'],
            ['Arenberg/Immendorf', 'https://www.facebook.com/p/Freiwillige-Feuerwehr-Koblenz-ArenbergImmendorf--100064380291339/'],
            ['Arzheim', 'https://www.facebook.com/FreiwilligeFeuerwehrKoblenzArzheim/'], ['Bubenheim', 'https://www.facebook.com/FeuerwehrBubenheim/'], ['Wache Nord', 'https://www.facebook.com/p/Freiwillige-Feuerwehr-Koblenz-Wache-Nord-100068061038275/']] },
        { name: 'Polizei Rheinland-Pfalz', links: [['Facebook', 'https://www.facebook.com/PolizeiRheinlandPfalz'], ['Instagram', 'https://www.instagram.com/polizei.rheinlandpfalz/'], ['TikTok', 'https://www.tiktok.com/@110.rlp'], ['Presse PP Koblenz', 'https://www.polizei.rlp.de/die-polizei/dienststellen/polizeipraesidium-koblenz/presse-und-oeffentlichkeitsarbeit']] },
        { name: 'Kreisverwaltung Mayen-Koblenz', links: [['Facebook', 'https://www.facebook.com/KreisverwaltungMayenKoblenz'], ['Instagram', 'https://www.instagram.com/landkreismayenkoblenz/'], ['Webseite', 'https://www.kvmyk.de/']] },
        { name: 'Kreis Neuwied', links: [['Facebook', 'https://www.facebook.com/kreisneuwied/'], ['WhatsApp-Kanal', 'https://whatsapp.com/channel/0029VbCQwM67NoaAaUrQFs3Z'], ['Webseite', 'https://www.kreis-neuwied.de/']] },
        { name: 'Rhein-Zeitung', links: [['Webseite', 'https://www.rhein-zeitung.de/'], ['Facebook', 'https://www.facebook.com/rheinzeitung/'], ['WhatsApp-Kanal', 'https://www.whatsapp.com/channel/0029VaUydBW9xVJdsUlVTt1X']] },
        { name: 'SWR Aktuell Koblenz', links: [['Webseite', 'https://www.swr.de/swraktuell/rheinland-pfalz/koblenz/index.html'], ['Facebook', 'https://www.facebook.com/SWRAktuell']] },
        { name: 'Presseportal Blaulicht Koblenz', links: [['Alle Meldungen', 'https://www.presseportal.de/blaulicht/r/Koblenz']] }
    ],
    zeitlimit: 15
};

(function () {
    'use strict';
    var K = EP_REGIONAL;
    var KAT_FARBE = { Medien: '#1d4ed8', Polizei: '#0f766e', Feuerwehr: '#b91c1c', Verwaltung: '#7c3aed' };
    var GESEHEN_KEY = 'ep-regional-gesehen';

    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function sicher(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
    function textAus(html) { var d = document.createElement('div'); d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' '); return (d.textContent || '').replace(/\s+/g, ' ').trim(); }

    function hole(url, alsText) {
        var ctrl = window.AbortController ? new AbortController() : null;
        var t = ctrl ? setTimeout(function () { ctrl.abort(); }, K.zeitlimit * 1000) : null;
        return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
            if (t) clearTimeout(t);
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return alsText ? r.text() : r.json();
        }, function (e) { if (t) clearTimeout(t); throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar'); });
    }
    function holeVonProxy(pfad, alsText) {
        var i = 0;
        function v(letzter) {
            if (i >= K.proxy.length) return Promise.reject(letzter || new Error('keine Weiterleitung'));
            return hole(K.proxy[i++] + pfad, alsText).then(null, v);
        }
        return v();
    }

    // RSS 2.0 / Atom -> [{titel, url, zeit, text}]
    function leseRss(xml) {
        var doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) throw new Error('Feed nicht lesbar');
        function kind(el, n) { var x = el.getElementsByTagName(n)[0]; return x ? x.textContent : ''; }
        var items = doc.getElementsByTagName('item');
        if (items.length) return Array.prototype.map.call(items, function (it) {
            return { titel: kind(it, 'title'), url: kind(it, 'link'), zeit: new Date(kind(it, 'pubDate') || kind(it, 'dc:date')), text: textAus(kind(it, 'description')) };
        });
        return Array.prototype.map.call(doc.getElementsByTagName('entry'), function (it) {
            var l = it.getElementsByTagName('link')[0];
            return { titel: kind(it, 'title'), url: l ? l.getAttribute('href') : '', zeit: new Date(kind(it, 'updated') || kind(it, 'published')), text: textAus(kind(it, 'summary')) };
        });
    }

    function ladeQuelle(q) {
        if (q.art === 'rss') {
            return (q.proxy ? holeVonProxy(q.url, true) : hole(q.url, true)).then(leseRss);
        }
        if (q.art === 'fediverse') {
            return hole(q.url).then(function (liste) {
                // Beitrag: erste Zeile = Überschrift, Link zur Originalmeldung, dann Text
                return (liste || []).map(function (s) {
                    var zeilen = String(s.content || '').split(/<br\s*\/?>|<\/p>\s*<p>/i).map(textAus).filter(Boolean);
                    var link = (String(s.content || '').match(/href="(https?:\/\/[^"]+)"/) || [])[1];
                    var rest = zeilen.slice(1).filter(function (z) { return !/^https?:\/\/\S+$/.test(z); }).join(' ');
                    return { titel: (zeilen[0] || '').slice(0, 200), url: sicher(link) || sicher(s.url), zeit: new Date(s.created_at), text: rest };
                });
            });
        }
        if (q.art === 'bluesky') {
            return hole('https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?limit=20&filter=posts_no_replies&actor=' + encodeURIComponent(q.url)).then(function (d) {
                return (d.feed || []).map(function (f) {
                    var p = f.post || {}, r = p.record || {}, id = String(p.uri || '').split('/').pop();
                    return { titel: String(r.text || '').slice(0, 160), url: 'https://bsky.app/profile/' + encodeURIComponent(q.url) + '/post/' + id, zeit: new Date(r.createdAt), text: '' };
                });
            });
        }
        return Promise.reject(new Error('unbekannte Art ' + q.art));
    }

    // alle Quellen laden; Ergebnis: { meldungen:[…], status:{name: 'ok'|Fehler} }
    var letzte = null;
    function ladeAlle() {
        var grenze = Date.now() - K.stunden * 3600e3, status = {};
        return Promise.all(K.quellen.map(function (q) {
            return ladeQuelle(q).then(function (liste) {
                status[q.name] = 'ok';
                return liste.filter(function (m) {
                    if (!m.titel || isNaN(m.zeit) || m.zeit.getTime() < grenze) return false;
                    return !q.filter || K.orte.test(m.titel + ' ' + m.text);
                }).map(function (m) { m.quelle = q; m.titel = String(m.titel).replace(/^POL-[A-Z]+:\s*/, ''); m.url = sicher(m.url); return m; });
            }, function (e) { status[q.name] = e.message || String(e); return []; });
        })).then(function (teile) {
            var gesehen = {}, alle = [];
            teile.forEach(function (t) { t.forEach(function (m) { var k = (m.url || m.titel).toLowerCase(); if (!gesehen[k]) { gesehen[k] = 1; alle.push(m); } }); });
            alle.sort(function (a, b) { return b.zeit - a.zeit; });
            return (letzte = { meldungen: alle, status: status, stand: new Date() });
        });
    }

    function zeitText(d) {
        var min = Math.round((Date.now() - d) / 6e4);
        if (min < 60) return 'vor ' + Math.max(0, min) + ' min';
        if (min < 1440) return 'vor ' + Math.round(min / 60) + ' h';
        return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    }
    function markiere(t) { return esc(t).replace(new RegExp(K.signal.source, 'gi'), function (w) { return '<mark>' + w + '</mark>'; }); }

    // -----------------------------------------------------------------
    // Seite nachrichten.html
    // -----------------------------------------------------------------
    var filter = { kat: '', text: '' }, zuletztGesehen = 0;
    function zeichneSeite() {
        var box = document.getElementById('ep-rgListe');
        if (!box || !letzte) return;
        var kats = {};
        letzte.meldungen.forEach(function (m) { kats[m.quelle.kategorie] = (kats[m.quelle.kategorie] || 0) + 1; });
        document.getElementById('ep-rgFilter').innerHTML = ['', 'Polizei', 'Verwaltung', 'Feuerwehr', 'Medien'].filter(function (k) { return !k || kats[k]; }).map(function (k) {
            return '<button type="button" class="ep-wn-quelle' + (filter.kat === k ? ' aktiv' : '') + '" data-kat="' + esc(k) + '">' + (k || 'Alle') +
                '<span class="ep-wn-quelle-zahl">' + (k ? kats[k] : letzte.meldungen.length) + '</span></button>';
        }).join('');
        var f = filter.text.toLowerCase();
        var liste = letzte.meldungen.filter(function (m) {
            return (!filter.kat || m.quelle.kategorie === filter.kat) && (!f || (m.titel + ' ' + m.text + ' ' + m.quelle.name).toLowerCase().indexOf(f) > -1);
        });
        box.innerHTML = liste.length ? '<ul class="ep-wn-liste">' + liste.slice(0, 80).map(function (m) {
            var neu = zuletztGesehen && m.zeit.getTime() > zuletztGesehen;
            return '<li class="ep-wn-zeile ep-nr-zeile ep-rg-zeile' + (K.signal.test(m.titel) ? ' ep-rg-signal' : '') + '">' +
                '<div class="ep-nr-kopf"><span class="ep-rg-kat" style="background:' + (KAT_FARBE[m.quelle.kategorie] || '#475569') + '">' + esc(m.quelle.kategorie) + '</span>' +
                '<span class="ep-nr-dach">' + esc(m.quelle.name) + '</span>' + (neu ? '<span class="ep-nr-eil ep-rg-neu">neu</span>' : '') + '</div>' +
                '<div class="ep-nr-titel">' + (m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener">' + markiere(m.titel) + '</a>' : markiere(m.titel)) + '</div>' +
                (m.text ? '<div class="ep-nr-satz">' + esc(m.text.length > 260 ? m.text.slice(0, 257) + ' …' : m.text) + '</div>' : '') +
                '<div class="ep-wn-meta">' + esc(zeitText(m.zeit)) + '</div></li>';
        }).join('') + '</ul>' : '<div class="empty-message">Keine Meldungen' + (filter.kat || f ? ' für diesen Filter' : '') + '.</div>';
        var fehler = Object.keys(letzte.status).filter(function (k) { return letzte.status[k] !== 'ok'; });
        document.getElementById('ep-rgHinweis').innerHTML = fehler.length ? '<div class="ep-wn-hinweis ep-bhf-warnung">Nicht erreichbar: ' + fehler.map(function (k) { return '<b>' + esc(k) + '</b> (' + esc(letzte.status[k]) + ')'; }).join(', ') +
            (fehler.some(function (k) { return K.quellen.some(function (q) { return q.name === k && q.proxy; }); }) ? '. Die Polizeimeldungen laufen über die Weiterleitung (Cloudflare-Worker, Route /presseportal) – siehe werkzeuge/nina-proxy/ANLEITUNG.md.' : '') + '</div>' : '';
        document.getElementById('ep-rgStand').textContent = 'Stand ' + letzte.stand.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' · ' + Object.keys(letzte.status).length + ' Quellen';
    }
    function zeichneKanaele() {
        var box = document.getElementById('ep-rgKanaele');
        if (!box) return;
        box.innerHTML = '<div class="ep-rg-kanaele">' + K.kanaele.map(function (k) {
            return '<div class="ep-rg-kanal"><b>' + esc(k.name) + '</b><div>' + k.links.map(function (l) {
                return '<a class="ep-bhf-knopf" href="' + esc(sicher(l[1])) + '" target="_blank" rel="noopener">' + esc(l[0]) + '</a>';
            }).join('') + '</div></div>';
        }).join('') + '</div>';
    }
    function seite() {
        // Kanäle (nur Links) immer zeichnen, wenn der Platz dafür da ist
        zeichneKanaele();
        // Eigene Liste nur, wenn die Seite sie vorsieht (nachrichten.html zeigt die Meldungen
        // inzwischen in der gemeinsamen Liste von ep-nachrichten.js, über window.epRegional.ladeAlle)
        if (!document.getElementById('ep-rgListe')) return;
        try { zuletztGesehen = +localStorage.getItem(GESEHEN_KEY) || 0; } catch (e) {}
        function laden() {
            document.getElementById('ep-rgStand').textContent = 'wird geladen …';
            ladeAlle().then(function () {
                zeichneSeite();
                try { localStorage.setItem(GESEHEN_KEY, String(Date.now())); } catch (e) {}
            });
        }
        document.getElementById('ep-rgFilter').addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('button[data-kat]');
            if (!b) return;
            filter.kat = b.getAttribute('data-kat');
            zeichneSeite();
        });
        document.getElementById('ep-rgSuche').addEventListener('input', function () { filter.text = this.value; zeichneSeite(); });
        var knopf = document.getElementById('ep-rgNeuLaden');
        if (knopf) knopf.addEventListener('click', laden);
        laden();
        setInterval(function () { if (!document.hidden) laden(); }, 10 * 60000);
    }

    // -----------------------------------------------------------------
    // Kachel im Dashboard (dashboard.html, id ep-dbRegional)
    // -----------------------------------------------------------------
    function dashboard() {
        var B = window.epDb;
        if (!B || !document.getElementById('ep-dbRegional')) return;
        B.zusatz.push(function () {
            return ladeAlle().then(function (r) {
                var tag = Date.now() - 24 * 3600e3;
                var heute = r.meldungen.filter(function (m) { return m.zeit.getTime() > tag && m.quelle.kategorie !== 'Medien'; });
                var signal = heute.filter(function (m) { return K.signal.test(m.titel); });
                var neueste = heute[0] || r.meldungen[0];
                B.kachel('ep-dbRegional', { wert: heute.length, stufe: signal.length >= 3 ? 'mittel' : signal.length ? 'gering' : '',
                    info: 'Polizei-/Behördenmeldungen 24 h' + (signal.length ? ' · ' + signal.length + ' mit Einsatzbezug' : '') +
                        (neueste ? '<br><b>' + esc(neueste.titel.slice(0, 90)) + '</b>' : '') });
            }).then(null, function (e) { B.fehlerKachel('ep-dbRegional', e); });
        });
    }

    // -----------------------------------------------------------------
    // Lagefeld-Dashboard Nachrichten (dashboard-nachrichten.html, main data-lage="nachrichten")
    // -----------------------------------------------------------------
    var KATS = ['Polizei', 'Feuerwehr', 'Verwaltung', 'Medien'];
    // Ort aus Polizeimeldungen: „Dierdorf (ots) - …“
    function ortVon(m) { var o = /^([A-ZÄÖÜ][^()\n]{1,40}?)\s*\(ots\)/.exec(m.text || ''); return o ? o[1].replace(/\s*\/.*$/, '').trim() : ''; }
    function stundenBalken(liste, stunden, schritt) {
        var W = 600, H = 150, l = 26, r = 6, ob = 10, u = 22, n = Math.ceil(stunden / schritt), jetzt = Date.now();
        var faecher = [];
        for (var i = 0; i < n; i++) { var f = {}; KATS.forEach(function (k) { f[k] = 0; }); faecher.push(f); }
        liste.forEach(function (m) {
            var i = n - 1 - Math.floor((jetzt - m.zeit) / (schritt * 3600e3));
            if (i >= 0 && i < n && faecher[i][m.quelle.kategorie] != null) faecher[i][m.quelle.kategorie]++;
        });
        var max = Math.max.apply(null, faecher.map(function (f) { return KATS.reduce(function (s, k) { return s + f[k]; }, 0); }).concat([2]));
        var bw = (W - l - r) / n, s = '<svg class="ep-db-diagramm" viewBox="0 0 ' + W + ' ' + H + '" style="height:' + H + 'px" preserveAspectRatio="none">';
        for (var g = 0; g <= 2; g++) { var y = ob + (H - ob - u) * g / 2; s += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y + '" y2="' + y + '" class="gitter"/><text x="' + (l - 4) + '" y="' + (y + 3) + '" text-anchor="end" class="achse">' + Math.round(max * (2 - g) / 2) + '</text>'; }
        faecher.forEach(function (f, i) {
            var y0 = H - u;
            KATS.forEach(function (k) {
                if (!f[k]) return;
                var h = f[k] / max * (H - ob - u);
                y0 -= h;
                s += '<rect x="' + (l + i * bw + 1).toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + KAT_FARBE[k] + '"><title>' + f[k] + ' ' + k + '</title></rect>';
            });
            var t = new Date(jetzt - (n - 1 - i) * schritt * 3600e3);
            if (i % Math.ceil(n / 8) === 0 || i === n - 1) s += '<text x="' + (l + i * bw + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="achse">' + (i === n - 1 ? 'jetzt' : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][t.getDay()] + ' ' + t.getHours() + 'h') + '</text>';
        });
        return s + '</svg><div class="ep-db-legende">' + KATS.map(function (k) { return '<span><i class="ep-db-farbe" style="background:' + KAT_FARBE[k] + '"></i>' + k + '</span>'; }).join('') + '<span>je ' + schritt + ' Stunden</span></div>';
    }
    function dbZeile(m, mitQuelle) {
        var ort = ortVon(m);
        return '<li><span class="ep-db-ab klein" style="border-color:' + (KAT_FARBE[m.quelle.kategorie] || '#475569') + '">' + esc(mitQuelle ? m.quelle.name : (ort || m.quelle.name)) + '</span> ' +
            (m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener"><b>' + markiere(m.titel) + '</b></a>' : '<b>' + markiere(m.titel) + '</b>') +
            '<span class="ep-wn-meta"> · ' + esc(zeitText(m.zeit)) + (mitQuelle && ort ? ' · ' + esc(ort) : '') + '</span></li>';
    }
    function nachrichtenDashboard() {
        var B = window.epDb, main = document.querySelector('main.ep-db');
        if (!B || !main || main.getAttribute('data-lage') !== 'nachrichten') return;
        B.ninaFilter = function () { return true; }; B.ninaText = 'Warnmeldung';
        B.zusatz.push(function () {
            return ladeAlle().then(function (r) {
                var alle = r.meldungen, tag = Date.now() - 24 * 3600e3;
                var h24 = alle.filter(function (m) { return m.zeit.getTime() > tag; });
                function kat(liste, k) { return liste.filter(function (m) { return m.quelle.kategorie === k; }); }
                var signal = alle.filter(function (m) { return K.signal.test(m.titel); });
                var sig24 = signal.filter(function (m) { return m.zeit.getTime() > tag; });
                var pol = kat(h24, 'Polizei'), verw = kat(h24, 'Verwaltung').concat(kat(h24, 'Feuerwehr')), med = kat(h24, 'Medien');
                B.kachel('ep-nmGesamt', { wert: h24.length, stufe: '', grafik: B.stufenBalken([['Polizei', pol.length, 'mittel'], ['Stadt/Feuerwehr', verw.length, 'blau'], ['Medien', med.length, 'ok']]),
                    info: 'Meldungen in 24 h aus ' + Object.keys(r.status).filter(function (k) { return r.status[k] === 'ok'; }).length + ' von ' + Object.keys(r.status).length + ' Quellen' });
                B.kachel('ep-nmSignal', { wert: sig24.length, stufe: sig24.length >= 4 ? 'mittel' : sig24.length ? 'gering' : 'ok',
                    info: 'mit Einsatzbezug (Brand, Unfall, Sperrung …) in 24 h' + (sig24[0] ? '<br><b>' + esc(sig24[0].titel.slice(0, 80)) + '</b>' : '') });
                B.kachel('ep-nmPolizei', { wert: pol.length, stufe: '', info: 'Polizeimeldungen 24 h' + (pol[0] ? '<br>' + esc(pol[0].titel.slice(0, 80)) : '') });
                B.kachel('ep-nmStadt', { wert: verw.length, stufe: '', info: 'Stadt Koblenz / Feuerwehr 24 h' + (verw[0] ? '<br>' + esc(verw[0].titel.slice(0, 80)) : '<br>' + (kat(alle, 'Verwaltung')[0] ? 'zuletzt: ' + esc(kat(alle, 'Verwaltung')[0].titel.slice(0, 60)) : '')) });
                B.$('ep-nmVerlauf').innerHTML = stundenBalken(alle, 72, 6);
                function liste(l, mitQuelle, leer) { return l.length ? '<ul class="ep-db-liste">' + l.slice(0, 12).map(function (m) { return dbZeile(m, mitQuelle); }).join('') + '</ul>' : '<div class="ep-db-leer ok">' + leer + '</div>'; }
                B.$('ep-nmSignalListe').innerHTML = liste(signal, true, 'Keine Meldungen mit Einsatzbezug in den letzten ' + K.stunden + ' Stunden.');
                B.$('ep-nmPolizeiListe').innerHTML = liste(kat(alle, 'Polizei'), false, 'Keine Polizeimeldungen.');
                B.$('ep-nmStadtListe').innerHTML = liste(kat(alle, 'Verwaltung').concat(kat(alle, 'Feuerwehr')).sort(function (a, b) { return b.zeit - a.zeit; }), true, 'Keine Meldungen der Stadt.');
                B.$('ep-nmMedienListe').innerHTML = liste(kat(alle, 'Medien'), true, 'Keine Meldungen der Lokalmedien.');
                // Meldungen je Quelle (72 h) und Orte aus den Polizeimeldungen
                var je = {}, orte = {};
                alle.forEach(function (m) { je[m.quelle.name] = (je[m.quelle.name] || 0) + 1; var o = ortVon(m); if (o) orte[o] = (orte[o] || 0) + 1; });
                var qn = K.quellen.map(function (q) { return q.name; }), qmax = Math.max.apply(null, qn.map(function (n) { return je[n] || 0; }).concat([1]));
                B.$('ep-nmQuellen').innerHTML = '<div class="ep-db-hbalken breit">' + qn.map(function (n) {
                    var q = K.quellen.filter(function (x) { return x.name === n; })[0], ok = r.status[n] === 'ok';
                    return '<div class="z"><b title="' + esc(ok ? n : r.status[n]) + '">' + esc(n) + '</b><span class="b">' + (ok ? (je[n] ? '<i style="width:' + (je[n] / qmax * 100).toFixed(1) + '%;background:' + KAT_FARBE[q.kategorie] + ';color:#fff">' + je[n] + '</i>' : '') : '<em class="ep-wn-meta">nicht erreichbar</em>') + '</span><span class="s">' + (ok ? je[n] || 0 : '–') + '</span></div>';
                }).join('') + '</div>' + (Object.keys(orte).length ? '<div class="ep-db-klein-text"><b>Orte in Polizeimeldungen:</b> ' + Object.keys(orte).sort(function (a, b) { return orte[b] - orte[a]; }).slice(0, 15).map(function (o) { return esc(o) + (orte[o] > 1 ? ' (' + orte[o] + ')' : ''); }).join(', ') + '</div>' : '');
            }).then(null, function (e) {
                ['ep-nmGesamt', 'ep-nmSignal', 'ep-nmPolizei', 'ep-nmStadt'].forEach(function (id) { B.fehlerKachel(id, e); });
            });
        });
        // Kanäle (nur Links)
        var box = document.getElementById('ep-nmKanaele');
        if (box) box.innerHTML = '<ul class="ep-db-liste">' + K.kanaele.map(function (k) {
            return '<li><b>' + esc(k.name) + '</b><div class="ep-db-klein-text">' + k.links.map(function (l) { return '<a href="' + esc(sicher(l[1])) + '" target="_blank" rel="noopener">' + esc(l[0]) + '</a>'; }).join(' · ') + '</div></li>';
        }).join('') + '</ul>';
    }
    if (window.epDb) window.epDb.start.push(nachrichtenDashboard);

    window.epRegional = { ladeAlle: ladeAlle, signal: K.signal, farben: KAT_FARBE };
    function start() { seite(); }
    // Dashboard: vor dessen Start anmelden (ep-dashboard.js startet bei DOMContentLoaded)
    if (window.epDb) (window.epDb.start = window.epDb.start || []).push(dashboard);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
