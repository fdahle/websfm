// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Georeference ▸ Hold to a reference DEM does (GeoreferenceModal.vue): the tie
// points over stable ground held to a reference DEM in the bundle adjustment
// (core/sfm/bundleSession.js runDemAnchoredBundleAdjust, core/sfm/demAnchors.js).
// Messages from core/i18n/<lang>/georeference.js.
import { SFM_TUNING } from '../tuning.js'
import { scoped } from '../i18n/msg.js'
import { surveyGradePositions } from '../sfm/priorRules.js'

const G = scoped('georeference')

// s: { sigma (m) }
// project: { referenceName, referenceSigma (its declared vertical accuracy, m, or null),
//   stableName (null: everywhere), gcps (enabled control with coordinates), poses
//   (camera positions), geographic (the project CRS is in degrees), hasMatches }
// → { reference, stable, blocked } — `blocked` is why it cannot run, or null.
export function demHoldEffects(
  s,
  {
    referenceName = null,
    referenceSigma = null,
    stableName = null,
    gcps = 0,
    poses = 0,
    geographic = false,
    hasMatches = false,
  } = {},
) {
  const ref = referenceName ? G('hold.named', { name: referenceName }) : G('hold.theReference')
  const why =
    referenceSigma != null && s.sigma === referenceSigma
      ? 'declared'
      : referenceSigma == null && referenceName
        ? 'none'
        : 'other'
  const reference = G('hold.effect.reference', {
    ref,
    sigma: s.sigma,
    why,
    anchors: SFM_TUNING.demHoldMaxAnchors,
    rounds: SFM_TUNING.demHoldRounds,
    byGcps: String(gcps >= 3),
    gcps,
    poses,
  })
  const stable = stableName ? G('hold.effect.stableIn', { name: stableName }) : G('hold.effect.stableAll', { ref })
  let blocked = null
  if (geographic) blocked = G('reason.degrees')
  else if (!hasMatches) blocked = G('reason.match')
  else if (gcps < 3 && poses < 3) blocked = G('reason.frame')
  else if (!referenceName) blocked = G('hold.blocked.noReference')
  else if (!(s.sigma > 0)) blocked = G('hold.blocked.sigma')
  return { reference, stable, blocked }
}

/**
 * Whether the Quality Report offers Hold to a reference DEM: the model is placed by the
 * camera positions (`method` 'poses', the georeference's) and they are not RTK or PPK. A
 * drone's GPS heights can all be metres off together, which no residual shows; positions
 * good to centimetres place the height better than a free DEM does.
 * `poses` carry accuracyX, Y, Z in the CRS's unit, `unitsPerMetre` of which make a metre.
 */
export function offersDemHold({ method = null, poses = [], unitsPerMetre = 1 } = {}) {
  if (method !== 'poses') return false
  const priors = poses.map((p) => ({ ...p, unitsPerMetre }))
  return !surveyGradePositions(priors, SFM_TUNING.selfCalDecentringHeldSigma, SFM_TUNING.cameraPriorBaMinCameras).held
}
