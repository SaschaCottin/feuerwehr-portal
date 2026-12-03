# Streckendaten aktualisieren

Die Quelle „Strecken“ (`Daten_Strecken.js`, `vorlagen/Strecken.xlsx`) wird aus den
Open-Data-Infrastrukturdaten der DB InfraGO erzeugt (Lizenz CC BY 4.0, Aktualisierung halbjährlich):
https://mobilithek.info/offers/922109165921083392 → `Infrastrukturdaten.csv.zip`

1. ZIP herunterladen und entpacken (Ordner mit `M1 Betriebsstellen.csv` und `M1 OE Grenzen.csv`).
2. Python 3 mit `shapely` und `openpyxl` (`pip install shapely openpyxl`):

```
python baue_strecken.py <entpackter Ordner> strecken.json
python schreibe_ausgaben.py strecken.json ../../vorlagen/Strecken.xlsx ../../Daten_Strecken.js
```

`baue_strecken.py` ordnet jede Betriebsstelle über ihre Koordinaten dem Netzbezirk, Netz und
der Region zu (`M1 OE Grenzen.csv`). In `region` steht in Klammern der Sitz der Region.

## Streckengeometrie für die Streckenkarte (strecke.html)

`Daten_Streckengeometrie.js` enthält je Strecke die Linien mit km-Bereich und Stützpunkten für die
km-Berechnung (Kilometermarken der DB und Lage-km der Betriebsstellen). Zusätzlich braucht man `numpy`.

```
python hole_kmmarken.py kmmarken.json
python baue_geometrie.py <entpackter Ordner> kmmarken.json ../../Daten_Streckengeometrie.js
```

Prüfung (Stand 11/2026): Mit nur den Kilometermarken als Stützpunkten weicht der berechnete km an den
Betriebsstellen im Median um 1 m ab, in 99 % der Fälle um höchstens 24 m.
