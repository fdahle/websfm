// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Werkzeuge ▸ Produkte ▾ ▸ Neigung, Exposition, Schummerung.
export default {
  title: 'Neigung, Exposition, Schummerung',
  noDem: 'Erstellen Sie zuerst ein DEM (<strong>Rekonstruktion ▸ DEM</strong>).',
  geographic:
    'Dieses DEM ist in Grad Länge/Breite, horizontale und vertikale Einheiten unterscheiden sich also. Erstellen Sie es für Neigung und Exposition in einem projizierten CRS neu.',
  step: { slope: 'Neigung', aspect: 'Exposition', hillshade: 'Schummerung', save: 'Speichern' },
  make: {
    slope: 'Ein <term>Neigungsraster</term> erstellen',
    aspect: 'Ein <term>Expositionsraster</term> erstellen',
    hillshade: 'Eine <term>Schummerung</term> erstellen',
  },
  field: {
    units: 'Einheit',
    degrees: 'Grad',
    percent: 'Prozent (Höhe / Strecke × 100)',
    azimuth: 'Sonnenazimut',
    azimuthHint: '315 = aus Nordwesten, die kartografische Konvention.',
    altitude: 'Sonnenhöhe',
    multidirectional: 'Mehrrichtungs',
    multidirectionalHint: 'Mischt vier Sonnenrichtungen, damit kein Hang im Schatten verschwindet.',
    compression: 'Kompression',
    deflate: 'DEFLATE',
    none: 'Keine',
  },
  run: 'Exportieren',
  disabled: {
    geographic: 'Zuerst das DEM in einem projizierten CRS neu erstellen',
    none: 'Mindestens ein Raster wählen',
  },
  compass:
    '{dir, select, n {Norden} ne {Nordosten} e {Osten} se {Südosten} s {Süden} sw {Südwesten} w {Westen} other {Nordwesten}}',
  effect: {
    off: 'Aus.',
    slope: 'Steilheit jeder Zelle, in {percent, select, true {Prozent (Höhe / Strecke × 100)} other {Grad}}.',
    aspect: 'Die Richtung, in die jede Zelle zeigt, in Grad im Uhrzeigersinn von Norden.',
    hillshadeMulti:
      'Von vier Sonnen in {alt, number}° Höhe beleuchtet und gemischt, damit kein Hang im Schatten verschwindet.',
    hillshade: 'Von einer Sonne aus {az, number}° ({dir}) beleuchtet, {alt, number}° über dem Horizont.',
    save: '{n, plural, one {# GeoTIFF} other {# GeoTIFFs}} im Raster und CRS des DEM, {compressed, select, true {DEFLATE-komprimiert} other {unkomprimiert}}.',
    none: 'Mindestens ein Raster wählen.',
  },
  short: {
    off: 'aus',
    slope: '{percent, select, true {Prozent} other {Grad}}',
    aspect: 'Grad von Norden',
    hillshadeMulti: '4 Sonnen · {alt, number}° hoch',
    hillshade: 'Sonne {az, number}° · {alt, number}° hoch',
    save: '{n, plural, one {# GeoTIFF} other {# GeoTIFFs}}{compressed, select, true { · DEFLATE} other {}}',
    none: 'nichts zu speichern',
  },
}
