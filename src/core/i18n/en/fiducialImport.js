// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Import ▸ Image / Camera Fiducials (components/modals/import/FiducialImportModal.vue):
// what a fiducial file sets, before it is applied.
export default {
  title: { image: 'Import Image Fiducials', camera: 'Import Camera Fiducials' },
  aria: { image: 'Import image fiducials', camera: 'Import camera fiducials' },
  imageNote:
    'Fiducial positions in scan pixels, {wide, select, yes {one row per image} other {one row per mark}}. Files are matched to project images by name. A mark named by its slot keeps it; any other id is placed by its position on the scan. It replaces the image’s mark in the same slot.',
  column: {
    inFile: 'In file',
    image: 'Project image',
    marks: 'Marks',
    slots: 'Slots',
    mark: 'Mark',
    x: 'x (mm)',
    y: 'y (mm)',
    slot: 'Slot',
  },
  notInProject: 'not in the project',
  replacedCount: '({n, number} replaced)',
  summary:
    '{marks, plural, one {# mark} other {# marks}} for {images, plural, one {# image} other {# images}}{replaced, plural, =0 {} other {, # replacing existing marks}}',
  noMatch: 'No file name matches an image in the project.',
  unmatched: '· {n, plural, one {# image} other {# images}} not in the project (skipped)',
  shared:
    '{n, plural, one {# mark lands} other {# marks land}} in a slot another mark of the same image also takes; the last one in the file is kept.',
  notFilm:
    '{n, plural, one {# image is} other {# images are}} not on a film sensor: the marks are kept, but drawn and used only once the sensor’s kind is Film (sensor table, or Import ▸ Calibration).',
  cameraNote: 'Camera certificate marks in mm. Each group goes to a sensor, which becomes a film camera.',
  noSensor: 'The project has no sensor yet. Add images first.',
  marksGroup: 'Marks',
  groupFacts:
    '{n, plural, one {# mark} other {# marks}}{focal, select, none {} other { · f {focal} mm}}{pp, select, none {} other { · principal point {pp} mm}}',
  pp: '{x}, {y}',
  sensorFor: 'Sensor for {name}',
  theseMarks: 'these marks',
  skip: 'Skip',
  film: '{label} (film)',
  replaces: 'Replaces the {n, plural, one {# mark} other {# marks}} {sensor} has now.',
  reason: {
    image: 'No marks in the file match a photo in this project',
    camera: 'Choose a camera group for at least one set of marks',
  },
  importN: 'Import {n, plural, one {# mark} other {# marks}}',
  importMarks: 'Import marks',
}
