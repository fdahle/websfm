// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What the steps of Detect and Match Features do to this project
// (MatchFeaturesModal.vue). The split-graph repair and Match only new pairs are here so
// far; the other steps' lines are still computed in the dialog. Each line is a message
// (core/i18n); its words are in core/i18n/<lang>/matchFeatures.js.
import { MATCH_TUNING } from '../tuning.js'
import { msg, scoped } from '../i18n/msg.js'

const M = scoped('matchFeatures.effect')

// Match only new pairs starts on when the project has matched pairs and images with
// features that are in none of them: photos added since the last run.
//   project: { matchedPairs, unpairedImages }
export const onlyNewPairsDefault = ({ matchedPairs = 0, unpairedImages = 0 } = {}) =>
  matchedPairs > 0 && unpairedImages > 0

// Step 1 when the run is limited to a selection (the sidebar's Match features…): the
// pairs with one of the `k` selected images among the `n` with keypoints.
export function selectionPairsEffect(strategy, { k = 0, n = 0 } = {}) {
  if (!k) return M('selection.none')
  if (strategy === 'exhaustive') return M('selection.all', { k, pairs: k * (n - k) + (k * (k - 1)) / 2 })
  return M('selection.chosen', { k, chooser: strategy })
}

// What step 1 adds to its pair count when matched pairs exist ('' when none do).
export function onlyNewPairsEffect(s, { matchedPairs = 0, unpairedImages = 0 } = {}) {
  if (!matchedPairs) return ''
  const added = unpairedImages ? M('onlyNew.added', { n: unpairedImages }) : ''
  return M(s.onlyNewPairs ? 'onlyNew.keep' : 'onlyNew.again', { n: matchedPairs, added })
}

// The effect line of step 5, Repair a split graph, with Detect gaps again at full size.
//   small: the SIFT images detected at under tuning.gapMaxScale of their size
//   ({ images, scale: their median detection scale, nativeMax: the largest native side })
//   run: { lightglue, selection, learned } — the run never detects gaps again with
//   LightGlue or on a selection (stores/matching/matchAll.js ▸ gapPossible), and looks
//   for turned photos only when some images have learned features (▸ turnPossible)
export function repairEffect(
  s,
  tuning = MATCH_TUNING,
  small = { images: 0 },
  { lightglue = false, selection = false, learned = false } = {},
) {
  if (s.repairSplits === false) return M('repair.off')
  const gap =
    s.gapRedetect === false
      ? M('repair.gapOff')
      : lightglue
        ? M('repair.gapLightglue')
        : selection
          ? M('repair.gapSelection')
          : !small.images
            ? M('repair.gapNone')
            : M('repair.gap', {
                n: small.images,
                scale: small.scale,
                native: small.nativeMax,
                pct: Math.round(100 * tuning.gapPartnerShare),
              })
  // Photos turned against the main block (core/features/turnSearch.js): learned
  // features hold only about ±15° of rotation (SIFT turns with the photo).
  const turn = learned && !selection ? M(s.turnSearch === false ? 'repair.turnOff' : 'repair.turnOn') : ''
  return M('repair.on', { per: tuning.bridgePerComponent, max: tuning.bridgeMaxPairs, gap, turn })
}

// The images Detect gaps again at full size could act on (repairEffect's `small`).
//   images: [{ kpStatus, detector?, detectScale?, meta: { width, height } }]
export function smallDetection(images, tuning = MATCH_TUNING) {
  const small = images.filter(
    (im) => im.kpStatus === 'done' && (im.detector ?? 'sift') === 'sift' && (im.detectScale ?? 1) < tuning.gapMaxScale,
  )
  if (!small.length) return { images: 0, scale: null, nativeMax: 0 }
  const scales = small.map((im) => im.detectScale).sort((a, b) => a - b)
  return {
    images: small.length,
    scale: scales[scales.length >> 1],
    nativeMax: Math.max(...small.map((im) => Math.max(im.meta?.width || 0, im.meta?.height || 0))),
  }
}

// How long FlexGlue's pairs take on a mid-range GPU (tuning.fgSecondsFull/Fast a pair),
// as { unit, v }: 'min' or 'h' with the rounded value, 'less' under a minute.
export function flexGlueTime(s, pairs, tuning = MATCH_TUNING) {
  const sec = pairs * (s.fgDepth === 'fast' ? tuning.fgSecondsFast : tuning.fgSecondsFull)
  if (sec < 60) return { unit: 'less', v: 0 }
  if (sec < 5400) return { unit: 'min', v: Math.round(sec / 60) }
  return { unit: 'h', v: Math.round(sec / 360) / 10 }
}

// Step 2 with FlexGlue: its depth, keypoint budget and, for a known pair count, the time
// its pairs take (null: the pairs are not known until the run, as with footprints).
export function flexGlueEffect(s, pairs, tuning = MATCH_TUNING) {
  const time = pairs > 0 ? flexGlueTime(s, pairs, tuning) : null
  return M('flexglue', {
    depth: s.fgDepth === 'fast' ? 'fast' : 'full',
    n: tuning.fgMaxKeypoints,
    known: time ? 'yes' : 'no',
    unit: time?.unit ?? 'less',
    v: time?.v ?? 0,
  })
}

// Its short fact: the depth, and the time where the pairs are known.
export function flexGlueShort(s, pairs, tuning = MATCH_TUNING) {
  const time = pairs > 0 ? flexGlueTime(s, pairs, tuning) : null
  return msg('matchFeatures.short.flexglue', {
    depth: s.fgDepth === 'fast' ? 'fast' : 'full',
    known: time ? 'yes' : 'no',
    unit: time?.unit ?? 'less',
    v: time?.v ?? 0,
  })
}
