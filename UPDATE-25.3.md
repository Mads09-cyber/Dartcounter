# CRAZYFROG DARTS v25.3 – KI, Kalibrierung und Präzision

Dieses ZIP ist ein **Update** für das bestehende Repository Mads09-cyber/Dartcounter
auf Basis von v25.2. Es ist keine neue Installation.

## Installation
1. ZIP entpacken und alle enthaltenen HTML- und JS-Dateien auf der obersten
   Ebene des vorhandenen GitHub-Repositorys ersetzen bzw. hinzufügen.
   Die Dateien im Ordner tests und diese Anleitung sind optional.
2. Alle übrigen Repo-Dateien behalten, insbesondere d2.onnx, ort.wasm.min.js,
   ort-wasm-simd-threaded.mjs, ort-wasm-simd-threaded.wasm, caller24.bin,
   Bilder, Zugriffs- und Verbindungsdateien. Es werden keine Stimmen oder
   Einstellungen überschrieben. Kein neues Abo oder kostenpflichtiger Dienst.
3. GitHub Pages Deployment abwarten. App auf dem Anzeige-iPad und auf allen
   Kamerahandys komplett neu laden. Einstellungen und Kamera zeigen v25.3.
4. Unter Einstellungen > Anzeige und Erkennung sind beide Lernoptionen beim
   ersten Start des Updates aktiviert. Die persönlichen Spitzenkorrekturen
   sind sofort verfügbar, sofern die Kamera zur geprüften Perspektive passt.
   Bei Bedarf die bisher exportierte CRAZYFROG-Korrekturen.json über
   „Beispiele importieren“ lokal einlesen (bereits vorhandene IDs werden nicht
   doppelt gezählt). Nachträgliche Deaktivierung und Löschen werden respektiert.
5. Leere Dartscheibe in guter Beleuchtung zeigen, automatisch kalibrieren,
   richtige 20 bestätigen (bei Bedarf korrigieren), freie Scheibe erfassen.

## Änderungen
- Automatische Kalibrierung: mehrstufige Farbmasken, toleranter gegenüber
  schwacher Farbsättigung, korrekte Bildgrenzen beim Bull-Suchen, 15 Sekunden
  statt 6,5 Sekunden, Analysebild auf maximal 1200 px der langen Seite
  herunterskaliert, Rückrechnung auf echte Kamerakoordinaten, unveränderte
  geometrische Endprüfung. Bei nicht eindeutig sichtbarer Scheibe manuelle
  Kalibrierung verwenden.
- Triple und Double: Sieben Messstrahlen pro Feld, beide realen Ringgrenzen
  suchen, fehlende lokale Messungen aus bestätigten Nachbarn ableiten. Die
  nominalen Radien 99–107 mm und 162–170 mm bleiben unverändert. Erkannte
  Farb- oder KI-Spitzenkorrektur geht nicht mehr beim Aufbau der
  Wahrscheinlichkeitsverteilung verloren. Nur bei eindeutiger lokaler Farbe
  darf ein höchstens 3 mm außerhalb gemessener Dart auf den Double-Ring
  korrigiert werden; auch die umgekehrte Fehlwurf-Korrektur ist möglich.
- Größerer Suchbereich für Dartschaft (bis 235 statt 195 mm), damit ein
  kurzer sichtbarer Dart am äußeren Ring nicht abgeschnitten wird. Die
  Bewegungs- und Freigabeprüfung bleibt auf den bisherigen Bereich begrenzt.
- Vorzeitiges automatisches Freimelden darf nach einem oder zwei Darts
  weder den Fragezeichen-Review noch die Fehlwurf-Nachtragsmaske sperren.
  Beim Verlassen einer vorübergehenden Sperre wird ein noch vorhandener
  neuer Dart erneut gegen die akzeptierte Referenz geprüft. Keine Buchung
  erfundener Darts, keine automatische Bevorzugung eines möglichen Checkouts.
  Ab angezeigten 55 % wird wie in v25.2 direkt gebucht, unsichere Treffer
  werden gelb markiert. 8-Sekunden-Ersatzwechsel nach drei gebuchten Darts
  und Fußball-Sonderregel bleiben bestehen.
- DeepDarts D2 bleibt beim Start der kamerabasierten Erkennung automatisch
  eingeschaltet. Bereits vorhandene ONNX- und WASM-Dateien bleiben im Repo.
  Die Kamera-Diagnose zeigt, ob D2 bereit ist, lädt oder Geometrie-Fallback
  verwendet. D2 muss nicht funktionieren, damit die App weiterspielt.

## Training aus 132 bestätigten Würfen / 136 Ansichten
- Vorhandenes lokales Bildmodell: auf 45 getrennten Prüf-Ansichten 36/45
  vorher und 36/45 nachher. Daher nicht automatisch als stärkere Erkennung
  eingesetzt, da kein nachweisbarer Gewinn.
- Neue lokale geometrische Lernfunktion: auf einer Kameraposition (A) ergab
  die Optimierung am inneren Triple-Draht eine radiale Spitzenkorrektur von
  bis zu +2,5 mm. Training: 6/15 -> 13/15 (8 Verbesserungen, 1 Verschlechterung).
  Unabhängige spätere Prüf-Aufnahmen: 4/5 -> 5/5 (1 Verbesserung, 0
  Verschlechterungen). Kleine Stichprobe; keine Aussage über Gesamtgenauigkeit.
  Nur die numerischen geprüften Modellparameter, keine privaten Bildausschnitte
  oder rohen Wurfprotokolle, sind Teil des Updates.
- Gilt nur für vergleichbare Kameraposition, Ringnähe und nicht verdeckte
  Spitzen ohne stärkeren Farb-/KI-Hinweis. Das Original-DeepDarts-Netz wurde
  nicht neu trainiert: Die exportierten 16x16-Luminanzpaare sind keine
  beschrifteten Vollbilder. Für Doubles fehlen genügend Lernbeispiele;
  verbessert wurden stattdessen Vermessung, Suchmaske und Farbprüfung.
- Weitere bestätigte Beispiele werden lokal gelernt; neue Teilmodelle
  müssen sich an separaten Aufnahmen bewähren. Die importierte JSON-Datei
  bleibt lokal und muss nicht ins öffentliche Repository.

## Tests und Grenzen
JavaScript-Syntax; Node-Regressionen für Spielregeln, 55%-Buchung,
Review-Fortsetzung, 8-Sekunden-Wechsel, D20/D16/D10-Checkouts, Caller,
Ein-/Zwei-Kamera-Kommunikation, acht simulierte 3-Dart-Aufnahmen,
Lichtänderungen, Entfernen, Worker-Ausfall und Watchdog erfolgreich.
Neue synthetische Tests: vier automatische Kalibrierungen, verschobene
Triple-/Double-Kanten, echte Fehlwürfe, oberer und unterer Double-Treffer.
Lernprofil validiert; Migration und Import mit der echten lokalen JSON-Datei
getestet. Kein Test mit physischer Dartscheibe/iPad/ONNX-Inferenz.
Der zusätzliche Chromium-UI-Test war in dieser Umgebung nicht ausführbar
(Chromium-Binärdatei fehlt). Keine Garantie für reale Trefferquote.
