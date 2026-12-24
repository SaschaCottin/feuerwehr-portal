/*
 * Seitenüberwachung für das Feuerwehr-Portal (Cloudflare Worker mit D1-Datenbank und Zeitplan)
 *
 * Prüft eingetragene Internetseiten im eingestellten Abstand und merkt sich, was neu ist.
 * Bedienung: ueberwachung.html im Portal. Einrichtung: ANLEITUNG.md in diesem Ordner.
 *
 * Benötigte Einstellungen des Workers:
 *   Bindung  DB        D1-Datenbank (Tabellen werden beim ersten Aufruf angelegt)
 *   Geheimnis KENNWORT Kennwort zum Eintragen, Ändern, Löschen und Sofortprüfen (mindestens 12 Zeichen)
 *   Cron-Trigger       alle 5 Minuten (Ausdruck siehe ANLEITUNG.md)
 *
 * Schnittstelle (JSON):
 *   GET    /api/status               Seiten und Ergebnisse, neueste zuerst (öffentlich)
 *   POST   /api/anmelden             Kennwort prüfen
 *   POST   /api/seiten               Seite eintragen { url, name, modus: 'artikel'|'text', intervall: Minuten, 0 = nur bei Bedarf }
 *   PUT    /api/seiten/{id}          Name, Modus oder Intervall ändern
 *   DELETE /api/seiten/{id}          Seite mit ihren Ergebnissen löschen
 *   POST   /api/seiten/{id}/pruefen  sofort prüfen
 * Alle Aufrufe außer /api/status verlangen den Kopf "Authorization: Bearer <Kennwort>".
 */
const INTERVALLE = [0, 30, 60, 180, 360, 720, 1440];   // Minuten; 0 = nur bei Bedarf
const NEUVERSUCH = 30;           // Minuten bis zur Wiederholung nach einer fehlgeschlagenen Prüfung
const JE_LAUF = 3;               // so viele fällige Seiten je Zeitplan-Lauf
const MAX_SEITEN = 50;
const MAX_BYTES = 3000000;       // größere Seiten werden abgeschnitten
const MAX_ARTIKEL = 20;          // so viele neue Artikel je Prüfung einzeln melden
const MAX_BEKANNT = 1500;        // so viele Links je Seite merken
const MAX_ZEILEN = 3000;         // so viele Textzeilen je Seite vergleichen
const AUFBEWAHRUNG_TAGE = 90;
const MAX_AUSGABE = 300;
const MAX_FEHLVERSUCHE = 10;     // je Absender in 15 Minuten

const KOPF = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store'
};

class Fehler extends Error { constructor(status, text) { super(text); this.status = status; } }
function json(d, status = 200) {
  return new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...KOPF } });
}

// ---------------------------------------------------------------------
// Datenbank
// ---------------------------------------------------------------------
let bereit = false;
async function richteEin(db) {
  if (bereit) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS seiten (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, name TEXT NOT NULL,
      modus TEXT NOT NULL, intervall INTEGER NOT NULL, angelegt INTEGER NOT NULL, geprueft INTEGER, naechste INTEGER,
      geaendert INTEGER, fehler TEXT, info TEXT, stand TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS meldungen (id INTEGER PRIMARY KEY AUTOINCREMENT, seite INTEGER NOT NULL, zeit INTEGER NOT NULL,
      art TEXT NOT NULL, titel TEXT NOT NULL, url TEXT, text TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS meldungen_zeit ON meldungen (zeit DESC, id DESC)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fehlversuche (wer TEXT NOT NULL, zeit INTEGER NOT NULL)')
  ]);
  bereit = true;
}

