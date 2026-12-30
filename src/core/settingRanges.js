// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The ranges of the processing steps' number settings: what each dialog's field takes
// (its input's min, max and step, and the check that keeps Run disabled while a value
// is outside them), and what `run`, the operation registry, a workflow's recipe and its
// preflight take for the same setting. One table, so a script or the assistant can send
// exactly what the dialog accepts, and no more.
//
// Keyed by the workflow block (core/workflow.js WORKFLOW_BLOCKS), then the setting's key.
// A range is:
//   min, max   inclusive bounds (either may be missing)
//   integer    whole numbers only
//   step       the input's step ('any' for a free decimal); the arrows' increment
//   off        a value outside the range that turns the step off (0 hole edges: no
//              hole filling)
//   variants   the range in a mode of the dialog, by name, over the plain one: a learned
//              detector takes more keypoints than SIFT. The plain range is the widest, the
//              one `run` checks; the dialog checks the variant it is in.
// A dialog may narrow a range further by another of its settings (Classify Ground's
// medium vegetation starts above the low): that bound is the dialog's own, and the
// table's still holds.
//
// A setting's range here is its dialog's; `src/core/settingRanges.test.js` checks that
// every number setting a run block types has one, and that the dialogs bind them rather
// than writing their own.

// A raster product's size (Build DEM, Build Orthophoto; their shared RasterSizeField):
// the ground sample in metres, or the long side in pixels; 0 = auto.
export const RASTER_SIZE_RANGES = {
  gsd: { min: 0, step: 0.01 },
  longSide: { min: 0, integer: true, step: 1 },
}

export const SETTING_RANGES = {
  // Masks ▸ Rules: the strip (one width for all four sides in a workflow; the dialog
  // binds it on each side), the inset in % of the long side, the rest in px or grey levels.
  'mask-rules': {
    border: { min: 0, integer: true, step: 1 },
    frameInset: { min: 0, max: 10, step: 0.1 },
    textPad: { min: 0, integer: true, step: 1 },
    colourTolerance: { min: 0, max: 100, step: 1 },
    colourGrow: { min: 0, integer: true, step: 1 },
    flatThreshold: { min: 0, max: 255, step: 0.5 },
    flatGrow: { min: 0, integer: true, step: 1 },
    objectMargin: { min: 0, integer: true, step: 1 },
  },
  // A share of the photos' median sharpness (Tools ▸ Images ▾ ▸ Image quality).
  'image-quality': {
    minRelative: { min: 0.05, max: 1, step: 0.05 },
  },
  'detect-features': {
    maxDim: { min: 100, integer: true, step: 100 },
    maxKeypoints: { min: 100, integer: true, step: 100, variants: { learned: { min: 128, step: 128 } } },
    contrastThreshold: { min: 0.001, max: 0.5, step: 0.0001 },
    tileSize: { min: 256, max: 4096, integer: true, step: 64 },
    overlap: { min: 0, max: 512, integer: true, step: 16 },
  },
  'match-features': {
    sequentialOverlap: { min: 1, max: 50, integer: true, step: 1 },
    retrievalNeighbors: { min: 1, max: 100, integer: true, step: 1 },
    maxNeighbors: { min: 1, max: 50, integer: true, step: 1 },
    minOverlap: { min: 1, max: 100, integer: true, step: 1 },
    ratioThreshold: { min: 0.5, max: 0.95, step: 0.01 },
    lgTileBudget: { min: 256, integer: true, step: 256 },
    // 0 = no cap (Fast); on the Full path it is the fallback budget, at least 256.
    lgMaxKeypoints: { min: 0, integer: true, step: 256, variants: { full: { min: 256 } } },
    subsetGateSize: { min: 50, max: 1000, integer: true, step: 10 },
    subsetGateThreshold: { min: 1, max: 100, integer: true, step: 1 },
    ransacThreshPx: { min: 0.5, max: 8, step: 0.5 },
    maxIters: { min: 100, max: 100000, integer: true, step: 1000 },
    minMatches: { min: 4, max: 100, integer: true, step: 1 },
    minInlierRatio: { min: 0, max: 0.9, step: 0.05 },
  },
  'reconstruct': {
    baIterations: { min: 0, max: 200, integer: true, step: 5 },
    minMatchesForRegistration: { min: 6, max: 500, integer: true, step: 1 },
    reprjThreshold: { min: 0.5, max: 20, step: 0.5 },
  },
  // In px, views or degrees by the criterion; views are counted in whole steps.
  'gradual-selection': {
    threshold: { min: 0, step: 0.1, variants: { track: { step: 1 } } },
  },
  'compute-depth': {
    maxSources: { min: 1, max: 16, integer: true, step: 1 },
    maxDim: { min: 200, integer: true, step: 100 },
    bestK: { min: 1, max: 16, integer: true, step: 1 },
    window: { min: 1, max: 5, integer: true, step: 1 },
    iterations: { min: 1, max: 8, integer: true, step: 1 },
    filterRelTol: { min: 1, max: 50, integer: true, step: 1 },
    maxGeomCost: { min: 0.1, max: 10, step: 0.1 },
    // 0 turns the view check off: only the Minimum NCC holds a pixel back.
    minConsistent: { min: 1, max: 8, integer: true, step: 1, off: 0 },
    minGeomAngleDeg: { min: 0, max: 20, step: 0.5 },
    minNcc: { min: 0, max: 0.9, step: 0.05 },
  },
  'dense': {
    minViews: { min: 1, max: 8, integer: true, step: 1 },
    step: { min: 1, max: 8, integer: true, step: 1 },
    depthTolPct: { min: 0.1, max: 10, step: 0.1 },
    maxCost: { min: 0.1, max: 2, step: 0.1 },
    minTriAngleDeg: { min: 0, max: 20, step: 0.5 },
    maxIncidenceDeg: { min: 0, max: 90, step: 5 },
  },
  'gen-dem': {
    ...RASTER_SIZE_RANGES,
    fillRadius: { min: 1, max: 32, integer: true, step: 1 },
  },
  'gen-ortho': {
    ...RASTER_SIZE_RANGES,
    depthTolRel: { min: 0.5, max: 10, step: 0.5 },
    maxCost: { min: 0, max: 2, step: 0.1 },
    seamWidth: { min: 0, max: 5, step: 0.25 },
    fillRadius: { min: 1, max: 16, integer: true, step: 1 },
  },
  'gen-mesh': {
    depth: { min: 0, max: 12, integer: true, step: 1 },
    maxTriangles: { min: 10000, max: 20000000, integer: true, step: 10000 },
    leafSpacings: { min: 1, max: 64, step: 1 },
    screening: { min: 0, max: 16, step: 0.5 },
    distanceTrim: { min: 0, max: 32, step: 1 },
    minPiecePct: { min: 0, max: 50, step: 0.5 },
  },
  'texture-mesh': {
    // The workflow block's own: decimate the mesh to this many triangles first (0 = off).
    decimateTo: { min: 0, integer: true, step: 1 },
    maxPages: { min: 1, max: 64, integer: true, step: 1 },
    smoothness: { min: 0, max: 5, step: 0.1 },
  },
  'filter-cloud': {
    sorK: { min: 3, max: 64, integer: true, step: 1 },
    sorStdRatio: { min: 0.1, max: 10, step: 0.1 },
    voxelCell: { min: 0, step: 'any' },
    isolatedCell: { min: 0, step: 'any' },
    zMin: { step: 'any' },
    zMax: { step: 'any' },
  },
  'estimate-normals': {
    k: { min: 6, max: 64, integer: true, step: 1 },
  },
  'align-icp': {
    maxIterations: { min: 1, max: 200, integer: true, step: 1 },
    maxDistance: { min: 0, step: 'any' },
    sampleCount: { min: 1000, integer: true, step: 10000 },
  },
  'classify-ground': {
    clothResolution: { min: 0.05, max: 50, step: 0.5 },
    classThreshold: { min: 0.01, max: 10, step: 0.1 },
    lowVegetationMax: { min: 0.1, max: 50, step: 0.5 },
    // The dialog starts it above the low vegetation's height as well.
    mediumVegetationMax: { min: 0.2, max: 100, step: 0.5 },
    minBuildingHeight: { min: 0.5, max: 100, step: 0.5 },
    minBuildingArea: { min: 1, max: 10000, step: 5 },
  },
  'cloud-section': {
    ax: { step: 'any' },
    ay: { step: 'any' },
    bx: { step: 'any' },
    by: { step: 'any' },
    thickness: { min: 0, step: 'any' },
  },
  'clean-mesh': {
    minFraction: { min: 0, max: 1, step: 0.005 },
    minTriangles: { min: 0, integer: true, step: 1 },
    maxEdgeFactor: { min: 1.5, step: 0.5 },
    maxHoleEdges: { min: 3, integer: true, step: 1, off: 0 },
  },
  'smooth-mesh': {
    iterations: { min: 1, max: 200, integer: true, step: 1 },
    lambda: { min: 0.01, max: 1, step: 0.01 },
    mu: { max: 0, step: 0.01 },
  },
  'decimate-mesh': {
    targetRatio: { min: 0.001, max: 0.99, step: 0.05 },
    targetTriangles: { min: 4, integer: true, step: 10000 },
  },
}

