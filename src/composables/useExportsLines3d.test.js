// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import initRecon from '../wasm/reconstruction/reconstruction.js'
import { loadGeoid } from '../core/verticalDatum.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useVectors3dStore } from '../stores/useVectors3dStore.js'
import { useLog } from './useLog.js'

// Export ▸ 3D Lines (useExports.js lines3dForExport): the frame the vertices are written in,
// and the heights beside longitudes and latitudes.
const files = vi.hoisted(() => [])
vi.mock('../utils/download.js', () => ({ downloadBlob: (name, data) => files.push({ name, data }) }))
const { useExports } = await import('./useExports.js')

beforeAll(async () => {
  const local = (path) => readFile(new URL(path, import.meta.url))
  await initRecon({ module_or_path: await local('../wasm/reconstruction/reconstruction_bg.wasm') })
  const egm96 = await local('../../public/geoid/egm96-15.i16.z')
  await loadGeoid('geoid:EGM96', { fetchImpl: async () => new Response(egm96) })
})

const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
const AT = { a: 0, b: 1 }
const RIDGE = [
  [0, 0, 5],
  [1, 0, 4],
]
const mark = (id, [x, y, z]) => ({
  imageId: id,
  px: (K.fx * (x - AT[id])) / z + K.cx + 0.5,
  py: (K.fy * y) / z + K.cy + 0.5,
})

let store
beforeEach(() => {
  setActivePinia(createPinia())
  files.length = 0
  useImagesStore().images = Object.keys(AT).map((id) => ({
    id,
    uuid: `u-${id}`,
    name: `${id}.jpg`,
    meta: { width: 1000, height: 800 },
  }))
  const cameras = new Map(Object.keys(AT).map((id) => [`u-${id}`, { R: I, t: [-AT[id], 0, 0], K }]))
  useReconstructionStore().clouds = [{ id: 's', kind: 'sparse', name: 'Sparse', cameras, points: [] }]
  store = useVectors3dStore()
  const line = store.addLine({ name: 'Ridge' })
  for (const P of RIDGE) {
    const v = store.setMark(line, null, mark('a', P))
    store.setMark(line, v, mark('b', P))
  }
  // A line seen in one photo only.
  store.setMark(store.addLine({ name: 'Half' }), null, mark('a', RIDGE[0]))
})

// On the central meridian of UTM 32N, 9° E, with the model's Z as the height above 100.
const georef = (verticalDatum) => ({
  source: 'georef',
  frameSpec: { scale: 1, R: I, t: [500000, 7000000, 100] },
  unit: 'm',
  crs: 'EPSG:32632',
  verticalDatum,
})
async function run(settings, frame) {
  const x = useExports({
    ...Object.fromEntries(['poses', 'sensors', 'images', 'clouds'].map((k) => [k, ref([])])),
    ...Object.fromEntries(
      ['matchStore', 'selectedCloud', 'mainSparseCloud', 'dem', 'ortho', 'georef', 'summary'].map((k) => [
        k,
        ref(null),
      ]),
    ),
    currentProjectName: ref('p'),
    currentCrs: ref('EPSG:32632'),
    effectiveFrameSpec: async () => frame,
  })
  await x.runExport('vectors', { fileName: '', coords: 'project', ...settings }, 'lines3d')
  return files.at(-1)
}
const logged = () => useLog().entries.value.map((e) => `${e.level}: ${e.message}`)

describe('exporting the 3D lines', () => {
  it('writes the project CRS with the heights as they are', async () => {
    const fc = JSON.parse((await run({ format: 'geojson' }, georef('geoid:EGM96'))).data)
    expect(fc.crs.properties.name).toBe('EPSG:32632')
    expect(fc.features).toHaveLength(1)
    fc.features[0].geometry.coordinates.forEach((c, i) => {
      expect(c[0]).toBeCloseTo(500000 + RIDGE[i][0], 4)
      expect(c[1]).toBeCloseTo(7000000, 4)
      expect(c[2]).toBeCloseTo(100 + RIDGE[i][2], 4)
    })
    expect(logged().some((l) => /^warn: 3D lines: left out 1 line /.test(l))).toBe(true)
  })

  it('writes ellipsoidal heights in WGS 84 GeoJSON, and heights above sea level in KML', async () => {
    const fc = JSON.parse((await run({ format: 'geojson', coords: 'wgs84' }, georef('geoid:EGM96'))).data)
    const [lon, lat, h] = fc.features[0].geometry.coordinates[0]
    expect(lon).toBeCloseTo(9, 6)
    expect(lat).toBeGreaterThan(63)
    // EGM96 lies some 40 m above the ellipsoid on the Norwegian coast.
    expect(h - 105).toBeGreaterThan(38)
    expect(h - 105).toBeLessThan(47)
    const kml = (await run({ format: 'kml' }, georef('ellipsoidal'))).data
    const height = Number(/<coordinates>\s*([\d.]+),([\d.]+),([\d.-]+)/.exec(kml)[3])
    expect(105 - height).toBeCloseTo(h - 105, 2)
  })

  it('says so when the heights cannot be converted, and keeps them', async () => {
    const fc = JSON.parse((await run({ format: 'geojson', coords: 'wgs84' }, georef('unknown'))).data)
    expect(fc.features[0].geometry.coordinates[0][2]).toBeCloseTo(105, 4)
    expect(logged().some((l) => /^warn: 3D lines: heights kept as they are/.test(l))).toBe(true)
  })

  it("writes the model's own coordinates without a georeference", async () => {
    const fc = JSON.parse((await run({ format: 'geojson' }, null)).data)
    expect(fc.crs).toBeUndefined()
    fc.features[0].geometry.coordinates.forEach((c, i) => c.forEach((v, k) => expect(v).toBeCloseTo(RIDGE[i][k], 4)))
  })
})
