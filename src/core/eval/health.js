// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pure project-health rollup for the Quality Report hub Overview (PLAN-eval-quality-hub
// WS1). No Vue/Pinia/DOM — the store assembles a plain `snapshot` (each field
// nullable, derived from the cloud so it works on an imported COLMAP model with no
// run summary) and this turns it into a flat list of status rows the Overview
// renders and links from.
//
// Every warn/bad threshold lives in the ONE table below with a rationale comment, so
// the sections and the overview colour by the same numbers and there are no scattered
// magic constants (that was the pre-hub complaint). A tile that colours by tone shows
// its threshold in the hint ("warn > 1.0 px").

import { msg, scoped } from '../i18n/msg.js'

// A health row's words, as messages (quality.health.*): the overview shows them in the
// user's language; the digest and the exported report render them in English
// (composables/useQualityReport.js renderHealthRows).
const H = scoped('quality.health')

// dir semantics:
//   'high'    → bigger is better; value below warn/bad is warn/bad (coverage, %reg)
//   'low'     → smaller is better; value at/above warn/bad is warn/bad (reproj px, RMSE)
//   'low-abs' → |value| smaller is better (a signed delta: focal Δ%, bias)
export const EVAL_THRESHOLDS = {
  // A survey that dropped >10% of images has a connectivity/overlap problem worth a
  // look; <70% registered is usually a broken block.
  registeredPct: { warn: 90, bad: 70, dir: 'high' },
  // Sub-pixel median reprojection is the healthy-BA norm; >1px hints at bad
  // intrinsics or outlier tracks, >2px is a poor solve.
  reprojMedianPx: { warn: 1.0, bad: 2.0, dir: 'low' },
  // Tie points seen by ≥3 views are the well-constrained ones; a block dominated by
  // 2-view points is geometrically thin.
  track3ViewPct: { warn: 60, bad: 40, dir: 'high' },
  // A split match graph (>1 component) cannot register as one block — anything above
  // a single component is a warning regardless of size.
  graphComponents: { warn: 2, bad: 999, dir: 'low' },
  // Dense-warp approximation RMS: sparse applies a sequence of exact self-cal folds,
  // while dense currently receives one composed radial bag. This measures that
  // representation loss, not whether BA calibrated the lens correctly. The R1–R4
  // baselines all landed at 0.16–0.20px (including the healthy 128-camera result), so
  // the former 0.05/0.20 bounds produced a warning on every real run. Keep sub-quarter-
  // pixel approximation error healthy; ≥0.5px is materially large for dense warping.
  selfCalFitRmsPx: { warn: 0.25, bad: 0.5, dir: 'low' },
  // GCP georeference residual (CRS units, usually m). Aerial survey grade is
  // sub-metre; several metres means a bad fit or mismarked GCPs.
  gcpRmse: { warn: 1.0, bad: 3.0, dir: 'low' },
  // Camera-pose residual vs imported EXIF/GNSS positions. EXIF is coarse, so the
  // bar is looser than GCPs.
  poseRmse: { warn: 2.0, bad: 10.0, dir: 'low' },
  // Independent vertical check: DEM height at each GCP vs surveyed Z.
  demDzRmse: { warn: 1.0, bad: 3.0, dir: 'low' },
  // Per-map valid-depth coverage. A dense stage keeping <50% of pixels is thin;
  // <25% usually means bad intrinsics or too few sources.
  depthCoveragePct: { warn: 50, bad: 25, dir: 'high' },
  // Refined vs nominal focal disagreement — a large gap flags a wrong sensor size /
  // EXIF focal (self-cal absorbed it, but the nominal was wrong).
  focalDeltaPct: { warn: 5, bad: 15, dir: 'low-abs' },
  // The worst GCP's residual over the median of the others'. Residuals of good marks
  // spread by a factor of two or so; one at three times the rest is usually a mismark
  // or a typo in its coordinates, at five almost always. Needs four GCPs to compare.
  gcpOutlierRatio: { warn: 3, bad: 5, dir: 'low' },
  // Share of the ground the photos cover that only one or two photos see (aerial
  // blocks): two rays always meet, so such ground has no check on its heights. The
  // edges of every block are like this; more than a fifth is a gap in the flight plan.
  twoPhotoPct: { warn: 20, bad: 40, dir: 'low' },
}

// Classify a value against a threshold row. null value → 'missing' (prerequisite not
// met); otherwise 'ok' | 'warn' | 'bad'.
export function classify(value, thr) {
  if (value == null || !thr) return value == null ? 'missing' : 'ok'
  const v = thr.dir === 'low-abs' ? Math.abs(value) : value
  if (thr.dir === 'high') {
    if (v < thr.bad) return 'bad'
    if (v < thr.warn) return 'warn'
    return 'ok'
  }
  if (v >= thr.bad) return 'bad'
  if (v >= thr.warn) return 'warn'
  return 'ok'
}

