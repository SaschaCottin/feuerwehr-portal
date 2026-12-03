// Erzeugt vom Redaktionswerkzeug am 24.11.2026 10:32
// Lädt alle Datendateien. In den Webseiten nur diese Datei einbinden:
//   <script src="Datenbank.js"></script>
var epDateien = ["Daten_Navigator.js", "Daten_Einsatzportal.js"];
(function () {
  var s = document.currentScript;
  var basis = (s && s.src) ? s.src.replace(/[^\/]*$/, '') : '';
  for (var i = 0; i < epDateien.length; i++) {
    document.write('<script src="' + basis + encodeURI(epDateien[i]) + '" ' +
      'onerror="console.warn(\'Einsatzportal - Datei fehlt: \' + this.src)"><\/script>');
  }
})();
