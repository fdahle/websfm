// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// GCPs finden (components/modals/georef/FindGcpsModal.vue) und die Wirkung seiner
// Schritte (core/stepEffects/findGcps.js).
export default {
  title: 'GCPs finden',
  intro:
    'Das Orthofoto mit einer georeferenzierten Referenz matchen und dann die Sparse-Tracks neben den Matches prüfen. Nur die Kandidaten, die Sie auswählen, werden als Passpunkte hinzugefügt.',
  notReady: {
    ortho: 'Erstellen Sie zuerst ein Orthofoto: GCPs finden matcht es mit der Referenz.',
    sparse: 'GCPs finden braucht ein Sparse-Modell.',
    stale: 'Das Orthofoto ist nicht mehr aktuell zum Modell: Erstellen Sie es neu.',
    reference:
      'Wählen Sie ein Referenz-Orthofoto mit aufgelöstem CRS: Importieren Sie eines oder laden Sie Sentinel-2.',
  },
  wait: 'Warten Sie, bis GCPs finden fertig ist',
  terrainNoImage: 'Gelände-Matching nutzt ein Referenz-DEM, kein Bild',
  reference: {
    label: 'Referenz-Orthofoto',
    choose: 'Eine Referenz aus der Liste wählen',
    select: 'Referenz wählen',
    sentinel2: 'Sentinel-2…',
    hint: 'Ein georeferenziertes Raster desselben Geländes: ein importiertes Satellitenbild oder älteres Orthofoto oder ein online geladenes Sentinel-2-Bild des Suchgebiets.',
  },
  searchArea: 'Suchgebiet',
  computeFootprints: 'Footprints berechnen…',
  step: { match: 'Matchen', pick: 'Kandidaten wählen', review: 'Prüfen', heights: 'Höhen' },
  matcher: {
    label: 'Grob-Matcher',
    auto: 'Auto (SuperPoint, falls installiert, sonst DISK)',
    disk: 'DISK + LightGlue',
    superpoint: 'SuperPoint + LightGlue',
    sift: 'SIFT',
    terrain: 'Gelände (Referenz-DEM, ICP)',
  },
  referenceDem: 'Referenz-DEM',
  chooseDem: 'DEM wählen',
  band: { label: 'Referenzband', rgb: 'Mittel der Bänder 1–3 (RGB)', n: 'Band {n}' },
  candidates: 'Kandidaten',
  stable: { label: 'Stabiler Boden', anywhere: 'Überall' },
  busy: 'Referenz wird gematcht… Wenn Sie diesen Dialog schließen, gehen die Ergebnisse verloren.',
  projectOrtho: 'Orthofoto des Projekts',
  referenceCaption: 'Referenz',
  selectConfident: 'Konfidenz ≥ 50 % auswählen',
  selectNone: 'Keine auswählen',
  noneSelected: 'Keine Kandidaten ausgewählt',
  selectRow: 'Kandidat {n} auswählen',
  previous: 'Vorheriger Kandidat',
  next: 'Nächster Kandidat',
  candidate: 'Kandidat {n}',
  where: '{confidence, number} % Konfidenz · E {x, number, ::.000} · N {y, number, ::.000} ({crs})',
  selected: 'Ausgewählt',
  closeup: { local: 'Nahansicht Projekt', reference: 'Nahansicht Referenz', aria: 'Nahansicht des Kandidaten' },
  acceptHint:
    'Nehmen Sie nur einen Kandidaten an, der in beiden Nahansichten dasselbe stabile Merkmal zeigt: Veränderungen seit der Referenz und Relief erzeugen falsche Matches. σ XY stammt aus der Pixelgröße der Referenz; ändern Sie es, wenn Sie es besser wissen.',
  role: { label: 'Rolle', control: 'Passpunkt', check: 'Checkpoint', controlShort: 'Passpunkt' },
  height: 'Höhe',
  sigma: 'σ {axis} (1σ)',
  verticalDatum: 'Höhenbezug',
  unknown: 'Unbekannt',
  projectUnits: 'Projekteinheiten',
  fill: 'Ausgewählte Höhen füllen',
  chooseDemFirst: 'Zuerst ein DEM wählen',
  selectFirst: 'Zuerst Kandidaten in der Tabelle auswählen',
  invalid: 'Geben Sie eine endliche Höhe und positive Genauigkeiten ein oder lassen Sie unbekannte Werte leer.',
  invalidTitle:
    'Ein ausgewählter Kandidat hat eine ungültige Höhe oder Genauigkeit: Korrigieren Sie sie in der Tabelle',
  chooseDemToFit: 'Wählen Sie das Referenz-DEM, an das die Sparse-Punktwolke angepasst wird',
  find: 'Kandidaten finden',
  findAgain: 'Erneut suchen',
  add: '{n, plural, one {# Kandidat} other {# Kandidaten}} hinzufügen',
  column: {
    confidence: 'Konfidenz',
    residual: 'Residuum (px)',
    sigmaXY: 'σ XY',
    photos: 'Fotos',
    role: 'Rolle',
    height: 'Höhe',
  },
  stat: {
    icpRms: 'ICP-RMS',
    inRange: 'Verknüpfungspunkte im Bereich',
    matches: 'Geprüfte Matches',
    fineTiles: 'Feinkacheln',
    fineHint: 'p95 {p95, number, ::.00} Arbeits-px',
    coarseOnly: 'nur grobe Ausrichtung',
    candidates: 'Kandidaten',
    covered: 'Block abgedeckt',
    cells: 'Zellen',
    hull: 'Hülle {pct, number} %',
  },
  note: {
    searched:
      'Gesucht um {source, select, manual {die Polygone von „{name}“} ortho {das georeferenzierte Orthofoto} footprints {die Footprints der Fotos} other {die GPS-Positionen der Fotos}}.',
    noFine: 'Keine Feinkachel ausgerichtet.',
    offStable: '{n, plural, one {# Match} other {# Matches}} außerhalb des stabilen Bodens von „{name}“ ausgelassen.',
    keptOff:
      '{n, plural, one {# Kandidat} other {# Kandidaten}} außerhalb des stabilen Bodens behalten, in Teilen des Blocks ohne einen darauf: Prüfen Sie sie auf Veränderungen seit der Referenz.',
    none: 'Keine nahen Sparse-Tracks waren geeignet; versuchen Sie ein anderes Referenzband oder setzen Sie Passpunkte von Hand.',
    gaps: 'Kein Kandidat in {n, number} der {parts, number} Teile des Blocks: Der Block kann dort kippen oder sich biegen. Setzen Sie dort GCPs von Hand.',
    widened:
      '{n, plural, one {# Kandidat stammt} other {# Kandidaten stammen}} aus einer zweiten, weiteren Suche in Teilen, die die erste leer ließ.',
  },
  filled:
    '{n, plural, one {# Höhe} other {# Höhen}} gefüllt. Punkte außerhalb des DEM, auf Nodata oder ohne angegebene DEM-Genauigkeit blieben unverändert.',
  added:
    '{n, plural, one {# Punkt} other {# Punkte}} hinzugefügt. Checkpoints gehen nicht in die Einpassung ein; unvollständige Passpunkte brauchen vor der Nutzung noch Höhe und Genauigkeit.',
  short: {
    matcher: { auto: 'Auto', disk: 'DISK', superpoint: 'SuperPoint', sift: 'SIFT', terrain: 'Geländeabgleich' },
    pick: 'bis zu {n, number}',
    reviewFirst: 'nach dem Lauf',
    review: '{selected, number} von {total, number} gewählt',
    noneFound: 'keine gefunden',
    heightsFirst: 'nach dem Lauf',
    noneChosen: 'keine gewählt',
    allHaveHeight: 'alle mit Höhe',
    someLack: '{n, number} ohne Höhe',
  },
  effect: {
    matcher: {
      auto: 'DISK + LightGlue (SuperPoint + LightGlue, wenn seine Gewichte installiert sind)',
      disk: 'DISK + LightGlue',
      superpoint: 'SuperPoint + LightGlue',
      sift: 'SIFT',
    },
    terrainArea:
      'Gelände beginnt bei der Georeferenz des Orthofotos, GPS oder den Footprints senkrechter Fotos; das Suchgebiet wird nicht genutzt.',
    terrain:
      'Die {n, number} Punkte der Sparse-Punktwolke werden per ICP mit Maßstab an „{dem}“ angepasst, in vier Durchgängen von 600 m bis 60 m, ausgehend von der Georeferenz des Orthofotos, GPS oder den Footprints senkrechter Fotos.',
    chooseDem: 'Wählen Sie das Referenz-DEM, an das die {n, number} Punkte der Sparse-Punktwolke angepasst werden.',
    chooseReference: 'Wählen Sie ein Referenz-Orthofoto, mit dem das Orthofoto gematcht wird.',
    bandMean: ' (Mittel der Bänder 1–3)',
    band: ' (Band {n})',
    match:
      '{matcher} matcht das Orthofoto mit „{reference}“{band}: zuerst {sift, select, yes {ein Blick auf beide mit 1.536 Pixeln} other {beide in derselben Bodenauflösung}}, dann bis zu 6 × 6 Kacheln in der gröberen der beiden Auflösungen.',
    pick:
      'Bis zu {n, plural, one {# Sparse-Track} other {# Sparse-Tracks}}, gesehen in zwei oder mehr Fotos, ' +
      '{terrain, select, yes {jeder innerhalb des Dreifachen der RMS der Einpassung vom DEM} other {jeder neben einem geprüften Match}}, ' +
      'verteilt über ein {g, number} × {g, number}-Raster des Blocks{stable}',
    pickStable: '; nur innerhalb der {n, plural, one {# Polygons} other {# Polygone}} von „{name}“.',
    pickAnywhere: '; überall.',
    reviewFirst: 'Finden Sie zuerst Kandidaten; sie werden hier zum Prüfen einzeln aufgelistet.',
    heightsFirst:
      'Füllen Sie nach der Prüfung die Höhen der ausgewählten Kandidaten aus einem Referenz-DEM oder tippen Sie sie ein.',
    noneFound: 'Es wurden keine Kandidaten gefunden.',
    noneToFill: 'Keine Kandidaten zum Füllen.',
    review:
      '{selected, number} von {total, plural, one {# Kandidat} other {# Kandidaten}} ausgewählt: {control, number} Passpunkte, {check, plural, one {# Checkpoint} other {# Checkpoints}}. Nur ausgewählte Zeilen werden hinzugefügt.',
    selectToFill: 'Wählen Sie Kandidaten aus, um ihre Höhen zu füllen.',
    oneHasHeight: 'Der ausgewählte Kandidat hat eine Höhe.',
    allHaveHeight: 'Alle {n, number} ausgewählten haben eine Höhe.',
    someLack:
      '{without, number} der {selected, number} ausgewählten haben keine Höhe; ohne Höhe kann ein Kandidat die Ausgleichung nicht stützen.',
    area: {
      manual:
        'Die Referenz wird innerhalb {n, plural, one {des # Polygons} other {der # Polygone}} von „{name}“ gesucht, um ein Viertel erweitert.',
      ortho: 'Die Referenz wird um den Footprint des georeferenzierten Orthofotos gesucht.',
      footprints:
        'Die Referenz wird um die Footprints von {n, plural, one {# Foto} other {# Fotos}} gesucht, um ein Viertel erweitert.',
      gps: 'Die Referenz wird um die GPS-Positionen von {n, plural, one {# Foto} other {# Fotos}} gesucht, um die Hälfte ihrer Streuung erweitert. Die Footprints der Fotos ergäben ein engeres Gebiet und dem Matcher ihre Drehung.',
      poses:
        'Noch sagt nichts, wo die Fotos sind, daher wird die ganze Referenz durchsucht. Berechnen Sie die Footprints aus {n, plural, one {der # Kamerapose} other {den # Kameraposen}} oder markieren Sie das Gebiet auf einer Karte.',
      nothing:
        'Nichts sagt, wo die Fotos sind, daher wird die ganze Referenz durchsucht. Markieren Sie das Gebiet auf einer Karte oder importieren Sie eine Polygon-Ebene (GeoJSON) um sie und wählen Sie sie als Suchgebiet.',
    },
  },
}
