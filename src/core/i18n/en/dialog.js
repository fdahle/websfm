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
    mesh: 'Mesh',
    step: 'Sample the surface',
    count: 'Number of points',
    countRange: 'Choose between {min, number} and {max, number} points',
    run: 'Sample',
    name: '{name} (sampled)',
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
}
