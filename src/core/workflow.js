// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import {
  DETECT_SIFT_DEFAULTS,
  DETECT_SIFT_PRESETS,
  DETECT_DEFAULTS_BY_DETECTOR,
  DETECT_PRESETS_BY_DETECTOR,
  MATCH_DEFAULTS,
  MATCH_PRESETS,
  RECONSTRUCT_DEFAULTS,
  RECONSTRUCT_PRESETS,
  DEPTHMAP_DEFAULTS,
  DENSE_FUSE_DEFAULTS,
  DEM_DEFAULTS,
  ORTHO_DEFAULTS,
  MESH_DEFAULTS,
  MESH_PRESETS,
  TEXTURE_DEFAULTS,
  FILTER_CLOUD_DEFAULTS,
  FILTER_CLOUD_PRESETS,
  NORMALS_DEFAULTS,
  ICP_DEFAULTS,
  GROUND_DEFAULTS,
  CLASSIFY_DEFAULTS,
  SECTION_DEFAULTS,
  CLEAN_MESH_DEFAULTS,
  SMOOTH_MESH_DEFAULTS,
  DECIMATE_MESH_DEFAULTS,
  IMAGE_QUALITY_DEFAULTS,
  GRADUAL_SELECTION_DEFAULTS,
  OPTIMIZE_CAMERAS_DEFAULTS,
  AUTO_MASK_DEFAULTS,
} from './defaults.user.js'
import { autoMaskDoesSomething } from './stepEffects/autoMask.js'
import { DETECTOR_IDS } from './features/learnedDetectors.js'
import {
  depthRunSettings,
  denseRunSettings,
  demRunSettings,
  orthoRunSettings,
  meshRunSettings,
  textureRunSettings,
} from './runSettings.js'
import { initialMatchStrategy } from './recommend.js'
import { normalizeSettings, fieldChoices } from './dialogSettings.js'
import { msg } from './i18n/msg.js'
// Only to tell which fields a block words its own way (fieldRef below): the keys, never
// the English text; the English catalogue is the one every language's keys follow.
import WORKFLOW_BUILDER_EN from './i18n/en/workflowBuilder.js'
import { settingRange, rangeProblem } from './settingRanges.js'
// The English labels of the advanced fields: the dialog's own (the console and the operation
// registry stay in English; the builder's messages translate by `labelKey`).
import DETECT_FEATURES_EN from './i18n/en/detectFeatures.js'
import MATCH_FEATURES_EN from './i18n/en/matchFeatures.js'
import SPARSE_EN from './i18n/en/sparse.js'
import DEPTH_MAPS_EN from './i18n/en/depthMaps.js'
import DENSE_EN from './i18n/en/dense.js'
import RASTER_EN from './i18n/en/raster.js'
import MESH_EN from './i18n/en/mesh.js'
import TEXTURE_MESH_EN from './i18n/en/textureMesh.js'
import {
  END_TARGET,
  GATE_FAIL_ACTIONS,
  GATE_METRIC_BY_ID,
  GATE_METRICS,
  GATE_OPS,
  gateDefaults,
} from './workflowGate.js'

export const WORKFLOW_VERSION = 3

const ENGLISH = {
  detectFeatures: DETECT_FEATURES_EN,
  matchFeatures: MATCH_FEATURES_EN,
  sparse: SPARSE_EN,
  depthMaps: DEPTH_MAPS_EN,
  dense: DENSE_EN,
  raster: RASTER_EN,
  mesh: MESH_EN,
  textureMesh: TEXTURE_MESH_EN,
}
const SPARSE_LABEL_KEYS = {
  minMatchesForRegistration: 'sparse.minMatches',
  reprjThreshold: 'sparse.reprj',
  rollingShutter: 'sparse.rollingShutter',
  cameraRig: 'sparse.rig',
  guidedMatching: 'sparse.guidedMatching',
}
const ADVANCED_LABEL_KEYS = {
  preselectMethod: 'matchFeatures.preselect.label',
  lgTiled: 'matchFeatures.field.density.label',
}
function advancedField(field, labelKey) {
  const [area, ...path] = labelKey.split('.')
  const label = path.reduce((o, k) => o?.[k], ENGLISH[area])
  if (typeof label !== 'string') throw new Error(`No English label at ${labelKey}`)
  return { ...field, label, labelKey, advanced: true }
}

// `fields` are the block's form in the builder; `advanced` the rest of its dialog's settings
// (the fields under Show advanced settings), typed the same way so `run`, the operation
// registry and the recipe check every setting the dialog has, not only the form's.
// A number field's range is its dialog's (core/settingRanges.js): min, max, whole numbers,
// an `off` value. The fields below never write one of their own.
function ranged(id, field) {
  if (field.type !== 'number') return field
  const { min, max, integer, off } = settingRange(id, field.key)
  const range = Object.entries({ min, max, integer, off }).filter(([, v]) => v != null)
  return { ...field, ...Object.fromEntries(range) }
}
const automated = (id, label, category, needs, produces, settings = {}, fields = [], advanced = []) => ({
  id,
  label,
  category,
  needs,
  produces,
  settings,
  fields: fields.map((f) => ranged(id, f)),
  advanced: advanced.map((f) => ranged(id, f)),
  automated: true,
})
const interactive = (id, label, category, needs = [], opts = {}) => ({
  id,
  label,
  category,
  needs,
  produces: opts.produces ?? [],
  settings: {},
  fields: [],
  automated: false,
  sceneType: opts.sceneType ?? null,
})
// A Tools-tab edit replayed as a block (the dense-edit pattern: one runEditClouds
// mode). It acts on the cloud or mesh the previous block of this run produced, else
// on Dense Model's cloud / Build Mesh's mesh, and adds a new derived one — so it has
// no reusable output and always runs.
const tool = (id, label, category, kind, mode, settings, fields) => ({
  ...automated(id, label, category, [kind === 'mesh' ? 'mesh' : 'dense'], [], settings, fields),
  tool: { kind, mode },
})
// Control blocks steer the run instead of computing anything (Quality Gate, Go to).
// Their fields are no dialog's, so they take no range from core/settingRanges.js.
const control = (id, label, settings, fields) => ({
  ...automated(id, label, 'Control', [], [], settings),
  fields,
  control: true,
})

const PRESETS = ['low', 'medium', 'high', 'custom']

// Masks ▸ Rules as a block: the dialog's settings, the strip one width on all four sides
// (`linked` is the dialog's own way of typing them).
const { linked: _linked, ...MASK_RULE_SETTINGS } = AUTO_MASK_DEFAULTS
const MASK_SIDES = ['top', 'right', 'bottom', 'left']
const HEX_COLOUR = /^#[0-9a-f]{6}$/i

