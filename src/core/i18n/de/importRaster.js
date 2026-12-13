// Referenzraster importieren (components/modals/import/ImportRasterModal.vue).
export default {
  title: { accuracy: '{name} — Genauigkeit & Höhenbezug', confirm: 'Referenzraster — Typ bestätigen' },
  aria: { accuracy: 'Genauigkeit des Referenzrasters', confirm: 'Referenzraster importieren' },
  size: '{w, number} × {h, number} px',
  bands: '{n, plural, one {# Kanal} other {# Kanäle}}',
  noCrs: 'kein CRS',
  guessed:
    'Vermutet: <strong>{kind, select, dem {DEM} other {Orthophoto}}</strong>, {confidence, select, high {hohe} other {geringe}} Konfidenz:',
  isLabel: 'Dieses Raster ist',
  dem: 'DEM (Höhen)',
  ortho: 'Orthophoto (Bild)',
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
}