// ---------------------------------------------------------------------
// Kennwort
// ---------------------------------------------------------------------
async function streuwert(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
async function pruefeKennwort(request, env) {
  const soll = String(env.KENNWORT || '');
  if (soll.length < 12) throw new Fehler(503, 'Im Worker ist kein Kennwort mit mindestens 12 Zeichen hinterlegt (Geheimnis KENNWORT).');
  // Absender nur als Streuwert und höchstens 15 Minuten lang speichern
  const wer = [...await streuwert(soll + '|' + (request.headers.get('CF-Connecting-IP') || ''))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  const grenze = Date.now() - 15 * 60000;
  const z = await env.DB.prepare('SELECT COUNT(*) AS n FROM fehlversuche WHERE wer = ? AND zeit > ?').bind(wer, grenze).first();
  if (z.n >= MAX_FEHLVERSUCHE) throw new Fehler(429, 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.');
  const ist = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  let klar = '';
  try { klar = decodeURIComponent(ist); } catch (e) { /* ungültig */ }
  const a = await streuwert(klar), b = await streuwert(soll);
  let anders = 0;
  for (let i = 0; i < a.length; i++) anders |= a[i] ^ b[i];
  if (anders) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM fehlversuche WHERE zeit <= ?').bind(grenze),
      env.DB.prepare('INSERT INTO fehlversuche (wer, zeit) VALUES (?, ?)').bind(wer, Date.now())
    ]);
    throw new Fehler(401, 'Kennwort falsch.');
  }
}

// ---------------------------------------------------------------------
// Seite abrufen und auswerten
// ---------------------------------------------------------------------
const ZEICHEN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü',
  szlig: 'ß', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', laquo: '«', raquo: '»',
  euro: '€', sect: '§', deg: '°', middot: '·', bull: '•', eacute: 'é', copy: '©' };
function klartext(s) {
  return String(s || '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (ganz, k) => {
    if (k[0] !== '#') return Object.hasOwn(ZEICHEN, k) ? ZEICHEN[k] : ganz;
    const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  }).replace(/[\u00ad\u200b]/g, '').replace(/\s+/g, ' ').trim();
}
const kurz = (s, n) => s.length > n ? s.slice(0, n - 2) + ' …' : s;

function pruefeAdresse(wert) {
  let u;
  try { u = new URL(String(wert || '').trim()); } catch (e) { throw new Fehler(400, 'Die Adresse ist ungültig. Beispiel: https://www.koblenz.de/aktuelles/'); }
  if (!/^https?:$/.test(u.protocol)) throw new Fehler(400, 'Nur Adressen mit http:// oder https:// sind möglich.');
  if (u.username || u.password) throw new Fehler(400, 'Adressen mit Zugangsdaten sind nicht erlaubt.');
  if (!u.hostname.includes('.') || /^[\d.]+$|^\[|\.(local|internal|localhost)$/i.test(u.hostname)) throw new Fehler(400, 'Nur öffentliche Internetadressen sind möglich.');
  if (u.href.length > 1000) throw new Fehler(400, 'Die Adresse ist zu lang.');
  u.hash = '';
  return u.href;
}

async function holeSeite(url) {
  let r;
  try {
    r = await fetch(url, {
      headers: { 'Accept': 'text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.5',
        'Accept-Language': 'de-DE,de;q=0.9', 'User-Agent': 'Mozilla/5.0 (compatible; Feuerwehr-Portal Seitenueberwachung)' },
      signal: AbortSignal.timeout(20000)
    });
  } catch (e) { throw new Error(e && e.name === 'TimeoutError' ? 'Zeitüberschreitung' : 'Seite nicht erreichbar'); }
  if (!r.ok) throw new Error('Seite antwortet mit HTTP ' + r.status + (r.status === 403 || r.status === 429 ? ' (automatische Abrufe werden vermutlich gesperrt)' : ''));
  const art = r.headers.get('Content-Type') || '';
  if (art && !/html|xml|text\/plain/i.test(art)) throw new Error('Kein lesbarer Inhalt (' + art.split(';')[0] + ')');
  const teile = []; let laenge = 0;
  if (r.body) for await (const t of r.body) { teile.push(t); laenge += t.length; if (laenge >= MAX_BYTES) break; }
  const roh = new Uint8Array(laenge); let p = 0;
  for (const t of teile) { roh.set(t, p); p += t.length; }
  // Zeichensatz: Kopfzeile, sonst Angabe im Dokument, sonst UTF-8
  const anfang = new TextDecoder('latin1').decode(roh.subarray(0, 2048));
  const satz = (/charset=["']?([\w-]+)/i.exec(art) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(anfang) || /^\s*<\?xml[^>]+encoding=["']([\w-]+)/i.exec(anfang) || [])[1] || 'utf-8';
  let text;
  try { text = new TextDecoder(satz).decode(roh); } catch (e) { text = new TextDecoder().decode(roh); }
  return { text, url: r.url || url, feed: /<(rss|feed|rdf:RDF)[\s>]/.test(text.slice(0, 2000)) };
}

function zielAdresse(href, basis) {
  try {
    const u = new URL(klartext(href), basis);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|jsessionid|phpsessid|sid$)/i.test(k)) u.searchParams.delete(k);
    u.pathname = u.pathname.replace(/;jsessionid=[^/]*/i, '');
    return u.href;
  } catch (e) { return null; }
}

function artikelAusFeed(xml, basis) {
  const liste = [];
  const ohne = s => klartext(klartext(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]*>/g, ' '));
  for (const m of xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)) {
    const titel = ohne((/<title[^>]*>([\s\S]*?)<\/title>/.exec(m[2]) || [])[1]);
    const link = (/<link[^>]*>([^<]+|<!\[CDATA\[[\s\S]*?\]\]>)<\/link>/.exec(m[2]) || [])[1];
    const href = link ? ohne(link) : (/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)/.exec(m[2]) || /<link[^>]*href=["']([^"']+)/.exec(m[2]) || [])[1];
    const url = href && zielAdresse(href, basis);
    if (titel && url) liste.push({ url, titel: kurz(titel, 250) });
  }
  return liste;
}