// One registry powers the builder palette, validation and executor. IDs deliberately
// equal the existing ribbon/console dispatch IDs so interactive blocks never invent a
// second command vocabulary.
export const WORKFLOW_BLOCKS = [
  interactive('auto-mask', 'Masks', 'Preparation', ['images']),
  // The rules of Masks on every photo, as the dialog's Run applies them
  // (useAutoMaskRun.js); mask files and painting stay in the dialog (the Masks block
  // above opens it). The object at the model's point needs a sparse model (preflight).
  automated('mask-rules', 'Masks (rules)', 'Preparation', ['images'], [], { ...MASK_RULE_SETTINGS }, [
    { key: 'edges', label: 'Edges', type: 'select', options: ['off', 'strip', 'frame'] },
    { key: 'border', label: 'Edges: strip on each side (px)', type: 'number' },
    { key: 'frameInset', label: 'Edges: inset inside the frame (% of the long side)', type: 'number' },
    { key: 'text', label: 'Text', type: 'boolean' },
    { key: 'textPad', label: 'Text: padding (px)', type: 'number' },
    { key: 'textRecurring', label: "Text: at the same place on a sensor's photos", type: 'boolean' },
    { key: 'colour', label: 'Colour', type: 'select', options: ['off', 'dark', 'bright', 'pick'] },
    { key: 'colourPick', label: 'Colour: picked (#rrggbb)', type: 'text' },
    { key: 'colourTolerance', label: 'Colour: tolerance (%)', type: 'number' },
    { key: 'colourEdge', label: "Colour: only areas touching the photo's edge", type: 'boolean' },
    { key: 'colourGrow', label: 'Colour: grow by (px)', type: 'number' },
    { key: 'flat', label: 'Flat areas', type: 'boolean' },
    { key: 'flatThreshold', label: 'Flat areas: threshold (grey levels)', type: 'number' },
    { key: 'flatEdge', label: "Flat areas: only areas touching the photo's edge", type: 'boolean' },
    { key: 'flatGrow', label: 'Flat areas: grow by (px)', type: 'number' },
    { key: 'object', label: 'Object', type: 'select', options: ['off', 'centre', 'model'] },
    { key: 'objectMargin', label: 'Object: margin (px)', type: 'number' },
    { key: 'existing', label: 'Earlier masks', type: 'select', options: ['merge', 'replace'] },
  ]),
  interactive('detect-fiducials', 'Detect Fiducials', 'Preparation', ['images']),
  interactive('calibrate-fiducials', 'Calibrate Fiducials', 'Preparation'),
  interactive('footprints-from-poses', 'Footprints from Poses', 'Preparation'),
  // Tools ▸ Images ▾ ▸ Image quality: scores the photos not scored yet (every photo with
  // Score again) and files the ones it flags in the "Low image quality" image group, which
  // only sorts the list: no photo is removed (useWorkflowWiring.js runImageQualityBlock).
  automated(
    'image-quality',
    'Image Quality',
    'Preparation',
    ['images'],
    [],
    { rescore: false, ...IMAGE_QUALITY_DEFAULTS, group: true },
    [
      { key: 'rescore', label: 'Score again photos already scored', type: 'boolean' },
      { key: 'minRelative', label: 'Blurry below (× median sharpness)', type: 'number' },
      { key: 'group', label: 'Group the flagged photos', type: 'boolean' },
    ],
  ),

  automated(
    'detect-features',
    'Detect Features',
    'Features',
    ['images'],
    ['keypoints'],
    { detector: 'sift', preset: 'medium', overwrite: false, ...DETECT_SIFT_DEFAULTS },
    [
      { key: 'detector', label: 'Detector', type: 'select', options: DETECTOR_IDS },
      { key: 'preset', label: 'Preset', type: 'select', options: PRESETS },
      { key: 'maxDim', label: 'Maximum dimension', type: 'number' },
      { key: 'maxKeypoints', label: 'Maximum keypoints', type: 'number' },
      { key: 'overwrite', label: 'Replace existing keypoints', type: 'boolean' },
    ],
    [
      { key: 'maxDimMode', type: 'select', options: ['scene', 'absolute', 'auto'] },
      { key: 'contrastThreshold', type: 'number' },
      { key: 'faintRetry', type: 'boolean' },
      { key: 'tiling', type: 'select', options: ['off', 'auto', 'manual'] },
      { key: 'tileSize', type: 'number' },
      { key: 'overlap', type: 'number' },
    ].map((f) => advancedField(f, `detectFeatures.field.${f.key}.label`)),
  ),
  automated(
    'match-features',
    'Match Features',
    'Features',
    ['keypoints'],
    ['matches'],
    { strategy: 'auto', matcher: 'bruteforce', preset: 'medium', overwrite: false, ...MATCH_DEFAULTS },
    [
      {
        key: 'strategy',
        label: 'Pairing',
        type: 'select',
        options: ['auto', 'exhaustive', 'sequential', 'retrieval', 'preselect'],
      },
      { key: 'matcher', label: 'Matcher', type: 'select', options: ['bruteforce', 'lightglue', 'flexglue'] },
      { key: 'preset', label: 'Preset', type: 'select', options: PRESETS },
      { key: 'sequentialOverlap', label: 'Sequential overlap', type: 'number' },
      { key: 'retrievalNeighbors', label: 'Similar images per image', type: 'number' },
      { key: 'overwrite', label: 'Replace existing matches', type: 'boolean' },
    ],
    [
      { key: 'preselectMethod', type: 'select', options: ['position', 'footprint'] },
      { key: 'maxNeighbors', type: 'number' },
      { key: 'minOverlap', type: 'number' },
      { key: 'sequentialLoopClosure', type: 'boolean' },
      { key: 'sequentialRevisits', type: 'boolean' },
      { key: 'ratioThreshold', type: 'number' },
      { key: 'lgTiled', type: 'boolean' },
      { key: 'lgTileBudget', type: 'number' },
      { key: 'lgMaxKeypoints', type: 'number' },
      { key: 'fgDepth', type: 'select', options: ['full', 'fast'] },
      { key: 'crossCheck', type: 'boolean' },
      { key: 'filterStationary', type: 'boolean' },
      { key: 'subsetGate', type: 'boolean' },
      { key: 'subsetGateSize', type: 'number' },
      { key: 'subsetGateThreshold', type: 'number' },
      { key: 'geometricVerification', type: 'boolean' },
      { key: 'verifier', type: 'select', options: ['ransac', 'magsac'] },
      { key: 'ransacThreshPx', type: 'number' },
      { key: 'maxIters', type: 'number' },
      { key: 'minMatches', type: 'number' },
      { key: 'minInlierRatio', type: 'number' },
      { key: 'repairSplits', type: 'boolean' },
      { key: 'gapRedetect', type: 'boolean' },
      { key: 'turnSearch', type: 'boolean' },
    ].map((f) => advancedField(f, ADVANCED_LABEL_KEYS[f.key] ?? `matchFeatures.field.${f.key}.label`)),
  ),
  automated(
    'reconstruct',
    'Sparse Model',
    'Sparse',
    ['matches'],
    ['sparse'],
    { preset: 'medium', ...RECONSTRUCT_DEFAULTS },
    [
      { key: 'preset', label: 'Preset', type: 'select', options: PRESETS },
      {
        key: 'refineIntrinsics',
        label: 'Self-calibration',
        type: 'select',
        options: [
          'auto',
          'none',
          'f',
          'f,cxcy',
          'f,k1',
          'f,cxcy,k1,k2,k3',
          'f,cxcy,k1,k2,k3,k4',
          'f,cxcy,k1,k2,k3,p,b1,b2',
        ],
      },
      { key: 'baIterations', label: 'BA iterations', type: 'number' },
      { key: 'atmosphericRefraction', label: 'Atmospheric refraction', type: 'select', options: ['on', 'off'] },
    ],
    [
      { key: 'minMatchesForRegistration', type: 'number' },
      { key: 'reprjThreshold', type: 'number' },
      { key: 'rollingShutter', type: 'select', options: ['off', 'on'] },
      { key: 'cameraRig', type: 'select', options: ['on', 'off'] },
      { key: 'guidedMatching', type: 'select', options: ['off', 'on'] },
    ].map((f) => advancedField(f, SPARSE_LABEL_KEYS[f.key])),
  ),
  // Tools ▸ Model ▾: edits of the main sparse model in place, as the dialogs make them; the
  // products built on it stay, marked outdated. No reusable output, so they always run.
  automated('gradual-selection', 'Gradual Selection', 'Sparse', ['sparse'], [], { ...GRADUAL_SELECTION_DEFAULTS }, [
    { key: 'metric', label: 'Criterion', type: 'select', options: ['error', 'track', 'angle'] },
    { key: 'threshold', label: 'Threshold (px above; views or ° below)', type: 'number' },
  ]),
  automated('optimize-cameras', 'Optimize Cameras', 'Sparse', ['sparse'], [], { ...OPTIMIZE_CAMERAS_DEFAULTS }, [
    { key: 'refine', label: 'Free parameters', type: 'select', options: ['f', 'f,cxcy', 'full', 'best'] },
  ]),
  // Between Sparse and Dense, as in the ribbon: a GCP adjustment invalidates
  // depth maps and everything after them.
  interactive('scale-bars', 'Scale Bars', 'Referencing', ['sparse']),
  interactive('georeference', 'Georeference', 'Referencing', ['sparse'], { sceneType: 'aerial' }),
  interactive('find-gcps', 'Find GCPs', 'Referencing', ['sparse'], { sceneType: 'aerial' }),

  automated(
    'compute-depth',
    'Depth Maps',
    'Dense',
    ['sparse'],
    ['depthMaps'],
    { ...DEPTHMAP_DEFAULTS },
    [
      { key: 'quality', label: 'Quality', type: 'select', options: ['low', 'medium', 'high', 'ultra'] },
      { key: 'maxSources', label: 'Source views', type: 'number' },
      { key: 'geomConsistency', label: 'Geometric consistency', type: 'boolean' },
    ],
    // `auto`: blank in the dialog, decided by the run (null).
    [
      { key: 'maxDim', type: 'number', auto: true },
      { key: 'bestK', type: 'number', auto: true },
      { key: 'keepMaps', type: 'boolean' },
      { key: 'method', type: 'select', options: ['auto', 'full', 'fast'] },
      { key: 'window', type: 'number' },
      { key: 'iterations', type: 'number' },
      { key: 'speckleFilter', type: 'boolean' },
      { key: 'filterRelTol', type: 'number' },
      { key: 'maxGeomCost', type: 'number' },
      { key: 'minConsistent', type: 'number', auto: true },
      { key: 'minGeomAngleDeg', type: 'number' },
      { key: 'minNcc', type: 'number' },
    ].map((f) =>
      advancedField(f, f.key === 'method' ? 'depthMaps.field.method.label' : `depthMaps.field.${f.key}.label`),
    ),
  ),
  automated(
    'dense',
    'Dense Model',
    'Dense',
    ['depthMaps'],
    ['dense'],
    { ...DENSE_FUSE_DEFAULTS },
    [
      { key: 'auto', label: 'Automatic thresholds', type: 'boolean' },
      { key: 'minViews', label: 'Minimum views', type: 'number' },
      { key: 'position', label: 'Point position', type: 'select', options: ['auto', 'mean', 'own'] },
      { key: 'removeIsolated', label: 'Remove isolated points', type: 'boolean' },
      { key: 'replaceMain', label: 'Replace the main dense cloud', type: 'boolean' },
    ],
    [
      { key: 'step', type: 'number' },
      { key: 'depthTolPct', type: 'number' },
      { key: 'maxCost', type: 'number' },
      { key: 'minTriAngleDeg', type: 'number' },
      { key: 'maxIncidenceDeg', type: 'number' },
    ].map((f) => advancedField(f, `dense.field.${f.key}.label`)),
  ),

  // Frame Auto: the project CRS on a georeferenced project, else the local frame (what
  // the dialog opens on), decided when the block runs.
  automated(
    'gen-dem',
    'Build DEM',
    'Products',
    ['cloud'],
    ['dem'],
    { ...DEM_DEFAULTS, crs: 'auto' },
    [
      { key: 'crs', label: 'Frame', type: 'select', options: ['auto', 'local', 'project'] },
      { key: 'sizeBy', label: 'Size by', type: 'select', options: ['gsd', 'px'] },
      { key: 'gsd', label: 'GSD (0 = auto)', type: 'number' },
      { key: 'longSide', label: 'Long side px (0 = auto)', type: 'number' },
      { key: 'aggregate', label: 'Surface', type: 'select', options: ['median', 'max', 'mean', 'min'] },
      { key: 'replaceMain', label: 'Replace the main DEM', type: 'boolean' },
    ],
    [
      { key: 'points', type: 'select', options: ['all', 'ground', 'classes'] },
      // Points ▸ Classes…: the LAS classes the dialog offers (points=classes).
      { key: 'classes', type: 'multi', options: [1, 2, 3, 4, 5, 6] },
      { key: 'extent', type: 'select', options: ['core', 'all'] },
      { key: 'fillHoles', type: 'boolean' },
      { key: 'fillMethod', type: 'select', options: ['idw', 'nearest', 'none'] },
      { key: 'fillRadius', type: 'number' },
    ].map((f) => advancedField(f, `raster.dem.field.${f.key}.label`)),
  ),
  automated(
    'gen-ortho',
    'Build Orthophoto',
    'Products',
    ['surface', 'depthMaps'],
    ['ortho'],
    { ...ORTHO_DEFAULTS, crs: 'auto' },
    [
      { key: 'surface', label: 'Surface', type: 'select', options: ['dem', 'mesh', 'plane'] },
      { key: 'crs', label: 'Frame (mesh or plane surface)', type: 'select', options: ['auto', 'local', 'project'] },
      { key: 'sizeBy', label: 'Size by', type: 'select', options: ['gsd', 'px'] },
      { key: 'gsd', label: 'GSD (0 = auto)', type: 'number' },
      { key: 'longSide', label: 'Long side px (0 = auto)', type: 'number' },
      { key: 'blend', label: 'Blending', type: 'select', options: ['mosaic', 'best', 'average'] },
      { key: 'seamline', label: 'Seamlines', type: 'select', options: ['graphcut', 'nadir'] },
      { key: 'seamBlend', label: 'Seam blending', type: 'select', options: ['multiband', 'feather'] },
      { key: 'replaceMain', label: 'Replace the main orthophoto', type: 'boolean' },
    ],
    [
      { key: 'extent', type: 'select', options: ['core', 'all'] },
      { key: 'depthTolRel', type: 'number' },
      { key: 'maxCost', type: 'number' },
      { key: 'colourBalance', type: 'boolean' },
      { key: 'seamWidth', type: 'number' },
      { key: 'fillMethod', type: 'select', options: ['idw', 'nearest', 'none'] },
      { key: 'fillRadius', type: 'number' },
    ].map((f) => advancedField(f, `raster.ortho.field.${f.key}.label`)),
  ),
  automated(
    'gen-mesh',
    'Build Mesh',
    'Products',
    ['dense'],
    ['mesh'],
    { preset: 'medium', ...MESH_DEFAULTS },
    [
      { key: 'preset', label: 'Preset', type: 'select', options: PRESETS },
      { key: 'depth', label: 'Octree depth (0 = auto)', type: 'number' },
      { key: 'maxTriangles', label: 'Triangle limit (auto depth)', type: 'number' },
      { key: 'trim', label: 'Surface trimming', type: 'select', options: ['off', 'gentle', 'strong'] },
      { key: 'fillHoles', label: 'Fill small holes', type: 'boolean' },
      { key: 'removeFloaters', label: 'Remove floating pieces', type: 'boolean' },
      // Off by itself when a Texture Mesh block follows in the run (useWorkflowWiring.js).
      { key: 'texture', label: 'Texture from the photos', type: 'boolean' },
      { key: 'textureQuality', label: 'Texture resolution', type: 'select', options: ['high', 'medium', 'low'] },
      { key: 'replaceMain', label: 'Replace the main mesh', type: 'boolean' },
    ],
    [
      { key: 'leafSpacings', type: 'number' },
      { key: 'screening', type: 'number' },
      { key: 'tiles', type: 'select', options: ['auto', 'off'] },
      { key: 'distanceTrim', type: 'number' },
      { key: 'minPiecePct', type: 'number' },
      { key: 'colorize', type: 'boolean' },
    ].map((f) => advancedField(f, `mesh.field.${f.key}.label`)),
  ),

  // Textures the newest computed mesh (Build Mesh's), optionally decimated first: a
  // few hundred thousand triangles texture as well as millions, and lighter.
  automated(
    'texture-mesh',
    'Texture Mesh',
    'Products',
    ['mesh', 'sparse'],
    ['texturedMesh'],
    { decimateTo: 0, ...TEXTURE_DEFAULTS },
    [
      { key: 'decimateTo', label: 'Decimate to (triangles, 0 = off)', type: 'number' },
      { key: 'maxScale', label: 'Texture resolution', type: 'select', options: [1, 0.5, 0.25] },
      { key: 'pageSize', label: 'Page size', type: 'select', options: [2048, 4096, 8192] },
      { key: 'maxPages', label: 'Maximum pages', type: 'number' },
      { key: 'levelColours', label: 'Level colours', type: 'boolean' },
      { key: 'unseen', label: 'Faces no photo sees', type: 'select', options: ['colour', 'remove'] },
    ],
    [
      { key: 'smoothness', type: 'number' },
      { key: 'useMasks', type: 'boolean' },
      { key: 'photoConsistency', type: 'boolean' },
    ].map((f) => advancedField(f, `textureMesh.field.${f.key}`)),
  ),

  interactive('eval-overview', 'Quality Report', 'Evaluation'),
  interactive('eval-match-graph', 'Evaluate Matching', 'Evaluation', ['matches']),
  interactive('eval-reconstruction', 'Evaluate Sparse Model', 'Evaluation', ['sparse']),
  interactive('eval-calibration', 'Evaluate Calibration', 'Evaluation', ['sparse']),
  interactive('eval-gcps', 'Evaluate Accuracy', 'Evaluation', ['sparse']),
  interactive('eval-coverage', 'Evaluate Coverage', 'Evaluation', ['sparse']),
  interactive('eval-depth-coverage', 'Evaluate Depth Coverage', 'Evaluation', ['depthMaps']),

  // Tools ▸ Point Cloud ▾. Crop and merge stay interactive: their boxes and source
  // lists are picked per project, not replayed.
  tool(
    'filter-cloud',
    'Filter Point Cloud',
    'Post-processing',
    'cloud',
    'filter',
    { preset: 'medium', ...FILTER_CLOUD_DEFAULTS },
    [
      { key: 'preset', label: 'Preset', type: 'select', options: ['light', 'medium', 'strong', 'custom'] },
      {
        key: 'methods',
        label: 'Methods (in run order)',
        type: 'multi',
        options: ['range', 'voxel', 'isolated', 'sor'],
      },
      { key: 'sorK', label: 'Outliers: neighbours', type: 'number' },
      { key: 'sorStdRatio', label: 'Outliers: σ ratio', type: 'number' },
      { key: 'voxelCell', label: 'Voxel size (0 = auto)', type: 'number' },
      { key: 'isolatedCell', label: 'Isolated: cell (0 = auto)', type: 'number' },
      { key: 'zMin', label: 'Range: minimum Z', type: 'number' },
      { key: 'zMax', label: 'Range: maximum Z', type: 'number' },
    ],
  ),
  tool('estimate-normals', 'Estimate Normals', 'Post-processing', 'cloud', 'normals', { ...NORMALS_DEFAULTS }, [
    { key: 'k', label: 'Neighbours', type: 'number' },
    { key: 'orient', label: 'Orient', type: 'select', options: ['auto', 'cameras', 'up', 'existing'] },
  ]),
  tool('align-icp', 'Align to Reference (ICP)', 'Post-processing', 'cloud', 'icp', { reference: '', ...ICP_DEFAULTS }, [
    { key: 'reference', label: 'Reference (cloud or mesh name)', type: 'text' },
    { key: 'maxIterations', label: 'Iterations', type: 'number' },
    { key: 'maxDistance', label: 'Search radius (0 = auto)', type: 'number' },
    { key: 'sampleCount', label: 'Sample points', type: 'number' },
    { key: 'pointToPlane', label: 'Point-to-plane', type: 'boolean' },
    { key: 'estimateScale', label: 'Estimate scale', type: 'boolean' },
  ]),
  // Classify Points: in the frame a DEM is built in (useCloudToolRequests.js), so a
  // computed cloud needs metres (a georeference or scale bars).
  tool(
    'classify-ground',
    'Classify Points',
    'Post-processing',
    'cloud',
    'classify-ground',
    { ...GROUND_DEFAULTS, ...CLASSIFY_DEFAULTS },
    [
      { key: 'clothResolution', label: 'Cloth resolution (m)', type: 'number' },
      { key: 'rigidness', label: 'Terrain (1 steep, 2 rolling, 3 flat)', type: 'select', options: [1, 2, 3] },
      { key: 'classThreshold', label: 'Ground distance (m)', type: 'number' },
      { key: 'slopeSmoothing', label: 'Slope smoothing', type: 'boolean' },
      { key: 'extent', label: 'Extent', type: 'select', options: ['core', 'all'] },
      { key: 'vegetation', label: 'Vegetation', type: 'boolean' },
      { key: 'lowVegetationMax', label: 'Low vegetation up to (m)', type: 'number' },
      { key: 'mediumVegetationMax', label: 'Medium vegetation up to (m)', type: 'number' },
      { key: 'buildings', label: 'Buildings', type: 'boolean' },
      { key: 'minBuildingHeight', label: 'Smallest building: height (m)', type: 'number' },
      { key: 'minBuildingArea', label: 'Smallest building: area (m²)', type: 'number' },
    ],
  ),
  // Section: the slice is a side product, so the next block keeps the cloud it was cut
  // from. A line left at 0, 0 → 0, 0 runs across the middle of the cloud.
  tool(
    'cloud-section',
    'Cloud Section',
    'Post-processing',
    'cloud',
    'section',
    { ax: 0, ay: 0, bx: 0, by: 0, ...SECTION_DEFAULTS, download: 'none' },
    [
      { key: 'ax', label: 'Start A: E or X (all four 0 = across the middle)', type: 'number' },
      { key: 'ay', label: 'Start A: N or Y', type: 'number' },
      { key: 'bx', label: 'End B: E or X', type: 'number' },
      { key: 'by', label: 'End B: N or Y', type: 'number' },
      { key: 'thickness', label: 'Slice thickness (0 = auto)', type: 'number' },
      { key: 'extend', label: 'Extend past the ends', type: 'boolean' },
      { key: 'download', label: 'Profile download', type: 'select', options: ['none', 'csv', 'dxf'] },
    ],
  ),
  interactive('crop-cloud', 'Crop Point Cloud', 'Post-processing', ['dense']),
  interactive('merge-clouds', 'Merge Point Clouds', 'Post-processing', ['dense']),

  // Tools ▸ Mesh ▾.
  tool('clean-mesh', 'Clean Mesh', 'Mesh tools', 'mesh', 'mesh-clean', { ...CLEAN_MESH_DEFAULTS }, [
    { key: 'methods', label: 'Steps', type: 'multi', options: ['weld', 'components', 'longEdges', 'holes', 'compact'] },
    { key: 'minFraction', label: 'Smallest piece (share of largest)', type: 'number' },
    { key: 'minTriangles', label: 'Smallest piece (triangles)', type: 'number' },
    { key: 'maxEdgeFactor', label: 'Long edge (× median)', type: 'number' },
    { key: 'maxHoleEdges', label: 'Largest hole (edges, 0 = all)', type: 'number' },
  ]),
  tool('smooth-mesh', 'Smooth Mesh', 'Mesh tools', 'mesh', 'mesh-smooth', { ...SMOOTH_MESH_DEFAULTS }, [
    { key: 'iterations', label: 'Iterations', type: 'number' },
    { key: 'lambda', label: 'λ (smooth)', type: 'number' },
    { key: 'mu', label: 'μ (inflate)', type: 'number' },
    { key: 'fixBoundary', label: 'Keep the boundary fixed', type: 'boolean' },
  ]),
  tool('decimate-mesh', 'Decimate Mesh', 'Mesh tools', 'mesh', 'mesh-decimate', { ...DECIMATE_MESH_DEFAULTS }, [
    { key: 'targetMode', label: 'Reduce to', type: 'select', options: ['ratio', 'count'] },
    { key: 'targetRatio', label: 'Share of triangles', type: 'number' },
    { key: 'targetTriangles', label: 'Triangle count', type: 'number' },
    { key: 'preserveBoundary', label: 'Preserve the boundary', type: 'boolean' },
  ]),

  control(
    'gate',
    'Quality Gate',
    { ...gateDefaults('registeredPct'), onFail: 'pause', failTarget: '', passTarget: '' },
    [
      {
        key: 'metric',
        label: 'Metric',
        type: 'select',
        help: true,
        options: GATE_METRICS.map((m) => ({ value: m.id, label: m.unit ? `${m.label} (${m.unit})` : m.label })),
      },
      { key: 'op', label: 'Passes when', type: 'select', options: GATE_OPS, help: true },
      { key: 'threshold', label: 'Threshold', type: 'number', help: true },
      {
        key: 'onFail',
        label: 'If it fails',
        type: 'select',
        help: true,
        options: [
          { value: 'pause', label: 'Pause and ask' },
          { value: 'stop', label: 'Stop the workflow' },
          { value: 'continue', label: 'Continue (record only)' },
          { value: 'branch', label: 'Go to a block' },
        ],
      },
      { key: 'failTarget', label: 'On fail, go to', type: 'target', help: true, when: (s) => s.onFail === 'branch' },
      { key: 'passTarget', label: 'On pass, go to', type: 'target', help: true },
    ],
  ),
  control('goto', 'Go to', { target: '' }, [{ key: 'target', label: 'Go to', type: 'target', help: true }]),
]

