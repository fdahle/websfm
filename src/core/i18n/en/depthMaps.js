// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Build Depth Maps (components/modals/pipeline/DepthMapsModal.vue) and its step effects
// (core/stepEffects/depthMaps.js).
export default {
  title: 'Build Depth Maps',
  run: 'Build Depth Maps',
  quality: {
    label: 'Quality',
    low: { label: 'Low', blurb: '⅛ native · fastest' },
    medium: { label: 'Medium', blurb: '¼ native · balanced' },
    high: { label: 'High', blurb: '½ native · denser, slower' },
    ultra: { label: 'Ultra', blurb: 'Full native · slowest' },
    overridden:
      'Overridden: the working resolution is fixed at {px, number} px under Advanced. Pick a card to use Quality again.',
    recommended: 'Recommended: {label} — {reason}',
  },
  step: {
    resolution: 'Working resolution and source views',
    patchMatch: 'PatchMatch',
    speckle: 'Clean each depth map',
    crossView: 'Check across views',
  },
  field: {
    maxDim: {
      label: 'Working resolution override',
      hint: 'Leave blank to derive from Quality. A memory pre-flight guards very large values.',
    },
    maxSources: {
      label: 'Source views per image',
      hint: 'Neighbouring images compared against each reference (chosen by shared tie-points).',
    },
    bestK: {
      label: 'Sources aggregated (best-K)',
      hint: 'Average the K best-matching sources per pixel. Blank = auto (≈half the sources, 1–4).',
    },
    keepMaps: { label: 'Keep valid depth maps' },
    method: {
      label: 'Method',
      hint: 'Full is more accurate and complete; it takes about 2–3× as long on a GPU and several times longer without one.',
      auto: 'Auto (Full on the GPU, Fast without one)',
      full: 'Full (ACMH, planar prior, geometric pass)',
      fast: 'Fast (best-K, one pass)',
    },
    window: {
      label: 'Patch window radius',
      hint: 'Half-size of the correlation window (1–5 ⇒ 3×3…11×11). Larger helps low-texture surfaces.',
    },
    iterations: {
      label: 'Iterations (per level)',
      hint: 'Propagation/refinement sweeps at the finest pyramid level (coarser levels get more).',
    },
    speckleFilter: {
      label: 'Speckle / median filter',
      hint: 'Cleans per-image depth noise (drops flying pixels, smooths to the local median) before fusion.',
    },
    filterRelTol: {
      label: 'Speckle tolerance',
      hint: 'Drop a pixel whose depth differs from its 3×3 median by more than this. Lower = more aggressive.',
    },
    geomConsistency: {
      label: 'Cross-view consistency',
      hint: 'Keeps only pixels whose depth other views independently agree with. Removes sky and vegetation, which no photometric gate can catch.',
    },
    maxGeomCost: {
      label: 'Agreement tolerance',
      hint: "How closely another view's own depth must round-trip back to this pixel. Lower = stricter.",
    },
    minConsistent: {
      label: 'Consistent views',
      hint: 'Minimum other views that must agree. Blank = auto: 1 for object capture, 2 for aerial / mapping.',
    },
    minGeomAngleDeg: {
      label: 'Minimum parallax',
      hint: 'A view only counts if it sees the point from at least this angle apart. 0 disables.',
    },
    minNcc: {
      label: 'Minimum NCC',
      hint: "Absolute photometric floor per pixel (0–1). The dense cloud's cost gate is only a loose backstop above it.",
    },
  },
  keep: {
    off: 'Off: every depth map is computed again.',
    none: 'No saved depth map can be kept (none yet, or their cameras or settings changed): all {n, number} are computed.',
    all: 'All {n, plural, one {# saved depth map} other {# saved depth maps}} are kept: their cameras and settings are unchanged, so nothing is computed.',
    some:
      '{kept, number} of {n, plural, one {# depth map} other {# depth maps}} are kept (camera and settings unchanged); ' +
      '{computed, plural, one {# map} other {# maps}} are computed, and the check across views runs over all of them.',
  },
  effect: {
    noModel: 'Build the sparse model first: a depth map is computed for each registered image.',
    how: {
      fixed: 'fixed here',
      ultra: "{label}: the originals' own size",
      fraction: '{label}: {fraction} of the largest original, {px, number} px',
    },
    fraction: { low: '⅛', medium: '¼', high: '½' },
    bestK: 'the best {k, number}',
    betterHalf: 'the better half of them (1–4)',
    resolution:
      '{n, plural, one {# depth map} other {# depth maps}}, one per registered image, at up to {px, number} px on the long ' +
      'side ({how}). Each is matched against up to {sources, plural, one {# neighbour} other {# neighbours}} sharing the most tie ' +
      'points; per pixel, {k} are averaged. If that does not fit the memory budget (Settings, Compute tab), the ' +
      'run works at the largest size that does, and says so.',
    full: 'Full method{auto, select, yes { (auto, on the GPU)} other {}}: ACMH view selection, then a pass with planar priors spanning textureless areas, then one that makes each map agree with its neighbours.',
    fast: 'Fast method{auto, select, yes { (auto, without a GPU)} other {}}: best-K view selection, one pass.',
    patchMatch:
      'A {d}×{d} px correlation window; {sweeps, plural, one {# propagation sweep} other {# propagation sweeps}} at the finest level, ' +
      'more at the coarser ones. {method}',
    speckle: {
      on: 'Pixels more than {tol, number} % from the median depth around them are dropped, and the rest smoothed to it, map by map.',
      off: 'Off: each depth map goes on as PatchMatch left it.',
    },
    autoViews: ' (auto for {scene, select, object {an object capture} other {an aerial / mapping}} project)',
    angle: ', seen at least {deg, number}° apart,',
    twoPhoto: ' Where only two photos see the ground, the other one is enough.',
    crossView: {
      on:
        'A pixel stays only if at least {views, plural, one {# other view{auto} agrees} other {# other views{auto} agree}} on its depth within ' +
        '{cost, number} px{angle} and its match scores an NCC of {ncc, number} or more.{twoPhoto} Runs once all maps exist.',
      off: 'Off: no pixel is checked against other views, so sky and vegetation freckles reach the dense cloud.',
    },
  },
  short: {
    noModel: 'no sparse model',
    resolution: '{px, number} px · {sources, plural, one {# view} other {# views}}',
    patchMatch: '{d}×{d} · {sweeps, plural, one {# sweep} other {# sweeps}} · {full, select, yes {Full} other {Fast}}',
    speckle: 'median {tol, number} %',
    crossView: '≥ {views, plural, one {# view} other {# views}} agree',
  },
}
