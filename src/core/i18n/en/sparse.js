// Reconstruct ▸ Sparse Model (components/modals/pipeline/ReconstructModal.vue).
export default {
  // Photos that look like scanned film, their sensors not classified (core/sensors/filmGuess.js).
  // {why}: the signs, sidebar.sensors.filmSign.*.
  filmGuess: {
    text:
      '{n, plural, one {# photo looks} other {# photos look}} like scanned film ({why}), but ' +
      '{groups, plural, one {its sensor is} other {their # sensors are}} not set to Film: the focal starts from ' +
      'a digital camera’s guess, far too long for an aerial film camera. As film, it starts from a 6-inch lens on ' +
      '9-inch film, and self-calibration refines it.',
    film: 'Treat as film',
    digital: 'They are digital',
  },
  title: 'Sparse Reconstruction',
  titleGcp: 'Adjust with Ground Control',
  adjustIntro:
    'Rebuild the sparse model with the eligible GCPs included in bundle adjustment. When it succeeds, the model will ' +
    'automatically be fitted to the project CRS.',
  model: 'Model',
  mode: 'Mode',
  modes: { add: 'Add to the model', rebuild: 'Rebuild' },
  existingCameras: 'Existing cameras',
  existing: { auto: 'Auto (recommended)', fixed: 'Fixed', refined: 'Refined' },
  step: {
    register: 'Register images',
    ba: 'Bundle adjustment',
    calibration: 'Self-calibration',
    rollingShutter: 'Rolling shutter',
    rig: 'Camera rig',
    refraction: 'Atmospheric refraction',
  },
  minMatches: 'Min correspondences',
  minMatchesHint: 'Minimum 3D–2D pairs required to register a new camera via PnP.',
  pts: 'pts',
  reprj: 'Reprojection threshold',
  reprjHint:
    'Inlier threshold for camera-pose RANSAC. Lower = stricter. Measured at the detection resolution, so it scales ' +
    'automatically on downscaled images.',
  detectionPx: 'detection px',
  baIterations: 'Bundle adjustment iterations',
  baIterationsHint: 'Bundle-adjustment iterations per pass. 0 skips bundle adjustment — and with it self-calibration.',
  selfCal: 'Self-calibration',
  selfCalOption: {
    auto: 'Auto (recommended)',
    none: 'Off — use sensor table',
    f: 'Focal length',
    fcxcy: 'Focal + principal point',
    fk1: 'Focal + radial k1',
    fcxcyk123: 'Focal + principal point + k1,k2,k3',
    fcxcyk1234: 'Focal + principal point + k1–k4 (fisheye)',
  },
  selfCalHint: {
    auto:
      'Per camera group: one with a calibrated lens keeps it; the others solve focal + k1, then k2 / principal point / ' +
      'k3 (k4 on a four-term fisheye) as their own photos allow. Fixed ticks in the Sensors table are always held. ' +
      'Best for EXIF-only cameras and film scans.',
    none: 'Trust the sensor table as-is; bundle adjustment does not touch intrinsics.',
    f: 'Solve one shared focal length per sensor.',
    fcxcy: 'Solve focal length and principal point per sensor.',
    fk1: 'Solve focal length and the first radial distortion coefficient.',
    fcxcyk123: 'Solve focal, principal point and all three radial coefficients (needs many well-spread views).',
    fcxcyk1234:
      'Solve focal, principal point and all four fisheye terms of a Fisheye (k1–k4) lens; on any other lens the ' +
      'same as k1,k2,k3.',
  },
  rollingShutter: 'Rolling shutter',
  rollingShutterOption: { off: 'Off', on: 'Estimate the readout time' },
  rig: 'Multispectral rig',
  rigOption: { on: 'One pose per capture', off: 'One pose per photo' },
  refraction: 'Atmospheric refraction',
  refractionOption: { on: 'Correct', off: 'Off' },
  fixedWhileAdding: 'Fixed while adding images to the model: Rebuild to change it',
  needsBa: 'Needs bundle adjustment: set its iterations above 0',
  noRig: 'No multispectral camera rig among the images',
  cancel: 'Cancel',
  run: { gcp: 'Adjust & Georeference', add: 'Add Images', rebuild: 'Run Reconstruction' },
}
