/*
 * Daten_Quellen.js – Verzeichnis der Medien, Verwaltungen und Sicherheitsbehörden je Bundesland (quellen.html)
 *
 * Reine Datendatei (keine Logik). Als .js statt .json, damit die Seite auch per Doppelklick (file://)
 * und aus OneDrive läuft – dort darf der Browser keine JSON-Dateien nachladen.
 *
 * Eintrag hinzufügen: in der Liste "eintraege" des Bundeslandes eine Zeile ergänzen:
 *   { name: 'Name', kat: 'lokal', typ: 'Zeitung', ort: 'Ort', web: 'https://…',
 *     links: [['Facebook', 'https://…'], ['Instagram', 'https://…']],
 *     feeds: [{ art: 'rss', url: 'https://…/feed.xml' }],
 *     neu: '2026-12-04' }
 *
 *   kat   = Kategorie (siehe "kategorien" unten): ueberregional, regional, lokal, verwaltung, sicherheit
 *   typ   = kurze Art, erscheint als Label (Fernsehen, Zeitung, Polizei, Feuerwehr, Stadt …)
 *   web   = Hauptseite; links = weitere Seiten und Social-Media-Profile als [Beschriftung, Adresse]
 *   feeds = Nachrichtenquellen, die die Seite abruft, um neue Meldungen zu zählen:
 *             { art: 'tagesschau', region: 11 }      Tagesschau-API, Bundesland 1–16 (0 = bundesweit)
 *             { art: 'rss', url: 'https://…' }       RSS/Atom, Webseite muss den Abruf erlauben (CORS)
 *             { art: 'rss', url: '/presseportal/rss/dienststelle_<nr>.rss2', proxy: true }
 *                                                    Presseportal über den eigenen Worker (EP_REGIONAL.proxy)
 *             { art: 'fediverse', url: 'https://<server>/api/v1/accounts/<id>/statuses' }
 *           Die Presseportal-Nummer steht in der Adresse der Pressestelle: presseportal.de/blaulicht/nr/<nr>
 *   neu   = Datum der Aufnahme (JJJJ-MM-TT); neue Einträge erscheinen 30 Tage lang als „neu im Verzeichnis“.
 *
 * Alle Adressen wurden am "stand" geprüft (Seite erreichbar und gehört zum genannten Absender).
 */
