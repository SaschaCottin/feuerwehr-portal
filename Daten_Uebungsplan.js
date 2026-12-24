/*
 * Daten_Uebungsplan.js – Übungsplan der Einheit 39 Güls (uebungsplan.html, ep-uebungsplan.js)
 *
 * Von Hand übertragen aus Übungsplan_2027.pdf (1. und 2. Halbjahr 2027).
 * Bei einem neuen Plan einfach die Liste "termine" ersetzen.
 *
 * Felder je Termin:
 *   von      Datum JJJJ-MM-TT (Pflicht)
 *   bis      letzter Tag bei mehrtägigen Terminen (sonst weglassen)
 *   zeit     Uhrzeit HH:MM (leer = im Plan keine Uhrzeit angegeben)
 *   thema    Text wie im Plan
 *   hinweis  Zusatz (optional)
 *   wer      Verantwortliche (optional)
 *   art      'uebung' | 'bereitschaft' | 'dienst' | 'veranstaltung'  (Farbe und Filter)
 *
 * Im PDF berichtigte Schreibfehler (mit "korrigiert" vermerkt):
 *   09.03.2026 -> 2027, 20.04.2026 -> 2027, 25.09.2026 -> 2027, "05,10.2027" -> 05.10.2027,
 *   "6.5-9.S 2027" -> 06.-09.05.2027; St. Martin "5.11/06.11/10.11" als drei Termine.
 */
