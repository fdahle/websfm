// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

export default {
  mode: {
    initial: 'Anfangswerte',
    estimated: 'Geschätzt',
    diff: 'Differenz',
    fixed: 'Fixiert',
    estimatedNeeds: 'Führen Sie eine Rekonstruktion aus, um geschätzte Werte zu erhalten',
    diffNeeds: 'Führen Sie eine Rekonstruktion aus, um Werte zu vergleichen',
  },
  hint: {
    initial: 'Kalibrierungsvorgaben — bearbeitbar',
    fixed: 'Einen Parameter ankreuzen, um ihn in der Bündelausgleichung konstant zu halten',
    estimated: 'Aus der Bündelausgleichung (nur lesbar), je Sensor gemittelt',
    diff: 'Geschätzt − Anfangswert (Δ)',
  },
  col: {
    label: 'Bezeichnung',
    source: 'Quelle',
    lensModel: 'Objektivmodell',
    kind: 'Art',
    images: 'Bilder',
    focal: 'Brennweite',
    fx: 'fx (px)',
    format: 'Format (mm)',
    pixelSize: 'Pixelgröße (mm)',
  },
  imported: 'importiert',
  model: {
    pinhole: 'Lochkamera (keine)',
    radial: 'Radial (k1)',
    radial2: 'Radial (k1,k2)',
    brown: 'Brown (k1,k2,k3,p1,p2)',
    rational: 'Rational (k1–k6,p1,p2)',
    fisheye1: 'Fisheye (k1)',
    fisheye2: 'Fisheye (k1,k2)',
    fisheye: 'Fisheye (k1–k4)',
  },
  modelTip:
    'Objektivmodell — Brown, rational oder Fisheye, und welche Koeffizienten es nutzt (beim Einlesen entfernt; die Pipeline bleibt eine Lochkamera)',
  kindTip: 'Kameraart — Film aktiviert die innere Orientierung über Fiducials für gescannte Bilder',
  digital: 'Digital',
  film: 'Film',
  hideFiducials: 'Fiducials ausblenden',
  editFiducials: 'Fiducials bearbeiten ({n, plural, one {# Marke} other {# Marken}})',
  armTip: 'GNSS-Antennenversatz ({x}, {y}, {z}) m',
  armNone: 'GNSS-Antennenversatz (keiner: GNSS-Positionen gelten als Projektionszentrum)',
  fallback:
    'Keine brauchbare Kalibrierung für {hasImages, select, yes {{count} von {total, plural, one {# Bild} other {# Bildern}}} other {diesen Sensor}}: Die Kalibrierung fällt auf eine Standardschätzung des Bildwinkels zurück (Brennweite ≈ Bildbreite), die SfM und Tiefenkarten verzerrt. Unten beheben — Brennweite in px setzen, oder Brennweite in mm plus Pixelgröße oder Filmformat.',
  filmFocalTip:
    'Filmsensor: Die Brennweite (mm) wird unten im Fiducial-Editor gesetzt — öffnen Sie ihn mit der Schaltfläche ⛶ in der Spalte Art. Sie steht dort (neben den Fiducial-Marken), weil die innere Orientierung sie braucht; dieses Feld ist nur lesbar, damit nicht zwei Brennweiten auseinanderlaufen.',
  filmFocalUnit: 'Die Brennweite ist bei einem Filmsensor in mm',
  focalUnitTip: 'Einheit der Brennweite',
  fxPx: 'Die Brennweite ist bereits in Pixeln — siehe Spalte Brennweite',
  fxTip:
    'Brennweite in Pixeln (fx) — der Parameter, den die Bündelausgleichung optimiert; abgeleitet aus Brennweite + Pixelgröße / Format',
  implied: '{w} (abgeleitet)',
  exif: '{w} (EXIF)',
  format: {
    impliedOff:
      'Die Pixelgröße ergibt einen {w} mm breiten Film (Pixelgröße × Bildbreite), was kein übliches Luftbildformat ist (230-mm-Bild, 240-mm-Rolle). Geben Sie die Formatbreite aus dem Kalibrierschein der Kamera ein: Sie hat Vorrang vor der Pixelgröße.',
    implied:
      'Abgeleitet aus Pixelgröße × Bildbreite: {w} mm. Geben Sie eine Formatbreite ein, um stattdessen diese zu nutzen (ein Format hat Vorrang vor einer Pixelgröße).',
    exif: 'Automatisch aus EXIF abgeleitet (FocalPlaneXResolution): {w} mm. Geben Sie einen Wert ein, um ihn zu überschreiben.',
    film: 'Filmformatbreite (mm) aus dem Kalibrierschein der Kamera: die Breite, die der Scan über seine Pixelspalten abdeckt. Sie rechnet die Brennweite in Pixel um und hat Vorrang vor einer Pixelgröße, deren Zelle dann die daraus abgeleitete Schrittweite zeigt. Sind die Fiducials kalibriert, bestimmt die angepasste innere Orientierung den Pixelmaßstab und dies ist der Rückfallwert.',
    digital:
      'Physische Sensor-/Filmbreite (mm) — rechnet eine Brennweite in mm in Pixel um; hat Vorrang vor einer Pixelgröße',
  },
  derivedPitch:
    'Aus dem Format abgeleitet: {format} mm ÷ Bildbreite = {pitch} mm/px ({um} µm). Das Format hat Vorrang vor einer Pixelgröße; leeren Sie das Format, um eine Schrittweite einzugeben.{ignored, select, none {} other { Die eingegebene Pixelgröße {ignored} mm bleibt erhalten, wird aber nicht genutzt, solange das Format gesetzt ist.}}',
  suggest: 'Auf {w} mm setzen?',
  suggestTip:
    'Das Format auf {w} mm setzen ({name}), {gap, number, ::.0} % von der abgeleiteten Breite entfernt. Richtig, wenn der Scan auf den Bildrahmen beschnitten ist und die Scanner-Schrittweite nicht stimmt. Enthält der Scan die Filmränder, kann stattdessen die Schrittweite stimmen: Prüfen Sie zuerst die Abstände der Fiducial-Marken im Scan.',
  filmName: {
    w230: '9-Zoll-Luftbildformat',
    w240: 'volle 9½-Zoll-Rollenbreite',
    w457: '9 × 18-Zoll-Satellitenbild (lange Seite)',
  },
  mmOnly: 'Nur genutzt, wenn die Brennweite in mm ist (rechnet sie in Pixel um)',
  coeffOff: 'Vom Modell {model} nicht genutzt',
  fisheyeTerm: 'Fisheye-Term: θd = θ·(1 + k1·θ² + k2·θ⁴ + k3·θ⁶ + k4·θ⁸), θ der Strahlwinkel',
  held: 'Vom Ausgleich konstant gehalten',
  free: 'Frei zur Verfeinerung',
  useForNext: 'Für nächsten Lauf nutzen',
  useForNextTip:
    'Brennweite, Hauptpunkt und Objektiv, die das Sparse-Modell gelöst hat, in diese Kameragruppe übernehmen, als Start des nächsten Sparse-Modell-Laufs',
  notInModel: 'Keines der Fotos dieser Kameragruppe ist im Sparse-Modell',
  remove: 'Sensor entfernen',
  fid: {
    focal: 'Brennweite (mm)',
    ppx: 'Hauptpunkt x (mm)',
    ppy: 'Hauptpunkt y (mm)',
    needed: '≥3 Marken nötig (vorhanden: {n})',
    count: '{n, plural, one {# Marke} other {# Marken}}',
    id: 'ID',
    x: 'x (mm)',
    y: 'y (mm)',
    removeMark: 'Marke entfernen',
    addMark: '+ Marke hinzufügen',
    pastePlaceholder: 'Kalibrierung einfügen: eine Zeile pro Marke — id, xMm, yMm',
    importPasted: 'Eingefügte Marken importieren',
    detect: 'Fiducials erkennen…',
    detectTip: 'Anonyme Fiducial-Punkte ohne Kalibrierung oder markierte Referenz erkennen',
    calibrate: 'Fiducials kalibrieren…',
    calibrateTip: 'Erkannte Rasterplätze einem Kalibrierschein zuordnen oder ein Chargenlayout schätzen',
  },
  arm: {
    x: 'x rechts (m)',
    y: 'y unten (m)',
    z: 'z vorwärts (m)',
    units: 'Meter, vom Projektionszentrum zur GNSS-Antenne',
    axes: 'Kameraachsen: x rechts, y unten (im Bild), z vorwärts entlang der Blickrichtung. Mit einem Versatz gilt die GNSS-Position der Kamera als die der Antenne, nicht die des Objektivs. Der GNSS-Versatz von Metashape nutzt y nach oben und z nach hinten: Geben Sie dessen (x, y, z) als (x, −y, −z) ein.',
  },
  empty:
    'Noch keine Sensoren — fügen Sie Bilder hinzu (aus EXIF erkannt) oder importieren Sie eine Kalibrierungsdatei.',
}
