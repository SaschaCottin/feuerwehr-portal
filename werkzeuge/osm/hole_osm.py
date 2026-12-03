# -*- coding: utf-8 -*-
"""
Holt Feuerwachen, Krankenhäuser mit Notaufnahme, Löschwasserentnahmestellen, Rettungspunkte (Wald)
sowie Flugplätze und Hubschrauberlandeplätze
aus OpenStreetMap (Overpass) für die Region und schreibt Daten_OSM.js für die Einsatzkarte (karte.html).

Läuft täglich als GitHub Action (.github/workflows/osm-daten.yml); lokal:  python werkzeuge/osm/hole_osm.py
Sind alle Overpass-Server gestört, bleibt die bisherige Datei unverändert (Exit-Code 0, nur Hinweis).
Daten: © OpenStreetMap-Mitwirkende, Lizenz ODbL.
"""
import json, os, sys, time, datetime, urllib.request, urllib.parse

# Region: Koblenz und Umgebung (ca. 70 km) – süd, west, nord, ost
BBOX = (49.75, 6.75, 50.95, 8.45)

EBENEN = {
    'fw': ['nwr["amenity"="fire_station"]'],
    'kh': ['nwr["amenity"="hospital"]["emergency"="yes"]', 'nwr["healthcare"="hospital"]["emergency"="yes"]'],
    'lw': ['nwr["emergency"~"^(water_tank|suction_point|fire_water_pond|fire_well)$"]'],
    'rp': ['node["highway"="emergency_access_point"]'],
    'lf': ['nwr["aeroway"~"^(aerodrome|heliport|helipad)$"]'],
}
# nur diese Merkmale übernehmen (Datei klein halten)
MERKMALE = {'name', 'ref', 'operator', 'addr:street', 'addr:housenumber', 'addr:postcode', 'addr:city', 'phone', 'website',
            'emergency', 'water_volume', 'flow_rate', 'water_source', 'fire_hydrant:diameter', 'emergency_access_point:ref',
            'description', 'amenity', 'healthcare', 'fire_station:type',
            'aeroway', 'icao', 'iata', 'aerodrome:type', 'emergency:helipad', 'surface', 'ele'}

SERVER = ['https://overpass-api.de/api/interpreter',
          'https://overpass.private.coffee/api/interpreter',
          'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
          'https://overpass.kumi.systems/api/interpreter']
ZIEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'Daten_OSM.js')

def abfrage(teile):
    bb = '(%s,%s,%s,%s)' % BBOX
    q = '[out:json][timeout:180];(' + ''.join(f + bb + ';' for f in teile) + ');out center tags;'
    daten = urllib.parse.urlencode({'data': q}).encode()
    fehler = []
    for s in SERVER:
        for versuch in range(2):
            try:
                req = urllib.request.Request(s, data=daten, headers={'User-Agent': 'Feuerwehr-Portal OSM-Kopie (GitHub Action)'})
                d = json.load(urllib.request.urlopen(req, timeout=240))
                if 'elements' not in d or (d.get('remark') and not d['elements']):
                    raise RuntimeError(d.get('remark') or 'ungültige Antwort')
                return d['elements']
            except Exception as e:
                fehler.append('%s: %s' % (s.split('/')[2], e))
                time.sleep(10)
    raise RuntimeError('; '.join(fehler))

def main():
    ergebnis = {}
    for k, teile in EBENEN.items():
        try:
            el = abfrage(teile)
        except Exception as e:
            print('Overpass nicht erreichbar – Datei bleibt unverändert:', e)
            return 0
        liste = []
        for x in el:
            lat = x.get('lat', (x.get('center') or {}).get('lat'))
            lon = x.get('lon', (x.get('center') or {}).get('lon'))
            if lat is None or lon is None:
                continue
            tags = {a: b for a, b in (x.get('tags') or {}).items() if a in MERKMALE}
            liste.append([round(lat, 6), round(lon, 6), tags, x['type'][0] + str(x['id'])])
        liste.sort(key=lambda p: p[3])
        ergebnis[k] = liste
        print(k, len(liste))
        time.sleep(5)
    jetzt = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).strftime('%d.%m.%Y %H:%M')
    inhalt = ('// Erzeugt von werkzeuge/osm/hole_osm.py – Daten: © OpenStreetMap-Mitwirkende (ODbL)\n'
              'window.epOsmDaten = ' + json.dumps({'stand': jetzt, 'bbox': BBOX, 'ebenen': ergebnis},
                                                ensure_ascii=False, separators=(',', ':')) + ';\n')
    with open(ZIEL, 'w', encoding='utf-8', newline='\n') as f:
        f.write(inhalt)
    print('geschrieben:', os.path.normpath(ZIEL), len(inhalt) // 1024, 'KB')
    return 0

if __name__ == '__main__':
    sys.exit(main())
