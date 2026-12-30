// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Tools ▸ Mesh ▾ ▸ Texture Mesh (components/modals/mesh/TextureMeshModal.vue) and its step
// effects (core/stepEffects/texture.js).
export default {
  title: 'Texture Mesh',
  preset: {
    low: { label: 'Draft', blurb: '¼ of the photo pixels · up to 2 pages' },
    medium: { label: 'Medium', blurb: '½ of the photo pixels · up to 4 pages' },
    high: { label: 'Full', blurb: 'Native photo pixels · up to 8 pages · default' },
  },
  source: 'Mesh',
  sourceHint:
    'The result is a new textured mesh; this one is left untouched. A few hundred thousand triangles texture best: decimate a large mesh first.',
  textured: 'This mesh is already textured; texturing it again starts from its geometry.',
  noCameras: 'Texturing needs registered cameras: build the sparse model first.',
  resultName: '{name} (textured)',
  step: {
    visibility: 'Which photos see each triangle',
    selection: 'Choose one photo per triangle',
    atlas: 'Pack the atlas',
    colour: 'Level colours',
  },
  field: {
    useMasks: 'Use masks',
    useMasksHint: 'Masked pixels (people, sky, the drone’s legs) are never used.',
    useMasksBox: 'Leave masked pixels out',
    photoConsistency: 'Ignore what only some photos see',
    photoConsistencyHint: 'For people, vehicles or anything else that moved between photos.',
    photoConsistencyBox: 'Check each face’s photos against each other',
    unseen: 'Faces no photo sees',
    unseenColour: 'Flat colour',
    unseenRemove: 'Remove',
    smoothness: 'Seam penalty',
    maxScale: 'Texture resolution',
    native: 'Native photo pixels',
    half: 'Half',
    quarter: 'Quarter',
    pageSize: 'Page size',
    pageOption: '{p, number} × {p, number}',
    maxPages: 'Maximum pages',
    maxPagesUnit: 'pages',
    levelColours: 'Level colours',
    levelColoursHint: 'Matches the exposure and white balance of neighbouring photos.',
    levelColoursBox: 'Balance the photos',
  },
  run: 'Texture',
  disabled: {
    noCameras: 'Needs a sparse model with cameras (Reconstruct ▸ Sparse Model)',
  },
  effect: {
    noCameras: 'Build the sparse model first: texturing needs registered cameras.',
    // {masks}, {consistency}: 'true' when on.
    visibility:
      'Each of the {triangles, plural, one {# triangle} other {# triangles}} is checked against the {cameras, plural, one {# photo} other {# photos}} for which see it, not hidden behind something nearer{masks, select, true {, leaving masked pixels out} other {}}{consistency, select, true {; a photo that saw something else there than the others is dropped for it} other {}}.',
    // {alone}: 'true' at a penalty of 0; {remove}: 'true' when unseen faces are left out.
    selection:
      'Each triangle takes the photo that sees it largest and sharpest, kept the same across neighbours with a seam penalty of {penalty, number}{alone, select, true { (every triangle on its own)} other {}}; triangles no photo sees are {remove, select, true {left out} other {given a flat colour}}.',
    // {scale}: native, half, quarter or other (then {factor}).
    atlas:
      'Cut out at {scale, select, native {the photos’ native} half {half the photos’} quarter {a quarter of the photos’} other {{factor, number}×}} resolution onto pages of {page, number} × {page, number} px, at most {pages, plural, one {# page} other {# pages}}; when they do not fit, the resolution is lowered until they do.',
    colour: 'Exposure and white balance are matched between neighbouring photos, and the seams levelled.',
    colourOff: 'Off: each photo keeps its own exposure, so brightness can step at a seam.',
  },
  short: {
    noCameras: 'no cameras',
    visibility: '{cameras, plural, one {# photo} other {# photos}}{masks, select, true { · masks} other {}}',
    selection: 'seam penalty {penalty, number}',
    atlas:
      '{scale, select, native {native} half {½} quarter {¼} other {{factor, number}×}} res · ≤ {pages, plural, one {# page} other {# pages}}',
    levelled: 'levelled',
    off: 'off',
  },
}
