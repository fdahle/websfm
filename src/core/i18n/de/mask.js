// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: die Masken-Werkzeugleiste (en/mask.js ist die Referenz).
export default {
  title: 'Maske',
  close: 'Maskenbearbeitung beenden',
  tool: {
    brush: 'Pinsel: Maske malen ({key})',
    erase: 'Radierer: Maske entfernen ({key})',
    rect: 'Rechteck: ziehen zum Maskieren, {erase} zum Radieren ({key})',
    smart: 'Smart Select: ein Objekt anklicken, um es zu umranden ({key})',
    largeScan: 'Bei sehr großen Scans noch nicht verfügbar',
  },
  undo: 'Rückgängig ({key})',
  redo: 'Wiederholen ({key})',
  nothingToUndo: 'Auf diesem Foto gibt es nichts rückgängig zu machen',
  nothingToRedo: 'Nichts zu wiederholen',
  invert: 'Maske umkehren: Maskiertes wird behalten, Behaltenes maskiert ({key})',
  group: { paint: 'Malen', whole: 'Ganze Maske' },
  rulesAndFiles: 'Regeln und Dateien…',
  openMasks:
    'Dieses Foto nach Regeln (Ränder, Text, eine Farbe, flache Bereiche) oder aus einer Maskendatei maskieren, im Dialog Masken. Was Sie hier malen, bleibt obenauf.',
  clear: 'Die ganze Maske löschen, Regeln, Dateien und Gemaltes (rückgängig machbar)',
  noMask: 'Dieses Foto hat keine Maske',
  size: 'Größe',
  sizeTip: 'Pinselgröße ({smaller} / {larger})',
  opacity: 'Deckkraft',
  opacityTip: 'Wie stark die Maske über dem Foto erscheint',
  percent: '{n, number, percent}',
  smart: {
    hint: 'Klick = umranden · {carve} = wegschneiden · Ziehen = verschieben',
    add: 'Maskieren',
    addTip: 'Den umrandeten Bereich maskieren ({key})',
    keep: 'Nur das behalten',
    keepTip: 'Das umrandete Objekt behalten und den Rest des Fotos maskieren ({key})',
    discard: 'Verwerfen',
    discardTip: 'Die Umrandung verwerfen ({key})',
    noOutline: 'Zuerst ein Objekt anklicken',
    notAdded: 'Die Umrandung auf „{name}“ wurde nicht übernommen, seine Maske ist unverändert.',
    status: {
      idle: 'Ein Objekt anklicken, um es zu umranden',
      loading: 'Modell wird geladen…',
      notDownloaded: 'Das Modell ist nicht heruntergeladen',
      encoding: 'Foto wird gelesen…',
      ready: 'Bereit: ein Objekt anklicken',
      encodeFailed: 'Lesen des Fotos fehlgeschlagen',
      segmenting: 'Umranden…',
      preview: 'Noch nicht übernommen: Maskieren oder Nur das behalten',
      segmentFailed: 'Umranden fehlgeschlagen',
    },
  },
}
