// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  FIDUCIAL_ORIENTATIONS,
  orientSlot,
  batchSlot,
  bestFiducialOrientation,
  batchHandedness,
  similarityRms,
} from './fiducialOrientation.js'
import { rotatePoint90 } from './fiducialDetect.js'
import { CORNER_SLOTS, SIDE_SLOTS, classifyDetectionSlot, calibratedFiducialPairs } from './fiducialModel.js'
import { applyFiducialFrames } from './ingest.js'
import { applyFiducialTransform, validateFiducialCalibration } from './fiducialCalibration.js'
import { batchFiducialOrientations, scanOrientations } from './fiducialOrientation.js'

const ALL = [...CORNER_SLOTS, ...SIDE_SLOTS]

// A certificate whose layout does not map onto itself: side marks off centre, by
// different amounts (y up, as certificates are).
const ASYM = {
  'corner-tl': [-106, 106],
  'corner-tr': [106, 106],
  'corner-br': [106, -106],
  'corner-bl': [-106, -106],
  'side-top': [6, 110],
  'side-right': [110, -9],
  'side-bottom': [-3, -110],
  'side-left': [-110, 14],
}
const SQUARE = Object.fromEntries(CORNER_SLOTS.map((s) => [s, ASYM[s]]))

function calOf(layout) {
  const slots = Object.keys(layout)
  return {
    slotMap: Object.fromEntries(slots.map((s, i) => [s, `F${i + 1}`])),
    marks: slots.map((s, i) => ({ id: `F${i + 1}`, xMm: layout[s][0], yMm: layout[s][1] })),
  }
}

// One scan of the batch: the frame upright at 0.02 mm a pixel (y down), turned a little,
// then mirrored and turned by quarter-turns as `orientation` says, with each detection
// named by where it lands, as detection names it.
function scan(layout, orientation, { noisePx = 0, seed = 1 } = {}) {
  const W = 12000,
    H = 11600
  let r = seed
  const noise = () => {
    r = (r * 16807) % 2147483647
    return (r / 2147483647 - 0.5) * 2 * noisePx
  }
  const th = 0.004
  return Object.values(layout).map(([x, y]) => {
    let px = W / 2 + (Math.cos(th) * x - Math.sin(th) * y) / 0.02
    let py = H / 2 - (Math.sin(th) * x + Math.cos(th) * y) / 0.02
    if (orientation.mirrored) px = W - 1 - px
    const p = rotatePoint90(px, py, orientation.rotationK, W, H)
    const [w, h] = orientation.rotationK % 2 ? [H, W] : [W, H]
    const at = { x: p.x + noise(), y: p.y + noise() }
    return { slot: classifyDetectionSlot(at.x, at.y, w, h, ALL), px: at.x, py: at.y }
  })
}

describe('fiducial slots on a turned or mirrored scan', () => {
  it('batchSlot undoes orientSlot, and a half-turn swaps opposite slots', () => {
    for (const o of FIDUCIAL_ORIENTATIONS) for (const s of ALL) expect(batchSlot(orientSlot(s, o), o)).toBe(s)
    expect(orientSlot('corner-tl', { rotationK: 2 })).toBe('corner-br')
    expect(orientSlot('side-left', { rotationK: 1 })).toBe('side-top')
    expect(orientSlot('corner-tl', { rotationK: 0, mirrored: true })).toBe('corner-tr')
    expect(orientSlot('custom-3', { rotationK: 2 })).toBe('custom-3')
  })

  it('names the slots as the scan geometry does', () => {
    // Detection names a mark by where it lands; orientSlot must agree for all eight.
    for (const o of FIDUCIAL_ORIENTATIONS) {
      const dets = scan(ASYM, o)
      Object.keys(ASYM).forEach((s, i) => expect(dets[i].slot, JSON.stringify(o)).toBe(orientSlot(s, o)))
    }
  })

  it('finds each of the eight orientations from an asymmetric layout, with noise', () => {
    const cal = calOf(ASYM)
    const sign = batchHandedness([scan(ASYM, { rotationK: 0 })], cal)
    expect(sign).toBe(-1) // y up on the certificate, y down in the scan: a reflection
    for (const o of FIDUCIAL_ORIENTATIONS) {
      const dets = scan(ASYM, o, { noisePx: 0.1, seed: 7 + o.rotationK })
      const r = bestFiducialOrientation(dets, cal, { sign })
      expect(r.orientation, JSON.stringify(o)).toEqual(o)
      expect(r.decided).toBe(true)
      expect(r.source).toBe('layout')
      // Read through it, the scan pairs with the certificate as an upright one does.
      const pairs = calibratedFiducialPairs(
        { fiducialDetections: dets, fiducialOrientation: r.orientation },
        {
          fiducialCalibration: cal,
        },
      )
      expect(pairs).toHaveLength(8)
      const mmPairs = pairs.map((p) => ({ px: p.px, py: p.py, xMm: p.xMm, yMm: p.yMm }))
      expect(similarityRms(mmPairs, o.mirrored ? 1 : -1)).toBeLessThan(0.01)
    }
  })

  it('without an orientation, a half-turned scan pairs every mark wrongly', () => {
    const cal = calOf(ASYM)
    const dets = scan(ASYM, { rotationK: 2 })
    const pairs = calibratedFiducialPairs({ fiducialDetections: dets }, { fiducialCalibration: cal })
    expect(similarityRms(pairs, -1)).toBeGreaterThan(1)
  })

  it('a layout that maps onto itself is decided by the rotation probe, else taken as unturned', () => {
    const cal = calOf(SQUARE)
    const dets = scan(SQUARE, { rotationK: 2 })
    const plain = bestFiducialOrientation(dets, cal, { sign: -1 })
    expect(plain.decided).toBe(false)
    expect(plain.source).toBe('unturned')
    expect(plain.orientation).toEqual({ rotationK: 0, mirrored: false })
    expect(plain.tied.length).toBeGreaterThan(1)
    const probed = bestFiducialOrientation(dets, cal, { sign: -1, hint: { rotationK: 2 } })
    expect(probed.orientation).toEqual({ rotationK: 2, mirrored: false })
    expect(probed.source).toBe('hint')
    // Every reading of a square fits alike, mirrored ones too (with the handedness
    // reversed), so all eight tie.
    expect(plain.tied).toHaveLength(8)
  })

  it("the batch's handedness is the majority's, so a mirrored scan stands out", () => {
    const cal = calOf(ASYM)
    const batch = [0, 0, 0, 2].map((k) => scan(ASYM, { rotationK: k }))
    batch.push(scan(ASYM, { rotationK: 0, mirrored: true }))
    expect(batchHandedness(batch, cal)).toBe(-1)
    const r = bestFiducialOrientation(batch[4], cal, { sign: -1 })
    expect(r.orientation).toEqual({ rotationK: 0, mirrored: true })
  })

  it('needs three paired marks', () => {
    const cal = calOf(ASYM)
    const r = bestFiducialOrientation(scan(ASYM, { rotationK: 0 }).slice(0, 2), cal)
    expect(r.source).toBe('none')
    expect(r.rmsMm).toBeNull()
  })
})

