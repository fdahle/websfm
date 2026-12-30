// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeEach, expect, it, vi } from 'vitest'
import { createImageFiducials } from './fiducials.js'
import {
  detectFiducialSpots,
  detectFiducialsAuto,
  fiducialPatches,
  fiducialSearch,
  prepareFiducialTemplates,
} from '../../workers/computeClient.js'
import { buildBorderMask } from '../../utils/maskCanvas.js'

// The detectors and the mask raster are faked; consensus, the flight stage and the
// commit are real. The spot detector's tests name a non-generic type (right angle):
// generic marks take the automatic path, tested at the end.
// POOL_SIZE 1 keeps the run serial, so "cancelled after image N" is deterministic.
vi.mock('../../workers/computeClient.js', () => ({
  POOL_SIZE: 1,
  detectFiducialSpots: vi.fn(),
  prepareFiducialTemplates: vi.fn(),
  detectFiducials: vi.fn(),
  detectFiducialsAuto: vi.fn(),
  fiducialPatches: vi.fn(),
  fiducialSearch: vi.fn(),
}))
vi.mock('../../utils/maskCanvas.js', () => ({ buildBorderMask: vi.fn() }))

const SENSOR = { id: 's1' }
const spot = () => ({
  accepted: [{ slot: 'corner-tl', px: 10, py: 12, family: 'generic', source: 'shape', confidence: 0.9 }],
  drafts: [{ slot: 'corner-br', px: 90, py: 88, family: 'generic', confidence: 0.3, reason: 'weak-peak' }],
  requested: 1,
  frame: { left: 2, top: 2, right: 97, bottom: 97, confidence: 0.5 },
  natW: 100,
  natH: 100,
  ms: 1,
})

function setup(n = 3) {
  const images = {
    value: Array.from({ length: n }, (_, i) => ({
      id: `i${i}`,
      name: `${i}.tif`,
      url: `blob:${i}`,
      sensorId: SENSOR.id,
      meta: { width: 100, height: 100 },
    })),
  }
  const deps = {
    images,
    imageById: (id) => images.value.find((img) => img.id === id),
    isPersisting: () => true,
    log: vi.fn(),
    save: vi.fn(),
    updateMask: vi.fn(),
    whenComputeReady: vi.fn(async () => {}),
  }
  return { images, deps, api: createImageFiducials(deps) }
}

beforeEach(() => {
  vi.resetAllMocks()
  detectFiducialSpots.mockImplementation(async () => spot())
  prepareFiducialTemplates.mockResolvedValue({ templates: [] })
  buildBorderMask.mockImplementation(async () => new Blob(['mask']))
})

it('stores detections and masks and saves when the run is not cancelled', async () => {
  const { images, deps, api } = setup()
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { family: 'right-angle', generateMasks: true },
    shouldCancel: () => false,
  })
  expect(out.cancelled).toBeUndefined()
  expect(out.applied).toBe(3)
  expect(out.masksGenerated).toBe(3)
  expect(out.drafts).toHaveLength(3)
  expect(images.value.every((img) => img.fiducialDetections?.length === 1)).toBe(true)
  expect(deps.updateMask).toHaveBeenCalledTimes(3)
  expect(deps.save).toHaveBeenCalled()
})

it('starts no further image and writes nothing once cancelled between images', async () => {
  const { images, deps, api } = setup(4)
  let cancel = false
  const onProgress = vi.fn((done) => {
    if (done === 1) cancel = true
  })
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { family: 'right-angle', generateMasks: true },
    onProgress,
    shouldCancel: () => cancel,
  })
  expect(out).toMatchObject({ cancelled: true, perImage: [], drafts: [], applied: 0, masksGenerated: 0 })
  expect(detectFiducialSpots).toHaveBeenCalledTimes(1)
  expect(onProgress).toHaveBeenCalledTimes(1)
  expect(images.value.some((img) => img.fiducialDetections?.length)).toBe(false)
  expect(deps.updateMask).not.toHaveBeenCalled()
  expect(deps.save).not.toHaveBeenCalled()
})

it('discards the result of an image that was in flight when the cancel came', async () => {
  const { images, deps, api } = setup(2)
  let cancel = false
  detectFiducialSpots.mockImplementation(async () => {
    cancel = true
    return spot()
  })
  const onProgress = vi.fn()
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { family: 'right-angle' },
    onProgress,
    shouldCancel: () => cancel,
  })
  expect(out.cancelled).toBe(true)
  // Not counted as done, and no next image pulled.
  expect(onProgress).not.toHaveBeenCalled()
  expect(detectFiducialSpots).toHaveBeenCalledTimes(1)
  expect(images.value.some((img) => img.fiducialDetections?.length)).toBe(false)
  expect(deps.save).not.toHaveBeenCalled()
})