export const WORKFLOW_BLOCK_BY_ID = new Map(WORKFLOW_BLOCKS.map((b) => [b.id, b]))
export const WORKFLOW_CATEGORIES = [...new Set(WORKFLOW_BLOCKS.map((b) => b.category))]

// Blocks that read image pixels, so a run containing one first checks that every
// image's file can still be read (useImagesStore.probeImageSources).
export const PIXEL_BLOCKS = new Set([
  'auto-mask',
  'mask-rules',
  'image-quality',
  'detect-fiducials',
  'detect-features',
  'compute-depth',
  'dense',
  'gen-ortho',
  'texture-mesh',
])

// The settings keys a block type accepts: its defaults, its fields, every detector's
// schema (a detector switch swaps them) and every preset delta. Normalisation keeps
// exactly these, so the recipe text can reject anything else instead of dropping it.
const PRESET_TABLES = {
  'match-features': [MATCH_PRESETS],
  'reconstruct': [RECONSTRUCT_PRESETS],
  'gen-mesh': [MESH_PRESETS],
  'filter-cloud': [FILTER_CLOUD_PRESETS],
  'detect-features': Object.values(DETECT_PRESETS_BY_DETECTOR),
}
const SETTING_KEYS = new Map(
  WORKFLOW_BLOCKS.map((spec) => {
    const keys = new Set([...Object.keys(spec.settings), ...spec.fields.map((f) => f.key)])
    if (spec.id === 'detect-features') {
      for (const d of Object.values(DETECT_DEFAULTS_BY_DETECTOR)) for (const k of Object.keys(d)) keys.add(k)
    }
    for (const table of PRESET_TABLES[spec.id] ?? []) {
      for (const delta of Object.values(table)) for (const k of Object.keys(delta)) keys.add(k)
    }
    return [spec.id, keys]
  }),
)
/** A block's typed settings: its form's fields, then its advanced ones. */
export function settingFields(spec) {
  return [...(spec?.fields ?? []), ...(spec?.advanced ?? [])]
}

