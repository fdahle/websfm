// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Video importieren (components/modals/import/ImportVideoModal.vue).
export default {
  title: 'Video importieren',
  mode: { auto: 'Automatisch', interval: 'Festes Intervall' },
  unit: { seconds: 'Sekunden', frames: 'Frames' },
  format: { jpeg: 'JPEG', png: 'PNG (verlustfrei)' },
  field: {
    every: 'Alle',
    overlap: 'Überlappung',
    maxFrames: 'Max. Frames',
    minSharpness: 'Unscharf unter',
    jpegQuality: 'JPEG-Qualität',
    maxDim: 'Max. Größe',
    mode: 'Frame-Auswahl',
    format: 'Format',
  },
  minutes: '{m, number}:{s} min',
  seconds: '{s, number, ::.0} s',
  info: '{w, number} × {h, number} · {time} · {fps, select, none {Bildrate unbekannt} other {{fps} fps}}',
  scanning: 'Das Video wird abgetastet… {done, number} / {total, number}',
  scanFirst: 'Tasten Sie das Video ab, um die Frames zu planen.',
  planAuto:
    '{n, plural, one {# Frame} other {# Frames}}, {capped, select, yes {auf ~{overlap, number} % Überlappung verteilt, um unter {max, number} zu bleiben} other {~{overlap, number} % Überlappung}}',
  planInterval: '{n, plural, one {# Frame} other {# Frames}}, im Mittel alle {avg, number, ::.00} s',
  note: {
    blurry:
      '{pct, number} % der abgetasteten Momente sind unscharf; stattdessen wird der schärfste Frame in der Nähe verwendet.',
    blurryKept:
      '{n, plural, one {# unscharfer Frame} other {# unscharfe Frames}} behalten, wo es keinen scharfen gab, damit die Folge verbunden bleibt.',
    gaps: '{n, plural, one {# Stelle} other {# Stellen}}, an denen sich die Ansicht zwischen zwei abgetasteten Momenten um mehr als einen Frame-Abstand bewegte (schnelle Bewegung oder ein Schnitt).',
    still:
      'Die Kamera bewegt sich in diesem Video kaum. Eine Rekonstruktion braucht Blickpunkte, die sich um das Objekt bewegen.',
  },
  opening: 'Das Video wird geöffnet…',
  waitScan: 'Warten Sie, bis das Abtasten fertig ist',
  noFrames: 'Keine Frames geplant',
  cannotRead:
    'Dieses Video kann hier nicht gelesen werden: {error}. Chrome und Edge spielen MP4 (H.264, AV1) und WebM (VP8, VP9, AV1); Firefox ebenso (H.264 über das System); Safari MP4/MOV (H.264, HEVC) und WebM. Wandeln Sie das Video in ein H.264-MP4 um und versuchen Sie es erneut.',
  frames: 'Frames',
  hint: {
    auto: 'Verteilt die Frames nach der Bewegung der Ansicht und behält in jedem Schritt den schärfsten: Eine Pause ergibt einen Frame, ein schneller Schwenk viele.',
    interval: 'Nimmt einen Frame in festem Zeitabstand, egal was die Kamera tut.',
    every: 'Frames bei 0, dann nach jedem Schritt.',
    overlap: 'Wie viel der Ansicht aufeinanderfolgende Frames teilen. Höher = mehr, dichtere Frames.',
    maxFrames: 'Der Abstand wächst, bis die Frames passen.',
    minSharpness: 'Weniger scharfe Frames werden gemieden; 0 lässt jeden Frame zu.',
    format:
      'JPEG in hoher Qualität ist die übliche Wahl; PNG behält jedes Pixel des dekodierten Frames, ist aber ein Mehrfaches größer.',
    maxDim: 'Lange Seite der gespeicherten Frames; 0 = die Größe des Videos.',
  },
  fpsUnknown: 'Bildrate unbekannt — mit 30 fps gezählt.',
  sharpUnit: '× Median der Umgebung',
  stopScan: 'Abtasten stoppen',
  scan: 'Video abtasten',
  scanStopped: 'Das Abtasten wurde abgebrochen: {error}',
  tooMany:
    '{n, number} Frames sind viel für eine Rekonstruktion im Browser. Erwägen Sie ein längeres Intervall oder den automatischen Modus.',
  output: 'Ausgabe',
  extractN: '{n, plural, one {# Frame extrahieren} other {# Frames extrahieren}}',
  extract: 'Frames extrahieren',
}
