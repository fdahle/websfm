// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { it, expect, vi } from 'vitest'
import { ref } from 'vue'
import proj4 from 'proj4'
import { createFrameResolver } from './frames.js'
import { frameFromSimilarity } from '../../core/products/georef.js'

it('keeps native foot coordinates while resolving physical scale in metres', async () => {
  proj4.defs('TEST:feet', '+proj=utm +zone=32 +datum=WGS84 +units=us-ft')
  const g = {
    crs: 'TEST:feet',
    sim: {
      scale: 10,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    },
  }
  const validGeoref = ref(g)
  const resolver = createFrameResolver({
    mainSparseCloud: ref({ id: 'c', createdAt: 1 }),
    validGeoref,
    currentCrs: () => 'TEST:feet',
    georeference: vi.fn(),
    scaleFit: ref(null),
    scaleFitStatus: () => ({ valid: false }),
    log: vi.fn(),
  })
  const resolved = await resolver.effectiveFrameSpec()
  expect(resolved.unit).toBe('US-ft')
  expect(resolved.scale).toBeCloseTo((10 * 1200) / 3937, 12)
  const spec = resolved.frameSpec
  const frame = frameFromSimilarity(spec, spec.crs, spec)
  expect(frame.fromSfm([1, 0, 0])).toEqual([10, 0, 0])
  expect(frame.unit).toBe('US-ft')
  const local = await resolver.effectiveFrameSpec({ crs: 'local' })
  expect(local.unit).toBe('m')
  expect(local.frameSpec.scale).toBeCloseTo(resolved.scale)
  const product = { frameStamp: resolver.frameStampOf(resolved) }
  expect(resolver.productFrameStatus(product).stale).toBe(false)
  validGeoref.value = null
  expect(resolver.productFrameStatus(product).stale).toBe(true)
})

it('puts a user orientation on the local frame, and lets a georeference outrank it', async () => {
  const basis = { origin: [1, 2, 3], east: [1, 0, 0], north: [0, 0, -1], up: [0, 1, 0] }
  const validGeoref = ref(null)
  const resolver = createFrameResolver({
    mainSparseCloud: ref({ id: 'c', createdAt: 1 }),
    validGeoref,
    currentCrs: () => 'EPSG:32632',
    georeference: vi.fn(),
    scaleFit: ref(null),
    scaleFitStatus: () => ({ valid: false }),
    log: vi.fn(),
    orientationBasis: () => basis,
  })
  const local = await resolver.effectiveFrameSpec()
  expect(local.frameSpec).toMatchObject({ kind: 'local', ...basis })
  expect(resolver.currentFrameSignature.value.frameKey).toContain('"up":[0,1,0]')
  validGeoref.value = {
    crs: 'EPSG:32632',
    sim: {
      scale: 1,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    },
  }
  proj4.defs('EPSG:32632', '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs')
  const geo = await resolver.effectiveFrameSpec()
  expect(geo.frameSpec.kind).toBe('similarity')
  expect(geo.frameSpec.east).toBeUndefined()
})

it('returns a frame spec the worker can clone, though it is spread from reactive state', async () => {
  // A ref makes the georef's nested sim.R / sim.t (and the orientation basis
  // arrays) proxies; a shallow spread leaves them in the spec, and postMessage
  // throws "could not be cloned".
  proj4.defs('EPSG:32632', '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs')
  const validGeoref = ref({
    crs: 'EPSG:32632',
    sim: {
      scale: 2,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [5, 6, 7],
      local: { origin: [1, 2, 3] },
    },
  })
  const orientation = ref({ origin: [1, 2, 3], east: [1, 0, 0], north: [0, 0, -1], up: [0, 1, 0] })
  const resolver = createFrameResolver({
    mainSparseCloud: ref({ id: 'c', createdAt: 1 }),
    validGeoref,
    currentCrs: () => 'EPSG:32632',
    georeference: vi.fn(),
    scaleFit: ref(null),
    scaleFitStatus: () => ({ valid: false }),
    log: vi.fn(),
    orientationBasis: () => orientation.value,
  })
  const geo = await resolver.effectiveFrameSpec()
  expect(structuredClone(geo.frameSpec)).toEqual(geo.frameSpec)
  expect(geo.frameSpec).toMatchObject({
    kind: 'similarity',
    R: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    t: [5, 6, 7],
  })
  validGeoref.value = null
  const local = await resolver.effectiveFrameSpec()
  expect(structuredClone(local.frameSpec)).toEqual(local.frameSpec)
})

it('knows a product built in the fit a co-registration has since moved', async () => {
  proj4.defs('EPSG:32632', '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs')
  const I = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  const fit = { scale: 2, R: I, t: [0, 0, 0] }
  const validGeoref = ref({ crs: 'EPSG:32632', sim: fit })
  const resolver = createFrameResolver({
    mainSparseCloud: ref({ id: 'c', createdAt: 1 }),
    validGeoref,
    currentCrs: () => 'EPSG:32632',
    georeference: vi.fn(),
    scaleFit: ref(null),
    scaleFitStatus: () => ({ valid: false }),
    log: vi.fn(),
  })
  const inFit = { frameStamp: resolver.frameStampOf(await resolver.effectiveFrameSpec()) }
  expect(resolver.builtInFit(inFit)).toBe(false) // nothing moved it: not stale either
  // Co-registered: the georeference moves, its fit is kept as fitSim.
  validGeoref.value = { crs: 'EPSG:32632', sim: { ...fit, t: [1, 2, 3] }, fitSim: fit, coregistered: true }
  expect(resolver.productFrameStatus(inFit).stale).toBe(true)
  expect(resolver.builtInFit(inFit)).toBe(true)
  const inMoved = { frameStamp: resolver.frameStampOf(await resolver.effectiveFrameSpec()) }
  expect(resolver.productFrameStatus(inMoved).stale).toBe(false)
  expect(resolver.builtInFit(inMoved)).toBe(false)
  // Refitted since (new control): the old product is in neither.
  validGeoref.value = { crs: 'EPSG:32632', sim: { ...fit, scale: 3, t: [1, 2, 3] }, fitSim: { ...fit, scale: 3 } }
  expect(resolver.builtInFit(inFit)).toBe(false)
})