// The same caption as a message (quality.threshold.*), for a translated section.
export function thresholdHintMsg(thr, unit = '') {
  if (!thr) return null
  const id = thr.dir === 'high' ? 'below' : thr.dir === 'low-abs' ? 'aboveAbs' : 'above'
  return msg(`quality.threshold.${id}`, { warn: thr.warn, unit })
}

// A short "warn > X" caption from a threshold row, for the hint line.
export function thresholdHint(thr, unit = '') {
  if (!thr) return ''
  const u = unit ? ` ${unit}` : ''
  if (thr.dir === 'high') return `warn < ${thr.warn}${u}`
  if (thr.dir === 'low-abs') return `warn > ±${thr.warn}${u}`
  return `warn > ${thr.warn}${u}`
}

// RMS over the finite values of `sel(row)` across `rows`, or null when none.
function rmse(rows, sel) {
  const vals = (rows || []).map(sel).filter((v) => v != null && Number.isFinite(v))
  if (!vals.length) return null
  return Math.sqrt(vals.reduce((a, v) => a + v * v, 0) / vals.length)
}

// Build the Overview status rows from a plain snapshot. Every field is nullable; a
// missing prerequisite yields a `missing` row (rendered greyed with the prerequisite
// as hint) rather than vanishing — the overview is the discoverability surface.
//
// snapshot: {
//   imageCount, registeredCount,
//   reproj:   { median, p95, max, n } | null,           // reprojectionStats over the cloud
//   histogram:[{ views, count, pct }] | null,           // trackLengthHistogram
//   graph:    { components:[[id,…],…], isolated:[id] } | null,
//   selfCal:  [{ sensorId, fitRmsPx }] | null,          // summary.selfCalDistortion
//   focalDeltas: [number|null] | null,                  // per-sensor Δ focal %
//   gcpReport:  [{ dTotal, role }] | null,              // enabled controls + checkpoints
//   poseReport: [{ dTotal }] | null,
//   demCheck:   [{ dz }] | null,
//   depth:    { coveragePct, mapCount } | null,         // mean per-map valid %
//   crsUnit:  'm' (georef CRS unit label),
//   georef:   the georeference's CRS code, or null (the model in its own frame);
//             undefined leaves the row out.  hasPositions / hasGcps: what it could use
//   overlapShares: { one, two, threePlus } | null       // coverage.js overlapGrid (aerial)
// }
// → rows: [{ id, section, label, value, unit, status, hint, action? }], label and hint
//   messages. `action`, on a row that has a next step: { command } (a ribbon command
//   id) or { gcp } (a GCP id, for the GCP view).
const ACTION_STATUS = new Set(['warn', 'bad', 'missing'])
export function projectHealth(snapshot = {}) {
  const s = snapshot
  const rows = []
  const unit = s.crsUnit || 'm'

  const push = (id, section, labelId, value, u, thr, opts = {}) => {
    const label = H(`label.${labelId}`)
    const status = opts.status ?? classify(value, thr)
    // The next step: one for a missing prerequisite, another for a warning.
    const action = ACTION_STATUS.has(status) ? (status === 'missing' ? opts.missingAction : opts.action) : null
    rows.push({
      id,
      section,
      label,
      value: value == null ? null : value,
      unit: u || '',
      status,
      hint: status === 'missing' ? (opts.missingHint ?? H('missing.noData')) : (opts.hint ?? thresholdHintMsg(thr, u)),
      ...(action ? { action } : {}),
    })
  }

  // Registered %
  const regPct = s.imageCount ? (s.registeredCount / s.imageCount) * 100 : null
  push('registered', 'sparse', 'registered', regPct, '%', EVAL_THRESHOLDS.registeredPct, {
    hint: s.imageCount ? H('ofImages', { n: s.registeredCount, total: s.imageCount }) : H('missing.noImages'),
    missingHint: H('missing.noImages'),
  })

  // Reprojection median
  push('reproj', 'sparse', 'reproj', s.reproj?.median ?? null, 'px', EVAL_THRESHOLDS.reprojMedianPx, {
    missingHint: H('missing.sparse'),
    missingAction: s.graph ? { command: 'reconstruct' } : null,
  })

  // ≥3-view track %
  let pct3 = null
  if (s.histogram?.length) {
    const total = s.histogram.reduce((a, b) => a + b.count, 0)
    const many = s.histogram.filter((b) => b.views === '8+' || Number(b.views) >= 3).reduce((a, b) => a + b.count, 0)
    pct3 = total ? (many / total) * 100 : null
  }
  push('tracks', 'sparse', 'tracks', pct3, '%', EVAL_THRESHOLDS.track3ViewPct, {
    missingHint: H('missing.sparse'),
  })

  // Graph components
  const nComp = s.graph?.components?.length ?? null
  const isolated = s.graph?.isolated?.length ?? 0
  push('graph', 'matching', 'graph', nComp, '', EVAL_THRESHOLDS.graphComponents, {
    missingHint: H('missing.matching'),
    hint: nComp == null ? undefined : nComp > 1 ? H('split', { n: isolated }) : H('connected'),
    // Split: match more pairs (an exhaustive or wider search joins the groups).
    action: { command: 'match-features' },
    missingAction: s.imageCount ? { command: 'match-features' } : null,
  })

  // Dense-warp approximation RMS (worst sensor).
  let fitRms = null
  if (s.selfCal?.length) {
    fitRms = Math.max(...s.selfCal.map((d) => d.fitRmsPx ?? 0))
  }
  push('selfcal', 'calibration', 'selfcal', fitRms, 'px', EVAL_THRESHOLDS.selfCalFitRmsPx, {
    missingHint: H('missing.selfCal'),
  })

  // Focal delta (worst sensor, absolute %)
  let focalPct = null
  if (s.focalDeltas?.length) {
    const finite = s.focalDeltas.filter((v) => v != null && Number.isFinite(v))
    if (finite.length) focalPct = finite.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0)
  }
  push('focal', 'calibration', 'focal', focalPct, '%', EVAL_THRESHOLDS.focalDeltaPct, {
    missingHint: H('missing.sensors'),
  })

  // Prefer genuinely independent checkpoints. Fall back to control fit residuals,
  // but label that weaker quantity honestly instead of blending the two populations.
  const checks = s.gcpReport?.filter((r) => r.role === 'check' && r.dTotal != null) ?? []
  const controls = s.gcpReport?.filter((r) => (r.role ?? 'control') === 'control' && r.dTotal != null) ?? []
  const gcpRmse = rmse(checks.length ? checks : controls, (r) => r.dTotal)
  push('gcp', 'accuracy', checks.length ? 'checkRmse' : 'controlRmse', gcpRmse, unit, EVAL_THRESHOLDS.gcpRmse, {
    missingHint: H('missing.gcps'),
    hint: checks.length ? H('independent') : controls.length ? H('notIndependent') : undefined,
    missingAction: s.registeredCount ? { command: 'import-gcps' } : null,
  })

  // One GCP far off the rest: its residual over the median of the others'.
  const marked = (s.gcpReport ?? []).filter((r) => r.dTotal != null && Number.isFinite(r.dTotal))
  if (marked.length >= 4) {
    const worst = marked.reduce((a, b) => (b.dTotal > a.dTotal ? b : a))
    const others = marked
      .filter((r) => r !== worst)
      .map((r) => r.dTotal)
      .sort((a, b) => a - b)
    const half = others.length >> 1
    const mid = others.length % 2 ? others[half] : (others[half - 1] + others[half]) / 2
    if (mid > 0)
      push('gcpOutlier', 'accuracy', 'gcpOutlier', worst.dTotal / mid, '×', EVAL_THRESHOLDS.gcpOutlierRatio, {
        hint: H('gcpOutlier', { name: worst.name ?? '', d: worst.dTotal, unit }),
        action: worst.gcpId != null ? { gcp: worst.gcpId } : null,
      })
  }

  // Pose RMSE
  const poseRmse = s.poseReport ? rmse(s.poseReport, (r) => r.dTotal) : null
  push('pose', 'accuracy', 'pose', poseRmse, unit, EVAL_THRESHOLDS.poseRmse, {
    missingHint: H('missing.poses'),
  })

  // DEM vs GCP ΔZ RMSE
  const demRmse = s.demCheck ? rmse(s.demCheck, (r) => r.dz) : null
  push('dem', 'accuracy', 'dem', demRmse, unit, EVAL_THRESHOLDS.demDzRmse, {
    missingHint: H('missing.dem'),
  })

  // Depth-map coverage
  push('depth', 'dense', 'depth', s.depth?.coveragePct ?? null, '%', EVAL_THRESHOLDS.depthCoveragePct, {
    missingHint: H('missing.depth'),
    missingAction: s.registeredCount ? { command: 'compute-depth' } : null,
  })

  // Ground only one or two photos see (aerial blocks).
  const sh = s.overlapShares
  if (sh)
    push('overlap', 'coverage', 'overlap', (sh.one + sh.two) * 100, '%', EVAL_THRESHOLDS.twoPhotoPct, {
      hint: H('overlapHint'),
    })

  // Georeferenced: a model left in its own frame while camera positions or GCPs could
  // place it is the next step; with neither, there is nothing to do yet.
  if (s.georef !== undefined && s.registeredCount) {
    const st = s.georef ? 'ok' : s.hasPositions || s.hasGcps ? 'warn' : 'missing'
    push('georef', 'accuracy', 'georef', s.georef || null, '', null, {
      status: st,
      hint: s.georef ? H('georefSet') : H('georefNone'),
      missingHint: H('missing.georef'),
      action: { command: 'georeference' },
    })
  }

  return rows
}
