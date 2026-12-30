// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Projekteinstellungen ▸ Projektspeicher ▸ Dateien prüfen (en/projectCheck.js ist die Referenz).
export default {
  title: 'Prüfung der Projektdateien',
  label: 'Projektdateien',
  desc: 'Sucht nach fehlenden Dateien und nach Dateien, die nichts mehr nutzt. Die Prüfung ändert nichts.',
  check: 'Dateien prüfen',
  checking: 'Wird geprüft…',
  allGood: '{files, number} Dateien geprüft: Alle sind da, und keine ist übrig.',
  busy: 'Warten Sie, bis der Lauf fertig ist',
  remove: '{size} entfernen',
  takeOut: 'Herausnehmen',
  working: 'Wird ausgeführt…',
  confirm: {
    title: 'Ungenutzte Dateien entfernen?',
    message:
      'Entfernt {n, plural, one {# Datei} other {# Dateien}} ({size}), die nichts in diesem Projekt nutzt. Das Projekt bleibt, wie es ist; die Dateien lassen sich nicht zurückholen.',
    remove: 'Entfernen',
  },
  removed: '{n, plural, one {# Datei} other {# Dateien}} entfernt, {size} freigegeben.',
  takenOut: 'Herausgenommen. Führen Sie Tiefenkarten aus, um sie neu zu berechnen.',
  what: {
    reconstruction: 'Die Modelle, Punktwolken und Meshes',
    matches: 'Die Matches',
    products: 'Ein DEM oder Orthofoto',
    other: 'Einige Daten',
  },
  found: {
    unused:
      '{n, plural, one {# Datei wird} other {# Dateien werden}} nicht mehr genutzt, übrig von entfernten Fotos, ersetzten Ergebnissen oder nicht beendeten Läufen.',
    unreadable:
      '{n, plural, one {{doc} ist vorhanden, ließ sich aber nicht lesen} other {# Dateien, darunter {doc}, sind vorhanden, ließen sich aber nicht lesen}}. Wenn ein Sync-Programm (OneDrive, Dropbox) den Projektordner gerade hält, warten Sie und prüfen Sie erneut. Bis dahin werden Dateien, auf die sie verweisen könnten, nicht zum Entfernen angeboten.',
    missingPart:
      '{name, select, none {{what}} other {„{name}“}}: {n, plural, one {Eine Datei fehlt} other {# Dateien fehlen}} oder {n, plural, one {ist} other {sind}} abgeschnitten, daher lässt sich das nicht öffnen. {redo}',
    missingPhotos:
      '{n, plural, one {# Foto fehlt} other {# Fotos fehlen}} im Speicher des Projekts. Entfernen Sie {n, plural, one {es} other {sie}} aus dem Projekt und importieren Sie {n, plural, one {es} other {sie}} erneut.',
    depthIncomplete:
      '{n, plural, one {# Tiefenkarte ist} other {# Tiefenkarten sind}} unvollständig. Nehmen Sie sie heraus und führen Sie dann Tiefenkarten aus, um sie neu zu berechnen.',
  },
  redo: {
    reconstruction:
      'Führen Sie den Schritt, der das erzeugt hat, erneut aus (Sparse-Modell, Dense-Modell oder Mesh), oder entfernen Sie es.',
    matches: 'Führen Sie Features matchen erneut aus.',
    products: 'Berechnen Sie das DEM oder Orthofoto neu, oder entfernen Sie es.',
    depth: 'Führen Sie Tiefenkarten erneut aus.',
    other: 'Führen Sie den Schritt, der das erzeugt hat, erneut aus.',
  },
}
