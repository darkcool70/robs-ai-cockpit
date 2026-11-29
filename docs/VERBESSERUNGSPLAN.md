# Verbesserungsplan

Stand: 29.11.2026. Ziel: Die App fühlt sich fertig an. Das Board bedient sich wie ein echtes
Whiteboard, das Gespräch mit dem Assistenten läuft ohne Reibung, und Alltägliches (Konten,
Anmelden, Schließen und Öffnen, Fenster) funktioniert einfach.

Die Punkte stammen aus Robs Rückmeldungen vom 13./14.11., aus dem Protokoll von Janas Sitzungen
und aus einer Durchsicht des Codes. Größe: S = Stunden, M = ein Tag, L = mehrere Tage.

Status: ✅ erledigt und geprüft · 🟡 gebaut, noch nicht am Bildschirm oder mit Mikrofon geprüft ·
⬜ offen.

## 1. Erledigt in dieser Runde

| Status | Was | Hinweis |
|---|---|---|
| ✅ | Atlas findet Bilder selbst (`find`), neues leeres Board per Wort | in Testinstanz geprüft |
| ✅ | App lässt sich nach dem Schließen wieder öffnen | Ursache: das unsichtbare Benachrichtigungsfenster hielt den Prozess am Leben; `lib.rs` beendet die App jetzt mit dem Hauptfenster |
| 🟡 | Gespräch endet bei „passt so“, „fertig“, „danke“ – nichts wird gesendet | `src/lib/talkFlow.ts`; mit Mikrofon prüfen |
| 🟡 | Nach einer Antwort ohne Frage bleibt das Mikro nur 5 s offen, dann Ruhe ohne „Standby.“ | Einstellung `voiceFollowUpMs` hat noch keine Oberfläche (siehe 3.4) |
| 🟡 | Atlas antwortet in einem Satz, fragt nicht aus Höflichkeit, schweigt bei Störgeräuschen | Anweisungen in `pro/src-tauri/assistants.rs`; hängt vom Modell ab |
| 🟡 | Weckwort zählt nach Klang („Yana“, „Janna“, „Hey Jana“, „Okay, Jana“) und reagiert schneller | `src-tauri/src/wake.rs`; mit Mikrofon prüfen |
| 🟡 | „Mach die Karte kleiner / größer / ganz groß“ | `card_update` mit `size` |
| 🟡 | Karten und Rahmen per Ziehen in der Größe ändern | `pro/src/resize.ts`, Griffe an Ecken und Kanten |
| 🟡 | Anmelden direkt bei Accounts in einem Dialog, ohne Wechsel in den Workspace | `src/components/LoginDialog.tsx` |
| ✅ | Karten und Rahmen per Ziehen in der Größe ändern | in Testinstanz gezogen und gemessen |
| ✅ | Anmelde-Dialog bei Accounts öffnet mit eingebettetem Terminal, kein Wechsel in den Workspace | in Testinstanz geöffnet; echte Anmeldung je Anbieter noch offen (4.3) |
| ✅ | Strg+A, Alt+Pfeile schubsen, Strg+D duplizieren, Strg+Z | in Testinstanz geprüft |
| 🟡 | Mehrere Karten gemeinsam verschieben, Auswahlrahmen (Umschalt + Ziehen), Strg+C / V, Schwenken mit mittlerer Maustaste | `pro/src/boardSelect.ts`; mit der Maus noch nicht geprüft |
| ✅ | Bilder, die aufeinander folgen, stehen nebeneinander (bis drei pro Reihe) | in Testinstanz geprüft |
| ✅ | Zwei Bildkarten mit demselben Suchwort zeigen zwei verschiedene Bilder | in Testinstanz geprüft |
| ✅ | Schnellauswahl auf dem Board: kurze Chips, der Assistent wählt nach ein paar Sekunden selbst, die Karte schrumpft dann auf eine blasse Zeile, beim Darüberfahren kommt sie zurück, ein Klick stellt um | `pro/src/quickChoice.ts`; Nachricht an den Assistenten nur bei abweichender Wahl |
| 🟡 | Benachrichtigungs-Blase: kleine Karten mit ×, „Alle schließen“, verschwinden von selbst, Kugel mit × ausblendbar, Fenster nur so groß wie der Inhalt, helles Design | `src/components/Hud.tsx`; am Bildschirm noch nicht geprüft |
| 🟡 | Kein Vertrösten mehr, wenn nichts kommen kann: bei leerem Kontingent, abgelaufener Anmeldung oder Ausfall sagt der Assistent einmal klar, was los ist (mit Uhrzeit, ab wann es weitergeht), und das Gespräch endet; neue Sätze werden bis dahin nicht gesendet | `src/lib/cantAnswer.ts` |
| ✅ | Fenstergröße und -position werden gemerkt; Schließen beendet die App sauber | in Testinstanz geprüft |
| 🟡 | Schließen fragt nach, wenn Agenten noch arbeiten | `src/components/CloseGuard.tsx`; ohne laufende Agenten nicht prüfbar |
| ✅ | Ausrichten und Verteilen, Kartenfarbe, Nach vorn / hinten, Sperren (Kontextmenü, Palette, Tasten) | in Testinstanz geprüft (Farbe, Sperren) |
| 🟡 | Pfeile von allen vier Kartenkanten, Einrasten mit Hilfslinien beim Ziehen (Alt schaltet es ab) | `pro/src/snap.ts`; mit der Maus noch nicht geprüft |
| ✅ | Eine vergrößerte Karte bleibt in ihrem Abschnitt, der Rahmen wächst mit; zurückgetretene Schnellauswahl hinterlässt keine Lücke | in Testinstanz geprüft |
| ✅ | Bildsuche bevorzugt geprüfte Qualitätsfotos von Wikimedia, wenn ihr Titel zum Motiv passt | „kitten“ liefert jetzt echte Kätzchen-Fotos |
| 🟡 | Jana lädt ihre Board-Werkzeuge mit einem Aufruf vorab (keine verlorene Runde mit falschen Argumenten) | Anweisung; hängt vom Modell ab |
| ✅ | Doppelklick bearbeitet jede Textkarte direkt (Leertaste / „Groß lesen“ öffnet weiter die Leseansicht) | in Testinstanz geprüft |
| ✅ | „Mausrad zoomt (wie Miro)“ als Einstellung in der Befehlspalette (Strg+K); Touchpad schwenkt weiter | in Testinstanz geprüft |
| ✅ | Rückgängig: eigenes Ziehen und Vergrößern verschmilzt nicht mehr mit Janas laufender Runde | Tests |
| 🟡 | Störgeräusche und typische Whisper-Fehlerkennungen („Untertitel der Amara.org-Community“, „[Musik]“, „Hmm“, „der zieht die“) erreichen Jana im Gespräch nicht mehr | `src/lib/noise.ts`; mit Mikrofon prüfen |
| ✅ | Sprach-Tab: doppelte Einstellungen entfernt, Folgefenster und Willkommens-Zeit einstellbar, Hinweis bei „Stumm“ mit „Wieder sprechen“ | Folgefenster wurde vorher vom Backend gar nicht gespeichert – behoben |
| 🟡 | Leeres Kontingent: Jana bietet an, sofort mit einem anderen Konto weiterzumachen („… mit Codex weitermachen – sag einfach ja“); auf Ja wechselt sie und schickt die letzte Bitte erneut, das Board bleibt | `src/lib/cantAnswer.ts`, `pro/src/operatorFailover.ts`; echtes Limit nicht nachgestellt |
| ✅ | Nach einem Neustart oder Absturz: Banner „N Agenten liefen beim Beenden“ mit „Alle fortsetzen“ / „Einzeln ansehen“ | in Testinstanz geprüft (Banner); Fortsetzen selbst nicht |
| ✅ | Seite lesen liest die zuletzt geöffnete Seite (vorher immer die ältere von zwei nebeneinander) | `pro/src/activePage.ts`; Ursache gefunden und mit Test belegt |
| ✅ | Abschnitte per Ziehen der Überschrift umsortieren (mit Einfügemarke, ein Rückgängig-Schritt); Stift zum Umbenennen beim Darüberfahren | in Testinstanz geprüft |
| 🟡 | Mehrere gewählte Karten gemeinsam vergrößern; „Mausrad zoomt“ auch in den Einstellungen | Tests |
| ✅ | Zweite Bildquelle: Openverse (Flickr und andere offene Sammlungen), wenn Wikimedia kaum passende Treffer hat; die Karte nennt die echte Herkunft | Tests; Abruf live geprüft |
| 🟡 | Globale Stopp-Taste Strg+Alt+Umschalt+Leertaste: bringt Jana aus jedem Programm sofort zum Schweigen und beendet das Gespräch; ohne laufendes Gespräch schaltet sie stumm / laut | `src/lib/stopKey.ts`; Taste nicht live gedrückt |
| 🟡 | Anmelden, während Sitzungen des Kontos laufen: der Dialog nennt sie und bietet „Beenden und anmelden“ | `src/components/LoginDialog.tsx` |
| ✅ | `scripts/install-local.ps1` aktualisiert die echte Installation (Pro, Lizenz-Adresse aus `-LicenseUrl` oder `ROBS_LICENSE_URL`, Datenbank-Sicherung vorher) | Syntax geprüft, nicht ausgeführt |
| ✅ | Helles Design: Bedienelemente von Wissensgraph und Demo-Bühne folgen dem Thema (der Sternenhimmel des Graphen bleibt bewusst dunkel) | Tests |