var EP_UEBUNGSPLAN = {
    titel: 'Übungsplan 2027',
    einheit: 'Freiwillige Feuerwehr Koblenz – Einheit 39 Güls',
    stand: 'Übungsplan 1. und 2. Halbjahr 2027',
    hinweise: [
        'Abwesenheit durch Urlaub, Krankheit oder Arbeit kann im Tausch selbstständig untereinander geregelt werden.',
        'Bei Verhinderung bitte an rechtzeitiges Abmelden denken!',
        'Änderungen vorbehalten.'
    ],
    // Ort für den Kalender-Export (.ics); leer = ohne Ort
    ort: 'Feuerwehrhaus Güls',

    termine: [
        // ---------- 1. Halbjahr ----------
        { von: '2027-01-03', bis: '2027-01-09', zeit: '',      art: 'bereitschaft',  thema: 'Bereitschaftswoche' },
        { von: '2027-01-12', zeit: '19:30', art: 'dienst',        thema: 'Abbau Lichterkette', wer: 'Stieffenhofer' },
        { von: '2027-01-26', zeit: '',      art: 'uebung',        thema: 'Fahrzeug- und Gerätekunde', wer: 'Steffens / Groß A.' },
        { von: '2027-02-09', zeit: '19:30', art: 'uebung',        thema: 'Knoten und Stiche (Eigenrettung, Rettung von Personen)', wer: 'Moritz / Groß T.' },
        { von: '2027-02-13', zeit: '07:15', art: 'dienst',        thema: 'Elektrokleinteilesammlung', hinweis: '8–10 Uhr Güls, 11–13 Uhr Overbergplatz', wer: 'Groll / Mieden' },
        { von: '2027-02-23', zeit: '18:00', art: 'uebung',        thema: 'Erste Hilfe', wer: 'Nolden' },
        { von: '2027-03-06', zeit: '19:30', art: 'veranstaltung', thema: 'Jahreshauptversammlung', wer: 'Stieffenhofer' },
        { von: '2027-03-09', zeit: '19:30', art: 'uebung',        thema: 'FwDV 10 Tragbare Leitern / Drehleiter laufen', wer: 'Weisgerber T.', korrigiert: 'im Plan: 09.03.2026' },
        { von: '2027-03-14', bis: '2027-03-19', zeit: '19:30', art: 'bereitschaft', thema: 'Bereitschaftswoche' },
        { von: '2027-03-23', zeit: '19:30', art: 'uebung',        thema: 'Atemschutzstrecke / Gruppenübung', wer: 'Spindler / Lunnebach' },
        { von: '2027-04-06', zeit: '',      art: 'uebung',        thema: 'Gruppenübung / Übung RTB / Knoten und Stiche', wer: 'Spurzem / Mosmann' },
        { von: '2027-04-20', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB / Knoten und Stiche', wer: 'Cottin / Lehn', korrigiert: 'im Plan: 20.04.2026' },
        { von: '2027-04-29', bis: '2027-05-02', zeit: '', art: 'veranstaltung', thema: 'Blütenfest', wer: 'Kreuter / Stieffenhofer' },
        { von: '2027-05-04', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Both / Scholz' },
        { von: '2027-05-06', bis: '2027-05-09', zeit: '', art: 'veranstaltung', thema: 'Feuerwehrtour', wer: 'Weisgerber T. / Denkel', korrigiert: 'im Plan: 6.5-9.S 2027' },
        { von: '2027-05-18', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Wilhelm / Schulz' },
        { von: '2027-05-23', bis: '2027-05-29', zeit: '', art: 'bereitschaft', thema: 'Bereitschaftswoche' },
        { von: '2027-06-01', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Scherhag / Weisgerber J.' },
        { von: '2027-06-12', zeit: '09:00', art: 'uebung',        thema: 'Wasserrettung', wer: 'Mieden / Moritz / Vallendar' },
        { von: '2027-06-29', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Kreuter / Marx R.' },

        // ---------- 2. Halbjahr ----------
        { von: '2027-07-13', zeit: '19:30', art: 'uebung',        thema: 'Digitalfunk', wer: 'Lehn / Spindler' },
        { von: '2027-07-27', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Scherhag / Vallendar' },
        { von: '2027-08-01', bis: '2027-08-07', zeit: '', art: 'bereitschaft', thema: 'Bereitschaftswoche' },
        { von: '2027-08-10', zeit: '09:00', art: 'uebung',        thema: 'Gruppenübung / Wasserrettung', wer: 'Groß E. / Wilhelm' },
        { von: '2027-08-24', zeit: '',      art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Both / Groß T.' },
        { von: '2027-09-07', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Denkel / Birkle' },
        { von: '2027-09-21', zeit: '07:15', art: 'dienst',        thema: 'Elektrokleinteilesammlung', hinweis: '8–10 Uhr Güls, 11–13 Uhr Overbergplatz', wer: 'Cottin / Weisgerber J.' },
        { von: '2027-09-25', zeit: '',      art: 'uebung',        thema: 'Landesübung', korrigiert: 'im Plan: 25.09.2026' },
        { von: '2027-10-05', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Kreuter / Birkle', korrigiert: 'im Plan: 05,10.2027' },
        { von: '2027-10-10', bis: '2027-10-16', zeit: '19:30', art: 'bereitschaft', thema: 'Bereitschaftswoche' },
        { von: '2027-10-19', zeit: '19:30', art: 'uebung',        thema: 'Gruppenübung / Übung RTB', wer: 'Kreuter / Mosmann' },
        { von: '2027-11-02', zeit: '19:30', art: 'uebung',        thema: 'Atemschutzstrecke / Aufbau Leuchtpunkt', wer: 'Spindler / Groß A.' },
        { von: '2027-11-05', zeit: '',      art: 'veranstaltung', thema: 'St. Martin Bisholder', wer: 'Stieffenhofer / Groß A.' },
        { von: '2027-11-06', zeit: '',      art: 'veranstaltung', thema: 'St. Martin Metternich', wer: 'Stieffenhofer / Groß A.' },
        { von: '2027-11-10', zeit: '',      art: 'veranstaltung', thema: 'St. Martin Güls', wer: 'Stieffenhofer / Groß A.' },
        { von: '2027-11-16', zeit: '',      art: 'uebung',        thema: 'Atemschutznotfall / Schlauchtaktik', wer: 'Weisgerber T.' },
        { von: '2027-11-23', zeit: '18:00', art: 'dienst',        thema: 'Aufbau Lichterkette', wer: 'Stieffenhofer' },
        { von: '2027-11-30', zeit: '19:30', art: 'uebung',        thema: 'Knoten und Stiche (Eigenrettung, Rettung von Personen)', wer: 'Denkel' },
        { von: '2027-12-14', zeit: '19:30', art: 'uebung',        thema: 'Gefahren der Einsatzstelle / Unfallverhütungsvorschrift 49', wer: 'Scholz / Schulz' },
        { von: '2027-12-19', bis: '2027-12-25', zeit: '19:30', art: 'bereitschaft', thema: 'Bereitschaftswoche' },
        { von: '2027-12-30', zeit: '19:30', art: 'veranstaltung', thema: 'Jahresrückblick', wer: 'Stieffenhofer / Groß A.' }
    ]
};
