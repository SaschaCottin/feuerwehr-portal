import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.utils import get_column_letter
z = json.load(open(sys.argv[1], encoding='utf-8'))
regstandort = {'Mitte':'Frankfurt','Nord':'Hannover','Ost':'Berlin','Südost':'Leipzig','Südwest':'Karlsruhe','Süd':'München','West':'Duisburg'}
SP = ['name','rl100','art','streckennummer','streckenname','km','km_von','km_bis','richtung','bundesland','kreis','netzbezirk','netz','region','betriebszustand','lat','lon']
TITEL = {'name':'Betriebsstelle','rl100':'RL100','art':'Art','streckennummer':'Strecke','streckenname':'Streckenname','km':'km (Lage)','km_von':'km von','km_bis':'km bis','richtung':'Richtung','bundesland':'Bundesland','kreis':'Kreis','netzbezirk':'Netzbezirk','netz':'Netz','region':'Region','betriebszustand':'Zustand','lat':'lat','lon':'lon'}
for r in z:
    if r['region']: r['region'] = f"{r['region']} ({regstandort.get(r['region'],'')})"

# ---- Excel ----
wb = Workbook(); ws = wb.active; ws.title = 'Strecken'
ws.append(SP)
for r in z: ws.append([r[k] if r[k] is not None else '' for k in SP])
n = len(z) + 1
tab = Table(displayName='Strecken', ref=f'A1:{get_column_letter(len(SP))}{n}')
tab.tableStyleInfo = TableStyleInfo(name='TableStyleMedium2', showRowStripes=True)
ws.add_table(tab)
breiten = {'name':28,'rl100':9,'art':16,'streckennummer':10,'streckenname':34,'km':12,'km_von':12,'km_bis':12,'richtung':16,'bundesland':20,'kreis':30,'netzbezirk':18,'netz':16,'region':18,'betriebszustand':12,'lat':12,'lon':12}
for i,k in enumerate(SP,1):
    ws.column_dimensions[get_column_letter(i)].width = breiten[k]
    if k in ('streckennummer','rl100','km','km_von','km_bis'):
        for c in ws.iter_rows(min_row=2, min_col=i, max_col=i):
            c[0].number_format = '@'
    if k in ('lat','lon'):
        for c in ws.iter_rows(min_row=2, min_col=i, max_col=i): c[0].number_format = '0.000000'
ws.freeze_panes = 'C2'
q = wb.create_sheet('Quelle')
txt = [
 ('Strecken – Betriebsstellen mit Streckennummer und Kilometrierung', True),
 ('', False),
 ('Eine Zeile je Betriebsstelle und Strecke (ein Bahnhof an mehreren Strecken hat mehrere Zeilen).', False),
 ('Verknüpfung mit der Liste „Bahnhöfe“ über die Spalte rl100.', False),
 ('', False),
 ('Spalten', True),
 ('name: Bezeichnung der Betriebsstelle · rl100: Kürzel nach Ril 100 · art: Bahnhof, Haltepunkt, Abzweigstelle …', False),
 ('streckennummer / streckenname: Strecke nach VzG · km: Lagekilometer (vermessungstechnische Schreibweise, z. B. 91,2 + 0)', False),
 ('km_von / km_bis: Zuständigkeitsbereich der Betriebsstelle auf der Strecke · richtung: nur bei Richtungsgleisen gefüllt', False),
 ('netzbezirk / netz / region: Organisationseinheit der DB InfraGO, Geschäftsbereich Fahrweg (aus Lage der Betriebsstelle in den OE-Grenzen ermittelt)', False),
 ('region: in Klammern der Sitz der Region; die Betriebszentrale (BZ) liegt in der Regel dort – im Einzelfall Ril 420 (Regionale Zusätze) beachten.', False),
 ('lat / lon: WGS84 (EPSG 4326)', False),
 ('', False),
 ('Bundesländer filtern: Filterpfeil in der Spalte „bundesland“. Für SharePoint ggf. nur die benötigten Länder übernehmen.', False),
 ('', False),
 ('Quelle', True),
 ('Datenquelle: DB InfraGO AG, „Infrastrukturdaten der DB InfraGO“ (Mobilithek), Datenstand November 2026, Lizenz CC BY 4.0', False),
 ('https://mobilithek.info/offers/922109165921083392', False),
 ('Bearbeitung: Zusammenführung Betriebsstellen + OE-Grenzen, Auswahl und Umbenennung der Spalten.', False),
]
for t,f in txt:
    q.append([t]); 
    if f: q.cell(row=q.max_row, column=1).font = Font(bold=True, size=12, color='1F4E79')
q.column_dimensions['A'].width = 140
ws_h = ws['A1':f'{get_column_letter(len(SP))}1'][0]
wb.save(sys.argv[2])

# ---- JS (Doppelklick-Fassung) ----
zeilen = []
for r in z:
    o = {k: ('' if r[k] is None else (str(r[k]) if not isinstance(r[k], float) else f"{r[k]:.6f}")) for k in SP}
    zeilen.append('    ' + json.dumps(o, ensure_ascii=False, separators=(',', ':')))
js = ('// Quelle "Strecken" für bahnhof.html (Doppelklick-Fassung). Auf SharePoint: Liste "Strecken".\n'
      '// Datenquelle: DB InfraGO AG, Infrastrukturdaten (Mobilithek), Stand November 2026, Lizenz CC BY 4.0.\n'
      '// Eine Zeile je Betriebsstelle und Strecke; Netzbezirk/Netz/Region aus den OE-Grenzen ermittelt.\n'
      '(window.epDaten = window.epDaten || {})["Strecken"] = {\n'
      '  "titel": "Strecken",\n  "tabelle": "Strecken",\n  "stand": "11/2026",\n'
      '  "spalten": [' + ', '.join(json.dumps({'feld':k,'titel':TITEL[k]}, ensure_ascii=False) for k in SP) + '],\n'
      '  "daten": [\n' + ',\n'.join(zeilen) + '\n  ]\n};\n')
open(sys.argv[3], 'w', encoding='utf-8-sig').write(js)
print(len(z), 'Zeilen')
