// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Build Mesh does when a Poisson solver runs out of memory: which stops mean that,
// and the lower mesh quality to offer where no larger solver can take over.

import { MESH_DEFAULTS, MESH_PRESETS } from '../defaults.user.js'

// The reason of the typed result and the mark in the error that carries it.
export const MESH_NEEDS_LOWER_QUALITY = 'mesh-needs-lower-quality'

// Whether a trapped solver ran out of memory, from the crate's panic message
// (`last_panic`): a failed allocation aborts without one, and an array past what the
// build can address panics with `capacity overflow`. Any other panic is a bug.
export const solverOutOfMemory = (panic) => !panic || /capacity overflow/i.test(panic)

// A worker's error crosses to the page as its text alone, so the text carries the reason
// and the octree depth that did not fit. `err` stays the trap it was: its worker is
// still replaced.
export function markNeedsLowerQuality(err, depth) {
  err.message =
    `the surface at octree depth ${depth} needs more memory than this browser gives the solver ` +
    `[${MESH_NEEDS_LOWER_QUALITY} depth=${depth}] (${err.message})`
  return err
}

// → { depth } for an error marked so, else null.
export function lowerQualityNeed(err) {
  const m = new RegExp(`\\[${MESH_NEEDS_LOWER_QUALITY} depth=(\\d+)\\]`).exec(err?.message ?? '')
  return m ? { depth: Number(m[1]) } : null
}

// The finest quality coarser than `settings` (a Build Mesh run's), after a solve at
// octree depth `depth` did not fit. → { suggestedQuality, suggestedSettings }: the
// settings to lay over the run's own. Past the coarsest quality, `suggestedQuality` is
// null and the settings lower the depth by one.
export function lowerMeshQuality(settings, depth) {
  const cfg = { ...MESH_DEFAULTS, ...settings }
  const { leafSpacings, maxTriangles } = MESH_DEFAULTS
  for (const quality of ['medium', 'low']) {
    const preset = { depth: 0, leafSpacings, maxTriangles, ...MESH_PRESETS[quality] }
    if (preset.maxTriangles < cfg.maxTriangles || preset.leafSpacings > cfg.leafSpacings)
      return { suggestedQuality: quality, suggestedSettings: preset }
  }
  return { suggestedQuality: null, suggestedSettings: { depth: depth - 1 } }
}