// The masks are built before the commit, so a cancel while they are being built
// must not leave some images with new masks or detections.
it('writes nothing when cancelled while the frame masks are being built', async () => {
  const { images, deps, api } = setup(3)
  let cancel = false
  buildBorderMask.mockImplementation(async () => {
    cancel = true
    return new Blob(['mask'])
  })
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { family: 'right-angle', generateMasks: true },
    shouldCancel: () => cancel,
  })
  expect(out.cancelled).toBe(true)
  expect(buildBorderMask).toHaveBeenCalledTimes(1)
  expect(deps.updateMask).not.toHaveBeenCalled()
  expect(images.value.some((img) => img.fiducialDetections?.length)).toBe(false)
  expect(deps.save).not.toHaveBeenCalled()
})

// ── generic marks: the automatic path (first pass per scan, then the flight) ──
// Four corner marks of a 10000-px scan, each scan shifted a little on the platen.
const CORNERS = {
  'corner-tl': [1000, 1000],
  'corner-tr': [9000, 1000],
  'corner-br': [9000, 9000],
  'corner-bl': [1000, 9000],
}
const scanMarks = (dx, dy, drop = []) =>
  Object.fromEntries(
    Object.entries(CORNERS)
      .filter(([k]) => !drop.includes(k))
      .map(([k, [x, y]]) => [k, { x: x + dx, y: y + dy, q: 0.9 }]),
  )
function setupAuto(n = 3) {
  const t = setup(n)
  const shift = (url) => Number(String(url).slice(5)) * 3 // blob:<i>
  detectFiducialsAuto.mockImplementation(async (url) => ({
    marks: scanMarks(shift(url), -shift(url), url === 'blob:1' ? ['corner-br'] : []),
    requested: 4,
    frame: { left: 2, top: 2, right: 9997, bottom: 9997, confidence: 0.5 },
    natW: 10000,
    natH: 10000,
    ms: 1,
  }))
  fiducialPatches.mockImplementation(async (url, pts, h) =>
    pts.map(() => new Float32Array((2 * h + 1) ** 2).map((_, i) => i % 7)),
  )
  // The search finds each mark where the scan's shift puts it.
  fiducialSearch.mockImplementation(async (url, items) =>
    items.map((it) => ({
      slot: it.slot,
      x: CORNERS[it.slot][0] + shift(url),
      y: CORNERS[it.slot][1] - shift(url),
      score: 0.9,
    })),
  )
  return t
}

it("generic marks: stores the flight's marks on every scan, the one the first pass missed too", async () => {
  const { images, deps, api } = setupAuto(3)
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { family: 'generic', positions: 'corners' },
    shouldCancel: () => false,
  })
  expect(out.applied).toBe(12)
  expect(out.drafts).toHaveLength(0)
  const br = images.value[1].fiducialDetections.find((d) => d.slot === 'corner-br')
  expect([br.px, br.py]).toEqual([9003, 8997])
  expect(deps.save).toHaveBeenCalled()
  expect(deps.log.mock.calls.some(([, level]) => level === 'success')).toBe(true)
})

it('generic marks: a slot the search does not find goes to review at its layout position', async () => {
  const { api } = setupAuto(3)
  fiducialSearch.mockImplementation(async (url, items) =>
    items.map((it) => ({
      slot: it.slot,
      x: CORNERS[it.slot][0],
      y: CORNERS[it.slot][1],
      score: it.slot === 'corner-tr' ? 0.1 : 0.9,
    })),
  )
  detectFiducialsAuto.mockImplementation(async () => ({
    marks: scanMarks(0, 0),
    requested: 4,
    frame: null,
    natW: 10000,
    natH: 10000,
    ms: 1,
  }))
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { positions: 'corners' },
    shouldCancel: () => false,
  })
  expect(out.applied).toBe(9)
  expect(out.drafts.map((d) => [d.slot, d.reason])).toEqual([
    ['corner-tr', 'missing-slot'],
    ['corner-tr', 'missing-slot'],
    ['corner-tr', 'missing-slot'],
  ])
  expect(out.drafts[0]).toMatchObject({ px: 9000, py: 1000 })
})

it('generic marks: writes nothing once cancelled after the first pass', async () => {
  const { images, deps, api } = setupAuto(3)
  let cancel = false
  const out = await api.detectFiducialsForSensor({
    sensor: SENSOR,
    settings: { positions: 'corners' },
    onProgress: (done) => {
      if (done === 3) cancel = true
    },
    shouldCancel: () => cancel,
  })
  expect(out.cancelled).toBe(true)
  expect(fiducialSearch).not.toHaveBeenCalled()
  expect(images.value.some((img) => img.fiducialDetections?.length)).toBe(false)
  expect(deps.save).not.toHaveBeenCalled()
})

