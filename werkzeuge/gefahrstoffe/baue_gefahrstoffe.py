# -*- coding: utf-8 -*-
"""
Erzeugt Daten_Gefahrstoffe.js (UN-Nummer, Nummer zur Kennzeichnung der Gefahr, Klasse, Bezeichnung)
aus dem Wikipedia-Artikel "Liste der UN-Nummern" (Lizenz CC BY-SA 4.0, Quellenangabe in der Datei).

Aufruf im Portal-Ordner:   python werkzeuge/gefahrstoffe/baue_gefahrstoffe.py
"""
import json, re, sys, urllib.request, urllib.parse, datetime, os

QUELLE = 'Liste_der_UN-Nummern'
API = 'https://de.wikipedia.org/w/api.php?action=parse&prop=wikitext|revid&format=json&formatversion=2&page=' + QUELLE
ZIEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'Daten_Gefahrstoffe.js')

def text_bereinigen(s):
    s = re.sub(r'<ref[^>]*/>', '', s)
    s = re.sub(r'<ref[^>]*>.*?</ref>', '', s, flags=re.S)
    s = re.sub(r'\{\{[^{}]*\}\}', '', s)
    s = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', s)       # [[Ziel|Text]] -> Text
    s = re.sub(r'\[https?://\S+\s+([^\]]*)\]', r'\1', s)          # [url Text] -> Text
    s = re.sub(r"'{2,}", '', s)
    s = re.sub(r'<[^>]+>', '', s)
    s = s.replace('&nbsp;', ' ').replace('&#160;', ' ')
    return re.sub(r'\s+', ' ', s).strip()

def main():
    req = urllib.request.Request(API, headers={'User-Agent': 'Feuerwehr-Portal-Datenaufbereitung/1.0'})
    d = json.load(urllib.request.urlopen(req, timeout=60))['parse']
    wt, rev = d['wikitext'], d.get('revid')
    eintraege = []
    for zeile in wt.split('\n|-'):
        z = zeile.strip()
        if not z.startswith('|') or z.startswith('|}'):
            continue
        teile = [x.strip() for x in z.lstrip('|').split('||')]
        if len(teile) < 4 or not re.match(r'^\d{4}$', teile[0]):
            continue
        un, gz, kl, name = teile[0], text_bereinigen(teile[1]), text_bereinigen(teile[2]), text_bereinigen('||'.join(teile[3:]))
        gz = '' if gz in ('–', '-', '—') else gz
        kl = '' if kl in ('–', '-', '—') else kl
        if name:
            eintraege.append([un, gz, kl, name])
    if len(eintraege) < 1000:
        sys.exit('Zu wenige Einträge gefunden (%d) – Aufbau des Artikels geändert?' % len(eintraege))
    jetzt = datetime.datetime.now().strftime('%d.%m.%Y')
    kopf = ('// Erzeugt von werkzeuge/gefahrstoffe/baue_gefahrstoffe.py am %s (%d Einträge)\n'
            '// Quelle: Wikipedia, „Liste der UN-Nummern“ (Version %s), Lizenz CC BY-SA 4.0,\n'
            '// https://de.wikipedia.org/wiki/Liste_der_UN-Nummern – ohne Gewähr, maßgeblich ist das ADR/RID.\n'
            '// Felder je Eintrag: [UN-Nummer, Nummer zur Kennzeichnung der Gefahr, Klasse, Bezeichnung]\n') % (jetzt, len(eintraege), rev)
    daten = {'stand': jetzt, 'quelle': 'https://de.wikipedia.org/wiki/Liste_der_UN-Nummern', 'lizenz': 'CC BY-SA 4.0', 'eintraege': eintraege}
    with open(ZIEL, 'w', encoding='utf-8', newline='\n') as f:
        f.write(kopf + 'window.epGefahrstoffe = ' + json.dumps(daten, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print('geschrieben:', os.path.normpath(ZIEL), len(eintraege), 'Einträge')

if __name__ == '__main__':
    main()
