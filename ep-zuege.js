/*
 * ep-zuege.js – Zugkarte (zuege.html): ausgewählte Züge mit Laufweg in der Karte,
 * Begegnungen (wo und wann sich zwei Züge treffen) und Berührungspunkte (gemeinsame Halte,
 * gemeinsame Abschnitte, Kreuzungen der Laufwege).
 *
 * Einbindung im <head> von zuege.html NACH ep-bahnhoefe.js und ep-strecke.js:
 *     <link rel="stylesheet" href="leaflet.css">  <script src="leaflet.js"></script>
 *     <script src="ep-bahnhoefe.js"></script>
 *     <script src="ep-strecke.js"></script>
 *     <script src="ep-zuege.js"></script>
 *
 * Aufruf: zuege.html?z=RE%204118@KKO,ICE%20229@FMZ   (Zug @ Bahnhof, an dem er heute hält)
 * Züge lassen sich auch auf den Tafeln (bahnhof.html, tafeln.html) per Klick auf die Zugnummer hinzufügen.
 *
 * Daten: Fahrplan der DB (IRIS, heutiger Tag) – Laufweg und Zeiten an allen Halten werden
 * nacheinander bei IRIS abgefragt. Die Verspätung am gewählten Bahnhof wird für die folgenden
 * Halte übernommen (Schätzung). Linienführung aus Daten_Streckengeometrie.js und der Quelle "Strecken".
 */