it('keeps the marks to review on the images, until accepted, rejected or replaced by the next run', async () => {
  const { images, deps, api } = setup(2)
  const run = () =>
    api.detectFiducialsForSensor({ sensor: SENSOR, settings: { family: 'right-angle' }, shouldCancel: () => false })
  await run()
  expect(images.value.map((img) => img.fiducialDrafts.map((d) => d.slot))).toEqual([['corner-br'], ['corner-br']])
  expect(images.value[0].fiducialDrafts[0]).not.toHaveProperty('imageId')

  // Rejecting drops it; the slot stays empty.
  expect(api.rejectFiducialDraft('i0', 'corner-br')).toBe(true)
  expect(images.value[0].fiducialDrafts).toEqual([])
  expect(images.value[0].fiducialDetections.map((d) => d.slot)).toEqual(['corner-tl'])
  expect(api.rejectFiducialDraft('i0', 'corner-br')).toBe(false)

  // Accepting makes it a reviewed mark, and logs the edit with its command.
  deps.log.mockClear()
  expect(api.acceptFiducialDraft('i1', 'corner-br')).toBe(true)
  const br = images.value[1].fiducialDetections.find((d) => d.slot === 'corner-br')
  expect(br).toMatchObject({ px: 90, py: 88, reviewed: true, source: 'shape-review' })
  expect(images.value[1].fiducialDrafts).toEqual([])
  expect(deps.log.mock.calls.at(-1)[3]).toEqual({ channel: 'activity', command: 'fiducial accept 1.tif corner-br' })

  // A new run replaces each image's drafts with its own.
  await run()
  expect(images.value.map((img) => img.fiducialDrafts.length)).toEqual([1, 0])
})

it('leaves no draft on a slot whose earlier mark the run does not overwrite', async () => {
  const { images, api } = setup(1)
  images.value[0].fiducialDetections = [{ slot: 'corner-br', px: 1, py: 1, reviewed: true }]
  await api.detectFiducialsForSensor({ sensor: SENSOR, settings: { family: 'right-angle' }, shouldCancel: () => false })
  expect(images.value[0].fiducialDrafts).toEqual([])
})

it('accepts every waiting mark at or above a confidence, and never a slot where nothing was found', () => {
  const { images, deps, api } = setup(2)
  images.value[0].fiducialDrafts = [
    { slot: 'corner-tl', px: 1, py: 1, confidence: 0.85, reason: 'two-peaks' },
    { slot: 'corner-tr', px: 2, py: 1, confidence: 0.6, reason: 'weak-peak' },
  ]
  images.value[1].fiducialDrafts = [
    { slot: 'corner-tl', px: 1, py: 1, confidence: 0.95, reason: 'missing-slot' },
    { slot: 'corner-bl', px: 1, py: 9, confidence: 0.8, reason: 'batch-outlier' },
  ]
  expect(api.acceptFiducialDraftsAbove(0.8)).toBe(2)
  expect(images.value[0].fiducialDetections.map((d) => d.slot)).toEqual(['corner-tl'])
  expect(images.value[0].fiducialDrafts.map((d) => d.slot)).toEqual(['corner-tr'])
  expect(images.value[1].fiducialDetections.map((d) => d.slot)).toEqual(['corner-bl'])
  expect(images.value[1].fiducialDrafts.map((d) => d.slot)).toEqual(['corner-tl'])
  expect(deps.log.mock.calls.at(-1)[3].command).toBe('fiducial accept-above 80')
  // Only the photos named.
  expect(api.acceptFiducialDraftsAbove(0.5, ['i1'])).toBe(0)
  expect(api.acceptFiducialDraftsAbove(0.5, ['i0'])).toBe(1)
  expect(deps.log.mock.calls.at(-1)[3].command).toBe('fiducial accept-above 50 0.tif')
})

it('drops a waiting draft when a mark is placed on its slot by hand', () => {
  const { images, api } = setup(1)
  images.value[0].fiducialDrafts = [{ slot: 'corner-tl', px: 1, py: 1, confidence: 0.5, reason: 'weak-peak' }]
  api.setFiducialDetection('i0', { slot: 'corner-tl', px: 3, py: 4 })
  expect(images.value[0].fiducialDrafts).toEqual([])
})

it('drops a waiting draft when a mark is imported on its slot', () => {
  const { images, api } = setup(1)
  images.value[0].fiducialDrafts = [
    { slot: 'corner-tl', px: 1, py: 1, confidence: 0.5, reason: 'weak-peak' },
    { slot: 'corner-br', px: 90, py: 90, confidence: 0.5, reason: 'weak-peak' },
  ]
  expect(api.addFiducialObservations([{ imageName: '0.tif', fidId: 'corner-tl', px: 3, py: 4 }])).toBe(1)
  expect(images.value[0].fiducialDrafts.map((d) => d.slot)).toEqual(['corner-br'])
})

it('keeps the waiting marks of a scan whose detection failed', async () => {
  const { images, api } = setup(2)
  const waiting = { slot: 'corner-tr', px: 80, py: 9, confidence: 0.4, reason: 'weak-peak' }
  images.value[0].fiducialDrafts = [{ ...waiting }]
  images.value[1].fiducialDrafts = [{ ...waiting }]
  detectFiducialSpots.mockImplementation(async (src) => {
    if (src === 'blob:0' || src?.url === 'blob:0') throw new Error('decode failed')
    return spot()
  })
  await api.detectFiducialsForSensor({ sensor: SENSOR, settings: { family: 'right-angle' }, shouldCancel: () => false })
  expect(images.value[0].fiducialDrafts).toEqual([waiting])
  expect(images.value[1].fiducialDrafts.map((d) => d.slot)).toEqual(['corner-br'])
})