## 2. Whiteboard – was ein Anwender ohne Nachdenken erwartet

| Nr. | Was | Größe |
|---|---|---|
| 2.5 | Text und Links per Ziehen aufs Board: Code ist da (`pro/src/dropText.ts`), aber unter Windows fängt Tauri Ziehvorgänge von außen ab, solange die Datei-Ablage an ist (`dragDropEnabled`). Abschalten würde Dateien aus dem Explorer brechen, außer die Datei-Ablage wird auf HTML5 umgebaut – Entscheidung | M |
| 2.11 | Rahmen kleiner ziehen als sein Inhalt (er wächst heute immer auf seine Karten) | S |
| 2.15 | Ausrichten oder Schubsen nimmt Karten aus ihrem Abschnitt (sie gelten dann als „von Hand gelegt“) – für Karten in Abschnitten überlegen, ob Ausrichten innerhalb des Abschnitts bleiben soll | S |

## 3. Sprache und Assistent

| Nr. | Was | Größe |
|---|---|---|
| 3.1 | Live-Test mit Mikrofon: Gesprächsende, Folgefenster, Weckwort, Unterbrechen (Barge-in), Schwellen | S (nur Test) |
| 3.2 | Störgeräusche zusätzlich über den Pegel erkennen (leise, ferne Sprache), nicht nur über den Text | M |
| 3.3 | Bildsuche kennt nur Wikimedia Commons: „grünes Schwein“ findet ein Schwein auf einer Wiese. Zweite Quelle oder erzeugte Bilder als Wahl | M |
| 3.6 | „Automatisch“ als Sprache erkennt die gesprochene Sprache, die Oberfläche bleibt aber deutsch (jetzt so beschriftet) – mit 5.1 lösen | S |
| 3.9 | Atlas startet auf dem schnellen, schwächeren Modell; für Board-Arbeit prüfen, ob das mittlere besser passt | S (Entscheidung) |
| 3.13 | Bildsuche: erzeugte Bilder als dritte Möglichkeit, wenn keine Sammlung das Motiv hat | M |

