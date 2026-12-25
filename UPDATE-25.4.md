# CRAZYFROG DARTS v25.4 – Half It

Basis: die auf GitHub vorhandene Version 25.3. Dieses Paket ersetzt nur
geänderte Dateien, inklusive der CSS-Datei. Alle übrigen Dateien, KI-Modelle,
Kalibrierungen, Einstellungen und Caller-Dateien behalten.

## Installation
1. ZIP entpacken; alle enthaltenen HTML-, CSS- und JavaScript-Dateien auf
   der obersten Ebene von Mads09-cyber/Dartcounter hochladen und ersetzen.
   Die Dateien unter tests sowie diese Anleitung sind optional.
2. GitHub Pages Deployment abwarten. App auf dem Anzeige-iPad und den
   Kamerahandys vollständig neu laden. Einstellungen: **v25.4**.
3. Training > Half It auswählen, 1 bis 4 Spielernamen eingeben, Spiel starten.

## Regeln (Standard-9-Runden-Variante)
Jeder Spieler beginnt mit 40 Punkten. Alle Spieler spielen in derselben
Reihenfolge drei Darts pro Runde. Die nächste Runde startet erst, wenn alle
Spieler ihre drei Darts erfasst haben. Die Ziele sind:

1. 15 (Single, D15, T15)
2. 16 (Single, D16, T16)
3. beliebiges Doppel D1–D20
4. 17 (Single, D17, T17)
5. 18 (Single, D18, T18)
6. beliebiges Triple T1–T20
7. 19 (Single, D19, T19)
8. 20 (Single, D20, T20)
9. Bull (25 oder 50)

Passende Darts bringen ihren normalen Punktwert. Alle anderen Darts zählen
0 für diese Runde, bleiben aber als echte getroffene Felder gespeichert.
Wenn alle drei das Ziel verfehlen, wird der aktuelle Punktestand einmal
halbiert und dabei auf die nächste ganze Zahl aufgerundet. Beispiel: 65 → 33.
Nach 27 Darts pro Person gewinnt der höchste Gesamtstand. Bei Gleichstand
teilen sich die Bestplatzierten den Sieg. Doppelfeld-Runde meint in dieser
gewählten Variante die äußeren D1–D20; Bull hat seine eigene letzte Runde.

Regelgrundlagen:
- https://www.gran-darts.com/grandartsapp/game/half-it
- https://www.spielanleitung.org/darts/splitscore.html
- https://darttraining.online/games/half-it
Die 9-Runden-Variante mit beiden Bull-Ringen und 40 Punkten ist bewusst
gewählt; andere Half-It-/Splitscore-Varianten existieren.

## Integration
Eigene Kachel im Training, vorhandenes CRAZYFROG-Design, Runde, Zielfeld,
Punktestand, Trefferchips, Halbierungsanzeige, scrollbare Rundenübersicht
pro Spieler, markierte Zielfelder in der Scheibenansicht, Ergebnis und
Revanche, History und Half-It-Statistiken. Das bestehende Score- und
Kamerasystem verarbeitet die Wurfereignisse unverändert, ebenso die
55%-Buchung, die gelbe Kennzeichnung, die Korrekturmöglichkeit sowie
der automatische Spielerwechsel und die lokale Lernfunktion.
Ein vorzeitiges manuelles Beenden ist nicht möglich: Fehlwürfe als 0
erfassen bzw. fehlende Darts über die vorhandene Prüffunktion nachtragen.

## Tests
Die Node-Tests des bestehenden Spiels und der Kameraerkennung sind
erfolgreich. Neue Tests prüfen alle Ziele und Ringwerte, Halbierung und
Rundung, richtige Reihenfolge, volle 27 Würfe für jeden Spieler, Single-
und Multiplayer, Gleichstand, Replay nach Korrektur, Datenpersistenz,
Archivwertungen, Zielscheiben-Markierung, 55%-Kamerabuchung und die
Fortsetzung nach einem Fragezeichen. Browser-/iPad-Praxistest steht aus.
