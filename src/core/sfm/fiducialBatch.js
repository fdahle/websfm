// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The batch half of spot fiducial detection (the non-generic mark types): what runs
// once every scan of a flight has its own first detections. Pure orchestration: the
// two image reads it needs (cropping a donor's template, matching templates near
// predicted positions) are passed in, so the decisions are tested in Node with fakes
// (fiducialBatch.test.js) and the store (stores/images/fiducials.js) only wires the
// workers.
//
// The steps, in order:
//  1. suspects: batch consensus across scans and each scan's opposite-pair shape
//     check (fiducialConsensus.js), over one unfiltered snapshot;
//  2. donors: per slot, the most confident detection that is no suspect, and every
//     unsuspected position of that slot in raster-relative coordinates;
//  3. templates cropped from the donors; each scan missing a slot is searched again
//     at the batch-median raster-relative position with them;
//  4. suspects again, with the retry's marks in, and every suspect demoted to the
//     review queue with its reason (a batch disagreement wins over a shape break).
//
// A row is { id, name, out: { accepted, drafts, requested, frame, natW, natH } };
// the rows are changed in place and returned.

import { fiducialBatchConsensus, fiducialShapeCheck } from './fiducialConsensus.js'
import { detectionConfidence } from './fiducialDetection.js'
import { median } from '../stats.js'
import { pluralize } from '../textFormat.js'

// A retried mark is kept from this template score up; below it the slot stays empty.
export const RETRY_MIN_SCORE = 0.7
// The retry's search radius around the batch-median position, as a share of the
// scan's longer side.
export const RETRY_RADIUS_FRAC = 0.06

/** The two checks over one snapshot of the rows: { consensus, shape, keys } with keys `id|slot`. */
export function batchSuspects(rows) {
  const consensus = fiducialBatchConsensus(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      accepted: r.out.accepted || [],
      frame: r.out.frame,
      natW: r.out.natW,
      natH: r.out.natH,
    })),
  )
  const shape = rows.map((r) => ({ row: r, check: fiducialShapeCheck(r.out.accepted || []) }))
  const keys = new Set([
    ...consensus.outliers.map((o) => `${o.imageId}|${o.slot}`),
    ...shape.flatMap(({ row, check }) => check.outliers.map((o) => `${row.id}|${o.slot}`)),
  ])
  return { consensus, shape, keys }
}

/**
 * Per slot, the most confident detection that is not a suspect (the template donor),
 * and every unsuspected position of the slot as a share of its scan's size. A donor must
 * already agree with the batch and its own scan: a confident hit on a data-strip blob
 * would otherwise become the template every retry matches.
 * @returns {{ donors: Map<string, { row, d }>, normBySlot: Map<string, {x:number,y:number}[]> }}
 */
export function templateDonors(rows, suspectKeys) {
  const donors = new Map(),
    normBySlot = new Map()
  for (const row of rows)
    for (const d of row.out.accepted || []) {
      if (suspectKeys.has(`${row.id}|${d.slot}`)) continue
      if (!donors.has(d.slot) || d.confidence > donors.get(d.slot).d.confidence) donors.set(d.slot, { row, d })
      if (!normBySlot.has(d.slot)) normBySlot.set(d.slot, [])
      normBySlot.get(d.slot).push({ x: d.px / row.out.natW, y: d.py / row.out.natH })
    }
  return { donors, normBySlot }
}

/** Where to search a scan again: one prediction per template whose slot it lacks. */
export function retryPredictions(row, templates, normBySlot) {
  const have = new Set((row.out.accepted || []).map((d) => d.slot))
  return templates.flatMap((t) => {
    if (have.has(t.fidId)) return []
    const pts = normBySlot.get(t.fidId)
    if (!pts?.length) return []
    return [
      {
        fidId: t.fidId,
        px: median(pts.map((p) => p.x)) * row.out.natW,
        py: median(pts.map((p) => p.y)) * row.out.natH,
        radius: RETRY_RADIUS_FRAC * Math.max(row.out.natW, row.out.natH),
      },
    ]
  })
}

/** Keep the retry's hits from RETRY_MIN_SCORE up as template marks; a kept slot leaves the drafts. */
export function mergeRetry(row, results, family) {
  for (const d of results.filter((x) => x.score >= RETRY_MIN_SCORE)) {
    row.out.accepted.push({
      slot: d.fidId,
      px: d.px,
      py: d.py,
      family,
      source: 'template',
      confidence: detectionConfidence(d.score),
      score: d.score,
      peakMargin: null,
      reviewed: false,
    })
    row.out.drafts = (row.out.drafts || []).filter((x) => x.slot !== d.fidId)
  }
}

