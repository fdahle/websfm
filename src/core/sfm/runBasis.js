// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What a later adjustment of the sparse model (gradual selection, Optimize cameras)
// takes from the run that made it, carried on the run summary: the reprojection gates,
// whose detection scale factor f (photo size ÷ detection size) weighs a tie point 1/f²
// against a GCP mark (baObservations.js tieWeightOf), and the camera rig. An edit drops
// the run's statistics but keeps these: without them the next solve weighs the ties at 1
// and frees every band photo of a rig, and the model moves with nothing to show it.

import { buildScaleContext } from '../scaleContext.js'
import { createRigModel } from './rigModel.js'
import { RECONSTRUCT_DEFAULTS } from '../defaults.user.js'

// → { gates, rig, recomputed }: `gates` and `rig` as the summary holds them (null: none).
// A summary that lost them (saved by a version that dropped both at the first edit) gets
// them again from the photos of `model` (`images`: the project's, { uuid, detectScale,
// meta }): the factor from their detection sizes, the rig where they are band photos of
// one and the run's default holds a rig. `recomputed` says the factor was made this way.
export function runBasis({ summary = null, model = null, images = [] } = {}) {
  if (Number.isFinite(summary?.gates?.detectScaleFactor))
    return { gates: summary.gates, rig: summary.rig ?? null, recomputed: false }
  // An imported model was not solved by a run here.
  if (model?.imported) return { gates: null, rig: null, recomputed: false }
  const own = images.filter((im) => model?.cameras?.has(im.uuid))
  const { factor, medianScale, minScale, maxScale, clamped, mixed } = buildScaleContext(own)
  const banded =
    RECONSTRUCT_DEFAULTS.cameraRig !== 'off' && !!createRigModel(own.map((im) => ({ uuid: im.uuid, meta: im.meta })))
  return {
    gates: { detectScaleFactor: factor, medianScale, minScale, maxScale, clamped, mixed },
    rig: summary?.rig ?? (banded ? { bands: [], placed: 0 } : null),
    recomputed: true,
  }
}

// The summary of an edited model: the run's statistics no longer describe it, so only
// what its frame and the next adjustment need is kept.
export function editedSummary(summary, { gates = null, rig = null } = {}) {
  return {
    selfCalDistortion: summary?.selfCalDistortion ?? [],
    fiducialTransforms: summary?.fiducialTransforms ?? [],
    refraction: summary?.refraction ?? [],
    ...(summary?.positionsLeftOut ? { positionsLeftOut: summary.positionsLeftOut } : {}),
    ...(gates ? { gates } : {}),
    ...(rig ? { rig } : {}),
  }
}