describe('a batch with turned and mirrored scans at ingest', () => {
  const cal = { ...calOf(ASYM), focalMm: 152, ppxMm: 0, ppyMm: 0, transform: 'affine' }
  const layout = Object.values(ASYM)
  const truth = [
    { rotationK: 0 },
    { rotationK: 0 },
    { rotationK: 2 },
    { rotationK: 0, mirrored: true },
    { rotationK: 1 },
  ]
  const imgs = truth.map((o, i) => ({
    uuid: `u${i}`,
    name: `scan${i}.tif`,
    sensorId: 's1',
    sensor: { kind: 'film', label: 'RC10', fiducialCalibration: cal },
    fiducialDetections: scan(ASYM, { mirrored: false, ...o }, { noisePx: 0.05, seed: 3 + i }),
  }))

  it('finds the scans that lay other than the slot map assumes', () => {
    const turned = batchFiducialOrientations(
      imgs.map((img) => ({ ...img, id: img.uuid })),
      cal,
    )
    expect([...turned.keys()].sort()).toEqual(['u2', 'u3', 'u4'])
    expect(turned.get('u2').orientation).toEqual({ rotationK: 2, mirrored: false })
    expect(turned.get('u3').orientation).toEqual({ rotationK: 0, mirrored: true })
    // An orientation the scan already has is kept.
    const kept = batchFiducialOrientations(
      imgs.map((img, i) => ({ ...img, id: img.uuid, fiducialOrientation: i === 2 ? { rotationK: 0 } : undefined })),
      cal,
    )
    expect(kept.has('u2')).toBe(false)
  })

  it("fits every scan's marks onto the certificate", () => {
    const lines = []
    const tf = applyFiducialFrames({ imgs: imgs.map((i) => ({ ...i })), gcps: [], log: (m, l) => lines.push([l, m]) })
    expect(tf.size).toBe(5)
    for (const [i, img] of imgs.entries()) {
      const { A, transform } = tf.get(img.uuid)
      const toMm = (x, y) =>
        transform
          ? applyFiducialTransform({ x, y }, transform)
          : { x: A[0] * x + A[1] * y + A[2], y: A[3] * x + A[4] * y + A[5] }
      // Each detection, read in the scan's true orientation, lands on its mark's mm.
      for (const [k, d] of img.fiducialDetections.entries()) {
        const [x, y] = layout[k]
        const px = d.px - 0.5,
          py = d.py - 0.5 // marks are pixel edges; the fit is on pixel centres
        const mm = toMm(px, py)
        expect(Math.hypot(mm.x - x, mm.y - y), `scan ${i}, mark ${k}`).toBeLessThan(0.01)
      }
    }
    expect(lines.some(([l, m]) => l === 'info' && /3 film scans of RC10 lay turned or mirrored/.test(m))).toBe(true)
    expect(lines.some(([l]) => l === 'warn')).toBe(false)
  })

  it('the calibration report reads turned scans as the run does', () => {
    const v = validateFiducialCalibration(
      imgs.map((img) => ({ ...img, id: img.uuid })),
      cal,
    )
    expect(v.failed).toBe(0)
    // Noise of 0.05 px at 0.02 mm a pixel: every scan fits to a few µm, turned or not.
    for (const r of v.perImage) expect(r.fit.rmsUm, r.name).toBeLessThan(5)
  })

  it('finds the turned scans per sensor, each batch on its own', () => {
    const other = { kind: 'film', fiducialCalibration: cal }
    const all = [
      ...imgs.map((img) => ({ ...img, id: img.uuid })),
      // A digital photo and a scan of another film camera, upright.
      { id: 'd1', sensorId: 'cam', fiducialDetections: [] },
      { id: 'o1', sensorId: 's2', fiducialDetections: scan(ASYM, { rotationK: 0 }) },
    ]
    const sensors = { s1: imgs[0].sensor, s2: other, cam: { kind: 'frame' } }
    const turned = scanOrientations(all, (img) => sensors[img.sensorId])
    expect([...turned.keys()].sort()).toEqual(['u2', 'u3', 'u4'])
    expect(turned.get('u4')).toEqual({ rotationK: 1, mirrored: false })
  })
})