export function workflowSettingKeys(type) {
  return SETTING_KEYS.get(type) ?? new Set()
}

// Block names: what gates and Go to blocks jump to. A token so the recipe text can
// carry them; `end` is the reserved "finish the workflow" target.
export const BLOCK_NAME_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/
export const REUSE_POLICIES = ['inherit', 'valid', 'ask', 'rerun']
export const WARNING_POLICIES = ['inherit', 'pause', 'continue', 'stop']
export const DISPLAY_LEVELS = ['guided', 'standard', 'expert']

export function createWorkflow(name = 'Untitled workflow', blocks = []) {
  return {
    version: WORKFLOW_VERSION,
    id: makeId('workflow'),
    name,
    displayLevel: 'standard',
    defaults: { warningPolicy: 'pause', reusePolicy: 'valid' },
    blocks: blocks.map((type) => createWorkflowBlock(type)),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

export function createWorkflowBlock(type, name = '') {
  const spec = WORKFLOW_BLOCK_BY_ID.get(type)
  if (!spec) throw new Error(`Unknown workflow block: ${type}`)
  return {
    id: makeId('block'),
    type,
    name,
    enabled: true,
    settings: structuredCopy(spec.settings),
    reusePolicy: 'inherit',
    warningPolicy: 'inherit',
  }
}

export function normalizeWorkflow(value) {
  const src = value && typeof value === 'object' ? value : {}
  const rawBlocks = Array.isArray(src.blocks) ? src.blocks : []
  const blocks = rawBlocks.flatMap((block) => {
    const spec = WORKFLOW_BLOCK_BY_ID.get(block?.type)
    if (!spec) return []
    const keys = workflowSettingKeys(block.type)
    const settings = structuredCopy(spec.settings)
    for (const [key, v] of Object.entries(block.settings || {})) {
      // Unset (null) is the same as absent for a key without a default.
      if (!keys.has(key) || v === undefined || (v === null && !(key in settings))) continue
      // A non-finite number cannot survive JSON (it would read back as null).
      settings[key] = typeof v === 'number' && !Number.isFinite(v) ? null : v
    }
    return [
      {
        id: String(block.id || makeId('block')),
        type: block.type,
        name: typeof block.name === 'string' ? block.name : '',
        enabled: block.enabled !== false,
        settings,
        reusePolicy: REUSE_POLICIES.includes(block.reusePolicy) ? block.reusePolicy : 'inherit',
        warningPolicy: WARNING_POLICIES.includes(block.warningPolicy) ? block.warningPolicy : 'inherit',
      },
    ]
  })
  return {
    version: WORKFLOW_VERSION,
    id: String(src.id || makeId('workflow')),
    name: String(src.name || 'Untitled workflow'),
    displayLevel: DISPLAY_LEVELS.includes(src.displayLevel) ? src.displayLevel : 'standard',
    defaults: {
      warningPolicy: ['pause', 'continue', 'stop'].includes(src.defaults?.warningPolicy)
        ? src.defaults.warningPolicy
        : 'pause',
      reusePolicy: ['valid', 'ask', 'rerun'].includes(src.defaults?.reusePolicy) ? src.defaults.reusePolicy : 'valid',
    },
    blocks,
    createdAt: src.createdAt || new Date().toISOString(),
    updatedAt: src.updatedAt || new Date().toISOString(),
  }
}

// ── Control flow ─────────────────────────────────────────────────────────────
// A workflow runs top to bottom; a Quality Gate or Go to block may jump FORWARD to a
// named block, or to `end`. Backward jumps are refused: every stage is deterministic,
// so re-running the same blocks with the same settings measures the same value
// again. A retry is written as a forward branch to a copy of the stage with other
// settings, which also guarantees every run terminates (the block index only grows).

// The outgoing jump targets a control block's settings name ('' = none).
export function blockTargets(block) {
  if (block.type === 'gate') {
    return [
      ...(block.settings.onFail === 'branch'
        ? [{ role: 'fail', key: 'failTarget', target: block.settings.failTarget }]
        : []),
      ...(block.settings.passTarget ? [{ role: 'pass', key: 'passTarget', target: block.settings.passTarget }] : []),
    ]
  }
  if (block.type === 'goto') return [{ role: 'goto', key: 'target', target: block.settings.target }]
  return []
}

// Where execution continues after `index` given a target name: the target block's
// position (`blocks.length` for `end`), or -1 when no block has that name.
export function workflowTargetIndex(workflow, target) {
  if (target === END_TARGET) return workflow.blocks.length
  return workflow.blocks.findIndex((b) => b.name && b.name === target)
}

// A fresh name for a block that is about to become a jump target: its type and a
// number, unique in the workflow.
export function suggestBlockName(workflow, type) {
  const taken = new Set(workflow.blocks.map((b) => b.name).filter(Boolean))
  for (let n = 1; ; n++) {
    const name = `${type}-${n}`
    if (!taken.has(name)) return name
  }
}

// Rename a block and every jump that points at it. → the new blocks array.
export function renameWorkflowBlock(workflow, id, name) {
  const old = workflow.blocks.find((b) => b.id === id)?.name
  return workflow.blocks.map((b) => {
    let next = b.id === id ? { ...b, name } : b
    if (old) {
      for (const { key, target } of blockTargets(b)) {
        if (target === old) next = { ...next, settings: { ...next.settings, [key]: name } }
      }
    }
    return next
  })
}

const addOutputs = (available, spec) => {
  for (const output of spec.produces) available.add(output)
  if (spec.produces.includes('dense')) available.add('cloud')
  if (spec.produces.includes('mesh')) available.add('surface')
  if (spec.produces.includes('dem')) available.add('surface')
}
const missingNeeds = (needs, available) =>
  needs.filter((need) =>
    need === 'surface'
      ? !(available.has('dem') || available.has('mesh') || available.has('cloud'))
      : !available.has(need),
  )

// A block as the user knows it: its kind in their language, and the name they gave it.
export const blockRef = (b) =>
  msg('workflowBuilder.ref', {
    block: msg(`workflowBuilder.block.${b.type}`),
    named: b.name ? 'yes' : 'no',
    name: b.name ?? '',
  })
// A field's label: the block's own wording where one key means different things in different
// blocks; an advanced field's, its dialog's.
const fieldRef = (type, key) => {
  const labelKey = WORKFLOW_BLOCK_BY_ID.get(type)?.advanced?.find((f) => f.key === key)?.labelKey
  if (labelKey) return msg(labelKey)
  return msg(
    WORKFLOW_BUILDER_EN.fieldIn?.[type]?.[key]
      ? `workflowBuilder.fieldIn.${type}.${key}`
      : `workflowBuilder.field.${key}`,
  )
}
const needRef = (id) => msg(`workflowBuilder.need.${id}`)

// Preflight over the run's control-flow graph. Outputs are available at a block only
// if EVERY path that reaches it produced them (or the project already has them), so
// a stage behind a branch that may be skipped is caught here, not mid-run.
// `fromIndex` / `onlyIds` describe a partial run (Run from selected / Run selected).
export function workflowPreflight(workflow, initial = {}, { fromIndex = 0, onlyIds = null } = {}) {
  const blocks = workflow.blocks
  const n = blocks.length
  const items = []
  const label = blockRef
  const check = (level, blockId, id, b, params = {}) =>
    items.push({ level, blockId, message: msg(`workflowBuilder.check.${id}`, { block: blockRef(b), ...params }) })
  const active = blocks.map(
    (b, i) => b.enabled && i >= fromIndex && (!onlyIds || onlyIds.has(b.id)) && WORKFLOW_BLOCK_BY_ID.has(b.type),
  )
  const nextActive = (i) => {
    while (i < n && !active[i]) i++
    return i
  }

  // Number fields: a blank or out-of-range value would reach the run (a blank Bundle
  // adjustment iterations skips bundle adjustment). Blank is valid only where the
  // field's default is blank (an "auto").
  blocks.forEach((b, i) => {
    if (!active[i]) return
    const spec = WORKFLOW_BLOCK_BY_ID.get(b.type)
    for (const f of settingFields(spec)) {
      if (f.type !== 'number') continue
      const v = b.settings?.[f.key]
      const field = fieldRef(b.type, f.key)
      if (v === '' || v == null) {
        if (spec.settings[f.key] != null) check('error', b.id, 'blank', b, { field })
      } else if (typeof v !== 'number' || !Number.isFinite(v)) check('error', b.id, 'notNumber', b, { field })
      else {
        const p = rangeProblem(f, v)
        if (p) check('error', b.id, p.code, b, { field, ...p })
      }
    }
  })

  const names = new Map()
  blocks.forEach((b, i) => {
    if (!b.name) return
    if (!BLOCK_NAME_RE.test(b.name) || b.name === END_TARGET) {
      check('error', b.id, 'badName', b, { name: b.name })
    } else if (names.has(b.name)) {
      check('error', b.id, 'dupName', b, { name: b.name })
    } else names.set(b.name, i)
  })

  // Successors of an active block; problems with its jumps are reported once here.
  const successors = blocks.map((b, i) => {
    if (!active[i]) return []
    const spec = WORKFLOW_BLOCK_BY_ID.get(b.type)
    const next = nextActive(i + 1)
    if (!spec.control) return [next]
    const jump = (target, key) => {
      if (!target) {
        check('error', b.id, 'chooseTarget', b, { field: fieldRef(b.type, key) })
        return null
      }
      if (target === END_TARGET) return n
      const t = names.get(target)
      if (t == null) {
        check('error', b.id, 'noTarget', b, { target })
        return null
      }
      if (t <= i) {
        check('error', b.id, 'backward', b, { target })
        return null
      }
      if (!blocks[t].enabled) check('info', b.id, 'targetDisabled', b, { target })
      return nextActive(t)
    }
    if (b.type === 'goto') return [jump(b.settings.target, 'target')].filter((x) => x != null)
    const s = b.settings
    const out = [s.passTarget ? jump(s.passTarget, 'passTarget') : next]
    if (s.onFail === 'branch') out.push(jump(s.failTarget, 'failTarget'))
    else if (s.onFail !== 'stop') out.push(next)
    return out.filter((x) => x != null)
  })

  const entry = nextActive(fromIndex)
  const reach = new Array(n).fill(null)
  if (entry < n) {
    reach[entry] = new Set(
      Object.entries(initial)
        .filter(([, v]) => !!v)
        .map(([k]) => k),
    )
  }
  for (let i = 0; i < n; i++) {
    if (!active[i]) continue
    const block = blocks[i]
    const spec = WORKFLOW_BLOCK_BY_ID.get(block.type)
    const available = reach[i]
    if (!available) {
      check('warning', block.id, 'unreachable', block)
      continue
    }
    const missing = missingNeeds(spec.needs, available)
    if (missing.length) check('error', block.id, 'requires', block, { needs: missing.map(needRef) })
    if (spec.sceneType && initial.sceneType && spec.sceneType !== initial.sceneType)
      check('warning', block.id, 'scene', block, { scene: spec.sceneType })
    if (!spec.automated) check('info', block.id, 'interactive', block)
    if (block.type === 'gate') items.push(...gateProblems(block, available, label(block)))
    if (block.type === 'align-icp' && !String(block.settings.reference ?? '').trim())
      check('error', block.id, 'icpReference', block)
    if (block.type === 'mask-rules') {
      const rules = resolveWorkflowSettings('mask-rules', block.settings)
      if (!autoMaskDoesSomething(rules)) check('error', block.id, 'maskNothing', block)
      if (rules.colour === 'pick' && !HEX_COLOUR.test(String(rules.colourPick ?? '')))
        check('error', block.id, 'maskColour', block)
      if (rules.object === 'model' && !available.has('sparse'))
        check('error', block.id, 'requires', block, { needs: [needRef('sparse')] })
    }
    const out = new Set(available)
    addOutputs(out, spec)
    for (const s of successors[i]) {
      if (s >= n) continue
      reach[s] = reach[s] ? new Set([...reach[s]].filter((k) => out.has(k))) : new Set(out)
    }
  }
  return items
}

function gateProblems(block, available, ref) {
  const s = block.settings
  const metric = GATE_METRIC_BY_ID.get(s.metric)
  const items = []
  const error = (id, params = {}) =>
    items.push({
      level: 'error',
      blockId: block.id,
      message: msg(`workflowBuilder.check.${id}`, { block: ref, ...params }),
    })
  if (!metric) error('unknownMetric', { metric: String(s.metric) })
  else if (!available.has(metric.needs))
    error('metricNeeds', { metric: msg(`workflowBuilder.metric.${metric.id}`), need: needRef(metric.needs) })
  if (!GATE_OPS.includes(s.op)) error('unknownOp', { op: String(s.op) })
  if (typeof s.threshold !== 'number' || !Number.isFinite(s.threshold)) error('threshold')
  if (!GATE_FAIL_ACTIONS.includes(s.onFail)) error('unknownFail', { action: String(s.onFail) })
  return items
}

export function blockOutputValid(type, state = {}) {
  const spec = WORKFLOW_BLOCK_BY_ID.get(type)
  return (
    !!spec?.produces?.length &&
    spec.produces.every((key) => (key === 'surface' ? !!(state.dem || state.mesh || state.cloud) : !!state[key]))
  )
}

// Modal-equivalent settings resolution for blocks executed without opening their
// modal. A named preset's values sit under the block's explicit ones (withPresetValues);
// editing an individual preset-controlled field makes the builder mark the block `custom`.
// Size by: the block's choice (a Rebuild Outdated block carries the dialog's); a GSD of 0
// with a long side set sizes by the long side, as a block saved before the choice did.
const blockSizeBy = (v) => (v.sizeBy === 'px' || (!(v.gsd > 0) && v.longSide > 1) ? 'px' : 'gsd')
// Frame Auto: the project CRS when the project is georeferenced (`runtime.georeferenced`).
const blockFrame = (v, runtime) =>
  v.crs === 'auto' || v.crs == null ? (runtime.georeferenced ? 'project' : 'local') : v.crs

// A block's settings under its named preset: the builder writes a preset's values into
// the block when it is chosen (updateWorkflowSetting), so the form shows what runs. A
// block that names a preset but holds a default where the preset sets another value (a
// console `run reconstruct preset=high`, a workflow saved before the builder wrote them)
// takes the preset's; a value set explicitly wins.
function withPresetValues(defaults, presets, value) {
  const patch = presets?.[value.preset] ?? {}
  const out = { ...defaults, ...value }
  const same = (a, b) => (Array.isArray(a) ? Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b) : a === b)
  for (const [k, v] of Object.entries(patch))
    if (!(k in value) || same(value[k], defaults[k])) out[k] = structuredCopy(v)
  return out
}

// The preset tables and defaults a block type's `preset` field picks from.
function presetTables(type, settings = {}) {
  if (type === 'detect-features')
    return {
      defaults: DETECT_DEFAULTS_BY_DETECTOR[settings.detector] ?? DETECT_SIFT_DEFAULTS,
      presets: DETECT_PRESETS_BY_DETECTOR[settings.detector] ?? DETECT_SIFT_PRESETS,
    }
  if (type === 'match-features') return { defaults: MATCH_DEFAULTS, presets: MATCH_PRESETS }
  if (type === 'reconstruct') return { defaults: RECONSTRUCT_DEFAULTS, presets: RECONSTRUCT_PRESETS }
  if (type === 'gen-mesh') return { defaults: MESH_DEFAULTS, presets: MESH_PRESETS }
  if (type === 'filter-cloud') return { defaults: FILTER_CLOUD_DEFAULTS, presets: FILTER_CLOUD_PRESETS }
  return null
}

export function resolveWorkflowSettings(type, settings = {}, runtime = {}) {
  const value = { ...settings }
  if (type === 'detect-features') {
    const { defaults, presets } = presetTables(type, value)
    return {
      ...withPresetValues(defaults, presets, value),
      useGpu: runtime.useGpu,
      memBudgetBytes: runtime.memBudgetBytes,
    }
  }
  if (type === 'match-features') {
    // 'auto' pairing is what the Match Features dialog opens on for this project:
    // Preselect with camera positions, Sequential for video frames, Similar images for a
    // large set, else Exhaustive.
    // A workflow is a template, so it is decided per run, not when the block was added.
    const strategy =
      value.strategy === 'auto' || value.strategy == null
        ? initialMatchStrategy(runtime.posedImageCount ?? 0, {
            video: !!runtime.video,
            images: runtime.images ?? 0,
          })
        : value.strategy
    // "Replace existing matches" off: a pair that has a result keeps it (the dialog's
    // Only new pairs), as Detect Features' "Replace existing keypoints" keeps keypoints.
    return {
      ...withPresetValues(MATCH_DEFAULTS, MATCH_PRESETS, value),
      onlyNewPairs: !value.overwrite,
      strategy,
      useGpu: runtime.useGpu,
    }
  }
  if (type === 'reconstruct') return withPresetValues(RECONSTRUCT_DEFAULTS, RECONSTRUCT_PRESETS, value)
  // The Reconstruct blocks convert through the dialogs' own functions (core/runSettings.js).
  if (type === 'compute-depth') return depthRunSettings(value, runtime)
  if (type === 'dense') return denseRunSettings(value, runtime)
  // A block's form has GSD and "long side when GSD is 0"; the dialog's `sizeBy` picks one.
  if (type === 'gen-dem')
    return demRunSettings({ ...value, sizeBy: blockSizeBy(value), crs: blockFrame(value, runtime) }, runtime)
  if (type === 'gen-ortho')
    return orthoRunSettings({ ...value, sizeBy: blockSizeBy(value), crs: blockFrame(value, runtime) }, runtime)
  if (type === 'gen-mesh') {
    const { preset: _preset, ...mesh } = withPresetValues(MESH_DEFAULTS, MESH_PRESETS, value)
    return meshRunSettings(mesh, runtime)
  }
  if (type === 'texture-mesh') {
    // Decimating first is the block's own step (useWorkflowWiring.js runTextureBlock).
    const decimateTo = Math.max(0, Math.round(value.decimateTo || 0))
    return { ...textureRunSettings(value, runtime), decimateTo }
  }
  // The request the Masks dialog emits, but for its photos (all of them, at run time).
  if (type === 'mask-rules') {
    const { border, ...s } = { ...MASK_RULE_SETTINGS, ...value }
    const side = Math.max(0, Number(border) || 0)
    return { ...s, sides: Object.fromEntries(MASK_SIDES.map((k) => [k, side])) }
  }
  if (type === 'image-quality') {
    const s = { ...IMAGE_QUALITY_DEFAULTS, ...value }
    return { rescore: !!s.rescore, minRelative: s.minRelative, group: s.group !== false }
  }
  if (type === 'gradual-selection') {
    const s = { ...GRADUAL_SELECTION_DEFAULTS, ...value }
    return { metric: s.metric, threshold: s.threshold }
  }
  if (type === 'optimize-cameras') return { refine: value.refine ?? OPTIMIZE_CAMERAS_DEFAULTS.refine }
  // The tool blocks build the same request settings their dialogs emit.
  if (type === 'filter-cloud') {
    const s = withPresetValues(FILTER_CLOUD_DEFAULTS, FILTER_CLOUD_PRESETS, value)
    const nz = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null)
    return {
      methods: [...s.methods],
      sor: { k: s.sorK, stdRatio: s.sorStdRatio },
      voxel: { cell: s.voxelCell > 0 ? s.voxelCell : (runtime.mergeCell ?? 0) },
      isolated: { cell: s.isolatedCell, minNeighbors: s.isolatedMinNeighbors, maxSupport: s.isolatedMaxSupport },
      range: { zMin: nz(s.zMin), zMax: nz(s.zMax), lumaMin: nz(s.lumaMin), lumaMax: nz(s.lumaMax) },
    }
  }
  if (type === 'estimate-normals') {
    const s = { ...NORMALS_DEFAULTS, ...value }
    return { k: s.k, orient: s.orient }
  }
  if (type === 'align-icp') {
    const s = { ...ICP_DEFAULTS, ...value }
    return {
      reference: String(s.reference ?? '').trim(),
      maxIterations: s.maxIterations,
      maxDistance: s.maxDistance > 0 ? s.maxDistance : 0,
      sampleCount: s.sampleCount,
      pointToPlane: !!s.pointToPlane,
      estimateScale: !!s.estimateScale,
    }
  }
  if (type === 'classify-ground') {
    const s = { ...GROUND_DEFAULTS, ...CLASSIFY_DEFAULTS, ...value }
    return {
      clothResolution: s.clothResolution,
      rigidness: Number(s.rigidness),
      classThreshold: s.classThreshold,
      slopeSmoothing: !!s.slopeSmoothing,
      extent: s.extent,
      aboveGround: {
        vegetation: !!s.vegetation,
        buildings: !!s.buildings,
        lowVegetationMax: s.lowVegetationMax,
        mediumVegetationMax: s.mediumVegetationMax,
        minBuildingHeight: s.minBuildingHeight,
        minBuildingArea: s.minBuildingArea,
      },
      memBudgetBytes: runtime.memBudgetBytes,
    }
  }
  // The frame, the auto line and thickness are the project's: resolved at Run
  // (useCloudToolRequests.js sectionRequest).
  if (type === 'cloud-section') {
    const s = { ...SECTION_DEFAULTS, ...value }
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
    return {
      line: [n(s.ax), n(s.ay), n(s.bx), n(s.by)],
      thickness: n(s.thickness),
      extend: !!s.extend,
      download: s.download ?? 'none',
    }
  }
  if (type === 'clean-mesh') {
    const s = { ...CLEAN_MESH_DEFAULTS, ...value }
    return {
      methods: [...s.methods],
      minTriangles: s.minTriangles,
      minFraction: s.minFraction,
      maxEdgeFactor: s.maxEdgeFactor,
      maxHoleEdges: s.maxHoleEdges > 0 ? s.maxHoleEdges : 0,
    }
  }
  if (type === 'smooth-mesh') {
    const s = { ...SMOOTH_MESH_DEFAULTS, ...value }
    return { iterations: s.iterations, lambda: s.lambda, mu: s.mu, fixBoundary: !!s.fixBoundary }
  }
  if (type === 'decimate-mesh') {
    const s = { ...DECIMATE_MESH_DEFAULTS, ...value }
    return s.targetMode === 'count'
      ? { targetTriangles: Math.round(s.targetTriangles), preserveBoundary: !!s.preserveBoundary }
      : { targetRatio: s.targetRatio, preserveBoundary: !!s.preserveBoundary }
  }
  return value
}