## 4. Konten und App-Rahmen

| Nr. | Was | Größe |
|---|---|---|
| 4.3 | Anmelde-Dialog live prüfen: jeder Anbieter einmal, „erneut anmelden“, Gerätecode | S (nur Test) |
| 4.6 | Autostart und Symbol im Infobereich (im Hintergrund weiterlaufen, wenn gewünscht) | M |
| 4.7 | Update-Weg für installierte Versionen (heute nur aus dem Quellcode) | M |

## 5. Sprache der Oberfläche und Feinschliff

| Nr. | Was | Größe |
|---|---|---|
| 5.1 | Eigene Einstellung für die Sprache der Oberfläche (heute bestimmt die Sprach-Einstellung der Stimme die ganze Oberfläche) | M |
| 5.2 | Grund-App ist englisch, das Board deutsch: Sprach-Tab, Einstellungen, Accounts, Bestätigungsfragen, Meldungen einheitlich übersetzen | M–L |
| 5.3 | Rohe Fehlermeldungen aus dem Backend freundlich und in der gewählten Sprache (auch bei Warnungen und Hinweisen, nicht nur bei Fehlern) | S |
| 5.4 | Startfehler-Seite: verständlich, mit „Erneut versuchen“ in der gewählten Sprache | S |
| 5.5 | Alte Sicherungsdateien entfernen (`*.bak`, Test-WAV, Test-Screenshot) | S |

## 6. Reihenfolge

1. **Prüfen, was gebaut ist** (3.1, 4.3 und alles mit 🟡): eine halbe Stunde mit Mikrofon und Maus,
   Auffälligkeiten als Liste zurück.
2. **Alltag** (4.4, 4.8): schließen, öffnen, anmelden, installieren ohne Stolpern.
3. **Whiteboard-Grundlagen** (2.1 bis 2.6): damit fühlt sich das Board vollständig an.
4. **Sprache der Oberfläche** (5.1 bis 5.4): ein Guss statt Deutsch und Englisch gemischt.
5. **Größere Brocken** (2.8, 3.2, 3.3, 4.5 bis 4.7) einzeln, jeweils mit Entscheidung von Rob vorab.

## 7. Arbeitsweise mit Unteragenten

Kleinere, klar umrissene Punkte gehen an günstigere Modelle. Damit das sicher bleibt:

- Jeder Agent bekommt einen Auftrag mit festem Dateibereich; zwei Agenten schreiben nie in dieselben
  Dateien. `pro/src/BoardView.tsx` bearbeitet immer nur einer zur Zeit.
- Reine Logik kommt in ein eigenes kleines Modul mit Tests; die Agenten lassen Typprüfung und Tests
  laufen und melden die Zahlen.
- Agenten sehen die Oberfläche nicht. Was sie bauen, gilt als 🟡, bis es in einer Testinstanz
  (`AI_COCKPIT_HOME`, siehe `docs/DEVELOPMENT.md`) oder von Rob geprüft ist.
- Agenten committen nicht und bauen keine Releases. Das macht die Hauptsitzung nach der Prüfung.
