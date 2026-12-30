// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Die Bildtabelle (components/modals/inspect/ImageTableModal.vue).
export default {
  title: 'Bildtabelle',
  tab: { metadata: 'Metadaten', intrinsics: 'Innere Orientierung', extrinsics: 'Äußere Orientierung' },
  mode: { initial: 'Anfänglich', estimated: 'Geschätzt' },
  noEstimate: 'Führen Sie eine Rekonstruktion aus, um geschätzte Werte zu erhalten',
  inherited: 'Vom Sensor jedes Bildes übernommen (schreibgeschützt).',
  editSensors: 'In der Sensortabelle bearbeiten →',
  hint: {
    estimatedCrs: 'Bündelausgeglichen — Positionen in {crs}',
    estimatedModel: 'Bündelausgeglichen — Modellraum (nicht georeferenziert)',
    priorsCrs: 'Positionen in {crs}',
    priors: 'Importiertes Vorwissen',
    intrinsics: 'Bündelausgeglichene innere Orientierung (Pixel).',
  },
  col: { name: 'Name', sensor: 'Sensor', focal: 'Brennweite', status: 'Status' },
  notReconstructed: 'nicht rekonstruiert',
  noSensor: 'kein Sensor zugewiesen',
  noImages: 'Keine Bilder.',
  status: { imported: 'importiert', gps: 'GPS-Vorwissen', estimated: 'geschätzt' },
}
