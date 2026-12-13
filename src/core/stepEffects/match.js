// What the steps of Detect and Match Features do to this project
// (MatchFeaturesModal.vue). The split-graph repair and Match only new pairs are here so
// far; the other steps' lines are still computed in the dialog. Each line is a message
// (core/i18n); its words are in core/i18n/<lang>/matchFeatures.js.
import { MATCH_TUNING } from '../tuning.js'
import { msg } from '../i18n/msg.js'

const M = (key, params) => msg(`matchFeatures.effect.${key}`, params)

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
//   run: { lightglue, selection } — the run never detects gaps again with LightGlue or
//   on a selection (stores/matching/matchAll.js ▸ gapPossible)
export function repairEffect(
  s,
  tuning = MATCH_TUNING,
  small = { images: 0 },
  { lightglue = false, selection = false } = {},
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
  // features, which LightGlue matches, hold only about ±15° of rotation.
  const turn = lightglue && !selection ? M(s.turnSearch === false ? 'repair.turnOff' : 'repair.turnOn') : ''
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
