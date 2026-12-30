// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Deutsch: Kameras optimieren (en/optimizeCameras.js ist die Referenz).
export default {
  effect: {
    free: 'Bündelausgleichung von {cameras, plural, one {# Kamera} other {# Kameras}} und {points, plural, one {# Punkt} other {# Punkten}}, frei und je Sensor gemeinsam: {what}; {tail}',
    held: 'Bündelausgleichung von {cameras, plural, one {# Kamera} other {# Kameras}} und {points, plural, one {# Punkt} other {# Punkten}}, frei und je Sensor gemeinsam: {what}; gehalten an {gcps, plural, one {# GCP} other {# GCPs}}, wo sie sich eignen; {tail}',
    what: {
      f: 'Brennweite',
      fcxcy: 'Brennweite und Hauptpunkt',
      full: 'Brennweite, Hauptpunkt und Objektiv (k1–k3, p1, p2; bei Fisheye k1–k4)',
      best: 'Brennweite, Hauptpunkt und Objektiv, gelöst als k1, k1–k2, k1–k3 und k1–k3 mit p1, p2; das mit dem kleinsten BIC bleibt',
    },
    keepLens: 'die Verzeichnung bleibt wie kalibriert.',
    replaceLens: 'das gelöste Objektiv ersetzt das kalibrierte.',
  },
  title: 'Kameras optimieren',
  noModel: 'Zuerst das Sparse-Modell berechnen.',
  source: 'Quelle',
  step: 'Kameras neu ausgleichen',
  freeParameters: 'Freie Parameter',
  hint: 'Hauptpunkt und Objektiv brauchen einen gut verteilten, stark überlappenden Block mit verschiedenen Blickwinkeln.',
  refine: {
    f: 'Brennweite',
    fcxcy: 'Brennweite + Hauptpunkt',
    full: 'Ganzes Objektiv (f, cx, cy, k1–k3, p1, p2)',
    best: 'Bestes Objektivmodell (nach BIC)',
  },
  replaces:
    'Das Modell wird ersetzt: Seine Tiefenkarten und Georeferenzierung werden gelöscht, Dense Cloud, Mesh, DEM und ' +
    'Orthofoto bleiben, als veraltet markiert. <strong>Rekonstruktion ▸ Veraltete neu erstellen</strong> erstellt ' +
    'sie neu. Importierte Daten und Ihre bearbeiteten Kopien bleiben.',
  cancel: 'Abbrechen',
  run: 'Optimieren',
  needsModel: 'Braucht ein Sparse-Modell (Rekonstruktion ▸ Sparse-Modell)',
}
