// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Prüfen ▸ Bilder ▸ Metadatentabelle.
export default {
  col: {
    name: 'Name',
    dimensions: 'Abmessungen',
    camera: 'Kamera',
    focal: 'Brennweite',
    aperture: 'Blende',
    iso: 'ISO',
    gps: 'GPS',
    keypoints: 'Keypoints',
    size: 'Größe',
  },
  reading: 'wird gelesen…',
  dimensionsValue: '{w, number} × {h, number}',
  focalValue: '{v, number, ::.#} mm',
  missing: 'fehlt',
  aperture: 'f/{v, number, ::.#}',
  number: '{n, number}',
  gpsValue: '{lat, number, ::.#####}, {lon, number, ::.#####}',
  error: 'Fehler',
  bytes: '{v, number} B',
  kb: '{v, number, ::.#} KB',
  mb: '{v, number, ::.#} MB',
  empty: 'Bilder in die Seitenleiste ziehen, um ihre Metadaten zu sehen.',
}
