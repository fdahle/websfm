// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Masks… (components/modals/images/AutoMaskModal.vue, composables/useAutoMaskRun.js,
// core/stepEffects/autoMask.js): masks made by rules (the edges of the photos, the text on
// them, a colour, the flat areas, all but the object) or from mask files.
export default {
  title: 'Masks',
  intro:
    'Makes the masks of the photos by rules or from mask files. Masked pixels are left out of feature ' +
    'detection and depth maps from their next run on. What you paint by hand (Picture ▸ Edit Mask) stays on ' +
    'top when you run this again.',
  photos: {
    label: 'Photos',
    all: 'All photos ({n, number})',
    sensor: '{name} ({n, number})',
    selected: 'Selected photos ({n, number})',
    front: 'This photo: {name}',
  },
  source: {
    label: 'Make masks from',
    rules: 'Rules',
    files: 'Files',
  },
  files: {
    step: 'Mask files',
    pick: 'Choose files…',
    pickTip: 'One file: the same mask on every photo chosen. Several: each paired with the photo of its name.',
    folder: 'Choose folder…',
    folderTip: 'A folder of mask files, each paired with the photo of its name',
    chosen: '{n, plural, one {# file chosen} other {# files chosen}}',
  },
  preview: {
    button: 'Preview on {name}',
    running: 'Working out the preview…',
    none: 'These rules mask nothing on this photo.',
    outdated: 'The settings changed since this preview.',
    tip: 'Runs the rules on this photo without saving anything',
    alt: 'Preview of the mask on {name}',
    failed: 'The preview failed: {reason}',
  },
  step: {
    edges: 'Edges',
    text: 'Text',
    colour: 'Colour',
    flat: 'Flat areas',
    object: 'Object',
    existing: 'Earlier masks',
  },
  edges: {
    method: 'Method',
    off: 'Off',
    strip: 'Fixed strip',
    frame: 'Film frame',
    side: { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' },
    linked: 'Link all sides',
    inset: 'Inset',
    insetUnit: '% of the long side',
  },
  text: {
    enabled: 'Mask text',
    pad: 'Padding',
    recurring: "Text at the same place on a sensor's photos",
  },
  colour: {
    mode: 'Colour key',
    dark: 'Dark',
    bright: 'Bright',
    pick: 'Colour',
    value: 'Colour to mask',
    tolerance: 'Tolerance',
    edge: "Only areas touching the photo's edge",
    grow: 'Grow by',
  },
  flat: {
    enabled: 'Mask flat areas',
    threshold: 'Threshold',
    thresholdUnit: 'grey levels',
    edge: "Only areas touching the photo's edge",
    grow: 'Grow by',
  },
  object: {
    mode: 'Keep only the object',
    centre: 'At the photo centre',
    model: 'Where the cameras look',
    modelReason: 'Needs a sparse model whose cameras look at one object (Reconstruct ▸ Sparse Model)',
    margin: 'Margin',
  },
  existing: {
    label: 'Masks from earlier rules or files',
    merge: 'Add to them',
    replace: 'Replace them',
  },
  px: 'px',
  run: 'Mask {n, plural, one {# photo} other {# photos}}',
  importRun: 'Import {n, plural, one {# mask} other {# masks}}',
  disabled: {
    nothing: 'Turn on Edges, Text, Colour, Flat areas or Object: there is nothing to mask yet',
    noSizes: 'The image sizes are not known yet: wait for the images to load',
    noFiles: 'Choose a mask file or a folder of mask files first',
    noPairs: 'No file is named like one of these photos: name each mask file like its photo',
    previewing: 'Wait for the preview to finish',
  },
  effect: {
    edges: {
      off: 'Off: no edge is masked.',
      stripEven: 'A strip of {px, number} px along every edge of {n, plural, one {# photo} other {# photos}}.',
      strip:
        'A strip along the edges of {n, plural, one {# photo} other {# photos}}: top {top, number}, ' +
        'right {right, number}, bottom {bottom, number}, left {left, number} px.',
      stripZero: 'All sides are at 0 px: no edge is masked.',
      frame:
        'Finds where the photograph begins on each of {n, plural, one {# scan} other {# scans}}, past the dark ' +
        'film border and any bright scanner bed, and masks around it, {inset, number} % of the long side inside. ' +
        'Scans of one size are checked against each other: a side far off the others takes theirs.',
    },
    text: {
      off: 'Off: the text stays unmasked.',
      on:
        'Reads the text on {n, plural, one {# photo} other {# photos}} ({unread, plural, =0 {all read before} ' +
        'other {# to read with PaddleOCR, 13 MB downloaded once}}) and masks each line read clearly, ' +
        '{pad, number} px around it.',
      onRecurring:
        'Reads the text on {n, plural, one {# photo} other {# photos}} ({unread, plural, =0 {all read before} ' +
        'other {# to read with PaddleOCR, 13 MB downloaded once}}) and masks each line read clearly, ' +
        '{pad, number} px around it, and the text a sensor prints at the same place on all of its photos.',
    },
    where: {
      edge: "where such an area touches the photo's edge",
      anywhere: 'anywhere in the photo',
    },
    colour: {
      off: 'Off: no colour is masked.',
      dark:
        'Masks the near-black pixels of {n, plural, one {# photo} other {# photos}}, those darker than ' +
        '{tol, number} % of white, {where}, grown by {grow, number} px.',
      bright:
        'Masks the near-white pixels of {n, plural, one {# photo} other {# photos}}, those brighter than ' +
        '{tol, number} % below white, {where}, grown by {grow, number} px.',
      pick:
        'Masks the pixels of {n, plural, one {# photo} other {# photos}} within {tol, number} % of {hex} in ' +
        'each of red, green and blue, {where}, grown by {grow, number} px.',
    },
    flat: {
      off: 'Off: the flat areas stay unmasked.',
      on:
        'Masks the areas without texture on {n, plural, one {# photo} other {# photos}} (sky, open water, plain ' +
        'snow): where neighbouring pixels differ by less than {th, number} grey levels on average, judged at ' +
        '{dim, number} px on the long side, {where}, grown by {grow, number} px.',
    },
    object: {
      off: 'Off: the surroundings of the object stay unmasked.',
      centre:
        'Finds the object at the centre of each of {n, plural, one {# photo} other {# photos}} with the ' +
        'segmentation model of Smart Select (155 MB, downloaded once) and masks everything else, ' +
        '{margin, number} px around the object kept. A photo where no object is found is left as it was.',
      model:
        'Finds the object the cameras of the sparse model look at on {posed, number} of ' +
        '{n, plural, one {# photo} other {# photos}} (those with a camera) with the segmentation model of ' +
        'Smart Select (155 MB, downloaded once) and masks everything else, {margin, number} px around the ' +
        'object kept. A photo where no object is found is left as it was.',
      noPoint:
        'The cameras of the sparse model do not look at one object (or there is no sparse model): choose ' +
        'At the photo centre, or build a sparse model of photos taken around the object first.',
    },
    existing: {
      none: 'None of these photos has a mask from rules or files yet.',
      merge:
        'Add: the new masks are added to the masks from earlier rules and files of the ' +
        '{m, plural, one {# photo} other {# photos}} that have them.',
      replace:
        'Replace: the new masks take the place of the masks from earlier rules and files of the ' +
        '{m, plural, one {# photo} other {# photos}} that have them.',
      painted: '{line} The painting by hand on {p, plural, one {# photo} other {# photos}} stays on top.',
    },
    files: {
      none:
        'Choose one mask file for all {n, plural, one {# photo} other {# photos}}, or a folder or several files ' +
        'paired with the photos by name. Black or transparent is masked, white is kept.',
      all: '"{name}" on all {n, plural, one {# photo} other {# photos}}, scaled to each.',
      name:
        '{pairs, number} of {n, plural, one {# photo} other {# photos}} paired with a file by name' +
        '{without, plural, =0 {} one {; # photo without a file} other {; # photos without a file}}' +
        '{unmatched, plural, =0 {} one {; # file matched no photo} other {; # files matched no photo}}' +
        '{duplicates, plural, =0 {} one {; # second file for a photo left out} other {; # second files for a photo left out}}.',
    },
    // Appended to a step's line when some photos have no known size.
    unsized:
      '{line} {k, plural, one {# photo of unknown size is skipped.} other {# photos of unknown size are skipped.}}',
  },
  short: {
    edges: {
      stripEven: '{px, number} px strip',
      strip: 'strip {top, number}/{right, number}/{bottom, number}/{left, number} px',
      frame: 'film frame · {inset, number} %',
    },
    text: {
      on: '{pad, number} px',
      onRecurring: '{pad, number} px · recurring',
    },
    colour: {
      dark: 'dark · {tol, number} %{edge, select, yes { · edge} other {}}',
      bright: 'bright · {tol, number} %{edge, select, yes { · edge} other {}}',
      pick: '{hex} · {tol, number} %{edge, select, yes { · edge} other {}}',
    },
    flat: {
      on: 'below {th, number}{edge, select, yes { · edge} other {}}',
    },
    object: {
      centre: 'centre · {margin, number} px',
      model: 'cameras · {margin, number} px',
    },
    existing: {
      merge: 'add',
      replace: 'replace',
    },
    files: {
      none: 'no file chosen',
      all: 'one file · {n, plural, one {# photo} other {# photos}}',
      name: '{pairs, number} of {n, number} paired',
    },
  },
  progress: {
    strip: 'Masking the edge strips',
    frame: 'Finding the film frames',
    read: 'Reading the text',
    text: 'Masking the text',
    content: 'Masking colours and flat areas',
    object: 'Masking all but the object',
  },
  done: {
    strip: 'Edge strip on {masked, plural, one {# photo} other {# photos}}',
    frame:
      'Film frame on {masked, plural, one {# photo} other {# photos}}' +
      '{replaced, plural, =0 {} other {, # with a side from the others}}' +
      '{none, plural, =0 {} other {, # without a frame (see the log)}}' +
      '{failed, plural, =0 {} other {, # failed (see the log)}}',
    text:
      'Text on {masked, plural, one {# photo} other {# photos}}' +
      '{cleared, plural, =0 {} one {, # mask cleared (no text)} other {, # masks cleared (no text)}}' +
      '{skipped, plural, =0 {} other {, # skipped (see the log)}}' +
      '{failed, plural, =0 {} other {, # not read (see the log)}}',
    content:
      'Colours and flat areas on {masked, plural, one {# photo} other {# photos}}' +
      '{cleared, plural, =0 {} one {, # mask cleared (nothing found)} other {, # masks cleared (nothing found)}}' +
      '{skipped, plural, =0 {} other {, # skipped (see the log)}}' +
      '{failed, plural, =0 {} other {, # failed (see the log)}}',
    object:
      'Object kept on {masked, plural, one {# photo} other {# photos}}' +
      '{skipped, plural, =0 {} other {, # without an object found (see the log)}}' +
      '{unplaced, plural, =0 {} other {, # without the object in view}}' +
      '{unposed, plural, =0 {} other {, # not in the sparse model}}' +
      '{failed, plural, =0 {} other {, # failed (see the log)}}',
    objectNoPoint: 'Object: the cameras look at no one object, nothing masked',
    unsized: '{n, plural, one {# photo} other {# photos}} of unknown size skipped',
  },
  failed: 'Masks failed',
}
