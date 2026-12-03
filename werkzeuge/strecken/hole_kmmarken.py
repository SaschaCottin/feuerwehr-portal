"""Lädt die Kilometermarken (TN.MarkerPost) aus dem WFS der DB InfraGO (CC BY 4.0) nach kmmarken.json.
Aufruf: python hole_kmmarken.py kmmarken.json"""
import json, sys, urllib.request
URL = ('https://geoviewer.deutschebahn.com/geoviewer-geoserver/DBInspire/wfs?service=WFS&version=2.0.0'
       '&request=GetFeature&typeNames=DBInspire:TN.MarkerPost&outputFormat=application/json&count=10000&sortBy=INSPIREID&startIndex={}')
alle, start = [], 0
while True:
    teil = json.load(urllib.request.urlopen(URL.format(start), timeout=120))['features']
    alle += teil
    if len(teil) < 10000: break
    start += 10000
json.dump([[f['properties']['LINECODE'], f['properties']['TN_LOCATION'],
            f['geometry']['coordinates'][1], f['geometry']['coordinates'][0]] for f in alle], open(sys.argv[1], 'w'))
print(len(alle), 'Kilometermarken')