// Bereiche, die nicht zum Inhalt gehören
const RAHMEN = new Set(['nav', 'footer', 'aside', 'form', 'script', 'style', 'noscript', 'svg', 'template', 'iframe']);
const istRahmen = e => RAHMEN.has(e.tagName) || e.getAttribute('role') === 'navigation' || e.hasAttribute('hidden');
// Je Element gilt nur der zuletzt gesetzte onEndTag-Aufruf. Deshalb wird hier alles, was am Ende
// eines Elements zu tun ist, in einem einzigen Aufruf erledigt.
function amEnde(e, minus) {
  if (e.selfClosing) return false;
  try { e.onEndTag(minus); return true; } catch (x) { return false; /* leeres Element */ }
}

async function artikelAusHtml(html, basis) {
  const liste = [];
  let rahmen = 0, kopf = 0, inhalt = 0, link = null;
  await new HTMLRewriter()
    .on('*', { element(e) {
      const tag = e.tagName, r = istRahmen(e), i = tag === 'article' || tag === 'main', k = tag === 'header' && !inhalt;
      if (link) link.titel += ' ';
      const l = tag === 'a' && e.hasAttribute('href') && !rahmen && !kopf && !r &&
        { href: e.getAttribute('href'), titel: '', ersatz: e.getAttribute('title') || e.getAttribute('aria-label') || '' };
      if (!r && !i && !k && !l) return;
      if (!amEnde(e, () => { if (r) rahmen--; if (i) inhalt--; if (k) kopf--; if (l) { if (link === l) link = null; liste.push(l); } })) return;
      if (r) rahmen++; if (i) inhalt++; if (k) kopf++; if (l) link = l;
    } })
    .on('a[href]', { text(t) { if (link && !rahmen) link.titel += t.text; } })
    .transform(new Response(html)).arrayBuffer();
  const eigene = zielAdresse(basis, basis);
  const nach = new Map();
  for (const l of liste) {
    let titel = klartext(l.titel);
    if (titel.length < 15 || /^(mehr|weiter(lesen)?|read more|zum artikel)\b/i.test(titel)) titel = titel.length < 15 || !l.ersatz ? klartext(l.ersatz) : titel;
    const url = zielAdresse(l.href, basis);
    if (!url || url === eigene || titel.length < 15) continue;
    // derselbe Link mehrfach (Bild, Überschrift, Vorspann): erste brauchbare Beschriftung behalten
    if (!nach.has(url)) nach.set(url, { url, titel: kurz(titel, 250) });
  }
  return [...nach.values()];
}

