// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Die für diesen Datensatz vorgeschlagenen Einstellungen (core/recommend.js) und ihre
// Karte (core/recommendUi.js).
export default {
  card: 'Auf diesen Datensatz abgestimmt · {names}',
  detect: {
    maxDim: 'Die Hälfte der {native, number} px langen Originalseite, begrenzt auf [{lo, number}, {hi, number}].',
    maxKeypoints:
      '{n, plural, one {# Bild} other {# Bilder}} ({scale, select, small {kleiner} medium {mittlerer} other {großer}} Satz) — Budget für SIFT; die gelernten Detektoren behalten ihr eigenes Limit von ~2048.',
    tiling:
      'Lange Originalseite {native, number} px > 6000 — die automatische Detektion in Kacheln erhält feine Keypoints, die ein einzelner verkleinerter Durchgang verpassen würde.',
    tileSize: 'Größere Kacheln als die standardmäßigen 1024 für einen hochaufgelösten Scan.',
  },
  match: {
    preselect: 'Kamerapositionen vorhanden — nach Nähe vorauswählen, statt alle Paare zu matchen.',
    position: 'Vorauswahl der nächsten Kameras aus den vorhandenen Positionen.',
    video:
      'Aus einem Video extrahierte Frames in Aufnahmereihenfolge — jeden mit den nächsten paar matchen; Loop Closure einschalten, wenn das Video an seinen Anfang zurückkehrt.',
    retrieval:
      '{n, plural, one {# Bild} other {# Bilder}} ohne Kamerapositionen — jedes mit den Bildern matchen, die ihm am ähnlichsten sehen, statt alle {pairs, number} Paare.',
    exhaustive:
      'Keine Vorinformation zur Bewegung — alle Paare matchen, damit kein Loop Closure verpasst wird (der Teilmengen-Filter überspringt nicht überlappende Paare dennoch günstig).',
  },
  sfm: {
    reseau: 'Film, über sein Réseau korrigiert, behält sein Zertifikat: Nichts wird selbst kalibriert.',
    allCalibrated: 'Jede Kameragruppe hat ein kalibriertes Objektiv, das bleibt: Nichts wird selbst kalibriert.',
    someCalibrated:
      '{n, number} von {of, number} Kameragruppen haben ein kalibriertes Objektiv und behalten es; die anderen lösen Brennweite und Verzeichnung, mit mehr Termen, je größer das Modell wird.',
    none: 'Kein kalibriertes Objektiv: Brennweite und Verzeichnung werden je Kameragruppe gelöst, mit mehr Termen, je größer das Modell wird.',
  },
  depth: {
    balanced: 'Ausgewogener Standard mit ¼ der Originalauflösung.',
    lowMemory:
      'Wenig Gerätespeicher (~{gb, number} GB) — Tiefenkarten mit ⅛ der Originalauflösung, um im Budget zu bleiben.',
    large:
      'Großer Satz ({n, number} Bilder) — ⅛ der Originalauflösung hält die Tiefenkarten handhabbar; für eine Teilmenge erhöhen.',
    small:
      'Kleiner Satz mit reichlich Speicher (~{gb, number} GB) — Tiefenkarten mit ½ der Originalauflösung für eine dichtere Punktwolke.',
  },
}
