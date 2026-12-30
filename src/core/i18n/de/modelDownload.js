// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Die Abfrage zum Herunterladen von Modellgewichten.
export default {
  title: 'Modelldateien herunterladen',
  mbWhole: '{v, number, ::.} MB',
  mbOne: '{v, number, ::.0} MB',
  intro:
    'Diese Funktion führt ein gelerntes neuronales Netz in Ihrem Browser aus. Die Modellgewichte werden ' +
    '{download, select, yes {heruntergeladen ({size}) und } other {}}einmalig lokal zwischengespeichert — keine Bilder verlassen Ihren Rechner.',
  license: 'Lizenz:',
  received: '✓ Datei erhalten',
  byo: 'Diese Gewichte stehen unter einer nicht kommerziellen Lizenz, daher liefert WebSfM sie nicht mit. Wenn Ihre Nutzung darunter fällt, laden Sie die Datei selbst — einmal je Browser:',
  byoTerms:
    'Die Lizenz dieser Gewichte bindet jeden, der sie weitergibt, an ihre Bedingungen, daher liefert WebSfM sie nicht mit. Lesen Sie die Lizenz und laden Sie die Datei dann selbst — einmal je Browser:',
  stepDownload: '<link>{file} herunterladen</link>, beim Herausgeber.',
  choose: 'Datei wählen…',
  orDrop: 'oder hier ablegen.',
  progress: 'Wird heruntergeladen… {v, number, ::percent}',
  download: 'Herunterladen ({size})',
  needsFile: 'Zuerst oben die Datei angeben',
  waiting: 'Warte auf die Datei…',
  waitingTitle:
    'Oben die Datei wählen (oder auf ihre Zeile ziehen): der Dialog geht von selbst weiter, sobald sie gelesen ist',
  downloading: 'Wird heruntergeladen…',
  downloadingTitle: 'Das Modell wird heruntergeladen',
  model: {
    superpoint: 'SuperPoint-Feature-Detektor',
    lightglue: 'LightGlue-Matcher (für SuperPoint)',
    disk: 'DISK-Feature-Detektor',
    lightglue_disk: 'LightGlue-Matcher (für DISK)',
    aliked: 'ALIKED-Feature-Detektor',
    lightglue_aliked: 'LightGlue-Matcher (für ALIKED)',
    lightglue_sift: 'LightGlue-Matcher (für SIFT)',
    flexglue_descriptor: 'FlexGlue-Bildmerkmale (DINOv3)',
    flexglue_matcher: 'FlexGlue-Matcher (Voll)',
    flexglue_matcher_fast: 'FlexGlue-Matcher (Schnell)',
    sam2_encoder: 'SAM2-Bildencoder',
    sam2_decoder: 'SAM2-Maskendecoder',
    ppocr_det: 'PP-OCR-Textdetektor',
    ppocr_rec_en: 'PP-OCR-Texterkennung (Englisch)',
  },
}
