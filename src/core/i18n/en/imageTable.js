// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The image table (components/modals/inspect/ImageTableModal.vue): each photo's EXIF,
// camera and pose, as read and as estimated.
export default {
  title: 'Image Table',
  tab: { metadata: 'Metadata', intrinsics: 'Intrinsics', extrinsics: 'Extrinsics' },
  mode: { initial: 'Initial', estimated: 'Estimated' },
  noEstimate: 'Run a reconstruction to get estimated values',
  inherited: "Inherited from each image's sensor (read-only).",
  editSensors: 'Edit in Sensor Table →',
  hint: {
    estimatedCrs: 'Bundle-adjusted — positions in {crs}',
    estimatedModel: 'Bundle-adjusted — model space (not georeferenced)',
    priorsCrs: 'Positions in {crs}',
    priors: 'Imported priors',
    intrinsics: 'Bundle-adjusted intrinsics (pixels).',
  },
  col: { name: 'Name', sensor: 'Sensor', focal: 'Focal', status: 'Status' },
  notReconstructed: 'not reconstructed',
  noSensor: 'no sensor assigned',
  noImages: 'No images.',
  status: { imported: 'imported', gps: 'GPS prior', estimated: 'estimated' },
}