(function () {
    'use strict';

    var K = window.EP_BAHNHOF || {};
    var B = window.epBahnhof, G = window.epStreckeGeo;
    if (!B || !G) { console.error('ep-zuege.js: ep-bahnhoefe.js und ep-strecke.js müssen vorher eingebunden sein.'); return; }
    var norm = B.norm, esc = B.esc;
    function $(id) { return document.getElementById(id); }

    var MAX_ZUEGE = 6;
    var FARBEN = ['#d62728', '#1f77b4', '#2ca02c', '#9467bd', '#e67e00', '#0f9fb4'];
    var BEGEGNUNG_M = 250;          // so nah müssen sich zwei Züge kommen (Meter)
    var GEMEINSAM_M = 40;           // Laufwege gelten als gemeinsam, wenn so dicht beieinander
    var SPEICHER = 'ep-zuege';

    var netz = null, stellen = [], bahnhoefe = [];
    var nachRl100 = {}, nrIndex = {};          // rl100 -> {lat, lon, nrs:{}} ; Strecke -> [rl100]
    var zuege = [];                             // ausgewählte Züge
    var karte = null, ebeneZuege, ebeneTreffer, ebenePos;
    var posTimer = null;

    // =================================================================
    // IRIS
    // =================================================================
    // höchstens 6 Abrufe gleichzeitig; Antworten werden zwischengespeichert (fchg nur 60 s)
    var xmlCache = {}, laufend = 0, warteschlange = [], MAX_GLEICHZEITIG = 6;
    function holeXml(url, gueltigMs) {
        var c = xmlCache[url];
        if (c && (!c.bis || c.bis > Date.now())) return c.p;
        var p = new Promise(function (ok) { warteschlange.push(ok); naechsterAbruf(); }).then(function () {
            return fetch(url, { cache: 'no-store' });
        }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        }).then(function (t) {
            var d = new DOMParser().parseFromString(t, 'application/xml');
            if (d.getElementsByTagName('parsererror').length) throw new Error('ungültige Antwort');
            return d;
        });
        p.then(fertig, fertig);
        xmlCache[url] = { p: p, bis: gueltigMs ? Date.now() + gueltigMs : 0 };
        p.catch(function () { delete xmlCache[url]; });
        return p;
    }
    function naechsterAbruf() {
        while (laufend < MAX_GLEICHZEITIG && warteschlange.length) { laufend++; warteschlange.shift()(); }
    }
    function fertig() { laufend--; naechsterAbruf(); }
    function zwei(n) { return (n < 10 ? '0' : '') + n; }
    function irisZeit(s) {
        if (!s || s.length < 10) return null;
        return new Date(2000 + +s.substr(0, 2), +s.substr(2, 2) - 1, +s.substr(4, 2), +s.substr(6, 2), +s.substr(8, 2));
    }
    function attr(el, n) { return el ? (el.getAttribute(n) || '') : ''; }
    function plan(eva, stunde) {
        var t = zwei(stunde.getFullYear() % 100) + zwei(stunde.getMonth() + 1) + zwei(stunde.getDate());
        return holeXml(K.iris + '/plan/' + eva + '/' + t + '/' + zwei(stunde.getHours()));
    }
    function stundeVon(d, versatz) { var x = new Date(d.getTime() + versatz * 3600000); x.setMinutes(0, 0, 0); return x; }

    // Station (Name, RL100 oder EVA) -> {name, eva, rl100}; Ergebnisse im Browser merken
    var stCache = B.speicherLies('ep-iris-stationen') || {};
    function station(begriff) {
        var k = norm(begriff);
        if (stCache[k]) return Promise.resolve(stCache[k]);
        var b = bahnhoefe.filter(function (x) { return norm(x.rl100) === k || norm(x.name) === k || x.eva === String(begriff).trim(); })[0];
        if (b && b.eva) return Promise.resolve({ name: b.name, eva: b.eva, rl100: b.rl100 });
        if (/^\d{7}$/.test(String(begriff).trim())) return Promise.resolve({ name: begriff, eva: String(begriff).trim(), rl100: '' });
        return B.stationSuchen(String(begriff).split('/')[0].trim()).then(function (t) {
            var genau = t.filter(function (s) { return norm(s.name) === k || norm(s.rl100) === k; })[0] || (t.length === 1 ? t[0] : null);
            if (!genau) throw new Error('Bahnhof „' + begriff + '“ bei der DB nicht gefunden');
            stCache[k] = genau;
            B.speicherSchreib('ep-iris-stationen', stCache);
            return genau;
        });
    }

    function parallel(liste, anzahl, fn) {
        var i = 0, erg = new Array(liste.length);
        function weiter() {
            if (i >= liste.length) return Promise.resolve();
            var j = i++;
            return Promise.resolve().then(function () { return fn(liste[j], j); })
                .then(function (r) { erg[j] = r; }, function () { erg[j] = null; }).then(weiter);
        }
        var l = [];
        for (var k = 0; k < Math.min(anzahl, liste.length); k++) l.push(weiter());
        return Promise.all(l).then(function () { return erg; });
    }

    // "RE 4118" -> {kat:'RE', nr:'4118'}
    function leseZug(t) {
        var m = String(t || '').trim().match(/^([A-Za-zÄÖÜäöü]*)\s*(\d+)$/);
        return m ? { kat: m[1].toUpperCase(), nr: m[2] } : null;
    }

    function passtKat(z, el, tl) {
        return !z.kat || norm(attr(tl, 'c')) === norm(z.kat) ||
            norm(attr(el.getElementsByTagName('dp')[0] || el.getElementsByTagName('ar')[0], 'l')) === norm(z.kat);
    }

    // Züge OHNE Bahnhof finden (verbindungen.html): an Knotenbahnhöfen suchen, Stunde für Stunde ab der
    // ungefähren Abfahrt (z.ab) bzw. vor der ungefähren Ankunft (z.an). Ein Fund an irgendeinem Halt genügt,
    // denn IRIS liefert dort den ganzen Laufweg. beiFund(z) wird für jeden gefundenen Zug sofort aufgerufen.
    function stundenFuer(z, w) {
        var erg = [];
        function h(d, v) { var x = new Date(d.getTime() + v * 3600000); x.setMinutes(0, 0, 0); erg.push(x.getTime()); }
        if (z.ab && z.an) {
            if (z.ab.getTime() + (w - 1) * 3600000 <= z.an.getTime()) h(z.ab, w);
            if (z.an.getTime() - (w - 1) * 3600000 >= z.ab.getTime()) h(z.an, -w);
        } else if (z.ab) { h(z.ab, w); if (w === 1) h(z.ab, -1); }
        else if (z.an) { h(z.an, -w); if (w === 1) h(z.an, 1); }
        else { h(new Date(), w); if (w) h(new Date(), -w); }
        return erg;
    }
    function sucheZuege(liste, beiFund, melde) {
        var V = K.verbindungen || {}, max = V.suchStunden || 10;
        var knoten = (V.suchbahnhoefe || []).map(function (t) {
            var p = String(t).trim().split(/\s+/);
            return { rl100: p[0], eva: p[1], name: p[0] };
        }).filter(function (k) { return /^\d{7}$/.test(k.eva); });
        var offen = liste.filter(function (z) { return !z.fund; });

        function pruefe(doc, st) {
            var nachNr = {};
            offen.forEach(function (z) { (nachNr[z.nr] = nachNr[z.nr] || []).push(z); });
            Array.prototype.forEach.call(doc.getElementsByTagName('s'), function (el) {
                var tl = el.getElementsByTagName('tl')[0], kand = tl && nachNr[attr(tl, 'n')];
                if (!kand) return;
                kand.forEach(function (z) {
                    if (z.fund || !passtKat(z, el, tl)) return;
                    var name = attr(doc.documentElement, 'station') || st.name;
                    z.fund = { el: el, tl: tl, station: name, st: { name: name, eva: st.eva, rl100: st.rl100 } };
                    beiFund(z);
                });
            });
            offen = offen.filter(function (z) { return !z.fund; });
        }
        function welle(w, stationen, bis, text) {
            if (!offen.length || w > bis) return Promise.resolve();
            var auftraege = [], index = {};
            stationen.forEach(function (st) {
                offen.forEach(function (z) {
                    stundenFuer(z, w).forEach(function (t) {
                        var k = st.eva + '|' + t;
                        if (!index[k]) { index[k] = { st: st, t: t, zuege: [] }; auftraege.push(index[k]); }
                        index[k].zuege.push(z);
                    });
                });
            });
            if (melde) melde(text + ' (' + (w + 1) + '. Stunde, noch ' + offen.length + (offen.length === 1 ? ' Zug)' : ' Züge)'));
            return parallel(auftraege, MAX_GLEICHZEITIG, function (a) {
                if (!a.zuege.some(function (z) { return !z.fund; })) return null;     // schon alle gefunden
                return plan(a.st.eva, new Date(a.t)).then(function (doc) { pruefe(doc, a.st); }, function () { /* Stunde ohne Daten */ });
            }).then(function () { return welle(w + 1, stationen, bis, text); });
        }
        return welle(0, knoten, max, 'Suche an Knotenbahnhöfen').then(function () {
            if (!offen.length) return;
            var weitere = bahnhoefe.filter(function (b) {
                return /^\d{7}$/.test(String(b.eva || '').trim()) && !knoten.some(function (k) { return k.eva === String(b.eva).trim(); });
            }).slice(0, 80).map(function (b) { return { eva: String(b.eva).trim(), rl100: b.rl100 || '', name: b.name }; });
            return welle(0, weitere, Math.min(max, 6), 'Suche an weiteren Bahnhöfen');
        }).then(function () {
            offen.forEach(function (z) { z.nichtGefunden = true; });
            return offen;
        });
    }

    // Nächste Betriebsstellen zu einem Punkt (Meter), nächste zuerst
    function naechsteStellen(p, maxM, anzahl) {
        var l = [];
        stellen.forEach(function (x) {
            var lat = parseFloat(x.lat), lon = parseFloat(x.lon);
            if (isNaN(lat) || Math.abs(lat - p[0]) > 0.03 || Math.abs(lon - p[1]) > 0.05) return;
            var d = km(p, [lat, lon]);
            if (d <= maxM) l.push({ d: d, name: x.name, rl100: x.rl100 });
        });
        return l.sort(function (a, b) { return a.d - b.d; }).slice(0, anzahl || 3);
    }

    // Schreibweisen eines Bahnhofsnamens: "Hauptbahnhof Koblenz" / "Koblenz Hauptbahnhof" -> "Koblenz Hbf", "Bahnhof Andernach" -> "Andernach"
    function namensVarianten(name) {
        var n = String(name || '').replace(/\s+/g, ' ').trim(), l = [];
        if (!n) return l;
        l.push(n);
        var m = n.match(/^(?:Hauptbahnhof|Hbf\.?)\s+(.+)$/i) || n.match(/^(.+?)\s+(?:Hauptbahnhof|Hbf\.?)$/i);
        if (m) l.push(m[1] + ' Hbf');
        m = n.match(/^(?:Bahnhof|Bf\.?|Haltepunkt|Hp\.?)\s+(.+)$/i);
        if (m) l.push(m[1]);
        return l.filter(function (x, i) { return x && l.indexOf(x) === i; });
    }

    // Bahnhof zu einem Ort aus einer Fremdquelle (CSV): erst über den Namen, sonst über die
    // Geokoordinate (nächste Betriebsstellen im Umkreis von 2 km)
    function stationFuer(name, lat, lon) {
        var versuche = [];
        namensVarianten(name).forEach(function (v) { if (versuche.indexOf(v) < 0) versuche.push(v); });
        if (!(isFinite(lat) && isFinite(lon))) {               // keine Geodaten: Koordinate über den Namen
            for (var i = 0; i < versuche.length && !(isFinite(lat) && isFinite(lon)); i++) { var p = ortKoordinate(versuche[i]); if (p) { lat = p[0]; lon = p[1]; } }
        }
        if (isFinite(lat) && isFinite(lon)) naechsteStellen([lat, lon], 2000, 4).forEach(function (x) { if (x.rl100) versuche.push(x.rl100); });
        function weiter(i) {
            if (i >= versuche.length) return Promise.reject(new Error('Kein Bahnhof zu „' + (name || 'Koordinate') + '“ gefunden'));
            return station(versuche[i]).catch(function () { return weiter(i + 1); });
        }
        return weiter(0);
    }

    // Zug an einem Bahnhof zur ungefähren Zeit finden – über die Zugnummer ODER die Linie
    // (Fremdquellen nennen oft nur "RE 1" statt "RE 4118"). art: 'ab' = Abfahrt, 'an' = Ankunft.
    // Zugnummer: Zeitabweichung bis 3 Std.; Linie: nächstgelegene Fahrt, höchstens 45 min daneben.
    function sucheAmBahnhof(z, st, zeit, art) {
        var bestNr = null, bestLinie = null, linie = norm((z.kat || '') + (z.nr || ''));
        return Promise.all([0, -1, 1, -2, 2].map(function (v) {
            return plan(st.eva, stundeVon(zeit, v)).then(function (doc) {
                var name = attr(doc.documentElement, 'station') || st.name;
                Array.prototype.forEach.call(doc.getElementsByTagName('s'), function (el) {
                    var tl = el.getElementsByTagName('tl')[0], e = el.getElementsByTagName(art === 'an' ? 'ar' : 'dp')[0];
                    if (!tl || !e) return;
                    var t = irisZeit(attr(e, 'pt'));
                    if (!t) return;
                    var d = Math.abs(t - zeit), k = { el: el, tl: tl, station: name, st: st, d: d };
                    if (attr(tl, 'n') === z.nr && passtKat(z, el, tl)) { if (d <= 3 * 3600000 && (!bestNr || d < bestNr.d)) bestNr = k; }
                    else if (z.kat && norm(attr(e, 'l')) === linie && d <= 45 * 60000 && (!bestLinie || d < bestLinie.d)) bestLinie = k;
                });
            }).catch(function () { /* Stunde ohne Daten */ });
        })).then(function () { return bestNr || bestLinie; });
    }

    // Koordinate zu einem Ortsnamen (Liste "Bahnhöfe", sonst Betriebsstellen der DB) -> [lat, lon] oder null
    function ortKoordinate(name) {
        var namen = namensVarianten(name).map(norm), k = namen[0];
        if (!k) return null;
        function passt(x) { var n = norm(x.name).replace(/\s+/g, ' '); return namen.indexOf(n) > -1 || norm(x.rl100) === k; }
        var b = bahnhoefe.filter(function (x) { return passt(x) && x.lat && x.lon; })[0] || stellen.filter(function (x) { return passt(x) && x.lat && x.lon; })[0];
        return b ? [parseFloat(String(b.lat).replace(',', '.')), parseFloat(String(b.lon).replace(',', '.'))] : null;
    }

    // Zug OHNE Zugnummer finden: direkte Verbindung von "von" nach "nach" zur erfassten Zeit.
    // Gesucht wird am Abfahrtsort (Abfahrt ± 30 min, Ziel im weiteren Laufweg), sonst am Ankunftsort
    // (Ankunft ± 30 min, Abfahrtsort im bisherigen Laufweg). Umstiege werden nicht erkannt.
    function findeVerbindung(z, von, nach) {
        function nameVon(o) { return stationFuer(o.name, o.lat, o.lon).then(function (st) { return st; }, function () { return null; }); }
        return Promise.all([nameVon(von), nameVon(nach)]).then(function (st) {
            var stA = st[0], stB = st[1];
            function kennt(liste, o, s) {
                var namen = [o.name, s && s.name].filter(Boolean).map(norm);
                return liste.some(function (x) { x = norm(x); return namen.some(function (n) { return x === n || (n.length > 5 && (x.indexOf(n) === 0 || n.indexOf(x) === 0)); }); });
            }
            function suche(stHier, zeit, art, anderer, stAnderer) {
                if (!stHier || !zeit) return Promise.resolve(null);
                var best = null;
                return Promise.all([0, -1, 1].map(function (v) {
                    return plan(stHier.eva, stundeVon(zeit, v)).then(function (doc) {
                        var name = attr(doc.documentElement, 'station') || stHier.name;
                        Array.prototype.forEach.call(doc.getElementsByTagName('s'), function (el) {
                            var tl = el.getElementsByTagName('tl')[0], e = el.getElementsByTagName(art === 'an' ? 'ar' : 'dp')[0];
                            if (!tl || !e) return;
                            var t = irisZeit(attr(e, 'pt')), d = t ? Math.abs(t - zeit) : Infinity;
                            if (d > 30 * 60000 || !kennt(attr(e, 'ppth').split('|'), anderer, stAnderer)) return;
                            if (!best || d < best.d) best = { el: el, tl: tl, station: name, st: stHier, d: d };
                        });
                    }).catch(function () { /* Stunde ohne Daten */ });
                })).then(function () { return best; });
            }
            return suche(stA, von.zeit, 'ab', nach, stB).then(function (f) { return f || suche(stB, nach.zeit, 'an', von, stA); });
        }).then(function (f) {
            if (f) { z.fund = f; z.ort = f.st.rl100 || f.station; }
            return !!f;
        });
    }

    // Für einen Eintrag mit Orten [{name, lat, lon, zeit, art}] den Zug suchen; setzt z.fund
    function findeAnOrten(z, orte) {
        var i = 0;
        function weiter() {
            if (z.fund || i >= orte.length) return Promise.resolve(!!z.fund);
            var o = orte[i++];
            if (!o.zeit) return weiter();
            return stationFuer(o.name, o.lat, o.lon).then(function (st) { return sucheAmBahnhof(z, st, o.zeit, o.art); })
                .then(function (f) { if (f) { z.fund = f; z.ort = f.st.rl100 || f.station; } }, function () { /* Ort ohne Bahnhof */ })
                .then(weiter);
        }
        return weiter();
    }

    // Zug am Bahnhof finden: Stunden um "jetzt" herum, heute
    function findeZug(z) {
        if (z.fund) { z.ortName = z.fund.station; if (!z.ort) z.ort = z.fund.st.rl100 || z.fund.station; return Promise.resolve(z.fund); }
        return station(z.ort).then(function (st) {
            z.ortName = st.name;
            var heute = new Date(), h0 = z.stunde != null ? z.stunde : heute.getHours(), versuche = [];
            for (var d = 0; d < 24; d++) {
                [h0 + d, h0 - d].forEach(function (h) { if (h >= 0 && h <= 23 && versuche.indexOf(h) < 0) versuche.push(h); });
            }
            var gefunden = null;
            function welle(i) {
                if (gefunden || i >= versuche.length) return Promise.resolve();
                var stapel = versuche.slice(i, i + 4);
                return Promise.all(stapel.map(function (h) {
                    var s = new Date(heute); s.setHours(h, 0, 0, 0);
                    return plan(st.eva, s).then(function (doc) {
                        Array.prototype.forEach.call(doc.getElementsByTagName('s'), function (el) {
                            var tl = el.getElementsByTagName('tl')[0];
                            if (!gefunden && tl && attr(tl, 'n') === z.nr && passtKat(z, el, tl))
                                gefunden = { el: el, tl: tl, station: attr(doc.documentElement, 'station') || st.name, st: st };
                        });
                    }).catch(function () { /* Stunde ohne Daten */ });
                })).then(function () { return welle(i + 4); });
            }
            return welle(0).then(function () {
                if (!gefunden) throw new Error(z.zug + ' hält heute nicht in ' + st.name);
                return gefunden;
            });
        });
    }

    // Laufweg mit Zeiten an allen Halten
    function ladeLauf(z, melde) {
        melde = melde || function () {};
        z.status = 'Zug wird gesucht …'; melde(z);
        return findeZug(z).then(function (f) {
            var id = attr(f.el, 'id'), m = id.match(/^(-?\d+-\d{10})-\d+$/);
            z.fahrt = m ? m[1] : id;
            z.kat = attr(f.tl, 'c'); z.zug = (z.kat + ' ' + attr(f.tl, 'n')).trim();
            var ar = f.el.getElementsByTagName('ar')[0], dp = f.el.getElementsByTagName('dp')[0];
            z.linie = attr(dp, 'l') || attr(ar, 'l');
            var vor = attr(ar, 'ppth') ? attr(ar, 'ppth').split('|') : [], nach = attr(dp, 'ppth') ? attr(dp, 'ppth').split('|') : [];
            z.halte = vor.concat([f.station]).concat(nach).map(function (n) { return { name: n }; });
            var i0 = vor.length, h = z.halte[i0];
            h.an = irisZeit(attr(ar, 'pt')); h.ab = irisZeit(attr(dp, 'pt')); h.gleis = attr(dp, 'pp') || attr(ar, 'pp');
            h.eva = f.st.eva; h.rl100 = f.st.rl100; z.bezug = i0;
            z.start = z.halte[0].name; z.ziel = z.halte[z.halte.length - 1].name;
            z.status = 'Fahrplan an ' + z.halte.length + ' Halten wird geladen …'; melde(z);
            z.id = id;

            // aktuelle Verspätung am gewählten Bahnhof
            var verspaetung = holeVerspaetung(z);

            // Stationen (EVA, RL100) aller Halte
            return parallel(z.halte, 6, function (hh) {
                if (hh.eva) return;
                return station(hh.name).then(function (st) { hh.eva = st.eva; hh.rl100 = st.rl100; });
            }).then(function () { return zeitenSuchen(z); }).then(function () { return verspaetung; });
        }).then(function (v) {
            z.verspaetung = v || 0;
            z.halte.forEach(function (hh) {
                var o = nachRl100[norm(hh.rl100)];
                if (o) { hh.lat = o.lat; hh.lon = o.lon; }
            });
            baueLinie(z);
            z.status = '';
            melde(z);
        }).catch(function (e) {
            z.fehler = e.message || String(e); z.status = '';
            melde(z);
        });
    }

    // Verspätung (Minuten) am gewählten Bahnhof aus den Echtzeitänderungen (60 s zwischengespeichert)
    function holeVerspaetung(z) {
        var h = z.halte[z.bezug];
        return holeXml(K.iris + '/fchg/' + h.eva, 60000).then(function (doc) {
            var s = Array.prototype.filter.call(doc.getElementsByTagName('s'), function (x) { return attr(x, 'id') === z.id; })[0];
            if (!s) return 0;
            var c = s.getElementsByTagName('dp')[0] || s.getElementsByTagName('ar')[0], ref = h.ab || h.an;
            z.ausfall = attr(c, 'cs') === 'c';
            var ct = irisZeit(attr(c, 'ct'));
            return ct && ref ? Math.round((ct - ref) / 60000) : 0;
        }).catch(function () { return z.verspaetung || 0; });
    }

    // Verspätung neu abfragen und Zeit-Weg-Linie anpassen; Rückgabe: true, wenn sich etwas geändert hat
    function aktualisiereVerspaetung(z) {
        if (!z.halte || z.fehler) return Promise.resolve(false);
        var vorher = z.verspaetung, ausfallVorher = z.ausfall;
        return holeVerspaetung(z).then(function (v) {
            z.verspaetung = v || 0;
            if (z.verspaetung !== vorher) baueLinie(z);
            return z.verspaetung !== vorher || z.ausfall !== ausfallVorher;
        });
    }

    // Stand eines Zuges zur Zeit t: {art: 'vor'|'unterwegs'|'halt'|'ende', halt, naechster}
    function stand(z, t) {
        if (!z.verlauf || z.verlauf.length < 2) return null;
        var v = (z.verspaetung || 0) * 60000, mit = z.halte.filter(function (h) { return h.an || h.ab; });
        function zeit(h, art) { var x = art === 'an' ? (h.an || h.ab) : (h.ab || h.an); return x.getTime() + (z.halte.indexOf(h) >= z.bezug ? v : 0); }
        if (t < zeit(mit[0], 'ab')) return { art: 'vor', naechster: mit[0], zeit: new Date(zeit(mit[0], 'ab')) };
        for (var i = 0; i < mit.length; i++) {
            if (t >= zeit(mit[i], 'an') && t <= zeit(mit[i], 'ab')) return { art: 'halt', halt: mit[i], zeit: new Date(zeit(mit[i], 'ab')) };
            if (i + 1 < mit.length && t > zeit(mit[i], 'ab') && t < zeit(mit[i + 1], 'an'))
                return { art: 'unterwegs', halt: mit[i], naechster: mit[i + 1], zeit: new Date(zeit(mit[i + 1], 'an')) };
        }
        return { art: 'ende', halt: mit[mit.length - 1] };
    }

    // Zeiten an den übrigen Halten: Stunde für Stunde vom bekannten Halt aus nach vorn und hinten
    function zeitenSuchen(z) {
        var ref = z.halte[z.bezug].ab || z.halte[z.bezug].an;
        function offen() { return z.halte.filter(function (h, i) { return i !== z.bezug && !h.an && !h.ab && h.eva && !h.fehlt; }); }
        function welle(w) {
            var liste = offen();
            if (!liste.length || w > 10) { liste.forEach(function (h) { h.fehlt = true; }); return Promise.resolve(); }
            return parallel(liste, 6, function (h) {
                var i = z.halte.indexOf(h);
                return plan(h.eva, stundeVon(ref, i > z.bezug ? w : -w)).then(function (doc) {
                    Array.prototype.forEach.call(doc.getElementsByTagName('s'), function (el) {
                        if (attr(el, 'id').indexOf(z.fahrt + '-') !== 0) return;
                        var ar = el.getElementsByTagName('ar')[0], dp = el.getElementsByTagName('dp')[0];
                        h.an = irisZeit(attr(ar, 'pt')); h.ab = irisZeit(attr(dp, 'pt')); h.gleis = attr(dp, 'pp') || attr(ar, 'pp');
                    });
                }).catch(function () { /* weiter */ });
            }).then(function () { return welle(w + 1); });
        }
        return welle(0);
    }

    // =================================================================
    // Linienführung und Zeit-Weg-Linie
    // =================================================================
    function km(a, b) { return G.abstandM(a, b); }

    function streckenVon(rl) { var o = nachRl100[norm(rl)]; return o ? Object.keys(o.nrs) : []; }

    function aufStrecke(nr, p) {
        var r = G.punktZuStrecken(netz, p[0], p[1], 600, nr);
        return r.length ? r[0].km : null;
    }

    function stueck(nr, a, b) {
        var ka = aufStrecke(nr, a), kb = aufStrecke(nr, b);
        if (ka == null || kb == null) return null;
        var l = G.teilLinie(netz, nr, ka, kb);
        return l && l.length > 1 ? l : null;
    }

    function laenge(pts) { var s = 0; for (var i = 1; i < pts.length; i++) s += km(pts[i - 1], pts[i]); return s; }

    // Weg zwischen zwei Halten: gemeinsame Strecke, sonst über einen Verknüpfungspunkt, sonst Luftlinie
    function weg(A, B2) {
        var a = [A.lat, A.lon], b = [B2.lat, B2.lon], luft = km(a, b), best = null;
        var sa = streckenVon(A.rl100), sb = streckenVon(B2.rl100);
        sa.filter(function (n) { return sb.indexOf(n) > -1; }).forEach(function (nr) {
            var l = stueck(nr, a, b);
            if (l) { var L = laenge(l); if (L < luft * 2.5 + 2000 && (!best || L < best.L)) best = { pts: l, L: L }; }
        });
        if (best) return best;
        // Verknüpfungspunkt X (liegt an einer Strecke von A und einer von B)
        var kand = [];
        sa.forEach(function (na) {
            (nrIndex[na] || []).forEach(function (x) {
                var o = nachRl100[x];
                if (!o || x === norm(A.rl100) || x === norm(B2.rl100)) return;
                Object.keys(o.nrs).forEach(function (nb) {
                    if (sb.indexOf(nb) > -1) kand.push({ x: o, na: na, nb: nb, d: km(a, [o.lat, o.lon]) + km([o.lat, o.lon], b) });
                });
            });
        });
        kand.sort(function (p, q) { return p.d - q.d; }).slice(0, 4).forEach(function (k) {
            if (k.d > luft * 2.5 + 2000) return;
            var x = [k.x.lat, k.x.lon], l1 = stueck(k.na, a, x), l2 = stueck(k.nb, x, b);
            if (l1 && l2) { var l = l1.concat(l2), L = laenge(l); if (!best || L < best.L) best = { pts: l, L: L }; }
        });
        return best || { pts: [a, b], L: luft, luftlinie: true };
    }

    // Zeit-Weg-Linie: Punkte [lat, lon, Zeit(ms)] mit Halten (an -> ab am selben Ort)
    function baueLinie(z) {
        var v = (z.verspaetung || 0) * 60000, mitKoord = z.halte.filter(function (h) { return h.lat != null && (h.an || h.ab); });
        z.verlauf = []; z.stuecke = [];
        function zeit(h, art) {
            var t = art === 'an' ? (h.an || h.ab) : (h.ab || h.an);
            return t.getTime() + (z.halte.indexOf(h) >= z.bezug ? v : 0);
        }
        for (var i = 0; i < mitKoord.length; i++) {
            var h = mitKoord[i];
            if (i === 0) { z.verlauf.push([h.lat, h.lon, zeit(h, 'an')]); }
            else {
                var vorher = mitKoord[i - 1], w = weg(vorher, h), t0 = zeit(vorher, 'ab'), t1 = zeit(h, 'an');
                z.stuecke.push({ pts: w.pts, luftlinie: !!w.luftlinie, von: vorher.name, bis: h.name });
                var L = laenge(w.pts) || 1, s = 0;
                for (var j = 1; j < w.pts.length; j++) {
                    s += km(w.pts[j - 1], w.pts[j]);
                    z.verlauf.push([w.pts[j][0], w.pts[j][1], t0 + (t1 - t0) * (s / L)]);
                }
                z.verlauf[z.verlauf.length - 1] = [h.lat, h.lon, t1];
            }
            if (zeit(h, 'ab') > zeit(h, 'an')) z.verlauf.push([h.lat, h.lon, zeit(h, 'ab')]);
        }
    }

    // Position zur Zeit t (ms) oder null
    function position(z, t) {
        var v = z.verlauf;
        if (!v || v.length < 2 || t < v[0][2] || t > v[v.length - 1][2]) return null;
        var lo = 0, hi = v.length - 1;
        while (hi - lo > 1) { var m = (lo + hi) >> 1; if (v[m][2] <= t) lo = m; else hi = m; }
        var a = v[lo], b = v[hi], f = b[2] === a[2] ? 0 : (t - a[2]) / (b[2] - a[2]);
        return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
    }

    // =================================================================
    // Vergleich zweier Züge
    // =================================================================
    function naechsteStelle(p) {
        var best = null;
        stellen.forEach(function (z) {
            var lat = parseFloat(z.lat), lon = parseFloat(z.lon);
            if (isNaN(lat) || Math.abs(lat - p[0]) > 0.05 || Math.abs(lon - p[1]) > 0.08) return;
            var d = km(p, [lat, lon]);
            if (!best || d < best.d) best = { d: d, name: z.name, rl100: z.rl100 };
        });
        return best;
    }

    function ortText(p) {
        var st = naechsteStelle(p), s = G.punktZuStrecken(netz, p[0], p[1], 300)[0];
        var t = st ? (st.d < 400 ? 'in ' : 'bei ') + st.name : '';
        if (s) t += (t ? ' · ' : '') + 'Strecke ' + s.nr + ', km ' + G.kmText(s.km);
        return t || (p[0].toFixed(5) + ', ' + p[1].toFixed(5));
    }

    function begegnungen(a, b) {
        if (!a.verlauf || !b.verlauf || a.verlauf.length < 2 || b.verlauf.length < 2) return [];
        var von = Math.max(a.verlauf[0][2], b.verlauf[0][2]), bis = Math.min(a.verlauf[a.verlauf.length - 1][2], b.verlauf[b.verlauf.length - 1][2]);
        var erg = [], nah = null, d = Infinity;
        // grob in 10-s-Schritten, in der Nähe (< 3 km) sekundengenau
        for (var t = von; t <= bis; t += (d < 3000 ? 1000 : 10000)) {
            var pa = position(a, t), pb = position(b, t);
            if (!pa || !pb) { d = Infinity; continue; }
            d = km(pa, pb);
            if (d <= BEGEGNUNG_M) {
                if (!nah || t - nah.ende > 60000) { nah = { min: d, t: t, pa: pa, pb: pb, ende: t }; erg.push(nah); }
                else { nah.ende = t; if (d < nah.min) { nah.min = d; nah.t = t; nah.pa = pa; nah.pb = pb; } }
            }
        }
        return erg.map(function (n) {
            var r = richtung(a, n.t), s = richtung(b, n.t), art;
            if (!r || !s) art = (!r && !s) ? 'gemeinsamer Halt' : 'ein Zug steht';
            else art = (r[0] * s[0] + r[1] * s[1]) < 0 ? 'Begegnung (Gegenrichtung)' : 'gleiche Richtung';
            var p = [(n.pa[0] + n.pb[0]) / 2, (n.pa[1] + n.pb[1]) / 2];
            return { t: new Date(n.t), dauer: Math.round((n.ende - n.t) / 60000), p: p, art: art, abstand: Math.round(n.min) };
        });
    }

    function richtung(z, t) {
        var p1 = position(z, t - 20000), p2 = position(z, t + 20000);
        if (!p1 || !p2) return null;
        var dx = (p2[1] - p1[1]) * Math.cos(p1[0] * Math.PI / 180), dy = p2[0] - p1[0], l = Math.sqrt(dx * dx + dy * dy);
        return l * 111320 < 30 ? null : [dx / l, dy / l];   // < 30 m in 40 s: steht
    }

    // Laufwege ohne Zeit: gemeinsame Halte, gemeinsame Abschnitte, Kreuzungen
    function beruehrungen(a, b) {
        var erg = { halte: [], abschnitte: [], kreuzungen: [] };
        a.halte.forEach(function (h) {
            var g = b.halte.filter(function (x) { return norm(x.name) === norm(h.name); })[0];
            if (g) erg.halte.push({ name: h.name, a: h, b: g });
        });
        var la = linie(a), lb = linie(b);
        if (la.length < 2 || lb.length < 2) return erg;
        var gitter = segmentGitter(lb);
        // gemeinsame Abschnitte: Punkte von A alle ~100 m, Abstand zu B
        var proben = verdichte(la, 100), lauf = null, nahe = [];
        proben.forEach(function (p) {
            var d = abstandZuLinie(p, lb, gitter);
            if (d <= GEMEINSAM_M) { nahe.push(p); if (!lauf) { lauf = { von: p, bis: p, n: 0, pts: [] }; erg.abschnitte.push(lauf); } lauf.bis = p; lauf.n++; lauf.pts.push(p); }
            else lauf = null;
        });
        erg.abschnitte = erg.abschnitte.filter(function (x) { return x.n >= 10; })   // ab ca. 1 km
            .map(function (x) { return { von: x.von, bis: x.bis, pts: x.pts, km: Math.round(x.n / 10 * 10) / 10 }; });
        var nahGitter = {};
        nahe.forEach(function (p) { (nahGitter[Math.floor(p[0] / 0.005) + ',' + Math.floor(p[1] / 0.005)] = nahGitter[Math.floor(p[0] / 0.005) + ',' + Math.floor(p[1] / 0.005)] || []).push(p); });
        function imGemeinsamen(q) {
            for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
                var l = nahGitter[(Math.floor(q[0] / 0.005) + dy) + ',' + (Math.floor(q[1] / 0.005) + dx)] || [];
                for (var i = 0; i < l.length; i++) if (km(l[i], q) < 250) return true;
            }
            return false;
        }
        // Kreuzungen: Schnittpunkte außerhalb gemeinsamer Abschnitte
        for (var i = 1; i < la.length; i++) {
            kandidaten(la[i - 1], la[i], gitter).forEach(function (j) {
                var s = schnitt(la[i - 1], la[i], lb[j - 1], lb[j]);
                if (!s) return;
                var inGemeinsam = imGemeinsamen(s);
                var doppelt = erg.kreuzungen.some(function (k) { return km(k, s) < 300; });
                if (!inGemeinsam && !doppelt) erg.kreuzungen.push(s);
            });
        }
        return erg;
    }

    function linie(z) { var l = []; (z.stuecke || []).forEach(function (s) { l = l.concat(s.pts); }); return l; }
    function verdichte(pts, m) {
        var aus = [pts[0]];
        for (var i = 1; i < pts.length; i++) {
            var d = km(pts[i - 1], pts[i]), n = Math.floor(d / m);
            for (var k = 1; k <= n; k++) aus.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k / (n + 1), pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k / (n + 1)]);
            aus.push(pts[i]);
        }
        return aus;
    }
    var ZELLE = 0.01;
    function segmentGitter(pts) {
        var g = {};
        for (var j = 1; j < pts.length; j++) {
            var a = pts[j - 1], b = pts[j];
            for (var y = Math.floor(Math.min(a[0], b[0]) / ZELLE); y <= Math.floor(Math.max(a[0], b[0]) / ZELLE); y++)
                for (var x = Math.floor(Math.min(a[1], b[1]) / ZELLE); x <= Math.floor(Math.max(a[1], b[1]) / ZELLE); x++)
                    (g[y + ',' + x] = g[y + ',' + x] || []).push(j);
        }
        return { g: g, pts: pts };
    }
    function kandidaten(a, b, gitter) {
        var s = {};
        for (var y = Math.floor(Math.min(a[0], b[0]) / ZELLE) - 1; y <= Math.floor(Math.max(a[0], b[0]) / ZELLE) + 1; y++)
            for (var x = Math.floor(Math.min(a[1], b[1]) / ZELLE) - 1; x <= Math.floor(Math.max(a[1], b[1]) / ZELLE) + 1; x++)
                (gitter.g[y + ',' + x] || []).forEach(function (j) { s[j] = true; });
        return Object.keys(s).map(Number);
    }
    function abstandZuStrecke(p, a, b) {
        var c = Math.cos(p[0] * Math.PI / 180), ax = (a[1] - p[1]) * c * 111320, ay = (a[0] - p[0]) * 110574,
            bx = (b[1] - p[1]) * c * 111320, by = (b[0] - p[0]) * 110574, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        var t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        return Math.sqrt(Math.pow(ax + t * dx, 2) + Math.pow(ay + t * dy, 2));
    }
    function abstandZuLinie(p, pts, gitter) {
        var best = Infinity;
        kandidaten(p, p, gitter).forEach(function (j) { best = Math.min(best, abstandZuStrecke(p, pts[j - 1], pts[j])); });
        return best;
    }
    function schnitt(p1, p2, p3, p4) {
        var d = (p2[1] - p1[1]) * (p4[0] - p3[0]) - (p2[0] - p1[0]) * (p4[1] - p3[1]);
        if (Math.abs(d) < 1e-14) return null;
        var t = ((p3[1] - p1[1]) * (p4[0] - p3[0]) - (p3[0] - p1[0]) * (p4[1] - p3[1])) / d;
        var u = ((p3[1] - p1[1]) * (p2[0] - p1[0]) - (p3[0] - p1[0]) * (p2[1] - p1[1])) / d;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;
        return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
    }

    // =================================================================
    // Seite
    // =================================================================
    function speichere() {
        var heute = new Date();
        B.speicherSchreib(SPEICHER, { tag: heute.toDateString(), liste: zuege.map(function (z) { return { zug: z.eingabe, ort: z.ort }; }) });
        var q = zuege.map(function (z) { return encodeURIComponent(z.eingabe) + '@' + encodeURIComponent(z.ort); }).join(',');
        try { history.replaceState(null, '', location.pathname + (q ? '?z=' + q : '')); } catch (e) { /* file:// */ }
    }

    function neuerZug(eingabe, ort) {
        var p = leseZug(eingabe);
        if (!p || !ort) return null;
        var schon = zuege.filter(function (z) { return z.nr === p.nr && norm(z.kat) === norm(p.kat); })[0];
        if (schon) return schon;
        if (zuege.length >= MAX_ZUEGE) { $('ep-zgHinweis').textContent = 'Höchstens ' + MAX_ZUEGE + ' Züge gleichzeitig.'; return null; }
        var frei = FARBEN.filter(function (f) { return !zuege.some(function (z) { return z.farbe === f; }); })[0] || FARBEN[0];
        var z = { eingabe: (p.kat + ' ' + p.nr).trim(), zug: (p.kat + ' ' + p.nr).trim(), kat: p.kat, nr: p.nr, ort: ort.trim(), farbe: frei };
        zuege.push(z);
        return z;
    }

    function uhr(d) { return d ? zwei(d.getHours()) + ':' + zwei(d.getMinutes()) : ''; }

    function zeichneListe() {
        var box = $('ep-zgListe');
        box.innerHTML = zuege.length ? zuege.map(function (z) {
            var info = z.fehler ? '<span class="ep-rot">' + esc(z.fehler) + '</span>'
                : z.status ? esc(z.status)
                : esc(z.start || '') + ' → ' + esc(z.ziel || '') + (z.linie ? ' · ' + esc(z.linie) : '') +
                  (z.verspaetung > 0 ? ' · <span class="' + (z.verspaetung >= 5 ? 'ep-rot' : 'ep-orange') + '">+' + z.verspaetung + ' min</span>' : '') +
                  (z.verspaetung < 0 ? ' · ' + (-z.verspaetung) + ' min zu früh' : '') +
                  (z.ausfall ? ' · <span class="ep-rot">fällt aus</span>' : '');
            return '<div class="ep-zg-eintrag"><span class="ep-zg-farbe" style="background:' + z.farbe + '"></span>' +
                '<div class="ep-zg-text"><strong>' + esc(z.zug) + '</strong> <span class="ep-via">gewählt in ' + esc(z.ortName || z.ort) + '</span><div class="ep-via">' + info + '</div></div>' +
                (z.halte ? '<button type="button" class="ep-bhf-knopf" data-zoom="' + esc(z.nr) + '">Zeigen</button>' : '') +
                '<button type="button" class="ep-zg-weg" data-weg="' + esc(z.nr) + '" title="Entfernen">×</button></div>';
        }).join('') : '<div class="ep-bhf-leer">Noch kein Zug ausgewählt. Zugnummer und einen Bahnhof eingeben, an dem der Zug heute hält – oder auf einer Tafel auf die Zugnummer klicken.</div>';
    }

    function zeichneKarte(zoomen) {
        ebeneZuege.clearLayers(); ebeneTreffer.clearLayers();
        var grenzen = L.latLngBounds([]);
        zuege.forEach(function (z) {
            if (!z.stuecke) return;
            z.stuecke.forEach(function (s) {
                L.polyline(s.pts, { color: '#ffffff', weight: 8, opacity: 0.85 }).addTo(ebeneZuege);
                var l = L.polyline(s.pts, { color: z.farbe, weight: 4.5, opacity: 0.95, dashArray: s.luftlinie ? '6 6' : null }).addTo(ebeneZuege)
                    .bindTooltip(esc(z.zug) + (s.luftlinie ? ': ' + esc(s.von) + ' – ' + esc(s.bis) + ' (Verlauf unbekannt, Luftlinie)' : ''), { sticky: true });
                grenzen.extend(l.getBounds());
            });
            z.halte.forEach(function (h, i) {
                if (h.lat == null) return;
                var v = i >= z.bezug ? z.verspaetung || 0 : 0;
                L.circleMarker([h.lat, h.lon], { radius: i === z.bezug ? 6 : 4, color: z.farbe, weight: 2, fillColor: '#ffffff', fillOpacity: 1 })
                    .addTo(ebeneZuege)
                    .bindTooltip('<strong>' + esc(z.zug) + '</strong> · ' + esc(h.name) + (h.rl100 ? ' (' + esc(h.rl100) + ')' : '') +
                        '<br>' + (h.an ? 'an ' + uhr(h.an) : '') + (h.an && h.ab ? ' · ' : '') + (h.ab ? 'ab ' + uhr(h.ab) : '') +
                        (v > 0 ? ' <span class="ep-rot">+' + v + '</span>' : '') + (h.gleis ? ' · Gl. ' + esc(h.gleis) : '') +
                        (h.fehlt ? '<br><em>Zeit nicht ermittelt</em>' : ''));
            });
        });
        // Treffer
        paare().forEach(function (p) {
            p.beg.forEach(function (t) {
                L.marker(t.p, { icon: L.divIcon({ className: 'ep-zg-stern', html: '★', iconSize: [22, 22], iconAnchor: [11, 11] }) })
                    .addTo(ebeneTreffer).bindTooltip(esc(p.a.zug) + ' × ' + esc(p.b.zug) + ' · ' + uhr(t.t) + ' Uhr<br>' + esc(t.art));
            });
            p.ber.abschnitte.forEach(function (x) {
                L.polyline(x.pts, { color: '#7c3aed', weight: 14, opacity: 0.22 }).addTo(ebeneTreffer)
                    .bindTooltip('Gemeinsamer Abschnitt ' + esc(p.a.zug) + ' / ' + esc(p.b.zug) + ', ca. ' + x.km.toLocaleString('de-DE') + ' km', { sticky: true });
            });
            p.ber.kreuzungen.forEach(function (k) {
                L.marker(k, { icon: L.divIcon({ className: 'ep-zg-kreuz', html: '✖', iconSize: [18, 18], iconAnchor: [9, 9] }) })
                    .addTo(ebeneTreffer).bindTooltip('Laufwege kreuzen sich: ' + esc(p.a.zug) + ' / ' + esc(p.b.zug));
            });
        });
        if (zoomen && grenzen.isValid()) karte.fitBounds(grenzen, { padding: [30, 30] });
        zeichnePositionen();
    }

    function zeichnePositionen() {
        ebenePos.clearLayers();
        var t = Date.now();
        zuege.forEach(function (z) {
            var p = z.verlauf && position(z, t);
            if (!p) return;
            L.marker(p, { icon: L.divIcon({ className: 'ep-zg-pos', html: '<span style="background:' + z.farbe + '">' + esc(z.zug) + '</span>', iconSize: null }) })
                .addTo(ebenePos).bindTooltip(esc(z.zug) + ': ungefähre Position jetzt (Fahrplan' + (z.verspaetung ? ' + ' + z.verspaetung + ' min' : '') + ')');
        });
    }

    var paarCache = null;
    function paare() {
        if (paarCache) return paarCache;
        var l = [], fertig = zuege.filter(function (z) { return z.verlauf; });
        for (var i = 0; i < fertig.length; i++)
            for (var j = i + 1; j < fertig.length; j++)
                l.push({ a: fertig[i], b: fertig[j], beg: begegnungen(fertig[i], fertig[j]), ber: beruehrungen(fertig[i], fertig[j]) });
        return (paarCache = l);
    }

    function chip(z) { return '<span class="ep-zg-chip" style="border-color:' + z.farbe + ';color:' + z.farbe + '">' + esc(z.zug) + '</span>'; }

    function zeichneErgebnis() {
        var box = $('ep-zgErgebnis'), p = paare(), fertig = zuege.filter(function (z) { return z.verlauf; });
        if (fertig.length < 2) {
            box.innerHTML = '<div class="empty-message">' + (zuege.length < 2 ? 'Für Begegnungen und Kreuzungen mindestens zwei Züge auswählen.' : 'Fahrpläne werden geladen …') + '</div>';
        } else {
            var beg = [], ber = [];
            p.forEach(function (x) {
                x.beg.forEach(function (t) { beg.push({ a: x.a, b: x.b, t: t }); });
                // aufeinanderfolgende gemeinsame Halte (gleiche Strecke) zu einer Zeile zusammenfassen
                var gruppen = [];
                x.ber.halte.forEach(function (h) {
                    var ia = x.a.halte.indexOf(h.a), ib = x.b.halte.indexOf(h.b), g = gruppen[gruppen.length - 1];
                    if (g && ia === g.ia + 1 && Math.abs(ib - g.ib) === 1) { g.liste.push(h); g.ia = ia; g.ib = ib; }
                    else gruppen.push({ liste: [h], ia: ia, ib: ib });
                });
                gruppen.forEach(function (g) {
                    var h = g.liste[0], l = g.liste[g.liste.length - 1];
                    if (g.liste.length >= 3) {
                        ber.push({ a: x.a, b: x.b, art: g.liste.length + ' gemeinsame Halte', ort: h.name + ' – ' + l.name,
                            info: g.liste.map(function (y) { return esc(y.name); }).join(' · '), p: h.a.lat != null ? [h.a.lat, h.a.lon] : null });
                    } else g.liste.forEach(function (y) {
                        ber.push({ a: x.a, b: x.b, art: 'gemeinsamer Halt', ort: y.name,
                            info: esc(x.a.zug) + ' ' + zeitText(y.a) + ' · ' + esc(x.b.zug) + ' ' + zeitText(y.b), p: y.a.lat != null ? [y.a.lat, y.a.lon] : null });
                    });
                });
                x.ber.abschnitte.forEach(function (s) {
                    ber.push({ a: x.a, b: x.b, art: 'gemeinsamer Abschnitt', ort: ortKurz(s.von) + ' – ' + ortKurz(s.bis), info: 'ca. ' + s.km.toLocaleString('de-DE') + ' km', p: s.von });
                });
                x.ber.kreuzungen.forEach(function (k) {
                    ber.push({ a: x.a, b: x.b, art: 'Kreuzung der Laufwege', ort: ortText(k), info: '', p: k });
                });
            });
            beg.sort(function (u, v) { return u.t.t - v.t.t; });
            var html = '<section class="card ep-bhf-karte"><div class="card-header ep-ohne-klick">Begegnungen (' + beg.length + ')</div>';
            html += beg.length ? '<div class="ep-tafel-scroll"><table class="ep-tafel"><thead><tr><th>Uhrzeit</th><th>Züge</th><th>Art</th><th>Ort</th></tr></thead><tbody>' +
                beg.map(function (x) {
                    return '<tr data-lat="' + x.t.p[0] + '" data-lon="' + x.t.p[1] + '"><td class="ep-mono"><strong>' + uhr(x.t.t) + '</strong>' + (x.t.dauer > 1 ? '<div class="ep-via">' + x.t.dauer + ' min nah beieinander</div>' : '') + '</td>' +
                        '<td>' + chip(x.a) + ' ' + chip(x.b) + '</td><td>' + esc(x.t.art) + '<div class="ep-via">' + (x.t.abstand < 30 ? 'am selben Ort' : 'Abstand ≤ ' + x.t.abstand + ' m') + '</div></td><td>' + esc(ortText(x.t.p)) + '</td></tr>';
                }).join('') + '</tbody></table></div>'
                : '<div class="empty-message">Die ausgewählten Züge begegnen sich laut Fahrplan nicht.</div>';
            html += '<div class="ep-quelle">Zeiten aus dem Fahrplan, ab dem gewählten Bahnhof mit der dort gemeldeten Verspätung; Ort und Uhrzeit sind Schätzungen (±1–2 min).</div></section>';
            html += '<section class="card ep-bhf-karte"><div class="card-header ep-ohne-klick">Berührungspunkte der Laufwege (' + ber.length + ')</div>';
            html += ber.length ? '<div class="ep-tafel-scroll"><table class="ep-tafel"><thead><tr><th>Art</th><th>Züge</th><th>Ort</th><th></th></tr></thead><tbody>' +
                ber.map(function (x) {
                    return '<tr' + (x.p ? ' data-lat="' + x.p[0] + '" data-lon="' + x.p[1] + '"' : '') + '><td>' + esc(x.art) + '</td><td>' + chip(x.a) + ' ' + chip(x.b) + '</td><td>' + esc(x.ort) + '</td><td class="ep-via">' + x.info + '</td></tr>';
                }).join('') + '</tbody></table></div>'
                : '<div class="empty-message">Die Laufwege berühren sich nicht.</div>';
            html += '</section>';
            box.innerHTML = html;
        }
        // Fahrtverläufe
        box.insertAdjacentHTML('beforeend', fertig.map(function (z) {
            return '<details class="card ep-bhf-karte ep-aufklapp"><summary class="card-header">Fahrtverlauf ' + esc(z.zug) + ' (' + z.halte.length + ' Halte)</summary>' +
                '<div class="ep-tafel-scroll"><table class="ep-tafel"><thead><tr><th>Halt</th><th>RL100</th><th>an</th><th>ab</th><th>Gleis</th></tr></thead><tbody>' +
                z.halte.map(function (h, i) {
                    return '<tr class="' + (i === z.bezug ? 'ep-str-aktiv' : '') + '"' + (h.lat != null ? ' data-lat="' + h.lat + '" data-lon="' + h.lon + '"' : '') + '><td>' + esc(h.name) + '</td>' +
                        '<td>' + (h.rl100 ? '<a class="ep-rl100" href="bahnhof.html?b=' + encodeURIComponent(h.rl100) + '">' + esc(h.rl100) + '</a>' : '') + '</td>' +
                        '<td class="ep-mono">' + uhr(h.an) + '</td><td class="ep-mono">' + uhr(h.ab) + '</td><td>' + esc(h.gleis || '') + (h.fehlt ? '<span class="ep-via">Zeit nicht ermittelt</span>' : '') + '</td></tr>';
                }).join('') + '</tbody></table></div></details>';
        }).join(''));
    }

    function zeitText(h) { return (h.an ? 'an ' + uhr(h.an) : '') + (h.an && h.ab ? '/' : '') + (h.ab ? 'ab ' + uhr(h.ab) : ''); }
    function ortKurz(p) { var s = naechsteStelle(p); return s ? s.name : p[0].toFixed(4) + ', ' + p[1].toFixed(4); }

    function aktualisiere(zoomen) {
        paarCache = null;
        zeichneListe();
        zeichneKarte(zoomen);
        zeichneErgebnis();
        speichere();
    }

    function ladeUndZeige(z) {
        return ladeLauf(z, zeichneListe).then(function () { aktualisiere(true); });
    }

    // Geometrie, Betriebsstellen und Bahnhöfe laden (einmal je Seite)
    var grunddaten = null;
    function ladeGrunddaten() {
        if (grunddaten) return grunddaten;
        var geo = window.epStreckengeometrie ? Promise.resolve(window.epStreckengeometrie) : new Promise(function (ok, fehler) {
            var el = document.createElement('script');
            el.src = B.basisPfad + encodeURI(K.geometrie || 'Daten_Streckengeometrie.js');
            el.onload = function () { window.epStreckengeometrie ? ok(window.epStreckengeometrie) : fehler(new Error('Geometriedatei ohne Inhalt')); };
            el.onerror = function () { fehler(new Error('Die Datei ' + (K.geometrie || 'Daten_Streckengeometrie.js') + ' fehlt im Ordner dieser Seite.')); };
            document.head.appendChild(el);
        });
        grunddaten = Promise.all([geo, B.ladeStrecken().catch(function () { return []; }), B.ladeBahnhoefe().catch(function () { return []; })]).then(function (r) {
            netz = G.bereite(r[0]); stellen = r[1]; bahnhoefe = r[2].filter(function (b) { return b.name; });
            B.merkeBahnhoefe(bahnhoefe);
            stellen.forEach(function (z) {
                var k = norm(z.rl100), lat = parseFloat(z.lat), lon = parseFloat(z.lon);
                if (!k || isNaN(lat)) return;
                var o = nachRl100[k] = nachRl100[k] || { lat: lat, lon: lon, nrs: {}, rl100: z.rl100, name: z.name };
                if (z.streckennummer) { o.nrs[z.streckennummer] = true; (nrIndex[z.streckennummer] = nrIndex[z.streckennummer] || []).push(k); }
            });
            return { bahnhoefe: bahnhoefe };
        });
        return grunddaten;
    }

    // Leaflet-Karte mit Hintergrund (erster Kartendienst, der lädt)
    function neueKarte(elementId) {
        var k = L.map(elementId).setView([50.35, 7.59], 8);
        var dienste = [].concat(K.kacheln || []).filter(function (x) { return x && x.url; });
        if (!dienste.length) dienste = [{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap-Mitwirkende' }];
        (function grund(nr) {
            var kc = dienste[nr], opt = { attribution: kc.attribution || '', maxZoom: kc.maxZoom || 19, maxNativeZoom: kc.maxNativeZoom || kc.maxZoom || 19 };
            var e = kc.typ === 'wms' ? L.tileLayer.wms(kc.url, Object.assign(opt, { layers: kc.layers, format: kc.format || 'image/png' })) : L.tileLayer(kc.url, opt);
            var ok = false, fehler = 0;
            e.on('tileload', function () { ok = true; });
            e.on('tileerror', function () { if (!ok && ++fehler >= 3 && nr + 1 < dienste.length) { k.removeLayer(e); grund(nr + 1); } });
            e.addTo(k); e.bringToBack();
        })(0);
        L.control.scale({ imperial: false }).addTo(k);
        if (B.kartenVollbild) B.kartenVollbild(k);
        return k;
    }

    // Für andere Seiten (verbindungen.html)
    window.epZugKern = {
        ladeGrunddaten: ladeGrunddaten, ladeLauf: ladeLauf, sucheZuege: sucheZuege, findeAnOrten: findeAnOrten, findeVerbindung: findeVerbindung, ortKoordinate: ortKoordinate, aktualisiereVerspaetung: aktualisiereVerspaetung,
        position: position, stand: stand, begegnungen: begegnungen, ortText: ortText, leseZug: leseZug,
        neueKarte: neueKarte, uhr: function (d) { return d ? zwei(d.getHours()) + ':' + zwei(d.getMinutes()) : ''; }, parallel: parallel
    };

    // --- Karte ----------------------------------------------------------
    function baueKarte() {
        if (!window.L) { $('ep-zgKarte').innerHTML = '<div class="empty-message ep-bhf-warnung">Die Kartenbibliothek leaflet.js wurde nicht gefunden.</div>'; return; }
        karte = neueKarte('ep-zgKarte');
        ebeneZuege = L.layerGroup().addTo(karte);
        ebeneTreffer = L.layerGroup().addTo(karte);
        ebenePos = L.layerGroup().addTo(karte);
    }

    // --- Start ----------------------------------------------------------
    function start() {
        if (!$('ep-zgKarte')) return;
        if (typeof renderNav === 'function') { renderNav('ep-mainNav'); B.navAktiv(); }
        baueKarte();
        if (!karte) return;
        zeichneListe();

        // gespeicherte Auswahl (nur heute) + Züge aus der Adresse
        var gespeichert = B.speicherLies(SPEICHER), liste = [];
        if (gespeichert && gespeichert.tag === new Date().toDateString()) liste = gespeichert.liste || [];
        var m = location.search.match(/[?&]z=([^&#]*)/);
        if (m) m[1].split(',').forEach(function (t) {
            var teil = t.split('@');
            var zug = teil[0], ort = teil[1] || '';
            try { zug = decodeURIComponent(zug.replace(/\+/g, ' ')); ort = decodeURIComponent(ort.replace(/\+/g, ' ')); } catch (e) { /* roh */ }
            liste.push({ zug: zug, ort: ort });
        });

        $('ep-zgErgebnis').innerHTML = '<div class="empty-message">Strecken- und Fahrplandaten werden geladen …</div>';
        ladeGrunddaten().then(function () {
            $('ep-zgVorschlaege').innerHTML = bahnhoefe.map(function (b) { return '<option value="' + esc(b.rl100 || b.name) + '">' + esc(b.name) + '</option>'; }).join('');
            liste.forEach(function (x) { neuerZug(x.zug, x.ort); });
            aktualisiere(false);
            return parallel(zuege.slice(), 2, ladeUndZeige);
        }).catch(function (e) {
            $('ep-zgErgebnis').innerHTML = '<div class="empty-message ep-bhf-warnung">Daten nicht verfügbar: ' + esc(e.message || e) + '</div>';
        });

        $('ep-zgForm').addEventListener('submit', function (e) {
            e.preventDefault();
            if (!netz) return;
            $('ep-zgHinweis').textContent = '';
            var z = neuerZug($('ep-zgZug').value, $('ep-zgOrt').value);
            if (!z) { if (!$('ep-zgHinweis').textContent) $('ep-zgHinweis').textContent = 'Bitte Zugnummer (z. B. RE 4118) und Bahnhof (Name oder RL100) eingeben.'; return; }
            $('ep-zgZug').value = '';
            aktualisiere(false);
            if (!z.halte && !z.status) ladeUndZeige(z);
        });
        $('ep-zgLeeren').addEventListener('click', function () { zuege = []; aktualisiere(false); });
        document.addEventListener('click', function (e) {
            var w = e.target.closest ? e.target.closest('[data-weg], [data-zoom], tr[data-lat]') : null;
            if (!w || !$('ep-root').contains(w)) return;
            if (w.hasAttribute('data-weg')) {
                zuege = zuege.filter(function (z) { return z.nr !== w.getAttribute('data-weg'); });
                aktualisiere(false);
            } else if (w.hasAttribute('data-zoom')) {
                var z = zuege.filter(function (x) { return x.nr === w.getAttribute('data-zoom'); })[0];
                var l = z && z.stuecke && L.polyline(linie(z));
                if (l && l.getBounds().isValid()) karte.fitBounds(l.getBounds(), { padding: [30, 30] });
            } else if (!e.target.closest('a')) {
                karte.setView([+w.getAttribute('data-lat'), +w.getAttribute('data-lon')], 13);
                $('ep-zgKarte').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        });
        posTimer = setInterval(function () { if (!document.hidden && karte) zeichnePositionen(); }, 15000);
        setInterval(function () {
            if (document.hidden) return;
            Promise.all(zuege.map(aktualisiereVerspaetung)).then(function (r) { if (r.some(Boolean)) aktualisiere(false); });
        }, 60000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
