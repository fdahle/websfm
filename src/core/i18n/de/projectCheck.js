// Projekt ▸ Prüfen und reparieren (components/modals/project/ProjectCheckModal.vue,
// core/projectCheck.js).
export default {
  title: 'Projekt prüfen und reparieren',
  intro:
    'Vergleicht die Dateien im Speicher dieses Projekts mit dem, was das Projekt enthalten soll: Teile, die fehlen, und zurückgebliebene Dateien, die nichts mehr nutzt. Geändert wird erst, wenn Sie Reparieren wählen.',
  checking: 'Die Dateien des Projekts werden geprüft…',
  checked: '{files, number} Dateien, {size} geprüft.',
  allGood: 'Alles, worauf das Projekt verweist, ist da, und nichts ist zurückgeblieben.',
  again: 'Erneut prüfen',
  repair: '{n, plural, one {# Eintrag reparieren} other {# Einträge reparieren}}',
  repairing: 'Wird repariert…',
  nothingToRepair: 'Hier lässt sich nichts reparieren; die Einträge oben sagen, was zu tun ist',
  busy: 'Warten Sie, bis der Lauf fertig ist',
  noProject: 'Öffnen Sie zuerst ein Projekt',
  frees: 'gibt {size} frei',
  level: { error: 'Fehlt', warn: 'Unvollständig', info: 'Übrig' },
  found: {
    missingPart:
      '{name, select, none {{doc}} other {„{name}“}}: {n, plural, one {Ein gespeicherter Teil fehlt} other {# gespeicherte Teile fehlen}} oder {n, plural, one {ist} other {sind}} abgeschnitten, daher lassen sich die Daten nicht lesen. {redo}',
    unreadable:
      '{n, plural, one {{doc} ist vorhanden, ließ sich aber nicht lesen} other {# Dokumente, darunter {doc}, sind vorhanden, ließen sich aber nicht lesen}}; daher wird nichts, was davon abhängt, zum Entfernen angeboten. Wenn ein Sync-Programm (OneDrive, Dropbox) den Projektordner gerade hält, warten Sie und prüfen Sie erneut.',
    missingPhotos:
      '{n, plural, one {Die Originaldatei von # Foto fehlt} other {Die Originaldateien von # Fotos fehlen}} im Projekt. Entfernen Sie {n, plural, one {das Foto} other {sie}} und importieren Sie {n, plural, one {es} other {sie}} erneut.',
    depthIncomplete:
      '{n, plural, one {# Tiefenkarte fehlen} other {# Tiefenkarten fehlen}} einige Dateien. Reparieren lässt {n, plural, one {sie} other {sie}} weg, sodass Tiefenkarten {n, plural, one {sie} other {sie}} neu berechnet.',
    orphanParts: '{n, plural, one {# gespeicherter Teil} other {# gespeicherte Teile}}, die kein Dokument mehr nutzt.',
    orphanPhotoFiles:
      '{n, plural, one {# Datei} other {# Dateien}} (Keypoints, Deskriptoren, Masken, Vorschauen oder Originale) von Fotos, die nicht mehr im Projekt sind.',
    orphanDepth:
      '{n, plural, one {# Tiefenkarten-Datei} other {# Tiefenkarten-Dateien}} von Karten, die der Tiefenkarten-Index nicht führt, oder von einem nicht beendeten Lauf zwischengespeichert.',
  },
  redo: {
    reconstruction:
      'Führen Sie den Schritt, der sie erzeugt hat, erneut aus (Sparse-Modell, Dense-Modell oder Mesh), oder entfernen Sie sie.',
    matches: 'Führen Sie Features matchen erneut aus.',
    products: 'Berechnen Sie das DEM oder Orthophoto neu, oder entfernen Sie es.',
    depth: 'Führen Sie Tiefenkarten erneut aus.',
    other: 'Führen Sie den Schritt, der sie erzeugt hat, erneut aus.',
  },
  repaired:
    '{n, plural, one {# Eintrag repariert} other {# Einträge repariert}}{size, select, none {} other {, {size} freigegeben}}.',
}
