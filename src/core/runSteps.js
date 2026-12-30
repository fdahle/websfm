// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The steps a long run goes through, for the progress dialog's step list: which are
// done, which runs now, which are still to come. A run names its current step as the
// `phase` of its progress reports (usePipeline report); the lists here give the
// order and the labels. A run declares its list when it opens the dialog, or, when it
// only knows its steps once it has started (Depth Maps on Auto picks Full or Fast by
// the GPU), with its first report.
import { SFM_PHASES } from './sfm/progressPlan.js'
import { msg } from './i18n/msg.js'

// A step's label is a message (progress.stepName.<name>): the dialog shows it in the UI language.
const step = (name) => msg(`progress.stepName.${name}`)

/**
 * A step owns the phase of its id and every `<id>-…` phase under it (matching's 'turn'
 * runs 'turn-probe', 'turn-detect', 'turn-match'). `optional`: it runs only when the run
 * finds it needed (a repair of a split graph). `units`: the unit a phase counts in, where
 * it is not the run's (detecting images again inside a run that counts pairs).
 * @typedef {{ id: string, label: object, optional?: boolean, units?: Record<string, string> }} RunStep
 */

/** @type {RunStep[]} */
export const SPARSE_STEPS = SFM_PHASES.map(({ key, label }) => ({ id: key, label }))

/** Depth maps: PatchMatch, then the Full method's geometric pass, then the cross-view filter. */
export function depthMapSteps({ geomPass = false, filter = true } = {}) {
  return [
    { id: 'pass1', label: step(geomPass ? 'pass1' : 'patchMatch') },
    ...(geomPass ? [{ id: 'pass2', label: step('pass2') }] : []),
    ...(filter ? [{ id: 'filter', label: step('filter') }] : []),
  ]
}

/** @type {RunStep[]} */
export const FUSION_STEPS = [
  { id: 'plan', label: step('plan') },
  { id: 'fuse', label: step('fuse') },
]

/**
 * Masks: the edges (a strip or the film frame), then reading and masking the text,
 * then the colour key and the flat areas (one pass over the photos for both), then all
 * but the object.
 */
export function autoMaskSteps({ edges = 'off', text = false, content = false, object = false } = {}) {
  return [
    ...(edges === 'frame' ? [{ id: 'edges', label: step('frames') }] : []),
    ...(edges === 'strip' ? [{ id: 'edges', label: step('strips') }] : []),
    ...(text
      ? [
          { id: 'read', label: step('readText') },
          { id: 'mask', label: step('maskText') },
        ]
      : []),
    ...(content ? [{ id: 'content', label: step('maskContent') }] : []),
    ...(object ? [{ id: 'object', label: step('maskObject') }] : []),
  ]
}

/**
 * Matching: the pair pass, then the passes that can follow it, in run order
 * (stores/matching/matchAll.js). The later ones are optional: each runs only when the
 * graph needs it, so a step to come is said to run only if needed.
 */
export function matchSteps({ retrieval = false, rescue = false, bridge = false, gap = false, turn = false } = {}) {
  return [
    ...(retrieval ? [{ id: 'retrieval', label: step('retrieval') }] : []),
    { id: 'pairs', label: step('pairs') },
    ...(rescue ? [{ id: 'rescue', label: step('rescue'), optional: true }] : []),
    ...(bridge ? [{ id: 'bridge', label: step('bridge'), optional: true }] : []),
    ...(gap
      ? [
          {
            id: 'gap',
            label: step('gap'),
            optional: true,
            units: { 'gap-detect': 'images' },
          },
        ]
      : []),
    ...(turn
      ? [
          {
            id: 'turn',
            label: step('turn'),
            optional: true,
            units: { 'turn-probe': '', 'turn-detect': 'images' },
          },
        ]
      : []),
  ]
}

/**
 * Build Mesh: the surface, in one piece or in tiles (prepared, meshed, joined), then the
 * texture when the run bakes one. A run of one step lists none. A mesh the run planned
 * in tiles but made in one piece reports no tile: the list shows those steps skipped.
 */
