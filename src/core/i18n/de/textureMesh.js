// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Mesh ▾ ▸ Mesh texturieren.
export default {
  title: 'Mesh texturieren',
  preset: {
    low: { label: 'Entwurf', blurb: '¼ der Fotopixel · bis 2 Seiten' },
    medium: { label: 'Mittel', blurb: '½ der Fotopixel · bis 4 Seiten' },
    high: { label: 'Voll', blurb: 'Volle Fotopixel · bis 8 Seiten · Standard' },
  },
  source: 'Mesh',
  sourceHint:
    'Das Ergebnis ist ein neues texturiertes Mesh; dieses bleibt unverändert. Einige hunderttausend Dreiecke texturieren am besten: dünnen Sie ein großes Mesh zuerst aus.',
  textured: 'Dieses Mesh ist bereits texturiert; erneutes Texturieren beginnt bei seiner Geometrie.',
  noCameras: 'Texturieren braucht registrierte Kameras: erstellen Sie zuerst das Sparse-Modell.',
  resultName: '{name} (texturiert)',
  step: {
    visibility: 'Welche Fotos jedes Dreieck sehen',
    selection: 'Ein Foto je Dreieck wählen',
    atlas: 'Atlas packen',
    colour: 'Farben angleichen',
  },
  field: {
    useMasks: 'Masken verwenden',
    useMasksHint: 'Maskierte Pixel (Personen, Himmel, die Beine der Drohne) werden nie verwendet.',
    useMasksBox: 'Maskierte Pixel auslassen',
    photoConsistency: 'Ignorieren, was nur manche Fotos sehen',
    photoConsistencyHint: 'Für Personen, Fahrzeuge oder alles andere, was sich zwischen den Fotos bewegt hat.',
    photoConsistencyBox: 'Die Fotos jeder Fläche gegeneinander prüfen',
    unseen: 'Flächen, die kein Foto sieht',
    unseenColour: 'Einfarbig',
    unseenRemove: 'Entfernen',
    smoothness: 'Nahtstrafe',
    maxScale: 'Texturauflösung',
    native: 'Native Fotopixel',
    half: 'Halb',
    quarter: 'Viertel',
    pageSize: 'Seitengröße',
    pageOption: '{p, number} × {p, number}',
    maxPages: 'Maximale Seiten',
    maxPagesUnit: 'Seiten',
    levelColours: 'Farben angleichen',
    levelColoursHint: 'Gleicht Belichtung und Weißabgleich benachbarter Fotos an.',
    levelColoursBox: 'Die Fotos ausgleichen',
  },
  run: 'Texturieren',
  disabled: {
    noCameras: 'Braucht ein Sparse-Modell mit Kameras (Rekonstruktion ▸ Sparse-Modell)',
  },
  effect: {
    noCameras: 'Erstellen Sie zuerst das Sparse-Modell: Texturieren braucht registrierte Kameras.',
    visibility:
      'Jedes der {triangles, plural, one {# Dreieck} other {# Dreiecke}} wird gegen die {cameras, plural, one {# Foto} other {# Fotos}} geprüft, welche es sehen, ohne dass etwas Näheres es verdeckt{masks, select, true {, maskierte Pixel ausgelassen} other {}}{consistency, select, true {; ein Foto, das dort etwas anderes sah als die anderen, wird dafür verworfen} other {}}.',
    selection:
      'Jedes Dreieck nimmt das Foto, das es am größten und schärfsten sieht, über Nachbarn hinweg gleich gehalten mit einer Nahtstrafe von {penalty, number}{alone, select, true { (jedes Dreieck für sich)} other {}}; Dreiecke, die kein Foto sieht, werden {remove, select, true {ausgelassen} other {einfarbig gefüllt}}.',
    atlas:
      'Ausgeschnitten mit {scale, select, native {der nativen Auflösung der Fotos} half {halber Auflösung der Fotos} quarter {einem Viertel der Auflösung der Fotos} other {{factor, number}× Auflösung}} auf Seiten von {page, number} × {page, number} px, höchstens {pages, plural, one {# Seite} other {# Seiten}}; passen sie nicht, wird die Auflösung gesenkt, bis sie passen.',
    colour: 'Belichtung und Weißabgleich werden zwischen benachbarten Fotos angeglichen und die Nähte ausgeglichen.',
    colourOff: 'Aus: jedes Foto behält seine eigene Belichtung, die Helligkeit kann an einer Naht springen.',
  },
  short: {
    noCameras: 'keine Kameras',
    visibility: '{cameras, plural, one {# Foto} other {# Fotos}}{masks, select, true { · Masken} other {}}',
    selection: 'Nahtstrafe {penalty, number}',
    atlas:
      '{scale, select, native {nativ} half {½} quarter {¼} other {{factor, number}×}} Aufl. · ≤ {pages, plural, one {# Seite} other {# Seiten}}',
    levelled: 'angeglichen',
    off: 'aus',
  },
}
