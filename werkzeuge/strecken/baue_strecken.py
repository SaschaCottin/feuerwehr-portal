"""Erzeugt aus den Open-Data-Infrastrukturdaten der DB InfraGO die Quelle "Strecken":
eine Zeile je Betriebsstelle und Strecke, ergänzt um Netzbezirk, Netz und Region
(Lage der Betriebsstelle in den OE-Grenzen)."""
import csv, sys, json
from shapely import wkt
from shapely.geometry import Point
from shapely.strtree import STRtree
csv.field_size_limit(10**9)
quelle = sys.argv[1]
def lies(n): return list(csv.DictReader(open(f'{quelle}/M1 {n}.csv', encoding='utf-8-sig'), delimiter=';'))

oe = {}
for r in lies('OE Grenzen'):
    g = wkt.loads(r['WKT WGS84 (EPSG 4326)'])
    if not g.is_valid: g = g.buffer(0)
    oe.setdefault(r['Art'], []).append((g, r['Bezeichnung'].strip(), r['Standort'].strip()))
baeume = {a: (STRtree([x[0] for x in l]), l) for a, l in oe.items()}

def finde(art, p):
    baum, liste = baeume[art]
    for i in baum.query(p, predicate='intersects'): return liste[i]
    i = baum.nearest(p)
    if liste[i][0].distance(p) < 0.02: return liste[i]   # ~1-2 km, Grenzlage
    return None

def zahl(s):
    try: return float(s.replace(',', '.'))
    except: return None

zeilen = []; cache = {}
for r in lies('Betriebsstellen'):
    lat, lon = zahl(r['Geographische Breite (EPSG 4326)']), zahl(r['Geographische Länge (EPSG 4326)'])
    oez = {}
    if lat is not None and lon is not None:
        k = (round(lat, 5), round(lon, 5))
        if k not in cache:
            p = Point(lon, lat)
            cache[k] = {a: finde(a, p) for a in ('Netzbezirk', 'Netz', 'Region')}
        oez = cache[k]
    def name(a): return oez.get(a)[1] if oez.get(a) else ''
    km = r['km_lage_l'] or (r['km_von_l'] + ' – ' + r['km_bis_l'] if r['km_von_l'] else '')
    zeilen.append({
        'name': r['Bezeichnung'].strip(),
        'rl100': r['Kürzel'].strip(),
        'art': r['Art lang'].strip() or r['Art'].strip(),
        'streckennummer': r['Streckennummer'].strip(),
        'streckenname': r['Streckenkurzname'].strip(),
        'km': km,
        'km_von': r['km_von_l'], 'km_bis': r['km_bis_l'],
        'richtung': '' if r['Richtung'] == 'Streckenachse' else r['Richtung'],
        'bundesland': r['Bundesland'].strip(),
        'kreis': r['Kreis'].strip(),
        'netzbezirk': name('Netzbezirk'),
        'netz': name('Netz'),
        'region': name('Region'),
        'betriebszustand': r['Betriebszustand'].strip(),
        'lat': lat, 'lon': lon,
    })
zeilen.sort(key=lambda z: (z['bundesland'] or 'zzz', z['name'], z['streckennummer'].zfill(5)))
json.dump(zeilen, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
ohne = sum(1 for z in zeilen if not z['netzbezirk'])
print(len(zeilen), 'Zeilen,', ohne, 'ohne Netzbezirk')
