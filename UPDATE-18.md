# CRAZYFROG DARTS 18.0

## GitHub Pages aktualisieren

1. Sichere deinen bisherigen Stand. Entpacke CRAZYFROG-v18.0-Update.zip.
2. Öffne in GitHub den Ordner mit der bisherigen index.html. Über Add file → Upload files die fünf Dateien index.html, style.css, design.js, ui.js und score.js sowie arena-hero.webp direkt dort hochladen. Änderungen mit Commit changes speichern. Die Anleitung selbst ist optional.
3. Bestehende Dateien für Supabase, Gerätefreigabe, Kameras, Schriften und Tests behalten. Keine SQL-Änderung erforderlich. Keine Website-Daten löschen, da Spielstände lokal gespeichert sind.
4. Nach dem GitHub-Pages-Deployment Seite neu laden. Neues Match mit 301 oder 501 öffnet die Konfiguration. Erst „Neues Match starten“ startet die Partie. Ein laufendes Spiel lässt sich über „Partie fortsetzen“ öffnen.
5. Mit deinen Geräten Kameraverbindung, Kalibrierung, drei Treffer, Korrektur und Spielerwechsel nach dem Entfernen prüfen.

## Änderungen

Navigation seitlich ab 931 px, darunter am unteren Rand. Einstellungen über das Zahnrad oder Spielen. Im Match bleibt die Leiste ausgeblendet. Startseite mit X01-Archiv für Luuk/Crazyfrog und Average-Verlauf ab zwei Matches. Live-Score mit First 9 auf größeren Displays. Überarbeitete Farben, Karten, Trainingsauswahl, Statistik und Touch-Bedienung. Bestehende Kamera- und Lernverfahren unverändert.

## Vollständiger Quellcode

CRAZYFROG-v18.0-Quellcode.zip enthält zusätzlich die übrigen Frontend-Dateien und Tests. Basis v17.1, Grafik und Schriften aus v11, Verbindung und Zugriff aus v14, Gerätefreigabe, Administration und Nutzungsstatistik aus v15. Für deine bestehende Installation das Update verwenden, um lokale Anpassungen zu bewahren. Die Vollversion setzt den bereits eingerichteten Supabase-Dienst voraus und enthält keine Datenbankkopie. Browser über HTTPS verwenden. Tests lokal mit node tests/run.cjs starten.
