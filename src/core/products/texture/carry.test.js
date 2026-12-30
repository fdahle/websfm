// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { CAP_CELL, facePages, paintCaps, regroupByPage } from './carry.js'
import { cropMesh, cleanMesh, taubinSmooth, sampleMesh, weldVertices, UNTEXTURED } from '../meshEdit.js'

// A 2×1 strip of four triangles on two atlas pages (faces 0–1 page 0, 2–3 page 1),
// split at x = 1 as a textured mesh is: the middle column of vertices exists twice,
// once per page, with different UVs.
function texturedStrip() {
  const pos = Float64Array.from([
    0,
    0,
    0,
    1,
    0,
    0,
    1,
    1,
    0,
    0,
    1,
    0, // page 0: vertices 0–3
    1,
    0,
    0,
    2,
    0,
    0,
    2,
    1,
    0,
    1,
    1,
    0, // page 1: vertices 4–7 (4, 7 coincide with 1, 2)
  ])
  const uv = Float32Array.from([0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 1, 0.5, 1, 1, 0.5, 1])
  const idx = Uint32Array.of(0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7)
  const groups = [
    { page: 0, start: 0, count: 2 },
    { page: 1, start: 2, count: 2 },
  ]
  return { nVerts: 8, count: 4, pos, idx, col: new Uint8Array(24).fill(100), uv, page: facePages(groups, 4), groups }
}

describe('facePages / regroupByPage', () => {
  it('round-trips groups and refuses a face without a page', () => {
    const m = texturedStrip()
    expect([...m.page]).toEqual([0, 0, 1, 1])
    // Shuffle the faces: regrouping sorts them back by page, stably.
    const idx = Uint32Array.of(4, 5, 6, 0, 1, 2, 4, 6, 7, 0, 2, 3),
      page = Uint16Array.of(1, 0, 1, 0)
    const r = regroupByPage({ idx, page })
    expect(r.groups).toEqual([
      { page: 0, start: 0, count: 2 },
      { page: 1, start: 2, count: 2 },
    ])
    expect([...r.idx]).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
    expect(regroupByPage({ idx, page: Uint16Array.of(1, 0, UNTEXTURED, 0) })).toBeNull()
  })
})