// Apply one builder edit while keeping detector-specific defaults coherent. A
// detector switch is a schema switch, not an ordinary custom-field edit: carrying
// SIFT's 10k keypoint budget into a learned detector defeats its deliberately low O(N²)
// LightGlue ceiling. Keep the selected named preset where possible; a custom set
// has no meaningful cross-detector equivalent, so reset it to the safe default.
export function updateWorkflowSetting(settings = {}, key, value, type = null) {
  if (key === 'detector' && DETECT_DEFAULTS_BY_DETECTOR[value]) {
    const preset = ['low', 'medium', 'high'].includes(settings.preset) ? settings.preset : 'medium'
    const base = DETECT_DEFAULTS_BY_DETECTOR[value]
    const presets = DETECT_PRESETS_BY_DETECTOR[value]
    return {
      detector: value,
      preset,
      overwrite: settings.overwrite ?? false,
      ...base,
      ...(presets[preset] || {}),
    }
  }
  // A gate's comparison belongs to its metric: a px bound means nothing as a share.
  if (key === 'metric' && GATE_METRIC_BY_ID.has(value)) return { ...settings, ...gateDefaults(value) }
  // Choosing a named preset writes its values into the block (every key some preset of
  // the table sets, from the defaults patched by this one), so the form shows what runs.
  const tables = key === 'preset' ? presetTables(type, settings) : null
  if (tables?.presets?.[value]) {
    const next = { ...settings, preset: value }
    const owned = new Set(Object.values(tables.presets).flatMap((p) => Object.keys(p ?? {})))
    for (const k of owned)
      next[k] = structuredCopy(k in tables.presets[value] ? tables.presets[value][k] : tables.defaults[k])
    return next
  }
  const next = { ...settings, [key]: value }
  if (key !== 'preset' && 'preset' in next) next.preset = 'custom'
  return next
}

