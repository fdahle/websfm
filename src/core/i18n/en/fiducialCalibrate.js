// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Calibrate Fiducials (components/modals/images/FiducialCalibrateModal.vue): a film
// camera's fiducial layout, from its certificate or estimated from the scans.
export default {
  title: 'Calibrate Fiducials',
  noDetections: 'No accepted fiducial detections exist yet. <detect>Detect fiducials first</detect>.',
  source: 'Calibration source',
  method: { label: 'Method', certificate: 'Camera certificate', batch: 'Estimate from scans' },
  transform: {
    label: 'Transform',
    hint: 'Conformal preserves shape; Affine also models scanner shear; Projective needs at least four marks.',
    conformal: 'Conformal',
    affine: 'Affine',
    projective: 'Projective',
  },
  scanPitch: { label: 'Scan resolution', hint: 'Required to fix the metric scale of the estimated layout.' },
  camera: 'Camera calibration',
  focal: 'Focal length',
  principal: 'Principal point',
  marksGroup: 'Certificate marks and slot mapping',
  certificateMark: 'Certificate mark',
  xMm: 'X (mm)',
  yMm: 'Y (mm)',
  addMark: 'Add certificate mark',
  rasterSlot: 'Raster slot',
  notMapped: 'Not mapped',
  validation: 'Validation',
  report: '{n, plural, one {# image} other {# images}} fit, {failed, number} failed · RMS {rms} µm · p95 {p95} µm',
  error: {
    batch: 'Need detections in at least three slots and a positive scan pitch',
    focal: 'Enter a positive calibrated focal length',
    slots: 'Each raster slot must map to a different certificate mark',
    fit: 'Calibration could not be fitted on any image',
  },
  duplicate: 'Certificate mark ids must be unique — {ids} {n, plural, one {is} other {are}} used twice',
  noDetectionsTitle: 'No accepted fiducial detections yet: detect fiducials first',
  validate: 'Validate',
  apply: 'Apply Calibration',
}
