// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What to run again after a step outdated the products (Reconstruct ▸ Rebuild Outdated,
// its dialog RebuildModal.vue, composables/useRebuildOutdated.js): the workflow blocks that
// rebuild the main products, in the order they depend on each other.
//
// A sparse model that changed (Optimize Cameras, gradual selection, Adjust with GCPs)
// deletes the depth maps and drops the georeference (stores/useReconstructionStore.js
// invalidateSparseDependents), so a dense cloud or orthophoto needs depth maps again
// first, and a product in the georeferenced frame needs Georeference again first.
//
// Pure: plain data in, plain data out.

// The blocks, in run order (core/workflow.js WORKFLOW_BLOCKS ids).
export const REBUILD_ORDER = ['georeference', 'compute-depth', 'dense', 'gen-mesh', 'gen-dem', 'gen-ortho']
export const BLOCK_OF = { dense: 'dense', mesh: 'gen-mesh', dem: 'gen-dem', ortho: 'gen-ortho' }

/**
 * @param {{ outdated: { kind: 'dense'|'mesh'|'dem'|'ortho', georeferenced?: boolean }[],
 *   depthMaps?: number, georeferenced?: boolean }} s
 *   outdated: the main products that are outdated (georeferenced: built in the
 *   georeference's frame); depthMaps: how many current depth maps there are;
 *   georeferenced: whether the model has a valid georeference now
 * @returns {string[]} the block types to run, in REBUILD_ORDER; [] when nothing is outdated
 */
export function rebuildPlan({ outdated = [], depthMaps = 0, georeferenced = false } = {}) {
  const want = new Set()
  for (const p of outdated) {
    if (BLOCK_OF[p.kind]) want.add(BLOCK_OF[p.kind])
    if (p.georeferenced && !georeferenced) want.add('georeference')
  }
  // Depth maps feed the dense cloud and the orthophoto's photo selection.
  if ((want.has('dense') || want.has('gen-ortho')) && !(depthMaps > 0)) want.add('compute-depth')
  return REBUILD_ORDER.filter((t) => want.has(t))
}

/**
 * The products that stay outdated although they are rebuilt, because the outdated product
 * they were built from is left as it is: kind → that product's name.
 * @param {{ kind: string, id: string, name: string, basedOn?: string[] }[]} outdated
 *   the main products that are outdated, each with the ids it was built from
 * @param {Iterable<string>} picked  the kinds to rebuild
 * @returns {Map<string, string>}
 */
export function staysOutdated(outdated, picked) {
  const chosen = new Set(picked)
  const byId = new Map(outdated.map((p) => [p.id, p]))
  const from = (p, seen = new Set()) => {
    if (seen.has(p.id)) return null
    seen.add(p.id)
    for (const id of p.basedOn ?? []) {
      const src = byId.get(id)
      if (!src) continue
      if (!chosen.has(src.kind)) return src.name
      const deeper = from(src, seen)
      if (deeper) return deeper
    }
    return null
  }
  const out = new Map()
  for (const p of outdated) {
    const name = chosen.has(p.kind) ? from(p) : null
    if (name) out.set(p.kind, name)
  }
  return out
}

/**
 * The settings of a block worth naming before a rebuild: what decides the product's
 * detail and look. → field keys of the block (core/workflow.js), in order.
 */
export function rebuildFacts(type, settings = {}) {
  const size = settings.sizeBy === 'px' ? 'longSide' : 'gsd'
  return (
    {
      'compute-depth': ['quality', 'geomConsistency'],
      'dense': ['auto', 'position'],
      'gen-mesh': ['depth', 'texture'],
      'gen-dem': [size, 'aggregate'],
      'gen-ortho': ['surface', size, 'blend'],
    }[type] ?? []
  )
}

// The dialog whose last-run settings each block starts from (composables/useDialogSettings.js).
export const REBUILD_DIALOG = {
  'compute-depth': 'depth-maps',
  'dense': 'dense-cloud',
  'gen-mesh': 'mesh',
  'gen-dem': 'dem',
  'gen-ortho': 'orthophoto',
}
