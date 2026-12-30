// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/film: the fiducial marks of film scans, found as Detect
// Fiducials finds them, and a film camera made from them when there is no certificate.
// reconstruct() takes both (camera.film and an image's fiducials).
import { estimateDetectionFrame, FIDUCIAL_DETECTION_TUNING } from '../../../src/core/sfm/fiducialDetection.js'
import { grayFromRgba } from '../../../src/core/sfm/fiducialDetect.js'
import { detectScanFiducials, paddedCrop } from '../../../src/core/sfm/fiducialAuto.js'
import { refineAutoBatch } from '../../../src/core/sfm/fiducialAutoBatch.js'
import { markPatch, searchExemplar } from '../../../src/core/sfm/fiducialFlight.js'
import { estimateBatchFiducialLayout } from '../../../src/core/sfm/fiducialCalibration.js'
import { slotsForPositions } from '../../../src/core/sfm/fiducialModel.js'
import { centreToMarkPx, markToCentrePx } from '../../../src/core/sfm/pixelConvention.js'
import { shrink } from './photos.js'

const POSITIONS = ['corners', 'sides', 'corners+sides']

// A window of the scan in grey, kept inside it (as workers/ops/detectBitmaps.js cropGray).
function cropGray({ data, width, height }, x0, y0, w, h) {
  const cw = Math.min(w, width),
    ch = Math.min(h, height)
  const originX = Math.max(0, Math.min(width - cw, Math.round(x0))),
    originY = Math.max(0, Math.min(height - ch, Math.round(y0)))
  const rgba = new Uint8ClampedArray(4 * cw * ch)
  for (let y = 0; y < ch; y++) {
    const from = 4 * ((originY + y) * width + originX)
    rgba.set(data.subarray(from, from + 4 * cw), 4 * y * cw)
  }
  return { ...grayFromRgba(rgba, cw, ch), originX, originY }
}

// The scans are read three times; the last one read is kept.
function reader(scans) {
  let last = null
  return async (i) => {
    const s = scans[i]
    if (last?.i !== i) last = { i, photo: await (s.load ? s.load() : s) }
    const { data, width, height } = last.photo ?? {}
    if (!(width > 0 && height > 0) || !ArrayBuffer.isView(data) || data.byteLength !== 4 * width * height)
      throw new TypeError(`The scan "${s.id}" needs { data, width, height }: RGBA pixels, as ImageData holds them`)
    const photo = { data, width, height }
    return {
      photo,
      crop: (x0, y0, w, h) => paddedCrop((a, b, c, d) => cropGray(photo, a, b, c, d), x0, y0, w, h),
    }
  }
}

function firstPass({ photo, crop }, positions) {
  const { width: natW, height: natH } = photo
  const scale = Math.min(1, FIDUCIAL_DETECTION_TUNING.maxDim / Math.max(natW, natH))
  const w = Math.round(natW * scale),
    h = Math.round(natH * scale)
  const coarse = grayFromRgba(shrink(photo, w, h), w, h)
  const { marks, requested } = detectScanFiducials({ coarse, scale, natW, natH, crop }, { positions })
  const f = estimateDetectionFrame(coarse)
  const frame = Object.fromEntries(['left', 'right', 'top', 'bottom'].map((side) => [side, f[side] / scale]))
  return { marks, requested, frame, natW, natH, accepted: [], drafts: [] }
}

const asMark = (d) => ({ name: d.slot, x: markToCentrePx(d.px), y: markToCentrePx(d.py) })

/** The fiducial marks of one camera's scans, all scans together: what one shows badly the others show how to find. */
export async function findFiducials(scans, { positions = 'corners+sides', onProgress, onLog } = {}) {
  if (!Array.isArray(scans) || !scans.length) throw new TypeError('findFiducials needs a list of scans')
  if (!POSITIONS.includes(positions)) throw new RangeError(`positions is ${POSITIONS.join(', ')}`)
  const read = reader(scans)
  const slots = slotsForPositions(positions)
  const total = 3 * scans.length
  let done = 0
  const step = () => onProgress?.({ fraction: Math.min(1, ++done / total) })
  const rows = []
  for (const [i, s] of scans.entries()) {
    rows.push({ id: s.id, name: String(s.id), out: firstPass(await read(i), positions) })
    step()
  }
  await refineAutoBatch(rows, {
    slots,
    kept: scans.map((s) =>
      (s.marks ?? []).map((m) => ({
        slot: m.name,
        px: centreToMarkPx(m.x),
        py: centreToMarkPx(m.y),
        source: 'manual',
      })),
    ),
    readPatches: async (i, points, h) => {
      const { crop } = await read(i)
      return points.map((p) => markPatch(crop, p.x, p.y, h))
    },
    search: async (i, items) => {
      const { crop } = await read(i)
      step()
      return items.map((it) => ({ slot: it.slot, ...searchExemplar(crop, it.exemplar, [it.px, it.py], it.radius) }))
    },
    onLog: (message, level = 'info') => onLog?.({ level, message }),
  })
  onProgress?.({ fraction: 1 })
  return rows.map(({ id, out }) => ({
    id,
    width: out.natW,
    height: out.natH,
    marks: out.accepted.map((d) => ({ ...asMark(d), score: d.score })),
    missing: out.drafts.map(asMark),
    frame: Object.fromEntries(
      ['left', 'top', 'right', 'bottom'].map((side) => [side, markToCentrePx(out.frame[side])]),
    ),
  }))
}

/** A mask for detect(), matching depth maps and texture: 1 for what lies outside the film's picture. */
export function frameMask({ width, height, frame }) {
  const mask = new Uint8Array(width * height).fill(1)
  const x0 = Math.max(0, Math.ceil(frame.left)),
    x1 = Math.min(width, Math.floor(frame.right) + 1)
  for (let y = Math.max(0, Math.ceil(frame.top)); y < Math.min(height, Math.floor(frame.bottom) + 1); y++)
    if (x1 > x0) mask.fill(0, y * width + x0, y * width + x1)
  return mask
}

/** `camera.film` from the marks of the scans themselves, for a camera without a certificate. */
export function filmFromScans(scans, { pixelSize, focal, principalPoint = [0, 0] } = {}) {
  if (!(pixelSize > 0)) throw new TypeError('filmFromScans needs pixelSize: the millimetres of film in one pixel')
  if (!(focal > 0)) throw new TypeError('filmFromScans needs focal: the focal length in millimetres')
  const layout = estimateBatchFiducialLayout(
    scans.map((s) => ({ fiducialDetections: s.marks.map((m) => ({ slot: m.name, px: m.x, py: m.y })) })),
    pixelSize,
  )
  if (!layout) throw new Error('The scans show fewer than three different marks')
  return { focal, principalPoint, marks: layout.marks.map(({ id, xMm, yMm }) => ({ name: id, x: xMm, y: yMm })) }
}
