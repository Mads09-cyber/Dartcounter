# CRAZYFROG DARTS v25.2 – Trefferbuchung und Spielerwechsel

Basis: v25.1 Kamera-Stabilität (inklusive v25.0). Das Paket ist ein Update
für das bestehende Dartcounter-GitHub-Repository, keine vollständige
Neuinstallation. Keine neuen Abonnements, APIs, Modelle oder Audioassets.

## Installation
1. ZIP entpacken; alle enthaltenen HTML- und JavaScript-Dateien auf die
   oberste Ebene des vorhandenen GitHub-Repositorys hochladen und gleichnamige
   Dateien ersetzen. Tests und UPDATE-Datei sind optional.
2. Bestehende übrige Dateien, Modelle, Assets, Caller-Stimmen und
   Konfigurationen nicht löschen. Gespeicherte Match- und Kalibrierungsdaten
   werden nicht absichtlich geändert.
3. GitHub Pages Deployment abwarten. App auf dem Anzeige-iPad und auf
   **allen** Kamerahandys vollständig neu laden; in den Einstellungen muss
   v25.2 stehen. Bei Bedarf Kameraverbindung einmal neu herstellen.

## Änderungen
- Treffer: Die im Feldvorschlag angezeigte (auf ganze Prozent gerundete)
  Wahrscheinlichkeit ist maßgeblich. Ab angezeigten 55 % wird das bevorzugte
  Feld automatisch gebucht, auch wenn intern ein Konflikt oder eine
  Bestätigungsflagge gesetzt war. Unsichere gebuchte Felder sind gelb und
  können nach der Aufnahme korrigiert werden. Unter 55 % bleibt eine
  echte Unklarheit prüfpflichtig; fehlende Darts werden nicht erfunden.
  Ein späteres sicheres Feld in einer noch ungeklärten Aufnahme erscheint
  als bekanntes Feld, wird aber erst nach früheren offenen Darts der
  Reihenfolge entsprechend verrechnet.
- Automatischer Ersatz-Spielerwechsel nach 8 Sekunden ab drei tatsächlich
  gebuchten Darts einer Kamera-Aufnahme, wenn kein Editor geöffnet ist und
  kein Treffer offen ist. Der Timer startet nach einer Bearbeitung erneut.
  Normale bestätigte Freigabe wechselt sofort. Kein Timeout bei weniger als
  drei Darts, offenem Ausbullen oder abgeschlossenem Match. Der Score wechselt
  beim Timeout auch wenn die Kamera noch nicht sicher frei meldet; der
  nächste Spieler muss trotzdem warten, bis alte Darts physisch entfernt
  sind. Keine automatische neue Referenz mit steckenden Darts.
- Kamera: Status von vorheriger Aufnahme und neuem Spieler getrennt.
  Eine bereits geprüfte freie Referenz bleibt gültig. Ein Dart, der während
  der kurzen Synchronisationslücke schon im Board steckt, wird gegen diese
  Referenz erneut geprüft, auch wenn er sich nicht mehr bewegt. Alte Darts
  und deren Entnahme werden nicht dem neuen Spieler zugerechnet.
  Sofortige Turn-Synchronisierung für Handykameras und Wiederholung bei
  tatsächlich fehlgeschlagener Datenübertragung.
- Scheibenfreigabe: lokale Helligkeitskorrektur an Dart-Fingerabdrücken,
  Prüfung auf tatsächlich verbleibende Kontraste, automatische
  Vergleichsausrichtung bis 4 px bei nachgewiesenem globalem Bildversatz,
  kombinierte Kontrolle der bekannten Darts und der verbleibenden
  Bildstruktur. Schnelle Freigabe bei klarer Evidenz, längere Prüfung bei
  schwächerer Evidenz. Hand- und Bewegungsfilter bleiben aktiv.
- Nur Fußball-Darts: Singles, Triples und Fehlwürfe haben dieselbe
  Spielwirkung. Ihre Wahrscheinlichkeiten werden deshalb zusammengefasst,
  und das plausibelste echte Feld gespeichert. Bull, Single Bull und
  exakte Doppelfelder bleiben als getrennte wichtige Feldklassen erhalten.
  Normale X01-, Cricket-, Trainings- und Ausbull-Regeln bleiben unverändert.

## Tests
Im bestehenden Repository kann `node tests/run-v25.cjs` ausgeführt werden.
Alle sechs gezielten Testsuiten bestehen. Erweiterte Fälle:
- 54 %, angezeigte 55 %, 57 %, 60 %, 82 %, interne Konfliktflaggen;
- Ersatzwechsel nach acht Sekunden; keine Überbuchung, kein Wechsel bei
  2 Treffern, offener Eingabe oder aktivem Editor;
- zweifacher Kamera-Abgleich und Ablehnung alter Freigabemeldungen;
- erstes neues Feld, während die alte Kamera-Sperre noch aktiv ist;
- alte Darts beim Ersatzwechsel, teilweise Entnahme, anschließende neue
  Aufnahme; lokale Beleuchtung und vier Pixel Bildverschiebung;
- acht vollständige Drei-Dart-Aufnahmen mit Lichtwechseln,
  Worker-Ausfall und Watchdog; keine doppelte Buchung;
- Fußball-spezifische Aggregation; Bull/Single Bull bleiben getrennt;
- Handy-Turn-Sync und fehlgeschlagene Übertragung.

Alle ausgelieferten Skripte wurden auf Syntax geprüft. Die Tests verwenden
synthetische Bilddaten und simulierte Browser-/WebRTC-Schnittstellen.
Die echte Trefferquote und die tatsächliche Latenz auf dem iPad/Handy
konnten nicht gemessen werden. Das gewünschte niedrigere Buchungslimit
bedeutet bewusst, dass gelegentlich ein falsches gelbes Feld gebucht werden
kann; bitte bei Bedarf korrigieren. In schwierigen Kamerasituationen
(Verdeckung, große Verschiebung, starke Reflektionen oder Verbindungsausfall)
bleibt eine manuelle Prüfung/Referenz-Erneuerung möglich.
