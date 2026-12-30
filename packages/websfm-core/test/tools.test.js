// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  alignCloud,
  cleanMesh,
  contoursToDxf,
  contoursToGeoJson,
  cropCloud,
  cropMesh,
  estimateNormals,
  filterCloud,
  measureDistances,
  measureMesh,
  mergeClouds,
  sampleMesh,
  smoothMesh,
  traceContourLines,
} from '../src/tools.js'
import { toWorld } from '../src/index.js'

// A hilly sheet on a 0.1 grid.
const hill = (x, y) => 0.3 * Math.sin(1.7 * x) + 0.2 * Math.cos(2.3 * y)
function sheet(n = 40) {
  const at = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) at.push([i / 10, j / 10, hill(i / 10, j / 10)])
  return { count: n * n, positions: Float32Array.from(at.flat()), colors: new Uint8Array(3 * n * n).fill(90) }
}
// A cube of side 2 around the origin, its corners shared, and a speck far away.
const corner = [-1, 1]
const cube = {
  positions: Float32Array.from(corner.flatMap((x) => corner.flatMap((y) => corner.flatMap((z) => [x, y, z])))),
  indices: Uint32Array.of(
    ...[0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1],
    ...[2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3],
  ),
}

describe('clouds', () => {
  it('filterCloud drops the points that stand alone, and thins', async () => {
    const own = sheet()
    const stray = Float32Array.of(2, 2, 9, 1, 3, -7)
    const cloud = {
      count: own.count + 2,
      positions: Float32Array.of(...own.positions, ...stray),
      colors: new Uint8Array(3 * (own.count + 2)),
      classes: new Uint8Array(own.count + 2).fill(2),
    }
    const out = await filterCloud(cloud)
    // The sheet's rim, with fewer neighbours, goes in part.
    expect(out.count).toBeGreaterThan(0.9 * own.count)
    expect(Math.max(...out.positions.filter((_, i) => i % 3 === 2))).toBeLessThan(1)
    expect(out.classes).toHaveLength(out.count)
    const thin = await filterCloud(own, { spacing: 0.4, strength: 'light' })
    expect(thin.count).toBeLessThan(own.count / 8)
  })

  it('cropCloud and mergeClouds take apart and put together', async () => {
    const own = sheet()
    const half = { min: [null, null, null], max: [1.95, null, null] }
    const [a, b] = [await cropCloud(own, half), await cropCloud(own, half, { outside: true })]
    expect([a.count, b.count]).toEqual([800, 800])
    expect(Math.max(...a.positions.filter((_, i) => i % 3 === 0))).toBeCloseTo(1.9)
    const both = await mergeClouds([a, b])
    expect(both.count).toBe(1600)
    expect(both.positions).toEqual(own.positions)
  })

  it('estimateNormals follows the surface, towards the cameras', async () => {
    const own = sheet()
    const { normals } = await estimateNormals(own)
    const mid = 3 * (20 * 40 + 20)
    const slope = [-0.3 * 1.7 * Math.cos(3.4), 0.2 * 2.3 * Math.sin(4.6), 1]
    const length = Math.hypot(...slope)
    slope.forEach((v, j) => expect(normals[mid + j]).toBeCloseTo(v / length, 1))
    const below = {
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [-2, -2, 10],
    }
    expect((await estimateNormals(own, { model: { cameras: [below] } })).normals[mid + 2]).toBeLessThan(-0.7)
  })

  it('alignCloud finds the move back, and measureDistances what is left', async () => {
    const reference = await estimateNormals(sheet())
    const a = 0.02
    const move = {
      scale: 1,
      R: [
        [Math.cos(a), -Math.sin(a), 0],
        [Math.sin(a), Math.cos(a), 0],
        [0, 0, 1],
      ],
      t: [0.03, -0.02, 0.05],
    }
    const moved = { ...reference, positions: toWorld(move, reference.positions) }
    expect((await measureDistances(moved, reference)).rms).toBeGreaterThan(0.03)
    const { cloud, transform, converged } = await alignCloud(moved, reference)
    expect(converged).toBe(true)
    expect(transform.R[0][1]).toBeCloseTo(Math.sin(a), 3)
    const left = await measureDistances(cloud, reference)
    expect(left.rms).toBeLessThan(0.002)
    expect(left.distances).toHaveLength(cloud.count)
    expect(cloud.colors).toEqual(reference.colors)
  })

  it('measureDistances has a sign towards a mesh', async () => {
    const cloud = { count: 2, positions: Float32Array.of(0, 0, 1.5, 0, 0, 0.75) }
    const { distances } = await measureDistances(cloud, cube)
    expect(distances[0]).toBeCloseTo(0.5)
    expect(distances[1]).toBeCloseTo(-0.25)
  })
})