export function meshSteps({ tiled = false, textured = false } = {}) {
  const steps = [
    ...(tiled
      ? [
          { id: 'prepare', label: step('prepare') },
          { id: 'tiles', label: step('tiles') },
          { id: 'join', label: step('join') },
        ]
      : [{ id: 'surface', label: step('surface') }]),
    ...(textured ? [{ id: 'texture', label: step('texture') }] : []),
  ]
  return steps.length > 1 ? steps : []
}

/** Build DEM: reading the points from the cloud's octree (when it reads them there), then the grid. */
export function demSteps({ read = false } = {}) {
  return read
    ? [
        { id: 'read', label: step('read') },
        { id: 'grid', label: step('grid') },
      ]
    : []
}

/**
 * Build Orthophoto: on one worker, the surface (a mesh rasterised first), the photos
 * orthorectified, the GeoTIFF written; split over workers, a plan (the survey of the
 * photos, the groups) comes first instead of the surface.
 */
export function orthoSteps({ split = false, surface = false } = {}) {
  return [
    ...(split
      ? [{ id: 'orthoPlan', label: step('orthoPlan') }]
      : surface
        ? [{ id: 'surface', label: step('surface') }]
        : []),
    { id: 'orthorectify', label: step('orthorectify') },
    { id: 'write', label: step('write') },
  ]
}

/**
 * One part of a run that fills [from, from + share] of its bar. The bar never goes back,
 * so a part that counted from 0 again after another reached the end would sit behind a
 * full bar: each part's own fraction (or done / total) is mapped into its share, and its
 * reports are tagged with its step unless they name one of their own.
 */
export function progressShare(onProgress, from, share, phase) {
  return (done, total, label, fraction, sub) => {
    const own = fraction != null ? fraction : total > 0 ? done / total : 0
    onProgress?.(done, total, label, from + share * Math.min(1, Math.max(0, own)), sub ?? phase)
  }
}

/**
 * Each step's state for the list: 'done' before the current one, 'running', 'todo'
 * after it, and 'skipped' for one before it that never reported (a step the run left
 * out, such as the position-constrained adjustment without control points).
 * steps RunStep[], phase the current step's id, seen the ids that have reported.
 * → [{ id, label, state }], or [] while the phase is not one of the steps.
 */
export function stepStates(steps, phase, seen = []) {
  const at = steps.findIndex((s) => ownsPhase(s, phase))
  if (at < 0) return []
  return steps.map((s, i) => ({
    ...s,
    state: i === at ? 'running' : i > at ? 'todo' : seen.some((p) => ownsPhase(s, p)) ? 'done' : 'skipped',
  }))
}

/** Whether `phase` is the step's own, or one of its `<id>-…` phases. */
export function ownsPhase(step, phase) {
  return !!phase && (phase === step.id || phase.startsWith(`${step.id}-`))
}

/** The unit the current phase counts in: its step's `units` entry, else the run's. */
export function phaseUnit(steps, phase, unit) {
  const step = steps.find((s) => ownsPhase(s, phase))
  return step?.units && phase in step.units ? step.units[phase] : unit
}

/**
 * A run whose steps each count from 0 (Masks: photo by photo, rule after rule): each
 * step's reports, named by their phase, fill the step's share of the bar, weighed by
 * `weight(step)`. A report of a phase no step owns passes as it is.
 */
export function sharedSteps(onProgress, steps, weight = () => 1) {
  const total = steps.reduce((a, s) => a + weight(s), 0) || 1
  const parts = {}
  let from = 0
  for (const s of steps) {
    parts[s.id] = progressShare(onProgress, from / total, weight(s) / total, s.id)
    from += weight(s)
  }
  return (done, count, label, fraction, phase) => (parts[phase] ?? onProgress)?.(done, count, label, fraction, phase)
}
