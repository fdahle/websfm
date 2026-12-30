// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The batch half of generic fiducial detection (marks found automatically): what runs
// once every scan of a flight has its first-pass marks (fiducialAuto.js). Pure
// orchestration: the two image reads the flight stage needs (patches at donor marks, an
// exemplar search near predicted positions) are passed in, so the decisions are tested
// in Node with fakes (fiducialAutoBatch.test.js) and the store (stores/images/fiducials.js)
// only runs the first pass and wires the workers.
//
// The steps, in order:
//  1. hand marks: a mark placed or accepted by hand stands in for the first pass on its
//     slot, as certain (q 1), so it leads its slot's exemplar donors and one scan marked
//     by hand seeds the layout of a flight the first pass can't place;
//  2. the flight stage (fiducialFlight.js runFlight): a common layout, an exemplar per
//     slot from the scans themselves, a search on every scan;
//  3. its marks become the scans' detections, the slots it could not find (where the
//     layout puts them) go to review as missing, and the film frame for background
//     masks is the rectangle through the marks. With no layout (no scan had three marks
//     that agree), the first pass's marks go to review instead.
//
// A row is { id, name, out: { accepted, drafts, requested, marks, natW, natH } } after
// the first pass (`marks`: { slot: { x, y, q } }); the rows are changed in place and
// returned, or null when cancelled.

import { runFlight } from './fiducialFlight.js'
import { detectionConfidence } from './fiducialDetection.js'
import { pluralize } from '../textFormat.js'

// The masks' frame sits this share of the scans' long side inside the marks.
export const FRAME_INSET_FRAC = 0.005

/** A flight mark as a stored detection of the generic family. */
export function genericDetection(slot, m, source, score) {
  return {
    slot,
    px: m.x,
    py: m.y,
    family: 'generic',
    source,
    confidence: detectionConfidence(score),
    score,
    reviewed: false,
  }
}

/**
 * Each scan's first-pass marks with its hand marks over them (on the slots asked for):
 * → { perScan: [{ marks }], byHand }. `kept[i]` is scan i's stored detections.
 */
export function withHandMarks(rows, kept, slots) {
  let byHand = 0
  const perScan = rows.map((r, i) => {
    const marks = { ...(r.out.marks ?? {}) }
    for (const d of kept[i] ?? [])
      if (slots.includes(d.slot) && (d.source === 'manual' || d.reviewed === true)) {
        marks[d.slot] = { x: d.px, y: d.py, q: 1 }
        byHand++
      }
    return { marks }
  })
  return { perScan, byHand }
}

/**
 * The film frame through a scan's marks, `inset` px inside, when they reach both a left
 * and a right side and both a top and a bottom; else null. Far better for a background
 * mask than the first edge seen from the scan's border, which takes in the film border
 * and its data strip.
 */
export function frameThroughMarks(marks, inset) {
  const hasX = marks.some((d) => /-(tl|bl|left)$/.test(d.slot)) && marks.some((d) => /-(tr|br|right)$/.test(d.slot))
  const hasY = marks.some((d) => /-(tl|tr|top)$/.test(d.slot)) && marks.some((d) => /-(bl|br|bottom)$/.test(d.slot))
  if (!hasX || !hasY) return null
  const xs = marks.map((d) => d.px),
    ys = marks.map((d) => d.py)
  return {
    left: Math.min(...xs) + inset,
    right: Math.max(...xs) - inset,
    top: Math.min(...ys) + inset,
    bottom: Math.max(...ys) - inset,
    confidence: 1,
  }
}

/**
 * Steps 1–3 over the rows of a first pass.
 * @param {object[]} rows   the first pass's rows (above)
 * @param {object} o
 * @param {string[]} o.slots           the slots asked for
 * @param {object[][]} [o.kept]        each scan's stored detections (its hand marks)
 * @param {number} [o.concurrency]     scans searched at a time
 * @param {Function} o.readPatches     (scan, [{ x, y }], h) → [Float32Array]
 * @param {Function} o.search          (scan, items) → [{ slot, x, y, score }]
 * @param {Function} [o.cancelled]     polled after the flight
 * @param {Function} [o.onLog]         (message, level)
 */
export async function refineAutoBatch(
  rows,
  { slots, kept = [], concurrency = 1, readPatches, search, cancelled = () => false, onLog },
) {
  const { perScan, byHand } = withHandMarks(rows, kept, slots)
  if (byHand)
    onLog?.(`Fiducial detection: ${pluralize(byHand, 'mark')} placed or accepted by hand join the flight`, 'info')
  const span = Math.max(...rows.map((r) => Math.max(r.out.natW || 0, r.out.natH || 0)))
  const flight = await runFlight({ perScan, slots, span, concurrency, readPatches, search })
  if (cancelled()) return null
  if (flight.error) {
    onLog?.(
      'Fiducial detection: no scan had three marks that agree, so there is no flight layout; ' +
        'the marks found go to review. Check Positions, or place three marks by hand on one scan',
      'warn',
    )
    for (const r of rows)
      r.out.drafts = Object.entries(r.out.marks ?? {}).map(([slot, m]) => ({
        ...genericDetection(slot, m, 'shape', m.q),
        reason: 'weak-peak',
      }))
    return rows
  }
  const fitted = flight.layout.fits.filter(Boolean).length
  onLog?.(
    `Fiducial layout: ${Object.keys(flight.layout.canon).length} marks, fitted on ${fitted} of ${pluralize(rows.length, 'scan')} ` +
      `(tolerance ${flight.layout.tol.toFixed(1)} px); exemplars from ` +
      Object.entries(flight.exemplars)
        .map(([slot, n]) => `${slot} ${n}`)
        .join(', '),
    'info',
  )
  let missingTotal = 0
  rows.forEach((r, i) => {
    r.out.accepted = Object.entries(flight.marks[i] ?? {}).map(([slot, m]) =>
      genericDetection(slot, m, 'template', m.score),
    )
    r.out.drafts = Object.entries(flight.missing[i] ?? {}).map(([slot, p]) => ({
      slot,
      px: p.px,
      py: p.py,
      family: 'generic',
      source: 'layout',
      confidence: 0,
      reviewed: false,
      reason: 'missing-slot',
    }))
    missingTotal += r.out.drafts.length
    const frame = frameThroughMarks(r.out.accepted, FRAME_INSET_FRAC * span)
    if (frame) r.out.frame = frame
  })
  if (missingTotal)
    onLog?.(
      `Fiducial detection: ${pluralize(missingTotal, 'mark')} not found where the flight's layout puts them; ` +
        'they are listed for review (place them by hand)',
      'warn',
    )
  return rows
}
