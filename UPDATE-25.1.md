# CRAZYFROG DARTS v25.1 – Kamera-Stabilität & Scheibenfreigabe

Grundlage: v25.0 Precision & Match Upgrade. Dieses Paket ersetzt die geänderten
App-Dateien und enthält zusätzlich alle Dateien des v25.0-Updates, damit die
bisherigen Verbesserungen erhalten bleiben. Keine neuen Abonnements, APIs,
Modelle, Stimmen oder Änderungen am Design.

## Installation
1. ZIP entpacken.
2. Alle enthaltenen .js-Dateien und index.html auf die oberste Ebene des
   bestehenden Dartcounter-Repositorys hochladen und gleichnamige Dateien
   ersetzen. Die Dateien in tests/ sind optional und nur für Entwicklungstests.
3. Bestehende übrige Dateien, Modelle, Assets, Stimmen, Einstellungen und
   Konfigurationen nicht löschen. Der ZIP ist ein **Update** für das bestehende
   Repository (v24.1/v25.0), keine eigenständige Installation.
4. Commit abwarten, bis GitHub Pages fertig ist. Auf iPad und allen verbundenen
   Kamerahandys die Web-App vollständig neu laden; die Anzeige der Einstellungen
   muss v25.1 zeigen. Dann Kameraverbindung bei Bedarf einmal neu herstellen.
   Keine gespeicherten Kalibrierungen oder Spielstände werden absichtlich gelöscht.

## Fehlerursachen und Änderungen
- Die Bildanalyse konnte nach wiederholten Worker-Fehlern in einem permanenten
  analysisError-Zustand bleiben. Jetzt: begrenzter automatischer Neustart mit
  Backoff, Task-Generation und 6,5-s-Watchdog. Kalibrierung, schon erfasste Darts
  und bisherige Referenz bleiben bestehen. Nach zwei Worker-Fehlern läuft
  dieselbe Formanalyse vorübergehend (20 s) als lokaler Fallback; danach wird
  der Worker erneut versucht. Dieser Fallback kann auf langsamen Geräten
  vorübergehend die Bildrate reduzieren.
- Einheitliche Belichtungskorrektur für Referenzbild, Bewegungsanalyse und
  Dart-Fingerabdrücke. Originalbild bleibt für Reflexprüfung und ausdrücklich
  bestätigtes neues Referenzbild verfügbar.
- Scheibenfreigabe prüft verbleibende Dart-Fingerabdrücke, lokale Bildstrukturen,
  zeitliche Stabilität und bei Bedarf eine nachweisbare kleine Bildverschiebung
  (bis 2 px). Ein noch sichtbarer Dart blockiert die Freigabe. Die bestätigte
  freie Scheibe wird mit weniger stabilen Folgeframes gemeldet. Automatische
  Freigabe ersetzt nicht mehr fortlaufend das ursprünglich vermessene leere
  Referenzbild und die Kalibrierung.
- Die Suchdauer passt sich bei Bedarf an langsamere Analysen und bereits stabil
  beobachtete Kandidaten an; wiederhergestellte Analysen können noch sichtbare,
  nicht gebuchte Darts gegen die alte Referenz erneut prüfen.
- Video-Frame-Fallback, wenn das Gerät keinen brauchbaren Frame-Zähler liefert.
  Ein- und Zwei-Kamera-System bleiben unterstützt. Bei unterbrochenen
  Analyse-Rückmeldungen wird eine bestehende Handy-Analyse erneut aktiviert,
  statt während einer Aufnahme eine neue leere Referenz zu erfassen.
- Versionsparameter für aktualisierte Dateien wurden angepasst. Punktewertung,
  Match-Regeln, Ausbullen, Caller, Statistiken und gespeicherte Einstellungen
  stammen unverändert aus v25.0.

## Verifikation
Node.js: `node tests/run-v25.cjs` im bestehenden Repository.
Alle sechs vorhandenen gezielten Testsuiten bestehen einschließlich erweiterter
Kamera-, WebRTC- und Zwei-Kamera-Freigabetests. Alle ausgelieferten Skripte wurden
auf Syntax geprüft. Kamera-Test: acht aufeinanderfolgende Aufnahmen (24 Darts),
jeweils teilweise/vollständige Entnahme und Lichtwechsel, kleine Bildverschiebung,
zwei simulierte Worker-Fehler, Watchdog und anschließende weitere Treffer ohne
Doppelbuchung. WebRTC-Test: Wiederaufnahme desselben Analyse-Laufs bei fehlender
Rückmeldung während einer Aufnahme. Zwei-Kamera-Test: erst beide aktuellen
Freigabemeldungen führen zum Spielerwechsel; alte Meldungen werden verworfen.

Die Tests verwenden synthetische Bilddaten und simulierte Browser-/WebRTC-
Schnittstellen. Kein echter iPad-/iPhone-Kameratest und kein Dauer-Hardwaretest
möglich. Eine neue Position der Kamera, extreme Belichtung, vollständig
verdeckte Darts oder Würfe während eines längeren Verbindungsausfalls können
weiterhin eine manuelle Prüfung erfordern. Es wird kein Treffer aus fehlenden
Bilddaten erfunden.

## Praxistest
Mit unveränderter Kalibrierung mehrere normale Aufnahmen spielen, Darts einmal
einzeln und einmal zusammen herausnehmen. Der nächste Spieler sollte erst nach
der freien Scheibe wechseln; danach muss ein weiterer Treffer erkannt werden.
Anschließend einige Minuten weiterspielen. Bei erneutem Fehler bitte den Text
unter Kamera-Diagnose und, falls möglich, einen Screenshot mitteilen.