/**
 * A setting's range (`SETTING_RANGES[block][key]`), in the dialog's mode `variant` when
 * given and the range has one. Throws on a setting with no range: a typo here would
 * leave a field unchecked.
 */
export function settingRange(block, key, variant = null) {
  const range = SETTING_RANGES[block]?.[key]
  if (!range) throw new Error(`No range for ${block}.${key} (core/settingRanges.js)`)
  const { variants, ...plain } = range
  return variant && variants?.[variant] ? { ...plain, ...variants[variant] } : plain
}

/** A block's ranges by key, each its plain range: what a dialog binds (`R.tileSize`). */
export function blockRanges(block) {
  if (!SETTING_RANGES[block]) throw new Error(`No ranges for ${block} (core/settingRanges.js)`)
  return Object.fromEntries(Object.keys(SETTING_RANGES[block]).map((k) => [k, settingRange(block, k)]))
}

/** The attributes an <input type="number"> takes from a range: v-bind="inputRange(R.x)". */
export function inputRange(range) {
  const out = {}
  if (range.min != null) out.min = range.min
  if (range.max != null) out.max = range.max
  if (range.step != null) out.step = range.step
  return out
}

/**
 * Why `value` is outside `range`, or null: a code and its bound, for a caller to word
 * ({ code: 'integer' | 'min' | 'max', min?, max? }). The range's `off` value is inside it.
 */
export function rangeProblem(range, value) {
  if (range.off != null && value === range.off) return null
  if (range.integer && !Number.isInteger(value)) return { code: 'integer' }
  if (range.min != null && value < range.min) return { code: 'min', min: range.min }
  if (range.max != null && value > range.max) return { code: 'max', max: range.max }
  return null
}
