"""Erzeugt Daten_Streckengeometrie.js: je Strecke die Abschnitte mit km-Bereich (Meter),
vereinfachter Linie (Google-Polyline-Kodierung, 5 Nachkommastellen) und Stützpunkten
für die km-Interpolation.
Grundlage: Open-Data-Infrastrukturdaten der DB InfraGO (M1 Streckennetz.csv, M1 Betriebsstellen.csv)
und die Kilometermarken des WFS der DB InfraGO (kmmarken.json, siehe hole_kmmarken.py).
Aufruf: python baue_geometrie.py <CSV-Ordner> <kmmarken.json> <Ziel.js>"""
import csv, sys, json, math
import numpy as np
from shapely import wkt
from shapely.geometry import LineString, Point
csv.field_size_limit(10**9)
quelle, marken_datei, ziel = sys.argv[1], sys.argv[2], sys.argv[3]
TOL = 0.00004          # Vereinfachung ~3-4 m
MAX_ABSTAND = 60       # Stützpunkt höchstens so weit (m) von der Linie entfernt

def meter(i):
    v = int(i)
    if v >= 100000000:
        r = v - 100000000; return (r // 10000) * 100 + r % 10000
    r = 99999999 - v;      return -((r // 10000) * 100 + r % 10000)   # negative km (selten)

def kodiere(pts):
    out = []; plat = plon = 0
    for lat, lon in pts:
        ilat, ilon = round(lat * 1e5), round(lon * 1e5)
        for d in (ilat - plat, ilon - plon):
            d = ~(d << 1) if d < 0 else (d << 1)
            while d >= 0x20:
                out.append(chr((0x20 | (d & 0x1f)) + 63)); d >>= 5
            out.append(chr(d + 63))
        plat, plon = ilat, ilon
    return ''.join(out)

strecken = {}
for r in csv.DictReader(open(f'{quelle}/M1 Streckennetz.csv', encoding='utf-8-sig'), delimiter=';'):
    if r['Richtung'] == 'Gegenrichtungsgleis': continue     # gleiche Achse wie Richtungsgleis
    g = wkt.loads(r['WKT WGS84 (EPSG 4326)'])
    linien = [g] if g.geom_type == 'LineString' else list(g.geoms)
    s = strecken.setdefault(r['Streckennummer'], {'name': r['Streckenkurzname'], 'abschnitte': []})
    von, bis = meter(r['km_von_i']), meter(r['km_bis_i'])
    coords = [c for l in linien for c in l.coords]
    s['abschnitte'].append([von, bis, coords])

# Stützpunkte je Strecke: Kilometermarken (ganze km) und Lage-km der Betriebsstellen
stuetz = {}
for nr, km, lat, lon in json.load(open(marken_datei)):
    stuetz.setdefault(str(nr), []).append((round(float(km) * 1000), lat, lon))
import os
for r in ([] if os.environ.get('NUR_MARKEN') else csv.DictReader(open(f'{quelle}/M1 Betriebsstellen.csv', encoding='utf-8-sig'), delimiter=';')):
    if r['km_lage_i'] and r['Geographische Breite (EPSG 4326)']:
        stuetz.setdefault(r['Streckennummer'], []).append((meter(r['km_lage_i']),
            float(r['Geographische Breite (EPSG 4326)'].replace(',', '.')), float(r['Geographische Länge (EPSG 4326)'].replace(',', '.'))))

def laengen(pts):
    """Kumulierte Länge wie in ep-strecke.js (abstandM mit Breite der Segmentmitte)."""
    lang = [0.0]
    for (a0, a1), (b0, b1) in zip(pts, pts[1:]):
        x = (b1 - a1) * math.cos((a0 + b0) / 2 * math.pi / 180) * 111320; y = (b0 - a0) * 110574
        lang.append(lang[-1] + math.hypot(x, y))
    return lang

def projektion(P, lang, lat, lon):
    """Wie aufAbschnitt() in ep-strecke.js: (Abstand m, Strecke entlang der Linie m)."""
    cos = math.cos(lat * math.pi / 180)
    ax = (P[:-1, 1] - lon) * cos * 111320; ay = (P[:-1, 0] - lat) * 110574
    bx = (P[1:, 1] - lon) * cos * 111320;  by = (P[1:, 0] - lat) * 110574
    dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy
    t = np.where(l2 > 0, np.clip(-(ax * dx + ay * dy) / np.where(l2 > 0, l2, 1), 0, 1), 0)
    d = np.hypot(ax + t * dx, ay + t * dy); i = int(np.argmin(d))
    L = np.asarray(lang)
    return float(d[i]), float(L[i] + t[i] * (L[i + 1] - L[i]))

def anker(von, bis, pts, kandidaten):
    """Stützpunkte [Anteil*100000, km] mit monotonem km zwischen von und bis."""
    if len(pts) < 2 or von == bis: return []
    # mit genau den Koordinaten rechnen, die die Webseite nach dem Dekodieren hat
    pts = [(round(a * 1e5) / 1e5, round(b * 1e5) / 1e5) for a, b in pts]
    lang = laengen(pts); L = lang[-1] or 1; P = np.array(pts)
    lo, hi = min(von, bis), max(von, bis); roh = []
    for km, lat, lon in kandidaten:
        if not (lo < km < hi): continue
        d, s_ = projektion(P, lang, lat, lon)
        if d > MAX_ABSTAND: continue
        roh.append((s_ / L, km))
    roh.sort()
    auf = bis > von; aus_ = []; letzt_f, letzt_km = 0.0, von
    for f, km in roh:
        if f <= letzt_f + 1e-7: continue
        if (km > letzt_km) != auf or km == letzt_km: continue
        if (km < bis) != auf: continue
        aus_.append([round(f * 1000000), km]); letzt_f, letzt_km = f, km
    return aus_

aus = {}; punkte = 0; anzahl_anker = 0
for nr, s in strecken.items():
    ab = sorted(s['abschnitte'], key=lambda a: (min(a[0], a[1])))
    # aneinander anschließende Abschnitte (km und Linie lückenlos) zusammenfassen
    zus = []
    for a in ab:
        if zus and zus[-1][1] == a[0] and zus[-1][2][-1] == a[2][0]:
            zus[-1][1] = a[1]; zus[-1][2] = zus[-1][2] + a[2][1:]
        else:
            zus.append([a[0], a[1], list(a[2])])
    liste = []
    for von, bis, coords in zus:
        l = LineString(coords).simplify(TOL, preserve_topology=False) if len(coords) > 2 else LineString(coords)
        pts = [(y, x) for x, y in l.coords]; punkte += len(pts)
        an = anker(von, bis, pts, stuetz.get(nr, [])); anzahl_anker += len(an)
        liste.append([von, bis, kodiere(pts)] + ([an] if an else []))
    aus[nr] = {'n': s['name'], 'a': liste}

js = ('// Streckengeometrie für strecke.html – je Strecke Abschnitte [km von (m), km bis (m), Linie (Polyline, 1e-5),\n'
      '//   optional Stützpunkte [[Anteil der Länge * 1000000, km (m)], ...] aus Kilometermarken und Betriebsstellen].\n'
      '// Datenquelle: DB InfraGO AG, Infrastrukturdaten (Mobilithek), Stand November 2026, Lizenz CC BY 4.0.\n'
      'window.epStreckengeometrie = ' + json.dumps(aus, ensure_ascii=False, separators=(',', ':')) + ';\n')
open(ziel, 'w', encoding='utf-8-sig').write(js)
print(len(aus), 'Strecken,', punkte, 'Punkte,', anzahl_anker, 'Stützpunkte,', round(len(js.encode())/1e6, 2), 'MB')
