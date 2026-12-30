// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Referenzraster importieren (components/modals/import/ImportRasterModal.vue).
export default {
  title: { accuracy: '{name} — Genauigkeit & Höhenbezug', confirm: 'Referenzraster — Typ bestätigen' },
  aria: { accuracy: 'Genauigkeit des Referenzrasters', confirm: 'Referenzraster importieren' },
  size: '{w, number} × {h, number} px',
  bands: '{n, plural, one {# Kanal} other {# Kanäle}}',
  noCrs: 'kein CRS',
  guessed:
    'Vermutet: <strong>{kind, select, dem {DEM} other {Orthofoto}}</strong>, {confidence, select, high {hohe} other {geringe}} Konfidenz:',
  isLabel: 'Dieses Raster ist',
  dem: 'DEM (Höhen)',
  ortho: 'Orthofoto (Bild)',
  hAcc: 'Lagegenauigkeit (σ, Meter)',
  unknown: 'unbekannt',
  hAccHint:
    'Wie genau dieses Raster am Boden liegt. Ein daraus gewählter GCP erhält diesen Wert kombiniert mit der Pixelgröße; leer gelassen, nur die Pixelgröße.',
  vDatum: 'Höhenbezug',
  datumHint: {
    ellipsoidal: '{label} — REMA, ArcticDEM, die meisten photogrammetrischen DSMs',
    geoidEGM2008: '{label} — Copernicus DEM',
    geoidEGM96: '{label} — SRTM',
  },
  unknownWarn:
    '⚠ Ellipsoid und Geoid unterscheiden sich in Polargebieten um Dutzende Meter. Höhen aus diesem Raster tragen eine bleibende Warnung.',
  vAcc: 'Höhengenauigkeit (σ, Meter)',
  vAccPlaceholder: 'z. B. 1 für REMA, 4 für COP30',
  vAccHint:
    'Wird als <code>accuracyZ</code> verwendet, wenn das Z eines GCPs aus diesem DEM gefüllt wird. Leer gelassen, verweigert das Füllen, statt einem GCP Vermessungsgenauigkeit in Z zuzuschreiben.',
  vOffset: 'Höhenversatz (zu jeder Höhe addiert)',
  asImage: 'Dies ist ein Quellfoto, keine Referenzdaten — stattdessen als Bild importieren',
  done: 'Fertig',
  reason: {
    float: 'Gleitkomma ({bits} Bit), 1 Kanal ⇒ Höhe',
    grey: '{bands, plural, one {# Kanal} other {# Kanäle}}, {bits} Bit{tagged, select, yes {, Nodata {nodata}} other {}} ⇒ panchromatisches oder Graustufenbild',
    classicNodata: 'Nodata {nodata} (ein üblicher Platzhalter für Höhen) ⇒ Höhe',
    nodata: 'Nodata-Tag {nodata} vorhanden (Orthofotos maskieren mit Alpha, nicht mit Nodata) ⇒ Höhe',
    nodataOutweighed: 'Nodata {nodata} vorhanden, aber {bands} Kanäle wiegen schwerer',
    bands: '{bands} Kanäle ⇒ Bild',
    vertical: 'VerticalCSTypeGeoKey {key} ⇒ Höhe',
    negatives: 'Werte {min, number, ::@@@@}…{max, number, ::@@@@} enthalten negative Werte im Höhenbereich ⇒ Höhe',
    byteRange: 'Werte {min, number, ::@@@@}…{max, number, ::@@@@} liegen in 0–255 ⇒ Bild',
    saturated: 'Werte sättigen am oberen Ende des {bits}-Bit-Bereichs ⇒ Bild',
    plausible: 'Werte {min, number, ::@@@@}…{max, number, ::@@@@} liegen im plausiblen Höhenbereich ⇒ Höhe',
    inconclusive: 'Werte {min, number, ::@@@@}…{max, number, ::@@@@} sind nicht eindeutig',
    nameDem: 'Dateiname „{name}“ deutet auf Höhen',
    nameOrtho: 'Dateiname „{name}“ deutet auf ein Bild',
    default: 'Kein eindeutiges Zeichen, daher Höhe (der übliche Fall bei einem 1-Kanal-16-Bit-Raster)',
  },
}