const BLOCK = new Set('p div li tr td th h1 h2 h3 h4 h5 h6 br section article main ul ol dl dt dd table blockquote figure figcaption details summary'.split(' '));
async function zeilenAusHtml(html) {
  let rahmen = 0, kopf = 0, inhalt = 0, puffer = '';
  await new HTMLRewriter()
    .on('*', { element(e) {
      const tag = e.tagName, r = istRahmen(e), i = tag === 'article' || tag === 'main', k = tag === 'header' && !inhalt, b = BLOCK.has(tag);
      if (b) puffer += '\u0001';
      if (!r && !i && !k && !b) return;
      if (!amEnde(e, () => { if (r) { rahmen--; puffer += '\n'; } if (i) inhalt--; if (k) kopf--; if (b) puffer += '\u0001'; })) return;
      if (r) rahmen++; if (i) inhalt++; if (k) kopf++;
    } })
    .on('body', { text(t) { if (!rahmen && !kopf) puffer += t.text; } })
    .transform(new Response(html)).arrayBuffer();
  return [...new Set(puffer.split('\u0001').map(klartext).filter(z => z.length > 2).map(z => kurz(z, 1000)))].slice(0, MAX_ZEILEN);
}

// Eine Seite prüfen. Ergebnis: Anzahl neuer Meldungen
async function pruefe(db, s) {
  const jetzt = Date.now();
  const naechste = s.intervall ? jetzt + s.intervall * 60000 : null;
  // Termin zuerst weiterstellen: Bricht die Prüfung ab, blockiert die Seite nicht die übrigen.
  // Die Bedingung verhindert, dass zwei Läufe dieselbe Seite gleichzeitig auswerten.
  const frei = await db.prepare('UPDATE seiten SET naechste = ?, geprueft = ?, fehler = ? WHERE id = ? AND geprueft IS ?')
    .bind(naechste, jetzt, 'Prüfung nicht abgeschlossen (Seite eventuell zu umfangreich)', s.id, s.geprueft).run();
  if (!frei.meta.changes) return 0;

  try {
    const d = await holeSeite(s.url);
    const alt = s.stand ? JSON.parse(s.stand) : null;
    let stand, info, neu = [];
    if (s.modus === 'text') {
      const zeilen = d.feed ? artikelAusFeed(d.text, d.url).map(a => a.titel) : await zeilenAusHtml(d.text);
      if (!zeilen.length) throw new Error('Kein Text gefunden (Seite lädt ihren Inhalt eventuell erst im Browser)');
      if (alt) {
        const vorher = new Set(alt), nachher = new Set(zeilen);
        const plus = zeilen.filter(z => !vorher.has(z)), minus = alt.filter(z => !nachher.has(z));
        if (plus.length || minus.length) {
          neu.push({ art: 'text', url: s.url, titel: 'Text geändert: ' + [plus.length ? plus.length + ' neu' : '', minus.length ? minus.length + ' entfallen' : ''].filter(Boolean).join(', '),
            text: JSON.stringify({ neu: plus.slice(0, 12).map(z => kurz(z, 400)), weg: minus.slice(0, 12).map(z => kurz(z, 400)), mehr: Math.max(0, plus.length - 12) + Math.max(0, minus.length - 12) }) });
        }
      }
      stand = zeilen; info = zeilen.length + ' Textabschnitte';
    } else {
      const artikel = d.feed ? artikelAusFeed(d.text, d.url) : await artikelAusHtml(d.text, d.url);
      if (!artikel.length) throw new Error('Keine Artikel gefunden (Seite lädt ihren Inhalt eventuell erst im Browser; „Textänderungen“ oder den RSS-Feed versuchen)');
      const bekannt = new Set(alt || []);
      if (alt) {
        const frisch = artikel.filter(a => !bekannt.has(a.url));
        neu = frisch.slice(0, MAX_ARTIKEL).map(a => ({ art: 'artikel', url: a.url, titel: a.titel, text: null }));
        if (frisch.length > MAX_ARTIKEL) neu.push({ art: 'artikel', url: s.url, titel: 'und ' + (frisch.length - MAX_ARTIKEL) + ' weitere neue Artikel', text: null });
      }
      const jetztDa = artikel.map(a => a.url), menge = new Set(jetztDa);
      stand = jetztDa.concat((alt || []).filter(u => !menge.has(u))).slice(0, MAX_BEKANNT);
      info = artikel.length + ' Artikel auf der Seite';
    }
    // Reihenfolge der Seite erhalten: Was dort oben steht, bekommt die höchste Nummer
    const befehle = neu.reverse().map(m => db.prepare('INSERT INTO meldungen (seite, zeit, art, titel, url, text) VALUES (?, ?, ?, ?, ?, ?)').bind(s.id, jetzt, m.art, m.titel, m.url, m.text));
    befehle.push(db.prepare('UPDATE seiten SET fehler = NULL, info = ?, stand = ?, geaendert = COALESCE(?, geaendert) WHERE id = ?')
      .bind(info, JSON.stringify(stand), neu.length ? jetzt : null, s.id));
    await db.batch(befehle);
    return neu.length;
  } catch (e) {
    await db.prepare('UPDATE seiten SET fehler = ?, naechste = ? WHERE id = ?')
      .bind(kurz(String(e.message || e), 300), naechste && Math.min(naechste, jetzt + NEUVERSUCH * 60000), s.id).run();
    return 0;
  }
}