window.EP_QUELLEN = {
    stand: '2026-12-04',

    kategorien: [
        { id: 'ueberregional', name: 'Überregionale Medien',  farbe: '#1d4ed8' },
        { id: 'regional',      name: 'Regionale Medien',      farbe: '#0369a1' },
        { id: 'lokal',         name: 'Lokale Medien',         farbe: '#0f766e' },
        { id: 'verwaltung',    name: 'Öffentliche Verwaltung', farbe: '#7c3aed' },
        { id: 'sicherheit',    name: 'Sicherheitsbehörden',   farbe: '#b91c1c' }
    ],

    // Reihenfolge der Auswahl; "start" = beim ersten Besuch gewähltes Land
    start: 'rp',

    laender: [
    // =================================================================================
    { id: 'bund', name: 'Bundesweit', eintraege: [
        { name: 'tagesschau', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/',
          feeds: [{ art: 'tagesschau', region: 0 }] },
        { name: 'ZDFheute', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.zdfheute.de/' },
        { name: 'Deutschlandfunk', kat: 'ueberregional', typ: 'Radio', web: 'https://www.deutschlandfunk.de/' },
        { name: 'Bundesministerium des Innern', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.bmi.bund.de/' },
        { name: 'Bundesamt für Bevölkerungsschutz und Katastrophenhilfe (BBK)', kat: 'sicherheit', typ: 'Katastrophenschutz', web: 'https://www.bbk.bund.de/',
          links: [['Warnungen (NINA)', 'https://warnung.bund.de/']] },
        { name: 'Technisches Hilfswerk (THW)', kat: 'sicherheit', typ: 'Katastrophenschutz', web: 'https://www.thw.de/' },
        { name: 'Deutscher Feuerwehrverband', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.feuerwehrverband.de/' },
        { name: 'Deutscher Wetterdienst', kat: 'sicherheit', typ: 'Warndienst', web: 'https://www.dwd.de/' },
        { name: 'Presseportal Blaulicht (alle Länder)', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.presseportal.de/blaulicht/' }
    ] },

    // =================================================================================
    { id: 'bw', name: 'Baden-Württemberg', eintraege: [
        { name: 'tagesschau Baden-Württemberg', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/badenwuerttemberg',
          feeds: [{ art: 'tagesschau', region: 1 }] },
        { name: 'SWR Aktuell Baden-Württemberg', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.swr.de/swraktuell/baden-wuerttemberg/index.html' },
        { name: 'Stuttgarter Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Stuttgart', web: 'https://www.stuttgarter-zeitung.de/' },
        { name: 'Badische Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Freiburg', web: 'https://www.badische-zeitung.de/' },
        { name: 'Landesportal Baden-Württemberg', kat: 'verwaltung', typ: 'Land', web: 'https://www.baden-wuerttemberg.de/' },
        { name: 'Innenministerium Baden-Württemberg', kat: 'verwaltung', typ: 'Ministerium', web: 'https://im.baden-wuerttemberg.de/' },
        { name: 'Landeshauptstadt Stuttgart', kat: 'verwaltung', typ: 'Stadt', ort: 'Stuttgart', web: 'https://www.stuttgart.de/' },
        { name: 'Polizei Baden-Württemberg', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei-bw.de/',
          links: [['Presseportal BW', 'https://www.presseportal.de/blaulicht/r/Baden-W%FCrttemberg']] },
        { name: 'Landeskriminalamt Baden-Württemberg', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.presseportal.de/blaulicht/nr/110980',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_110980.rss2' }] },
        { name: 'Landesfeuerwehrverband Baden-Württemberg', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.fwvbw.de/' }
    ] },

    // =================================================================================
    { id: 'by', name: 'Bayern', eintraege: [
        { name: 'tagesschau Bayern', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/bayern',
          feeds: [{ art: 'tagesschau', region: 2 }] },
        { name: 'BR24 (Bayerischer Rundfunk)', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.br.de/nachrichten/' },
        { name: 'Süddeutsche Zeitung', kat: 'ueberregional', typ: 'Zeitung', ort: 'München', web: 'https://www.sueddeutsche.de/' },
        { name: 'Münchner Merkur', kat: 'regional', typ: 'Zeitung', ort: 'München', web: 'https://www.merkur.de/' },
        { name: 'Bayerische Staatsregierung', kat: 'verwaltung', typ: 'Land', web: 'https://www.bayern.de/' },
        { name: 'Bayerisches Staatsministerium des Innern', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.stmi.bayern.de/' },
        { name: 'Landeshauptstadt München', kat: 'verwaltung', typ: 'Stadt', ort: 'München', web: 'https://stadt.muenchen.de/' },
        { name: 'Bayerische Polizei', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.bayern.de/' },
        { name: 'Landesfeuerwehrverband Bayern', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.lfv-bayern.de/' }
    ] },

    // =================================================================================
    { id: 'be', name: 'Berlin', eintraege: [
        { name: 'tagesschau Berlin', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/berlin',
          feeds: [{ art: 'tagesschau', region: 3 }] },
        { name: 'rbb24', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.rbb24.de/' },
        { name: 'Der Tagesspiegel', kat: 'regional', typ: 'Zeitung', ort: 'Berlin', web: 'https://www.tagesspiegel.de/' },
        { name: 'Berliner Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Berlin', web: 'https://www.berliner-zeitung.de/' },
        { name: 'Hauptstadtportal berlin.de', kat: 'verwaltung', typ: 'Land/Stadt', web: 'https://www.berlin.de/' },
        { name: 'Senatsverwaltung für Inneres und Sport', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.berlin.de/sen/inneres/' },
        { name: 'Polizei Berlin', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.berlin.de/polizei/',
          links: [['Polizeimeldungen', 'https://www.berlin.de/polizei/polizeimeldungen/']],
          feeds: [{ art: 'rss', url: 'https://www.berlin.de/polizei/polizeimeldungen/index.php/rss' }] },
        { name: 'Berliner Feuerwehr', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.berliner-feuerwehr.de/' }
    ] },

    // =================================================================================
    { id: 'bb', name: 'Brandenburg', eintraege: [
        { name: 'tagesschau Brandenburg', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/brandenburg',
          feeds: [{ art: 'tagesschau', region: 4 }] },
        { name: 'rbb24 Brandenburg', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.rbb24.de/' },
        { name: 'Märkische Allgemeine', kat: 'regional', typ: 'Zeitung', ort: 'Potsdam', web: 'https://www.maz-online.de/' },
        { name: 'Lausitzer Rundschau', kat: 'regional', typ: 'Zeitung', ort: 'Cottbus', web: 'https://www.lr-online.de/' },
        { name: 'Landesportal Brandenburg', kat: 'verwaltung', typ: 'Land', web: 'https://www.brandenburg.de/' },
        { name: 'Ministerium des Innern und für Kommunales', kat: 'verwaltung', typ: 'Ministerium', web: 'https://mik.brandenburg.de/',
          links: [['Pressemitteilungen', 'https://mik.brandenburg.de/mik/de/service/presse/pressemitteilungen/']] },
        { name: 'Landeshauptstadt Potsdam', kat: 'verwaltung', typ: 'Stadt', ort: 'Potsdam', web: 'https://www.potsdam.de/' },
        { name: 'Polizei Brandenburg', kat: 'sicherheit', typ: 'Polizei', web: 'https://polizei.brandenburg.de/',
          links: [['Pressemeldungen', 'https://polizei.brandenburg.de/pressemeldung/']] },
        { name: 'Landesfeuerwehrverband Brandenburg', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.lfv-bb.de/' }
    ] },

    // =================================================================================
    { id: 'hb', name: 'Bremen', eintraege: [
        { name: 'tagesschau Bremen', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/bremen',
          feeds: [{ art: 'tagesschau', region: 5 }] },
        { name: 'buten un binnen (Radio Bremen)', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.butenunbinnen.de/' },
        { name: 'Weser-Kurier', kat: 'regional', typ: 'Zeitung', ort: 'Bremen', web: 'https://www.weser-kurier.de/' },
        { name: 'Stadtportal bremen.de', kat: 'verwaltung', typ: 'Land/Stadt', web: 'https://www.bremen.de/' },
        { name: 'Senatorin für Inneres und Sport', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.inneres.bremen.de/' },
        { name: 'Polizei Bremen', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.bremen.de/',
          links: [['Presseportal', 'https://www.presseportal.de/blaulicht/nr/35235']],
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_35235.rss2' }] },
        { name: 'Feuerwehr Bremen', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.feuerwehr.bremen.de/' }
    ] },

    // =================================================================================
    { id: 'hh', name: 'Hamburg', eintraege: [
        { name: 'tagesschau Hamburg', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/hamburg',
          feeds: [{ art: 'tagesschau', region: 6 }] },
        { name: 'NDR Hamburg', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.ndr.de/nachrichten/hamburg/' },
        { name: 'Hamburger Abendblatt', kat: 'regional', typ: 'Zeitung', ort: 'Hamburg', web: 'https://www.abendblatt.de/' },
        { name: 'Hamburger Morgenpost', kat: 'lokal', typ: 'Zeitung', ort: 'Hamburg', web: 'https://www.mopo.de/' },
        { name: 'hamburg.de', kat: 'verwaltung', typ: 'Land/Stadt', web: 'https://www.hamburg.de/' },
        { name: 'Behörde für Inneres und Sport', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.hamburg.de/politik-und-verwaltung/behoerden/behoerde-fuer-inneres-und-sport/presseservice/pressemeldungen' },
        { name: 'Polizei Hamburg', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.hamburg/',
          links: [['Presseportal', 'https://www.presseportal.de/blaulicht/nr/6337']],
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_6337.rss2' }] },
        { name: 'Feuerwehr Hamburg', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.feuerwehr.hamburg/' }
    ] },

    // =================================================================================
    { id: 'he', name: 'Hessen', eintraege: [
        { name: 'tagesschau Hessen', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/hessen',
          feeds: [{ art: 'tagesschau', region: 7 }] },
        { name: 'hessenschau (hr)', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.hessenschau.de/',
          links: [['RSS-Übersicht', 'https://www.hessenschau.de/rss/index.html']],
          feeds: [{ art: 'rss', url: 'https://www.hessenschau.de/index.rss' }] },
        { name: 'Frankfurter Allgemeine Zeitung', kat: 'ueberregional', typ: 'Zeitung', ort: 'Frankfurt', web: 'https://www.faz.net/' },
        { name: 'Frankfurter Rundschau', kat: 'regional', typ: 'Zeitung', ort: 'Frankfurt', web: 'https://www.fr.de/' },
        { name: 'Landesportal Hessen', kat: 'verwaltung', typ: 'Land', web: 'https://www.hessen.de/' },
        { name: 'Hessisches Ministerium des Innern', kat: 'verwaltung', typ: 'Ministerium', web: 'https://innen.hessen.de/' },
        { name: 'Landeshauptstadt Wiesbaden', kat: 'verwaltung', typ: 'Stadt', ort: 'Wiesbaden', web: 'https://www.wiesbaden.de/' },
        { name: 'Polizei Hessen', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.hessen.de/' },
        { name: 'Polizeipräsidium Frankfurt am Main', kat: 'sicherheit', typ: 'Polizei', ort: 'Frankfurt', web: 'https://www.presseportal.de/blaulicht/nr/4970',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_4970.rss2' }] },
        { name: 'Landesfeuerwehrverband Hessen', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.feuerwehr-hessen.de/' }
    ] },

    // =================================================================================
    { id: 'mv', name: 'Mecklenburg-Vorpommern', eintraege: [
        { name: 'tagesschau Mecklenburg-Vorpommern', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/mecklenburgvorpommern',
          feeds: [{ art: 'tagesschau', region: 8 }] },
        { name: 'NDR Mecklenburg-Vorpommern', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.ndr.de/nachrichten/mecklenburg-vorpommern/' },
        { name: 'Ostsee-Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Rostock', web: 'https://www.ostsee-zeitung.de/' },
        { name: 'Nordkurier', kat: 'regional', typ: 'Zeitung', ort: 'Neubrandenburg', web: 'https://www.nordkurier.de/' },
        { name: 'Landesregierung Mecklenburg-Vorpommern', kat: 'verwaltung', typ: 'Land', web: 'https://www.regierung-mv.de/' },
        { name: 'Landeshauptstadt Schwerin', kat: 'verwaltung', typ: 'Stadt', ort: 'Schwerin', web: 'https://www.schwerin.de/' },
        { name: 'Landespolizei Mecklenburg-Vorpommern', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.mvnet.de/' },
        { name: 'Polizeipräsidium Rostock', kat: 'sicherheit', typ: 'Polizei', ort: 'Rostock', web: 'https://www.presseportal.de/blaulicht/nr/108746',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_108746.rss2' }] }
    ] },

    // =================================================================================
    { id: 'ni', name: 'Niedersachsen', eintraege: [
        { name: 'tagesschau Niedersachsen', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/niedersachsen',
          feeds: [{ art: 'tagesschau', region: 9 }] },
        { name: 'NDR Niedersachsen', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.ndr.de/nachrichten/niedersachsen/' },
        { name: 'Hannoversche Allgemeine', kat: 'regional', typ: 'Zeitung', ort: 'Hannover', web: 'https://www.haz.de/' },
        { name: 'Nordwest-Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Oldenburg', web: 'https://www.nwzonline.de/' },
        { name: 'Landesportal Niedersachsen', kat: 'verwaltung', typ: 'Land', web: 'https://www.niedersachsen.de/' },
        { name: 'Niedersächsisches Ministerium für Inneres und Sport', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.mi.niedersachsen.de/' },
        { name: 'Landeshauptstadt Hannover', kat: 'verwaltung', typ: 'Stadt', ort: 'Hannover', web: 'https://www.hannover.de/' },
        { name: 'Polizei Niedersachsen', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei-nds.de/startseite' },
        { name: 'Polizeidirektion Hannover', kat: 'sicherheit', typ: 'Polizei', ort: 'Hannover', web: 'https://www.presseportal.de/blaulicht/nr/66841',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_66841.rss2' }] },
        { name: 'Landesfeuerwehrverband Niedersachsen', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.lfv-nds.de/' }
    ] },

    // =================================================================================
    { id: 'nw', name: 'Nordrhein-Westfalen', eintraege: [
        { name: 'tagesschau Nordrhein-Westfalen', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/nordrheinwestfalen',
          feeds: [{ art: 'tagesschau', region: 10 }] },
        { name: 'WDR Nachrichten', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www1.wdr.de/nachrichten/' },
        { name: 'WAZ', kat: 'regional', typ: 'Zeitung', ort: 'Essen', web: 'https://www.waz.de/' },
        { name: 'Rheinische Post', kat: 'regional', typ: 'Zeitung', ort: 'Düsseldorf', web: 'https://rp-online.de/' },
        { name: 'Kölner Stadt-Anzeiger', kat: 'lokal', typ: 'Zeitung', ort: 'Köln', web: 'https://www.ksta.de/' },
        { name: 'Landesregierung Nordrhein-Westfalen', kat: 'verwaltung', typ: 'Land', web: 'https://www.land.nrw/' },
        { name: 'Ministerium des Innern NRW', kat: 'verwaltung', typ: 'Ministerium', web: 'https://www.im.nrw/' },
        { name: 'Landeshauptstadt Düsseldorf', kat: 'verwaltung', typ: 'Stadt', ort: 'Düsseldorf', web: 'https://www.duesseldorf.de/' },
        { name: 'Polizei NRW', kat: 'sicherheit', typ: 'Polizei', web: 'https://polizei.nrw/',
          links: [['LKA NRW', 'https://lka.polizei.nrw/'], ['Polizei Köln', 'https://koeln.polizei.nrw/']] },
        { name: 'Verband der Feuerwehren in NRW', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.feuerwehrverband.nrw/' }
    ] },

    // =================================================================================
    // Rheinland-Pfalz: am ausführlichsten, Schwerpunkt Koblenz und Umgebung
    { id: 'rp', name: 'Rheinland-Pfalz', eintraege: [
        // --- Überregionale Medien
        { name: 'tagesschau Rheinland-Pfalz', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/rheinlandpfalz',
          feeds: [{ art: 'tagesschau', region: 11 }] },
        { name: 'SWR Aktuell Rheinland-Pfalz', kat: 'ueberregional', typ: 'Fernsehen/Radio', web: 'https://www.swr.de/swraktuell/rheinland-pfalz/index.html',
          links: [['Facebook', 'https://www.facebook.com/SWRAktuell']],
          feeds: [{ art: 'rss', url: 'https://www.swr.de/~rss/swraktuell/swraktuell-rp-100.xml' }] },
        // --- Regionale Medien
        { name: 'SWR Studio Koblenz', kat: 'regional', typ: 'Fernsehen/Radio', ort: 'Koblenz', web: 'https://www.swr.de/swraktuell/rheinland-pfalz/koblenz/index.html',
          feeds: [{ art: 'rss', url: 'https://www.swr.de/~rss/swraktuell/rheinland-pfalz/koblenz/index.xml' }] },
        { name: 'Rhein-Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Koblenz', web: 'https://www.rhein-zeitung.de/',
          links: [['Facebook', 'https://www.facebook.com/rheinzeitung/'], ['WhatsApp-Kanal', 'https://www.whatsapp.com/channel/0029VaUydBW9xVJdsUlVTt1X']] },
        { name: 'Allgemeine Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Mainz', web: 'https://www.allgemeine-zeitung.de/' },
        { name: 'Die Rheinpfalz', kat: 'regional', typ: 'Zeitung', ort: 'Ludwigshafen', web: 'https://www.rheinpfalz.de/' },
        { name: 'Trierischer Volksfreund', kat: 'regional', typ: 'Zeitung', ort: 'Trier', web: 'https://www.volksfreund.de/' },
        // --- Lokale Medien
        { name: 'Blick aktuell', kat: 'lokal', typ: 'Wochenzeitung', ort: 'Koblenz und Umgebung', web: 'https://www.blick-aktuell.de/' },
        // --- Öffentliche Verwaltung
        { name: 'Landesregierung Rheinland-Pfalz', kat: 'verwaltung', typ: 'Land', web: 'https://www.rlp.de/' },
        { name: 'Ministerium des Innern und für Sport', kat: 'verwaltung', typ: 'Ministerium', web: 'https://mdi.rlp.de/' },
        { name: 'Aufsichts- und Dienstleistungsdirektion (ADD)', kat: 'verwaltung', typ: 'Landesbehörde', ort: 'Trier', web: 'https://add.rlp.de/' },
        { name: 'Stadt Koblenz', kat: 'verwaltung', typ: 'Stadt', ort: 'Koblenz', web: 'https://www.koblenz.de/',
          links: [['Facebook', 'https://www.facebook.com/koblenz.stadt/'], ['Instagram', 'https://www.instagram.com/koblenz.stadt/']],
          feeds: [{ art: 'fediverse', url: 'https://kowelenz.social/api/v1/accounts/APKwSZYghTTCWqq5WC/statuses?limit=20&exclude_replies=true',
                    hinweis: 'Pressemeldungen über einen inoffiziellen Bot auf kowelenz.social' }] },
        { name: 'Kreisverwaltung Mayen-Koblenz', kat: 'verwaltung', typ: 'Landkreis', ort: 'Koblenz', web: 'https://www.kvmyk.de/',
          links: [['Facebook', 'https://www.facebook.com/KreisverwaltungMayenKoblenz'], ['Instagram', 'https://www.instagram.com/landkreismayenkoblenz/']] },
        { name: 'Kreis Neuwied', kat: 'verwaltung', typ: 'Landkreis', ort: 'Neuwied', web: 'https://www.kreis-neuwied.de/',
          links: [['Facebook', 'https://www.facebook.com/kreisneuwied/'], ['WhatsApp-Kanal', 'https://whatsapp.com/channel/0029VbCQwM67NoaAaUrQFs3Z']] },
        { name: 'Rhein-Lahn-Kreis', kat: 'verwaltung', typ: 'Landkreis', ort: 'Bad Ems', web: 'https://www.rhein-lahn-kreis.de/' },
        { name: 'Westerwaldkreis', kat: 'verwaltung', typ: 'Landkreis', ort: 'Montabaur', web: 'https://www.westerwaldkreis.de/' },
        { name: 'Stadt Neuwied', kat: 'verwaltung', typ: 'Stadt', ort: 'Neuwied', web: 'https://www.neuwied.de/' },
        { name: 'Stadt Andernach', kat: 'verwaltung', typ: 'Stadt', ort: 'Andernach', web: 'https://www.andernach.de/' },
        { name: 'Stadt Lahnstein', kat: 'verwaltung', typ: 'Stadt', ort: 'Lahnstein', web: 'https://www.lahnstein.de/' },
        { name: 'Landeshauptstadt Mainz', kat: 'verwaltung', typ: 'Stadt', ort: 'Mainz', web: 'https://www.mainz.de/' },
        // --- Sicherheitsbehörden
        { name: 'Polizei Rheinland-Pfalz', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.rlp.de/',
          links: [['Facebook', 'https://www.facebook.com/PolizeiRheinlandPfalz'], ['Instagram', 'https://www.instagram.com/polizei.rheinlandpfalz/'],
                  ['TikTok', 'https://www.tiktok.com/@110.rlp'], ['Presseportal RLP', 'https://www.presseportal.de/blaulicht/r/Rheinland-Pfalz']] },
        { name: 'Polizeipräsidium Koblenz', kat: 'sicherheit', typ: 'Polizei', ort: 'Koblenz', web: 'https://www.polizei.rlp.de/die-polizei/dienststellen/polizeipraesidium-koblenz/presse-und-oeffentlichkeitsarbeit',
          links: [['Presseportal', 'https://www.presseportal.de/blaulicht/nr/117715'], ['Blaulicht Koblenz', 'https://www.presseportal.de/blaulicht/r/Koblenz']],
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117715.rss2' }] },
        { name: 'Polizeidirektion Koblenz', kat: 'sicherheit', typ: 'Polizei', ort: 'Koblenz', web: 'https://www.presseportal.de/blaulicht/nr/117712',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117712.rss2' }] },
        { name: 'Verkehrsdirektion Koblenz', kat: 'sicherheit', typ: 'Polizei', ort: 'Koblenz', web: 'https://www.presseportal.de/blaulicht/nr/117713',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117713.rss2' }] },
        { name: 'Polizeidirektion Mayen', kat: 'sicherheit', typ: 'Polizei', ort: 'Mayen', web: 'https://www.presseportal.de/blaulicht/nr/117711',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117711.rss2' }] },
        { name: 'Polizeidirektion Neuwied', kat: 'sicherheit', typ: 'Polizei', ort: 'Neuwied', web: 'https://www.presseportal.de/blaulicht/nr/117709',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117709.rss2' }] },
        { name: 'Polizeidirektion Montabaur', kat: 'sicherheit', typ: 'Polizei', ort: 'Montabaur', web: 'https://www.presseportal.de/blaulicht/nr/117710',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_117710.rss2' }] },
        { name: 'Landeskriminalamt Rheinland-Pfalz', kat: 'sicherheit', typ: 'Polizei', ort: 'Mainz', web: 'https://www.presseportal.de/blaulicht/nr/29763',
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_29763.rss2' }] },
        { name: 'Feuerwehr Koblenz', kat: 'sicherheit', typ: 'Feuerwehr', ort: 'Koblenz', web: 'https://www.koblenz.de/rathaus/verwaltung/feuerwehr',
          links: [['Pressemitteilungen', 'https://www.koblenz.de/rathaus/verwaltung/feuerwehr/pressemitteilungen-amt-37/pressemitteilungen-2026/'],
                  ['Facebook', 'https://www.facebook.com/profile.php?id=192480860772701'], ['X (Archiv bis 2025)', 'https://x.com/FWKoblenz']] },
        { name: 'Freiwillige Feuerwehr Koblenz – Einheit Güls', kat: 'sicherheit', typ: 'Feuerwehr', ort: 'Koblenz-Güls', web: 'https://www.facebook.com/p/Freiwillige-Feuerwehr-Koblenz-G%C3%BCls-61566196283225/' },
        { name: 'Freiwillige Feuerwehr Koblenz – weitere Einheiten', kat: 'sicherheit', typ: 'Feuerwehr', ort: 'Koblenz',
          links: [['Karthause (Facebook)', 'https://www.facebook.com/feuerwehrkarthause/'], ['Karthause (Instagram)', 'https://www.instagram.com/feuerwehr_koblenz_karthause/'],
                  ['Ehrenbreitstein', 'https://www.facebook.com/FFEhrenbreitstein/'], ['Horchheim', 'https://www.facebook.com/people/Freiwillige-Feuerwehr-Koblenz-Horchheim/100064801386624/'],
                  ['Arenberg/Immendorf', 'https://www.facebook.com/p/Freiwillige-Feuerwehr-Koblenz-ArenbergImmendorf--100064380291339/'],
                  ['Arzheim', 'https://www.facebook.com/FreiwilligeFeuerwehrKoblenzArzheim/'], ['Bubenheim', 'https://www.facebook.com/FeuerwehrBubenheim/'],
                  ['Wache Nord', 'https://www.facebook.com/p/Freiwillige-Feuerwehr-Koblenz-Wache-Nord-100068061038275/']] },
        { name: 'Landesfeuerwehrverband Rheinland-Pfalz', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://feuerwehr-rheinlandpfalz.de/' },
        { name: 'Hochwassermeldedienst Rheinland-Pfalz', kat: 'sicherheit', typ: 'Warndienst', web: 'https://www.hochwasser.rlp.de/' }
    ] },

    // =================================================================================
    { id: 'sl', name: 'Saarland', eintraege: [
        { name: 'tagesschau Saarland', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/saarland',
          feeds: [{ art: 'tagesschau', region: 12 }] },
        { name: 'SR (Saarländischer Rundfunk)', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.sr.de/' },
        { name: 'Saarbrücker Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Saarbrücken', web: 'https://www.saarbruecker-zeitung.de/' },
        { name: 'Landesportal Saarland', kat: 'verwaltung', typ: 'Land', web: 'https://www.saarland.de/' },
        { name: 'Landeshauptstadt Saarbrücken', kat: 'verwaltung', typ: 'Stadt', ort: 'Saarbrücken', web: 'https://www.saarbruecken.de/' },
        { name: 'Polizei Saarland', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.saarland.de/polizei/DE/institution/organisation/polizeivorort',
          links: [['Onlinewache', 'https://www.saarland.de/polizei/DE/onlinewache'], ['Kontakt', 'https://www.saarland.de/polizei/DE/service/kontakt']] }
    ] },

    // =================================================================================
    { id: 'sn', name: 'Sachsen', eintraege: [
        { name: 'tagesschau Sachsen', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/sachsen',
          feeds: [{ art: 'tagesschau', region: 13 }] },
        { name: 'MDR Sachsen', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.mdr.de/nachrichten/sachsen/' },
        { name: 'Sächsische Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Dresden', web: 'https://www.saechsische.de/' },
        { name: 'Leipziger Volkszeitung', kat: 'regional', typ: 'Zeitung', ort: 'Leipzig', web: 'https://www.lvz.de/' },
        { name: 'Freie Presse', kat: 'regional', typ: 'Zeitung', ort: 'Chemnitz', web: 'https://www.freiepresse.de/' },
        { name: 'Landesportal Sachsen', kat: 'verwaltung', typ: 'Land', web: 'https://www.sachsen.de/',
          links: [['Medienservice', 'https://www.medienservice.sachsen.de/']] },
        { name: 'Landeshauptstadt Dresden', kat: 'verwaltung', typ: 'Stadt', ort: 'Dresden', web: 'https://www.dresden.de/' },
        { name: 'Polizei Sachsen', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.polizei.sachsen.de/' },
        { name: 'Landesfeuerwehrverband Sachsen', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.lfv-sachsen.de/' }
    ] },

    // =================================================================================
    { id: 'st', name: 'Sachsen-Anhalt', eintraege: [
        { name: 'tagesschau Sachsen-Anhalt', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/sachsenanhalt',
          feeds: [{ art: 'tagesschau', region: 14 }] },
        { name: 'MDR Sachsen-Anhalt', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.mdr.de/nachrichten/sachsen-anhalt/' },
        { name: 'Volksstimme', kat: 'regional', typ: 'Zeitung', ort: 'Magdeburg', web: 'https://www.volksstimme.de/' },
        { name: 'Mitteldeutsche Zeitung', kat: 'regional', typ: 'Zeitung', ort: 'Halle', web: 'https://www.mz.de/' },
        { name: 'Landesportal Sachsen-Anhalt', kat: 'verwaltung', typ: 'Land', web: 'https://www.sachsen-anhalt.de/',
          links: [['Pressemitteilungen', 'https://presse.sachsen-anhalt.de/']] },
        { name: 'Ministerium für Inneres und Sport', kat: 'verwaltung', typ: 'Ministerium', web: 'https://mi.sachsen-anhalt.de/' },
        { name: 'Landeshauptstadt Magdeburg', kat: 'verwaltung', typ: 'Stadt', ort: 'Magdeburg', web: 'https://www.magdeburg.de/' },
        { name: 'Polizei Sachsen-Anhalt', kat: 'sicherheit', typ: 'Polizei', web: 'https://polizei.sachsen-anhalt.de/' }
    ] },

    // =================================================================================
    { id: 'sh', name: 'Schleswig-Holstein', eintraege: [
        { name: 'tagesschau Schleswig-Holstein', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/schleswigholstein',
          feeds: [{ art: 'tagesschau', region: 15 }] },
        { name: 'NDR Schleswig-Holstein', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.ndr.de/nachrichten/schleswig-holstein/' },
        { name: 'shz.de', kat: 'regional', typ: 'Zeitung', ort: 'Flensburg', web: 'https://www.shz.de/' },
        { name: 'Kieler Nachrichten', kat: 'regional', typ: 'Zeitung', ort: 'Kiel', web: 'https://www.kn-online.de/' },
        { name: 'Landesportal Schleswig-Holstein', kat: 'verwaltung', typ: 'Land', web: 'https://www.schleswig-holstein.de/',
          links: [['RSS-Übersicht', 'https://www.schleswig-holstein.de/DE/landesportal/service/RSS/rss_node']] },
        { name: 'Landeshauptstadt Kiel', kat: 'verwaltung', typ: 'Stadt', ort: 'Kiel', web: 'https://www.kiel.de/' },
        { name: 'Landespolizei Schleswig-Holstein', kat: 'sicherheit', typ: 'Polizei', web: 'https://www.schleswig-holstein.de/polizei',
          links: [['Presseportal Landespolizeiamt', 'https://www.presseportal.de/blaulicht/nr/58623']],
          feeds: [{ art: 'rss', proxy: true, url: '/presseportal/rss/dienststelle_58623.rss2' }] },
        { name: 'Landesfeuerwehrverband Schleswig-Holstein', kat: 'sicherheit', typ: 'Feuerwehr', web: 'https://www.lfv-sh.de/' }
    ] },

    // =================================================================================
    { id: 'th', name: 'Thüringen', eintraege: [
        { name: 'tagesschau Thüringen', kat: 'ueberregional', typ: 'Fernsehen', web: 'https://www.tagesschau.de/inland/regional/thueringen',
          feeds: [{ art: 'tagesschau', region: 16 }] },
        { name: 'MDR Thüringen', kat: 'regional', typ: 'Fernsehen/Radio', web: 'https://www.mdr.de/nachrichten/thueringen/' },
        { name: 'Thüringer Allgemeine', kat: 'regional', typ: 'Zeitung', ort: 'Erfurt', web: 'https://www.thueringer-allgemeine.de/' },
        { name: 'Landesportal Thüringen', kat: 'verwaltung', typ: 'Land', web: 'https://www.thueringen.de/' },
        { name: 'Landeshauptstadt Erfurt', kat: 'verwaltung', typ: 'Stadt', ort: 'Erfurt', web: 'https://www.erfurt.de/' },
        { name: 'Polizei Thüringen', kat: 'sicherheit', typ: 'Polizei', web: 'https://polizei.thueringen.de/',
          links: [['Presseportal Thüringen', 'https://www.presseportal.de/blaulicht/r/Th%FCringen']] }
    ] }
    ]
};