/**
 * Demote every suspect of the final snapshot to the drafts, with its reason
 * ('batch-outlier' wins over 'shape-inconsistent'). Logs what it judged.
 */
export function demoteSuspects(rows, { consensus, shape }, onLog) {
  for (const s of consensus.perSlot) {
    if (!s.checked) {
      onLog?.(`Batch consensus: ${s.slot} skipped — only ${pluralize(s.n, 'image')}`, 'debug')
      continue
    }
    onLog?.(
      `Batch consensus (${consensus.basis}-relative): ${s.slot} over ${pluralize(s.n, 'image')}, ` +
        `spread ${(s.spreadFrac * 100).toFixed(2)}% of frame width, tolerance ${(s.tolFrac * 100).toFixed(2)}%`,
      'debug',
    )
  }
  // slot → reason, per image. Batch disagreement wins the label when both fire.
  const dropById = new Map()
  const drop = (id, slot, reason) => {
    if (!dropById.has(id)) dropById.set(id, new Map())
    if (!dropById.get(id).has(slot)) dropById.get(id).set(slot, reason)
  }
  for (const o of consensus.outliers) {
    drop(o.imageId, o.slot, 'batch-outlier')
    onLog?.(
      `${o.imageName ?? o.imageId}: ${o.slot} disagrees with the batch — ` +
        `${o.distPx.toFixed(1)} px from the batch position (tolerance ${o.tolPx.toFixed(1)} px); sent to review`,
      'warn',
    )
  }
  for (const { row, check } of shape) {
    if (!check.checked) continue
    onLog?.(
      `${row.name}: opposite-mark centres agree within ${check.centreSpreadPx.toFixed(1)} px ` +
        `(tolerance ${check.tolPx.toFixed(1)} px)`,
      'debug',
    )
    if (!check.outliers.length) continue
    for (const o of check.outliers) drop(row.id, o.slot, 'shape-inconsistent')
    onLog?.(
      `${row.name}: ${[...new Set(check.outliers.map((o) => o.slot))].join(', ')} break the layout's symmetry — ` +
        `opposite-mark centres ${check.outliers[0].distPx.toFixed(1)} px apart (tolerance ${check.tolPx.toFixed(1)} px); sent to review`,
      'warn',
    )
  }
  for (const row of rows) {
    const reasons = dropById.get(row.id)
    if (!reasons) continue
    row.out.drafts = [
      ...(row.out.drafts || []),
      ...(row.out.accepted || [])
        .filter((d) => reasons.has(d.slot))
        .map((d) => ({ ...d, reason: reasons.get(d.slot) })),
    ]
    row.out.accepted = (row.out.accepted || []).filter((d) => !reasons.has(d.slot))
  }
}

/**
 * Steps 1–4 over a flight's rows. Resolves to the rows, or null once `cancelled()` is
 * true (checked before each image read).
 * @param {object[]} rows
 * @param {object} io
 * @param {(row, donor) => Promise<object[]>} io.cropTemplates  templates ({ fidId, … }) from one donor
 * @param {(row, templates, predictions) => Promise<{fidId,px,py,score}[]>} io.retry  template matches
 * @param {string} io.family     the mark type the retried marks are recorded as
 * @param {() => boolean} [io.cancelled]
 * @param {(message: string, level: string) => void} [io.onLog]
 */
export async function refineSpotBatch(rows, { cropTemplates, retry, family, cancelled = () => false, onLog }) {
  const { donors, normBySlot } = templateDonors(rows, batchSuspects(rows).keys)
  const templates = []
  for (const { row, d } of donors.values()) {
    if (cancelled()) return null
    try {
      templates.push(...(await cropTemplates(row, d)))
    } catch (err) {
      onLog?.(`${row.name}: donor crop failed: ${err.message}`, 'warn')
    }
  }
  if (templates.length)
    for (const row of rows) {
      if (cancelled()) return null
      if ((row.out.accepted?.length ?? 0) >= (row.out.requested ?? 0)) continue
      const predictions = retryPredictions(row, templates, normBySlot)
      if (!predictions.length) continue
      try {
        mergeRetry(row, await retry(row, templates, predictions), family)
      } catch (err) {
        onLog?.(`${row.name}: anonymous template retry failed: ${err.message}`, 'warn')
      }
    }
  demoteSuspects(rows, batchSuspects(rows), onLog)
  return rows
}