describe('mesh tools on a textured mesh', () => {
  it('crop keeps each kept triangle with its page and its vertices with their UVs', () => {
    const out = cropMesh(texturedStrip(), { min: [1, -1, -1] })
    expect(out.count).toBe(2)
    expect([...out.page]).toEqual([1, 1])
    expect(out.uv.length).toBe(2 * out.nVerts)
    // Vertex (2, 1, 0) still has UV (1, 1).
    const v = [...Array(out.nVerts).keys()].find((i) => out.pos[3 * i] === 2 && out.pos[3 * i + 1] === 1)
    expect([out.uv[2 * v], out.uv[2 * v + 1]]).toEqual([1, 1])
  })

  it('weld keeps the copies of a seam vertex apart, joins true duplicates', () => {
    const m = texturedStrip()
    expect(weldVertices(m).merged).toBe(0)
    // A duplicate of vertex 0 with the same UV (as an STL-style export would have).
    const dup = {
      ...m,
      nVerts: 9,
      pos: Float64Array.from([...m.pos, 0, 0, 0]),
      uv: Float32Array.from([...m.uv, 0, 0]),
      col: new Uint8Array(27).fill(100),
      idx: Uint32Array.of(8, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7),
    }
    const r = weldVertices(dup)
    expect(r.merged).toBe(1)
    expect([...r.mesh.page]).toEqual([0, 0, 1, 1])
  })

  it('a clean that fills a hole marks the patch untextured', () => {
    // The page-0 quad alone: its rim is one 4-edge loop, which "close every hole" caps
    // with a fan whose triangles no page covers.
    const m = texturedStrip()
    const quad = {
      nVerts: 4,
      count: 2,
      pos: m.pos.slice(0, 12),
      uv: m.uv.slice(0, 8),
      col: m.col.slice(0, 12),
      idx: Uint32Array.of(0, 1, 2, 0, 2, 3),
      page: Uint16Array.of(0, 0),
    }
    const { mesh } = cleanMesh(quad, { methods: ['holes'], maxHoleEdges: 0 })
    expect(mesh.count).toBeGreaterThan(2)
    expect(mesh.page[mesh.count - 1]).toBe(UNTEXTURED)
    expect(regroupByPage(mesh)).toBeNull()
  })

  it('the closed patch gets a flat cell of the texture around it, and the mesh keeps its texture', () => {
    const m = texturedStrip()
    const quad = {
      nVerts: 4,
      count: 2,
      pos: m.pos.slice(0, 12),
      uv: m.uv.slice(0, 8),
      col: m.col.slice(0, 12),
      idx: Uint32Array.of(0, 1, 2, 0, 2, 3),
      page: Uint16Array.of(0, 0),
    }
    const { mesh } = cleanMesh(quad, { methods: ['holes'], maxHoleEdges: 0 })
    // Page 0 is green where the quad's UVs (0–0.5) fall, red elsewhere.
    const W = 8
    const data = new Uint8ClampedArray(W * W * 4)
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) data.set(x < 5 && y < 5 ? [20, 200, 40, 255] : [255, 0, 0, 255], 4 * (y * W + x))
    const r = paintCaps(mesh, [{ width: W, height: W, data }])
    expect(r.patches).toBe(1)
    expect([r.page.width, r.page.height]).toEqual([CAP_CELL, CAP_CELL])
    expect([...r.page.data.slice(0, 4)]).toEqual([20, 200, 40, 255])
    // Every patch face is on the new page, through its own vertex copies at the cell centre.
    const capFaces = [...mesh.page.keys()].filter((f) => mesh.page[f] === UNTEXTURED)
    expect(capFaces.length).toBeGreaterThan(0)
    for (const f of capFaces) {
      expect(r.mesh.page[f]).toBe(1)
      for (let k = 0; k < 3; k++) {
        const v = r.mesh.idx[3 * f + k]
        expect(v).toBeGreaterThanOrEqual(mesh.nVerts)
        expect([r.mesh.uv[2 * v], r.mesh.uv[2 * v + 1]]).toEqual([0.5, 0.5])
        // The copy sits where the vertex it copies sits.
        const o = mesh.idx[3 * f + k]
        expect([...r.mesh.pos.slice(3 * v, 3 * v + 3)]).toEqual([...mesh.pos.slice(3 * o, 3 * o + 3)])
      }
    }
    // The photo-textured faces are untouched.
    expect([...r.mesh.idx.slice(0, 6)]).toEqual([0, 1, 2, 0, 2, 3])
    expect(regroupByPage(r.mesh)).not.toBeNull()
    expect(paintCaps({ ...quad }, [])).toBeNull()
  })

  it('smooth keeps topology, UVs and pages', () => {
    const m = texturedStrip()
    const out = taubinSmooth(m, { iterations: 2, fixBoundary: false })
    expect([...out.page]).toEqual([...m.page])
    expect([...out.uv]).toEqual([...m.uv])
  })

  it('sample to points takes its colour from the texture', () => {
    const page = (r, g, b) => ({
      width: 4,
      height: 4,
      data: new Uint8ClampedArray(64).map((_, i) => [r, g, b, 255][i % 4]),
    })
    const cloud = sampleMesh(texturedStrip(), {
      count: 400,
      texture: { pages: [page(200, 10, 10), page(10, 10, 200)] },
    })
    for (let i = 0; i < cloud.count; i++) {
      const x = cloud.pos[3 * i],
        r = cloud.col[3 * i],
        b = cloud.col[3 * i + 2]
      if (x < 0.99) expect([r, b]).toEqual([200, 10])
      if (x > 1.01) expect([r, b]).toEqual([10, 200])
    }
  })
})
