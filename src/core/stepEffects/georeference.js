// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Reconstruct ▸ Georeference… does with each method (GeoreferenceModal.vue): adjust
// the reconstruction with GCPs, hold it to a reference DEM (demHold.js), or only fit
// a similarity into the project CRS (stores/reconstruction/georeferencing.js). Messages
// from core/i18n/<lang>/georeference.js.
import { msg, scoped } from '../i18n/msg.js'

const G = scoped('georeference')

// project: { crs (code), crsName, geographic (the CRS is in degrees), hasMatches,
//   gcps (enabled control with X, Y, Z and an accuracy), poses (camera positions),
//   adjustReady (≥ 3 of those GCPs each marked in two aligned photos),
//   transformReady (a similarity can be fitted: those GCPs, or ≥ 3 aligned camera positions),
//   notReady (the enabled control points that cannot be used yet, core/gcpReadiness.js
//   controlReadiness: [{ name, needs, marks }]) }

// Why each method cannot run, or null: the disabled cards' tooltips and the warning.
export function georeferenceReasons({
  geographic = false,
  hasMatches = false,
  gcps = 0,
  poses = 0,
  adjustReady = false,
  transformReady = false,
  notReady = [],
} = {}) {
  const degrees = G('reason.degrees')
  const match = G('reason.match')
  const adjust = geographic ? degrees : !hasMatches ? match : !adjustReady ? adjustReason(notReady) : null
  const dem = geographic ? degrees : !hasMatches ? match : gcps < 3 && poses < 3 ? G('reason.frame') : null
  const transform = geographic ? degrees : !transformReady ? G('reason.transform') : null
  return { adjust, dem, transform }
}

// What a control point still lacks (the GCP table's words, gcps.need.*).
const needMessages = (needs, marks) =>
  needs.map((k) => (k === 'marks' ? msg('gcps.need.marks', { n: marks }) : msg(`gcps.need.${k}`)))

// Adjust's reason, with what the first control point that cannot be used lacks and how
// many more there are: "… “GCP 2”: no Z and no accuracy (σ)." The table says it for every point.
function adjustReason(notReady) {
  const first = notReady?.[0]
  if (!first) return G('reason.adjust')
  return G('reason.adjustFirst', {
    name: first.name,
    needs: needMessages(first.needs, first.marks),
    more: notReady.length - 1,
  })
}

// The method cards: [{ id, label, blurb, disabled, reason }].
export function georeferenceMethods(project = {}) {
  const why = georeferenceReasons(project)
  return ['adjust', 'dem', 'transform'].map((id) => ({
    id,
    label: G(`card.${id}.label`),
    blurb: G(`card.${id}.blurb`),
    disabled: !!why[id],
    reason: why[id],
  }))
}

// The Source group's read-outs: { crs, control }.
export function georeferenceSource({ crs = '', crsName = '', gcps = 0, poses = 0 } = {}) {
  return {
    crs: crs ? (crsName && crsName !== crs ? G('source.crsNamed', { crs, name: crsName }) : crs) : G('source.notSet'),
    control: G('source.controlCount', { gcps, poses }),
  }
}

// The fit step's effect for the adjust and transform methods.
export function georeferenceFitEffect(mode, { crs = '', gcps = 0, adjustReady = false } = {}) {
  const into = crs || G('fit.projectCrs')
  if (mode === 'adjust') return G('fit.adjust', { gcps, into })
  return G('fit.transform', { into, from: adjustReady ? 'gcps' : 'poses' })
}
