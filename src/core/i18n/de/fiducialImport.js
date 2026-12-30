// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ Bild- / Kamera-Fiducials (components/modals/import/FiducialImportModal.vue):
// was eine Fiducial-Datei setzt, bevor sie angewendet wird.
export default {
  title: { image: 'Bild-Fiducials importieren', camera: 'Kamera-Fiducials importieren' },
  aria: { image: 'Bild-Fiducials importieren', camera: 'Kamera-Fiducials importieren' },
  imageNote:
    'Fiducial-Positionen in Scan-Pixeln, {wide, select, yes {eine Zeile je Bild} other {eine Zeile je Marke}}. Dateien werden über den Namen den Projektbildern zugeordnet. Eine nach ihrem Slot benannte Marke behält ihn; jede andere ID wird nach ihrer Lage auf dem Scan platziert. Sie ersetzt die Marke des Bildes im selben Slot.',
  column: {
    inFile: 'In der Datei',
    image: 'Projektbild',
    marks: 'Marken',
    slots: 'Slots',
    mark: 'Marke',
    x: 'x (mm)',
    y: 'y (mm)',
    slot: 'Slot',
  },
  notInProject: 'nicht im Projekt',
  replacedCount: '({n, number} ersetzt)',
  summary:
    '{marks, plural, one {# Marke} other {# Marken}} für {images, plural, one {# Bild} other {# Bilder}}{replaced, plural, =0 {} other {, # ersetzen vorhandene Marken}}',
  noMatch: 'Kein Dateiname passt zu einem Bild im Projekt.',
  unmatched: '· {n, plural, one {# Bild} other {# Bilder}} nicht im Projekt (übersprungen)',
  shared:
    '{n, plural, one {# Marke landet} other {# Marken landen}} in einem Slot, den auch eine andere Marke desselben Bildes belegt; die letzte in der Datei bleibt.',
  notFilm:
    '{n, plural, one {# Bild liegt} other {# Bilder liegen}} nicht auf einem Filmsensor: Die Marken bleiben erhalten, werden aber erst gezeichnet und genutzt, wenn der Sensortyp Film ist (Sensortabelle oder Import ▸ Kalibrierung).',
  cameraNote: 'Marken des Kamerazertifikats in mm. Jede Gruppe geht an einen Sensor, der zu einer Filmkamera wird.',
  noSensor: 'Das Projekt hat noch keinen Sensor. Fügen Sie zuerst Bilder hinzu.',
  marksGroup: 'Marken',
  groupFacts:
    '{n, plural, one {# Marke} other {# Marken}}{focal, select, none {} other { · f {focal} mm}}{pp, select, none {} other { · Hauptpunkt {pp} mm}}',
  pp: '{x}; {y}',
  sensorFor: 'Sensor für {name}',
  theseMarks: 'diese Marken',
  skip: 'Überspringen',
  film: '{label} (Film)',
  replaces: 'Ersetzt die {n, plural, one {# Marke} other {# Marken}}, die {sensor} jetzt hat.',
  reason: {
    image: 'Keine Marke in der Datei passt zu einem Foto in diesem Projekt',
    camera: 'Wählen Sie eine Kameragruppe für mindestens einen Satz Marken',
  },
  importN: '{n, plural, one {# Marke} other {# Marken}} importieren',
  importMarks: 'Marken importieren',
}