// ---------------------------------------------------------------------
// Schnittstelle
// ---------------------------------------------------------------------
const SPALTEN = 'id, url, name, modus, intervall, geprueft, naechste, geaendert, fehler, info, stand IS NOT NULL AS erfasst';

function liesEingabe(d, alt) {
  const e = { name: d.name === undefined ? alt.name : kurz(klartext(d.name), 100), modus: d.modus === undefined ? alt.modus : d.modus, intervall: d.intervall === undefined ? alt.intervall : Number(d.intervall) };
  if (e.modus !== 'artikel' && e.modus !== 'text') throw new Fehler(400, 'Unbekannte Art der Überwachung.');
  if (!INTERVALLE.includes(e.intervall)) throw new Fehler(400, 'Dieses Intervall ist nicht möglich.');
  return e;
}

async function bediene(request, env) {
  const pfad = new URL(request.url).pathname, art = request.method, db = env.DB;
  if (pfad === '/') return new Response('Seitenüberwachung Feuerwehr-Portal: ' + (db ? 'bereit' : 'Datenbank-Bindung DB fehlt'), { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...KOPF } });
  if (!db) throw new Fehler(503, 'Dem Worker fehlt die Datenbank-Bindung DB.');
  await richteEin(db);

  if (pfad === '/api/status' && art === 'GET') {
    const [s, m] = await db.batch([
      db.prepare(`SELECT ${SPALTEN} FROM seiten ORDER BY name COLLATE NOCASE`),
      db.prepare('SELECT id, seite, zeit, art, titel, url, text FROM meldungen ORDER BY zeit DESC, id DESC LIMIT ?').bind(MAX_AUSGABE)
    ]);
    return json({ jetzt: Date.now(), seiten: s.results, meldungen: m.results.map(x => ({ ...x, text: x.text ? JSON.parse(x.text) : null })) });
  }

  await pruefeKennwort(request, env);
  if (pfad === '/api/anmelden' && art === 'POST') return json({ ok: true });

  const eingabe = async () => {
    try { const d = await request.json(); if (d && typeof d === 'object') return d; } catch (e) { /* unten */ }
    throw new Fehler(400, 'Eingabe nicht lesbar.');
  };
  const hole = id => db.prepare('SELECT * FROM seiten WHERE id = ?').bind(id).first();
  const antwort = async (id, neu) => json({ seite: await db.prepare(`SELECT ${SPALTEN} FROM seiten WHERE id = ?`).bind(id).first(), neu });

  if (pfad === '/api/seiten' && art === 'POST') {
    const d = await eingabe(), url = pruefeAdresse(d.url);
    const e = liesEingabe(d, { name: '', modus: 'artikel', intervall: 180 });
    if (!e.name) e.name = new URL(url).hostname.replace(/^www\./, '');
    if (await db.prepare('SELECT id FROM seiten WHERE url = ? AND modus = ?').bind(url, e.modus).first()) throw new Fehler(409, 'Diese Seite wird bereits so überwacht.');
    if ((await db.prepare('SELECT COUNT(*) AS n FROM seiten').first()).n >= MAX_SEITEN) throw new Fehler(409, 'Es sind höchstens ' + MAX_SEITEN + ' Seiten möglich.');
    const r = await db.prepare('INSERT INTO seiten (url, name, modus, intervall, angelegt) VALUES (?, ?, ?, ?, ?)').bind(url, e.name, e.modus, e.intervall, Date.now()).run();
    const id = r.meta.last_row_id;
    await pruefe(db, await hole(id));   // Erstaufnahme: merkt sich den jetzigen Stand
    return antwort(id, 0);
  }

  const t = /^\/api\/seiten\/(\d{1,9})(\/pruefen)?$/.exec(pfad);
  if (!t) throw new Fehler(404, 'Nicht gefunden.');
  const s = await hole(+t[1]);
  if (!s) throw new Fehler(404, 'Diese Seite wird nicht mehr überwacht.');
  if (t[2] && art === 'POST') return antwort(s.id, await pruefe(db, s));
  if (!t[2] && art === 'PUT') {
    const e = liesEingabe(await eingabe(), s);
    const naechste = e.intervall ? (s.geprueft || Date.now()) + e.intervall * 60000 : null;
    // Bei anderer Art der Überwachung beginnt die Erfassung neu
    await db.prepare('UPDATE seiten SET name = ?, modus = ?, intervall = ?, naechste = ?, stand = ? WHERE id = ?')
      .bind(e.name || s.name, e.modus, e.intervall, naechste, e.modus === s.modus ? s.stand : null, s.id).run();
    if (e.modus !== s.modus) await pruefe(db, await hole(s.id));
    return antwort(s.id, 0);
  }
  if (!t[2] && art === 'DELETE') {
    await db.batch([db.prepare('DELETE FROM meldungen WHERE seite = ?').bind(s.id), db.prepare('DELETE FROM seiten WHERE id = ?').bind(s.id)]);
    return json({ ok: true });
  }
  throw new Fehler(405, 'Nicht erlaubt.');
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: KOPF });
    try { return await bediene(request, env); }
    catch (e) {
      if (e instanceof Fehler) return json({ fehler: e.message }, e.status);
      console.error(e);
      return json({ fehler: 'Interner Fehler der Überwachung.' }, 500);
    }
  },
  async scheduled(ereignis, env) {
    const db = env.DB;
    await richteEin(db);
    const jetzt = Date.now();
    const f = await db.prepare('SELECT * FROM seiten WHERE intervall > 0 AND (naechste IS NULL OR naechste <= ?) ORDER BY naechste LIMIT ?').bind(jetzt, JE_LAUF).all();
    for (const s of f.results) await pruefe(db, s);
    await db.batch([
      db.prepare('DELETE FROM meldungen WHERE zeit < ?').bind(jetzt - AUFBEWAHRUNG_TAGE * 86400000),
      db.prepare('DELETE FROM fehlversuche WHERE zeit < ?').bind(jetzt - 15 * 60000)
    ]);
  }
};