describe('meshes', () => {
  it('measureMesh knows a closed cube from an open one', () => {
    expect(measureMesh(cube)).toMatchObject({ area: 24, volume: 8, watertight: true, components: 1 })
    const open = { ...cube, indices: cube.indices.slice(3) }
    expect(measureMesh(open)).toMatchObject({ volume: null, watertight: false, boundaryEdges: 3 })
  })

  it('cleanMesh closes a hole and drops a speck', async () => {
    const mesh = {
      positions: Float32Array.of(...cube.positions, 9, 9, 9, 9.1, 9, 9, 9, 9.1, 9),
      indices: Uint32Array.of(...cube.indices.slice(3), 8, 9, 10),
    }
    const out = await cleanMesh(mesh, { settings: { minTriangles: 2 } })
    expect(measureMesh(out)).toMatchObject({ watertight: true, components: 1 })
    expect(measureMesh(out).volume).toBeCloseTo(8)
  })

  it('smoothMesh, cropMesh and sampleMesh keep to the surface', async () => {
    const n = 40
    const { positions } = sheet(n)
    const rough = positions.map((v, i) => (i % 3 === 2 ? v + (i % 2 ? 0.02 : -0.02) : v))
    const indices = []
    for (let i = 0; i + 1 < n; i++)
      for (let j = 0; j + 1 < n; j++) {
        const a = i * n + j
        indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
      }
    const mesh = { positions: rough, indices: Uint32Array.from(indices) }
    const off = ({ positions: p }) => {
      let sum = 0
      for (let i = 0; i < p.length; i += 3) sum += Math.abs(p[i + 2] - hill(p[i], p[i + 1]))
      return sum / (p.length / 3)
    }
    const smooth = await smoothMesh(mesh)
    expect(off(smooth)).toBeLessThan(0.5 * off(mesh))
    const part = await cropMesh(smooth, { max: [2, 2, null] })
    expect(Math.max(...part.positions.filter((_, i) => i % 3 < 2))).toBeLessThanOrEqual(2)
    const cloud = await sampleMesh(smooth, { count: 5000 })
    expect(cloud.count).toBe(5000)
    expect(off(cloud)).toBeLessThan(0.02)
  })
})

it('traceContourLines draws a cone as circles', () => {
  const width = 81
  const heights = Float32Array.from({ length: width * width }, (_, i) => {
    const [x, y] = [((i % width) - 40) / 10, (Math.floor(i / width) - 40) / 10]
    return 5 - Math.hypot(x, y)
  })
  const dem = { width, height: width, gsd: 0.1, originX: -4.05, originY: 4.05, heights }
  const contours = traceContourLines(dem, { interval: 1, settings: { generalize: 0, smooth: 0 } })
  const two = contours.lines.find((l) => l.level === 3)
  expect(two.closed).toBe(true)
  for (let k = 0; k < two.points.length; k += 2) expect(Math.hypot(two.points[k], two.points[k + 1])).toBeCloseTo(2, 1)
  expect(contoursToGeoJson(contours, { crs: 'EPSG:32632' }).features).toHaveLength(contours.lines.length)
  expect(contoursToDxf(contours)).toContain('POLYLINE')
})

it('says what is wrong with its input', async () => {
  await expect(filterCloud({})).rejects.toThrow('needs a point cloud')
  await expect(filterCloud(sheet(), { strength: 'none' })).rejects.toThrow("strength is 'light'")
  await expect(cleanMesh(sheet())).rejects.toThrow('needs a mesh')
})
