// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Detect Features (components/modals/pipeline/DetectFeaturesModal.vue) and the effects
// of its steps.
export default {
  title: 'Detect Features',
  preset: {
    label: 'Quality preset',
    low: { label: 'Fast', blurb: 'Lower resolution, fewer keypoints' },
    medium: { label: 'Balanced', blurb: 'Default resolution and cap' },
    high: { label: 'Detailed', blurb: 'Higher resolution, more keypoints — slower' },
  },
  detector: {
    label: 'Detector',
    hint: 'SIFT works on any image; the learned detectors (ALIKED, DISK, SuperPoint) pair with LightGlue matching.',
    learned: '{name} (learned)',
    learnedNc: '{name} (learned, non-commercial)',
  },
  mode: {
    label: 'Mode',
    append: 'Append',
    overwrite: 'Overwrite',
    appendHint: 'Skip images that already have keypoints.',
    overwriteHint: 'Re-detect all images, replacing existing keypoints.',
  },
  selection: {
    only: 'Only the {n, plural, one {# selected image} other {# selected images}}, detected again: their keypoints and the matches on them are replaced.',
    mix: 'The other images were detected with <strong>{other}</strong>: with <strong>{current}</strong> these would not match them (descriptors of different kinds). Choose {other}, or detect every image again.',
    inModel:
      '{n, plural, one {# of them is} other {# of them are}} in the sparse model. New features no longer match what the model recorded, so Add to the model stops until the model is rebuilt.',
  },
  warn: {
    mix: '{n, plural, one {# image} other {# images}} already detected with a different detector will be <strong>skipped</strong> in Append mode, leaving a mix of descriptor types. LightGlue matching needs every image to use one learned detector — switch to <strong>Overwrite</strong> to make them consistent.',
    nothing:
      'Every image already has keypoints, so <strong>Append</strong> has nothing to detect. Choose <strong>Overwrite</strong> to detect them again.',
    nothingWith:
      'Every image already has keypoints, so <strong>Append</strong> has nothing to detect. Choose <strong>Overwrite</strong> to detect them again with {detector}.',
    license:
      "{name}'s pretrained weights are licensed for <strong>non-commercial research only</strong> (<link>license</link>), so WebSfM does not ship them — you supply the file once when you first run it. ALIKED and DISK are freely licensed alternatives.",
    cpu: "This browser can't run {name} on the GPU — WebGPU inference is Chromium-only for now, so it will run on the <strong>CPU</strong> (much slower). Use <strong>Chrome or Edge</strong> for GPU speed.",
    photos:
      '{count, plural, one {One photo ({w, number}×{h, number} px, {mp, number} MP) is} other {# photos (up to {w, number}×{h, number} px, {mp, number} MP) are}}',
    tooLarge:
      '{photos} too large at this resolution: one image holds at most {side, number} px a side and {area, number} MP, so {count, plural, one {it fails} other {they fail}}. Lower the resolution.',
    onePass:
      '{photos} more than one detection pass holds in one piece (about {mp, number} MP) and would run out of memory. Set <strong>Tiling</strong> to Auto in step 2, or lower the resolution.',
    oversized:
      "{n, plural, one {# image} other {# images}} will exceed {name}'s single-pass size limit at this resolution and <strong>fail</strong>. Set <strong>Tiling</strong> to Auto, or lower the detection resolution.",
  },
  plan: {
    caption:
      'The steps show what happens to the largest of {n, plural, one {# image} other {# images}}, {w, number}×{h, number}{unknown}.',
    unknown: ' ({n, number} without a known size yet)',
    nothing: 'Every image already has keypoints — Append mode has nothing to do. Switch to Overwrite to re-detect.',
    reading: 'Image sizes are still being read…',
  },
  step: {
    resize: 'Resize to detection resolution',
    tile: 'Split into tiles',
    detect: 'Detect ({name})',
    keep: 'Keep the strongest',
  },
  field: {
    maxDimMode: {
      label: 'Resolution rule',
      scene: 'By project type',
      absolute: 'Fixed for all images',
      auto: 'Scale with image size',
      hintScene:
        'Scale with image size in an object project, fixed for all images in an aerial one. {applied, select, auto {This project: scaled.} other {This project: fixed.}}',
      hintAuto:
        'Each image is detected at a fraction of its own size, never below the value below. Best for close-range photos, mixed sizes and very large images such as film scans.',
      hintAbsolute:
        'Every image is reduced to the same long side, whatever its native size. Smaller images are never enlarged.',
    },
    maxDim: {
      label: 'Detection resolution',
      hint: 'Long side the detector works at. Keypoints are mapped back to native pixels afterwards.',
      minLabel: 'Minimum resolution',
      minHint: 'Floor for the scaled resolution — larger images get proportionally more, up to a per-preset ceiling.',
    },
    tiling: {
      label: 'Tiling',
      hintLearned: 'Processes the resized image in overlapping pieces that fit GPU memory, then merges them.',
      hintSift: 'Processes the resized image in overlapping pieces, then merges them. Same keypoints, less memory.',
      off: 'Off',
      autoGpu: 'Auto (fit GPU memory)',
      autoTile: 'Auto (fit tile size)',
      manual: 'Manual',
    },
    tileSize: { label: 'Max tile size', hint: 'Upper limit; WebSfM uses the fewest tiles that fit.' },
    overlap: { label: 'Tile overlap', hint: 'Each tile keeps only features at least half this far from a cut.' },
    contrastThreshold: { label: 'Contrast threshold', hint: 'Higher = fewer but more distinctive keypoints.' },
    faintRetry: {
      label: 'Retry faint images',
      hint: 'More features on plain walls, interiors and uniform fields; more matching time where it triggers.',
    },
    maxKeypoints: {
      label: 'Max keypoints',
      siftCost:
        "Matching a pair grows with both photos' keypoints: {n, number} is about {x, number}× the work of {base, number}.",
      learnedCost: 'LightGlue matching time grows with the square of this.',
      learnedMore:
        'LightGlue matching time grows with the square of this. {n, number} is about {x, number}× the work of {base, number}.',
    },
  },
  effect: {
    bandObject: ' By project type: one size for every image at this preset (the close-range rule is Balanced only).',
    bandOther: ' By project type: one size for every image outside an object project.',
    share: "{pct, number} % of each image's long side, {lo, number}–{hi, number} px",
    bandClose: ' Close-range project: {share}.',
    bandScaled: ' Scaled: {share}.',
    range: '{px, number} px',
    rangeSpan: '{lo, number}–{hi, number} px',
    native: 'All {n, number} images run at their native size ({range} long side) — nothing is reduced.',
    reduced:
      '{k, number} of {n, number} images are reduced before detection, to {range} on the long side. ' +
      'Largest: {nw, number}×{nh, number} → {w, number}×{h, number} ({pct, number} %).',
    resize: '{sizes}{band}',
    tileOff: 'Off — each detection image is processed in a single pass.',
    tileNoPlan: 'Detection images larger than {limit} are split into overlapping tiles.',
    tileIdle:
      'No effect at this resolution: the largest detection image ({px, number} px) already fits in one {limit} tile. Tiles are cut from the resized image, so raise the detection resolution for tiling to matter.',
    tiled:
      '{k, number} of {n, number} images are split into tiles of {limit}{largest}. Tiles are cut from the resized image: tiling saves memory, it does not add resolution.',
    tiledLargest: ' — the largest into {x, number}×{y, number}',
    limitExact: '{px, number} px',
    limitFit: '{px, number} px or less (fits GPU memory)',
    learned: '{name} uses its learned score threshold — nothing to tune here.',
    siftRetry:
      'SIFT keeps blobs whose contrast clears the threshold; an image with fewer than half the keypoint cap is detected again at half the threshold.',
    sift: 'SIFT keeps blobs whose contrast clears the threshold, once per image.',
    keepLearned: 'The {k, number} highest-scoring keypoints per image are kept{where}.',
    keepSift: 'At most {k, number} keypoints per image are kept, largest features first{where}.',
    where: ', ranked over the whole image across all tiles',
  },
  short: {
    resize: 'resize',
    resized: '{w, number}×{h, number} resized',
    notResized: 'not resized',
    tiles: '{x, number}×{y, number} tiles',
    onePass: 'one pass',
    keep: '≤ {k, number} keypoints',
  },
  run: {
    selected: 'Run on {n, plural, one {# Selected Image} other {# Selected Images}}',
    without: 'Run on {n, plural, one {# Image} other {# Images}} Without Keypoints',
    all: 'Run on All Images',
  },
  nothingReason: 'Every image already has keypoints — choose Overwrite',
  oversize: {
    title: 'Large images may fail',
    text: "{n, plural, one {# image exceeds} other {# images exceed}} {name}'s single-pass size limit at this resolution and will likely <strong>fail</strong> (ONNX Runtime overflows its 32-bit tensor limit on very large inputs).",
    advice:
      'Go back to turn <strong>Tiling</strong> on (splits each image into small passes and sidesteps the limit) or lower the <strong>Detection resolution</strong> — or run anyway.',
    back: 'Go back',
    run: 'Run anyway',
  },
}
