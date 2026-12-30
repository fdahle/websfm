// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Rekonstruktion ▸ Georeferenzieren… (components/modals/georef/GeoreferenceModal.vue).
export default {
  title: 'Georeferenzieren',
  source: {
    title: 'Quelle',
    crs: 'Koordinatensystem',
    crsHint: 'Das Modell wird in dieses CRS eingepasst. Ändern Sie es in den Projekteinstellungen.',
    crsNamed: '{crs} · {name}',
    notSet: 'Nicht festgelegt',
    control: 'Passpunkte',
    controlCount:
      '{gcps, plural, one {# GCP} other {# GCPs}} bereit · ' +
      '{poses, plural, one {# Kameraposition} other {# Kamerapositionen}}',
  },
  method: 'Methode',
  card: {
    adjust: {
      label: 'Mit GCPs ausgleichen',
      blurb: 'Neu berechnen, mit den GCPs in der Bündelausgleichung. Am besten nach dem Hinzufügen von Passpunkten.',
    },
    dem: {
      label: 'An ein Referenz-DEM binden',
      blurb: 'Neu berechnen, mit den Verknüpfungspunkten an ein DEM gebunden, damit sich der Block nicht verbiegt.',
    },
    transform: {
      label: 'Nur transformieren',
      blurb: 'Maßstab, Drehung und Verschiebung einpassen. Kameras und Punkte behalten ihre Form.',
    },
  },
  reason: {
    degrees: 'Das Projekt-CRS ist in Grad: wählen Sie ein projiziertes CRS in den Projekteinstellungen.',
    match: 'Zuerst Features matchen.',
    adjust: 'Braucht drei GCPs mit X, Y, Z und einer Genauigkeit, jeder in zwei orientierten Fotos markiert.',
    adjustFirst:
      'Braucht drei GCPs mit X, Y, Z und einer Genauigkeit, jeder in zwei orientierten Fotos markiert. ' +
      '„{name}“: {needs}{more, plural, =0 {} other { (# weitere nicht bereit)}}.',
    frame: 'Braucht drei oder mehr GCPs oder Kamerapositionen, um das Modell auf das Referenz-DEM zu setzen.',
    transform:
      'Braucht ein Sparse-Modell mit drei GCPs, jeder in zwei orientierten Fotos markiert, oder drei orientierte Kamerapositionen.',
  },
  step: {
    adjust: 'Ausgleichen und einpassen',
    fit: 'Einpassen',
    reference: 'Referenz-DEM',
    stable: 'Stabiler Boden',
  },
  fit: {
    projectCrs: 'das Projekt-CRS',
    adjust:
      'Als Nächstes öffnet sich Sparse-Modell erstellen und berechnet das Modell neu, mit ' +
      '{gcps, plural, one {# GCP} other {# GCPs}} in der Bündelausgleichung, sodass Kameras und Punkte sich ihnen ' +
      'anpassen; dann wird das Modell in {into} eingepasst.',
    transform:
      'Maßstab, Drehung und Verschiebung, die das Modell in {into} bringen, eingepasst an ' +
      '{from, select, gcps {die GCPs} other {die orientierten Kamerapositionen}}. Kameras und Punkte behalten ihre ' +
      'Form; nichts wird neu berechnet.',
  },
  hold: {
    reference: 'Referenz-DEM',
    noneImported: 'Keines importiert',
    noReference: 'Ein Referenz-DEM importieren (Import ▸ Referenz-DEM / Ortho) oder unten das Copernicus-DEM laden',
    fetchHint: 'Oder das freie globale Copernicus-DEM (aus TanDEM-X) um die Kamerapositionen und GCPs laden.',
    fetching: 'Wird geladen…',
    fetchingCop: 'Copernicus-DEM wird geladen…',
    copernicus: 'Copernicus-DEM (30 m)',
    noPlaces: 'Braucht Kamerapositionen oder GCPs, um zu wissen, wo geladen werden soll.',
    sigma: 'Höhenunsicherheit (m)',
    stable: 'Stabiler Boden',
    everywhere: 'Überall',
    named: '„{name}“',
    theReference: 'das Referenz-DEM',
    effect: {
      reference:
        'Jeder Verknüpfungspunkt, der in drei oder mehr Fotos zu sehen ist, wird an die Höhe von {ref} an dieser Stelle ' +
        'gebunden, ± {sigma, number} m' +
        '{why, select, declared {, seine angegebene Höhengenauigkeit} none {; es gibt keine Höhengenauigkeit an} other {}} ' +
        '(oder die eigene Abweichung des DEM von den Fotos, wo größer), nur in der Vertikalen: die Fotos behalten, wo ' +
        'er liegt. Bis zu {anchors, number} Verknüpfungspunkte über den Block verteilt, in {rounds, number} Runden, ' +
        'mit neu geschätzter Brennweite und Verzeichnung; ' +
        '{byGcps, select, true {die {gcps, number} GCPs setzen das Modell darauf.} other {die ' +
        '{poses, plural, one {# Kameraposition setzt} other {# Kamerapositionen setzen}} das Modell darauf, seine ' +
        'Höhe zwischen ihnen und dem DEM nach ihren Genauigkeiten bestimmt.}}',
      stableIn: 'Nur Verknüpfungspunkte innerhalb von „{name}“ werden gebunden: veränderter Boden bleibt frei.',
      stableAll:
        'Verknüpfungspunkte überall auf {ref} werden gebunden, außer denen weit von seiner Höhe. Boden, der sich ' +
        'seitdem verändert hat (Eis, Gruben, neue Gebäude), wird besser mit einem Layer stabilen Bodens ausgeschlossen.',
    },
    blocked: {
      noReference: 'Ein Referenz-DEM importieren (Import ▸ Referenz-DEM / Ortho) oder das Copernicus-DEM laden.',
      sigma: 'Die Höhenunsicherheit muss über 0 liegen.',
    },
  },
  replaces:
    'Das ausgeglichene Sparse-Modell ersetzt das aktuelle. Tiefenkarten, das berechnete dichte Modell, DEM, ' +
    'Orthofoto und Mesh müssen neu erstellt werden.',
  run: { transform: 'Georeferenzieren', adjust: 'Weiter zum Ausgleich…' },
}
