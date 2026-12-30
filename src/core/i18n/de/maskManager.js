// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Ansicht ▸ Masken (en/maskManager.js ist die Referenz).
export default {
  title: 'Masken',
  subtitle: '{masked, number} von {total, plural, one {# Foto} other {# Fotos}} maskiert',
  hint: '{masked, number} von {total, number} maskiert. Rote Bereiche bleiben aus der Merkmalserkennung und der dichten Punktwolke heraus, ab dem nächsten Lauf.',
  where:
    'Rot bleibt aus der Merkmalserkennung und den Tiefenkarten heraus. Masken nach Regeln oder aus Dateien ' +
    'erstellen Sie unter <strong>Werkzeuge ▸ Bilder ▾ ▸ Masken…</strong>; malen unter ' +
    '<strong>Bild ▸ Maske bearbeiten</strong>.',
  size: '{w, number} × {h, number}',
  unknownSize: 'Unbekannte Größe',
  filter: {
    all: 'Alle',
    masked: 'Maskiert',
    painted: 'Von Hand bearbeitet',
    none: 'Ohne Maske',
  },
  noImages: 'Keine Bilder.',
  noMatch: 'Kein Foto passt zu diesem Filter.',
  badge: {
    base: 'Aus Regeln oder Dateien',
    painted: 'Von Hand bearbeitet',
    none: 'Keine Maske',
  },
  open: 'Öffnen',
  openTip: 'Das Foto mit seiner Maske öffnen',
}