// The dialog whose saved presets (its Presets ▾, kept per browser) a block can start from:
// the block's settings use the dialog's keys and units (a dialog's extras, such as Match
// Features' pairing and matcher, are block settings too).
export const BLOCK_PRESET_OP = {
  'detect-features': 'detect-features',
  'match-features': 'match-features',
  'reconstruct': 'sparse-reconstruction',
  'compute-depth': 'depth-maps',
  'dense': 'dense-cloud',
  'gen-dem': 'dem',
  'gen-ortho': 'orthophoto',
  'gen-mesh': 'mesh',
  'texture-mesh': 'texture-mesh',
  'filter-cloud': 'filter-cloud',
  'align-icp': 'align-icp',
  'mask-rules': 'masks',
  'gradual-selection': 'gradual-selection',
  'classify-ground': 'classify-ground',
  'clean-mesh': 'clean-mesh',
  'smooth-mesh': 'smooth-mesh',
}
// A block's own settings, which no dialog preset holds: they stay as the block has them.
const BLOCK_OWN_KEYS = ['overwrite', 'reference', 'decimateTo']

/**
 * A block's settings started from a dialog's saved preset ({ name, settings }): the
 * block's defaults with the preset over them (a preset keeps only what differs from the
 * dialog's defaults), each value only when it is of the default's kind, the block's own
 * settings (Replace existing …, the reference) kept. A quality preset field becomes
 * Custom, so the values run as the preset has them.
 * → { settings, applied (the preset's keys taken), dropped (its keys left out) }
 */
