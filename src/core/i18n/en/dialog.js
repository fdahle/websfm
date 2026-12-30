// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The parts many dialogs share (components/modals/ui/): raster size, output step,
// Presets ▾, coordinate frame, CRS suggestion, Import as, file name, "nothing to act on".
// {kind} selects a product: dem, ortho, mesh, dense.
export default {
  noSource: {
    cloud: 'No dense cloud yet. Build one with <strong>Reconstruct ▸ Dense Model</strong> or import one.',
    mesh: 'No mesh yet. Build one with <strong>Reconstruct ▸ Mesh</strong> or import one.',
  },

  rasterSize: {
    sizeBy: {
      label: 'Raster size by',
      hint: 'Set the cell size, or the pixels on the longer side and let the cell size follow from the extent.',
      gsd: 'Cell size (GSD)',
      px: 'Long side (px)',
    },
    gsd: { label: 'Ground sample distance' },
    longSide: { label: 'Long side', hint: 'Pixels on the longer side of the raster. 0 = auto.' },
    estimating: 'Estimating the size…',
    unavailable: 'Raster size: {reason}.',
    // {gsd}: a cell size as below; {bytes}: "50 MB".
    readout:
      '{approx, select, yes {≈ } other {}}{width, number} × {height, number} px at {gsd} {unit} · {bytes} uncompressed',
    // Three significant digits under 100 (0.0310), whole numbers above.
    cell: '{whole, select, yes {{g, number, ::precision-integer}} other {{g, number, ::@@@}}}',
    capped:
      'A raster is at most {max, number} px a side, so the run uses {gsd} instead of {requested} {unit}. ' +
      'Limit the area (Tools ▸ Model ▸ Region) for a finer cell.',
  },

  output: {
    title: 'Output',
    label: 'Replace the main {kind, select, dem {DEM} ortho {orthophoto} mesh {mesh} other {dense cloud}}',
    hint:
      'Off: older {kind, select, dem {DEMs} ortho {orthophotos} mesh {meshes} other {dense clouds}} stay, and the ' +
      "new one becomes the main one (the input of the next step). On: the new one takes the main one's place and name.",
    // The step's effect (core/stepEffects/output.js).
    effect: {
      first: 'The first {kind, select, dem {DEM} ortho {orthophoto} mesh {mesh} other {dense cloud}}: "{name}"',
      replaces: 'Replaces "{main}"; products built on it are kept, marked outdated',
      kept:
        '"{main}" is not one the pipeline built, so it stays: adds "{name}" as the main ' +
        '{kind, select, dem {DEM} ortho {orthophoto} mesh {mesh} other {dense cloud}}',
      adds: 'Adds "{name}" as the main {kind, select, dem {DEM} ortho {orthophoto} mesh {mesh} other {dense cloud}}; "{main}" stays',
    },
    short: { first: 'first', replaces: 'replaces "{main}"', adds: 'adds "{name}"' },
  },

  presets: {
    button: 'Presets ▾',
    buttonLast: 'Presets · last run ▾',
    buttonNamed: 'Presets · {name} ▾',
    titleLast: 'Opened on the settings of the last run in this project',
    titleNamed: 'Preset {name}',
    title: 'Save these settings, or bring back a saved set',
    delete: 'Delete {name}',
    none: 'No saved presets for this dialog yet.',
    namePlaceholder: 'Name these settings',
    save: 'Save',
    typeName: 'Type a name first',
    reset: 'Reset to defaults',
  },

  frame: {
    label: 'Coordinate frame',
    hintScaled:
      'Local uses a camera-estimated orientation and the current highest-ranked scale evidence, so coordinates are ' +
      'metric but have no CRS.',
    hint:
      'Local uses a camera-estimated up-vector (up-to-scale); the project CRS fits a similarity to imported poses ' +
      'for real-world {what, select, heights {heights} other {coordinates}} & GSD.',
    localScaled: 'Local (metres, no CRS)',
    local: 'Local (model units)',
    project: 'Project CRS',
    // After the project CRS's name in the option, and as its tooltip.
    blocked: {
      geographic: ' — geographic CRS',
      evidence: ' — needs ≥3 camera positions or GCPs',
    },
    blockedTitle: {
      geographic: 'The project CRS is geographic (degrees): choose a projected CRS to get metres',
      evidence: 'Georeferencing needs at least three camera positions or GCPs',
      other: 'The model is not georeferenced yet',
    },
  },

  crs: {
    inDegrees: '{crs} is in degrees, so the model cannot be fitted to it.',
    chooseProjected: 'Choose a projected CRS in Project Settings.',
    productsNeedProjected: 'DEMs and orthophotos can only be georeferenced in a projected CRS.',
    use: 'Use {code} · {name}',
    from:
      'From {count, plural, one {# camera position} other {# camera positions}} around {where}. Changing the CRS ' +
      'reprojects existing positions and GCPs.',
  },

  importKind: {
    label: 'Import as',
    gcp: 'Ground Control Points',
    pose: 'Camera Positions',
    sensor: 'Camera Intrinsics',
    fiducialObs: 'Image Fiducials',
    fiducialMarks: 'Camera Fiducials',
    cloud: 'Point Cloud',
    // The chooser for a file that could be several kinds (modals/import/ImportKindModal.vue).
    title: 'What does this file contain?',
    chooserLabel: 'Choose import type',
    intro: "The contents couldn't be identified automatically. Choose how to interpret it:",
    desc: {
      gcp: 'Named survey points with absolute coordinates.',
      pose: 'Per-image exterior orientation (position, optionally angles).',
      sensor: 'Shared sensor parameters (focal length, distortion…).',
      fiducialObs: 'Fiducial-mark pixel positions per image (film scans).',
      fiducialMarks: 'Calibrated fiducial-mark positions in mm (camera certificate).',
      cloud: 'Bare X/Y/Z (optionally RGB) points to view or mesh.',
    },
    // <first> and <second>: the two other kinds, drawn as links. A tag and a parameter
    // never share a name: both go to the formatter in one object (i18n.test.js).
    declared:
      'Importing as <strong>{kind}</strong>. Not right? Import as <first>{firstKind}</first> or <second>{secondKind}</second>.',
  },

  fileName: {
    label: 'File name',
    savedAs: 'Saved as {name}; the extension is added.',
    hint: 'Optional. The extension is added; a world file or other sidecar beside it takes the same name.',
  },
  sensorTable: { title: 'Sensors', label: 'Sensor Table' },
  removeImages: { title: '{n, plural, one {Remove image?} other {Remove images?}}', ok: 'Remove' },
  // A folder-backed project whose folder the browser may no longer read.
  folderReconnect: {
    titleReconnect: 'Reconnect project folder',
    titleFind: 'Find project folder',
    thisProject: 'this project',
    keeps: '<strong>{project}</strong> keeps its files in a folder on this computer.',
    keepsNamed: '<strong>{project}</strong> keeps its files in a folder on this computer (<code>{folder}</code>).',
    gone: 'WebSfM can no longer reach it: the folder may have been moved, renamed or removed.',
    permission: 'Your browser needs your permission before WebSfM can read it again.',
    choose: 'Choose folder…',
    connect: 'Connect',
  },
  sampleMesh: {
    title: 'Sample Mesh to Points',
    effect:
      '{n, plural, one {# point} other {# points}}, spread by area over the {triangles, plural, one {# triangle} other {# triangles}}, each with the face normal and the surface colour; the same count always gives the same points.',
    mesh: 'Mesh',
    step: 'Sample the surface',
    count: 'Number of points',
    countRange: 'Choose between {min, number} and {max, number} points',
    run: 'Sample',
    name: 'Point cloud (from {name})',
  },
  mergeClouds: {
    title: 'Merge Clouds',
    needsTwo:
      'Merging needs at least two dense clouds. Build or import another cloud first; sparse clouds are not merged ' +
      'here, since their tie points belong to one reconstruction.',
    stepJoin: 'Join the clouds',
    sameFrame: 'The clouds must already share a frame: nothing is reprojected.',
    cloudItem: '{name} — {n, plural, one {# point} other {# points}}',
    stepOverlap: 'Remove the overlap',
    cell: 'Dedupe cell',
    cellHint: '0 = plain concatenation.',
    losesNormals:
      'Some of the selected clouds have normals and some do not, so the merged cloud will have none: it cannot be ' +
      'meshed until you estimate them (<strong>Tools ▸ Point Cloud ▾ ▸ Estimate normals…</strong>).',
    selectTwo: 'Select at least two clouds',
    run: 'Merge',
    name: 'Merged ({n, plural, one {# cloud} other {# clouds}})',
  },
  // Area & Volume (modals/mesh/MeshMeasureModal.vue).
  meshMeasure: {
    title: 'Mesh Area & Volume',
    measuring: 'Measuring the mesh…',
    failed: 'The mesh could not be measured: {error}',
    mesh: 'Mesh',
    area: 'Surface area',
    volume: 'Volume',
    notClosed: 'not closed',
    triangles: 'Triangles',
    pieces: 'Pieces',
    number: '{n, number}',
    holes: '{n, plural, one {# open edge (holes)} other {# open edges (holes)}}',
    nonManifold: '{n, plural, one {# non-manifold edge} other {# non-manifold edges}}',
    inconsistent: '{n, plural, one {# inconsistently wound edge} other {# inconsistently wound edges}}',
    noVolume:
      'No volume: the surface is not closed — {why}. <strong>Tools ▸ Mesh ▾ ▸ Clean mesh…</strong> with “Close all holes” makes it watertight.',
    welded:
      '{n, plural, one {# duplicate vertex was} other {# duplicate vertices were}} joined to read the topology (each triangle carried its own corners). <strong>Tools ▸ Mesh ▾ ▸ Clean mesh…</strong> welds them in a new mesh.',
    modelUnits: 'In model units: the project has no georeference or scale bars yet, so these are not metres.',
    fileUnits: 'In the imported file’s own units.',
  },
  // Import ▸ Project (modals/import/ImportProjectModal.vue).
  importProject: {
    title: 'Import Project',
    none: 'There is no other project to import. Open its project file first (Open existing, then Project file…); it becomes a project you can choose here.',
    project: 'Project',
    option: '{name}',
    optionFolder: '{name} · folder {folder}',
    sourceHint: 'Left untouched; its photos are copied into this project.',
    what: 'Its photos come with their features and the matches between them, its sensors (one with the same calibration as one here joins it), GCP and marker marks (joined by name; positions already here stay) and imported camera positions. A photo both projects hold is kept once. Its depth maps and products stay behind.',
    model: 'Model',
    itsModel: 'Its model',
    merge: 'Merge into this model',
    bringIn: 'Bring in as this model',
    leave: 'Leave behind',
    placeBy: 'Place it by',
    align: { auto: 'Auto', photos: 'Photos in both', gcps: 'GCPs and markers', georef: 'Georeference' },
    alignLeft: 'Its model stays behind',
    alignNoModel: 'This project has no model yet: the other one comes in as it is',
    leaveHint:
      'To join the photos to this model, run Match Features with <strong>Match only new pairs</strong>, then Sparse Model with <strong>Add to the model</strong>. The two blocks must overlap for that.',
    choose: 'Choose a project to import',
    run: 'Import',
  },
  // Export project file (modals/project/SaveProjectModal.vue).
  saveProject: {
    title: 'Export project file',
    intro:
      'Writes the whole project into one <code>.websfm</code> file: source images, features, matches, the reconstruction, clouds and meshes, ground control and measurements. Open it on any machine, in any browser, with Open existing, then Project file. The project itself stays where it is and keeps saving there.',
    derivedHint:
      'Left out, the file is much smaller. Image previews are made again when needed; depth maps, DEMs and orthophotos are not, and have to be built again.',
    derived: 'Include depth maps, DEMs, orthophotos and image previews',
    measuring: 'Measuring project size…',
    size: 'Uncompressed size: <strong>{size}</strong>',
    derivedSize: '(depth maps, DEMs, orthophotos and previews: {size})',
    buffered:
      'This browser has no save dialog, so the file is put together before it downloads, and needs that much room while it is. For a project this large, leave the depth maps and products out, or use Chrome or Edge, which write the file straight to disk.',
    stillMeasuring: 'Still measuring the project',
    run: 'Export…',
  },

  // Control & Markers (modals/inspect/GcpTableModal.vue).
  gcpTable: {
    title: 'Control & Markers',
    label: 'Control and Markers Table',
    residualsCsv: 'Residuals CSV',
    residualsTip: 'Save every control point and checkpoint with its residuals as CSV',
    noResiduals: 'No residuals yet: georeference the model with GCPs first',
    refresh: 'Refresh accuracy report',
  },
  // Debug ▸ Project Summary (modals/app/DebugSummaryModal.vue).
  debugSummary: {
    title: 'Project Summary',
    label: 'Project summary',
    lede: "A compact, classified digest of this project's reconstruction health: copy it to share a run's outcome without the full log. Same numbers as the Quality Report.",
    format: { markdown: 'Markdown', json: 'JSON' },
    computing: 'Computing summary…',
    failed: 'Could not build the summary: {error}',
    copy: 'Copy',
    // The toast after Copy: "Copied <this>".
    copied: '{format} summary',
    stillCollecting: 'Still collecting the summary',
    notCollected: 'The summary could not be collected',
  },
  // Import a point cloud or mesh file (modals/import/ImportCloudModal.vue).
  importCloud: {
    titleMesh: 'Import Mesh',
    titleCloud: 'Import Point Cloud',
    vertices: '{n, plural, one {# vertex} other {# vertices}}',
    points: '{n, plural, one {# point} other {# points}}',
    triangles: '{n, plural, one {# triangle} other {# triangles}}',
    color: 'colour',
    noColor: 'no colour',
    normals: 'normals',
    noNormals: 'no normals',
    // {x} × {y} × {z}: the file's extent along its axes, in its own units.
    extent: 'extent {x, number, ::@@@@} × {y, number, ::@@@@} × {z, number, ::@@@@}',
    units: 'Source units',
    unit: { m: 'metres (×1)', cm: 'centimetres (×0.01)', mm: 'millimetres (×0.001)' },
    swapYZ: 'Y-up source → Z-up (rotate about X)',
    subsample: 'Voxel subsample cell',
    subsampleHint: 'World units after scaling; 0 = keep every point.',
    asIs: 'Coordinates import as they are into the current project frame, with no CRS reprojection.',
    run: 'Import',
  },
  // Help ▸ Shortcuts (modals/app/ShortcutsModal.vue).
  shortcuts: {
    title: 'Keyboard shortcuts',
    filter: 'Filter by action or key…',
    filterLabel: 'Filter shortcuts',
    macNote: '⌘ is Command, ⌥ Option, ⇧ Shift.',
    // Between two key combinations that do the same.
    or: 'or',
    none: 'No shortcut matches “{query}”.',
  },
  // Sensors ▸ Split camera group… (modals/inspect/SplitSensorModal.vue). {kind} is film or digital.
  splitSensor: {
    title: 'Split Camera Group',
    intro:
      'The photos of <strong>{name}</strong> share one focal length, principal point{kind, select, film {, lens distortion and fiducial layout} other { and lens distortion}}. Photos of another camera in it bend the model; a group of each camera keeps it true.',
    formats: '{kind, select, film {Scan formats} other {Image sizes}}: {list}.',
    format: '{format} ({n, plural, one {# photo} other {# photos}})',
    misfit:
      '{roll}: {n, plural, one {# photo fits} other {# photos fit}} the fiducial layout at {fit, number, ::.} µm, the others at {others, number, ::.} µm.',
    nothing:
      'Nothing here suggests another camera; you can still split by {kind, select, film {scan format} other {image size}} or roll.',
    splitBy: 'Split by',
    option: {
      suggested: 'Suggested',
      format: '{kind, select, film {Scan format} other {Image size}}',
      roll: 'Roll',
    },
    col: { group: 'Group', photos: 'Photos', examples: 'For example' },
    fewerTerms: 'Fewer self-calibration terms',
    oneGroup: 'This keeps every photo in one group: there is nothing to split.',
    small:
      'A group of fewer than {n, number} photos gets fewer self-calibration terms: the principal point stays where it is.',
    oneGroupTip: 'This split gives only one group: choose another way to split',
    run: 'Split into {n, number} groups',
  },
  // Tools ▸ Images ▾ ▸ Image quality (modals/images/ImageQualityModal.vue).
  imageQuality: {
    title: 'Image Quality',
    noImages: 'Import images first.',
    score: 'Score',
    unscored: '{n, number} of {total, plural, one {# image} other {# images}} not scored yet.',
    allScored: 'All images scored. Rescore after changing masks.',
    rescore: 'Rescore all images',
    scoreAll: 'Score all images',
    minRelative: {
      label: 'Blurry below',
      unit: '× median sharpness',
      hint: 'Relative to this batch: 0.5 flags images half as sharp as the typical one.',
    },
    col: { image: 'Image', relative: 'Sharpness vs median', exposure: 'Dark / blown', verdict: 'Verdict' },
    relative: '{v, number, ::.00}',
    exposure: '{dark, number, ::percent} / {blown, number, ::percent}',
    ok: 'ok',
    notScored: 'not scored',
    flagged: '{n, number} of {total, plural, one {# scored image} other {# scored images}} flagged.',
    blurryBelow: 'Blurry below: {error}',
    noneFlagged: 'No images are flagged',
    groupedTip: 'The flagged images are in the “Low image quality” image group',
    groupTip: 'Put the flagged images in the “Low image quality” image group (display only)',
    grouped: 'Grouped ✓',
    group: 'Group flagged',
    remove: 'Remove flagged',
    flag: {
      blurry: 'blurry',
      overexposed: 'overexposed',
      underexposed: 'underexposed',
      duplicateOf: 'near-duplicate of {name}',
    },
    duplicates:
      '{n, plural, one {# image repeats} other {# images repeat}} the view of a photo taken just before or after; the sharpest of each run is kept.',
    oldScores:
      '{n, plural, one {# image was} other {# images were}} scored before near-duplicates were looked for: rescore to include them.',
  },
  // A photo's details (modals/inspect/ImageInfoModal.vue).
  imageInfo: {
    decoding: 'Decoding image…',
    keypoints: '{n, plural, one {# keypoint} other {# keypoints}} · {ms, number} ms',
    detecting: 'Detecting features…',
    failed: 'Feature detection failed',
    none: 'No features detected yet',
    reading: 'Reading metadata…',
    missing: 'missing',
    openMap: 'Open location in map ↗',
    // The metadata rows (core/io/metadata.js FIELD_DEFS): labels by key, and the values' units.
    field: {
      dimensions: 'Dimensions',
      fileSize: 'File size',
      make: 'Make',
      model: 'Camera',
      lens: 'Lens',
      focalLength: 'Focal length',
      focalLength35: 'Focal (35mm eq.)',
      fNumber: 'Aperture',
      exposureTime: 'Exposure',
      iso: 'ISO',
      orientation: 'Orientation',
      dateTime: 'Taken',
      scan: 'Scanned with',
      video: 'Video frame',
      gps: 'GPS',
    },
    value: {
      dims: '{w, number, ::group-off} × {h, number, ::group-off}',
      bytes: '{n, number} B',
      kb: '{n, number, ::.#} KB',
      mb: '{n, number, ::.#} MB',
      mm: '{n, number, ::.#} mm',
      date: '{d, date, medium}, {d, time, medium}',
      scan: '{device}, {date}',
      video: '{source} at {t, number, ::.000} s',
    },
  },
}