export function applyDialogPreset(type, settings = {}, preset = null) {
  const spec = WORKFLOW_BLOCK_BY_ID.get(type)
  if (!spec || !BLOCK_PRESET_OP[type]) return { settings, applied: [], dropped: [] }
  let saved = { ...(preset?.settings ?? {}) }
  let base = structuredCopy(spec.settings)
  if (type === 'detect-features') {
    // Detect Features keeps every detector's settings under its id ('sift.maxDim'): the
    // preset's detector, with its own.
    const detector = DETECT_DEFAULTS_BY_DETECTOR[saved.detector] ? saved.detector : base.detector
    const own = Object.entries(saved).filter(([k]) => k.startsWith(`${detector}.`))
    saved = Object.fromEntries(own.map(([k, v]) => [k.slice(detector.length + 1), v]))
    if (detector !== base.detector) base = updateWorkflowSetting(base, 'detector', detector, type)
  }
  const { settings: merged, dropped } = normalizeSettings(saved, base, fieldChoices(settingFields(spec)))
  for (const k of BLOCK_OWN_KEYS) if (k in settings && k in merged) merged[k] = settings[k]
  const applied = Object.keys(saved).filter((k) => !dropped.includes(k))
  if ('preset' in merged && !('preset' in saved) && applied.length) merged.preset = 'custom'
  return { settings: merged, applied, dropped }
}

function makeId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
}
function structuredCopy(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}
