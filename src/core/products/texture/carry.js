// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Carrying a texture through mesh edits (plan-texture T5). Pure.
//
// A textured mesh stores its faces sorted by atlas page, with `groups` giving each
// page's face range. The mesh tools (core/products/meshEdit.js) instead carry a page
// per face, since they drop and reorder triangles; these two convert between the forms.

import { UNTEXTURED } from '../meshEdit.js'
import { sampleRgbaBilinear } from '../undistort.js'

// groups [{ page, start, count }] → Uint16Array page per face (UNTEXTURED where none).
export function facePages(groups, faceCount) {
  const page = new Uint16Array(faceCount).fill(UNTEXTURED)
  for (const g of groups ?? []) page.fill(g.page, g.start, Math.min(faceCount, g.start + g.count))
  return page
}

// A mesh with `page` per face → { idx, groups } with the faces sorted by page (stable,
// so neighbouring faces stay together), or null when a face has no page (a filled
// hole): the texture then no longer covers the mesh.
export function regroupByPage(mesh) {
  const { idx, page } = mesh
  const F = idx.length / 3
  if (!page || page.length !== F) return null
  let pages = 0
  for (let f = 0; f < F; f++) {
    if (page[f] === UNTEXTURED) return null
    if (page[f] + 1 > pages) pages = page[f] + 1
  }
  const start = new Int32Array(pages + 1)
  for (let f = 0; f < F; f++) start[page[f] + 1]++
  for (let p = 0; p < pages; p++) start[p + 1] += start[p]
  const fill = start.slice(0, pages),
    out = new Uint32Array(idx.length)
  for (let f = 0; f < F; f++) {
    const o = 3 * fill[page[f]]++
    out[o] = idx[3 * f]
    out[o + 1] = idx[3 * f + 1]
    out[o + 2] = idx[3 * f + 2]
  }
  const groups = []
  for (let p = 0; p < pages; p++)
    if (start[p + 1] > start[p]) groups.push({ page: p, start: start[p], count: start[p + 1] - start[p] })
  return { idx: out, groups }
}

// Side of one flat colour cell, px: a multiple of 16, so each cell fills whole JPEG
// blocks (chroma at half resolution included) and keeps its colour exactly; wide enough
// that the viewer's coarser texture levels still read the cell's own colour.
export const CAP_CELL = 32

/**
 * The patches a clean closed (faces with no page) get a flat colour of their own, so
 * the mesh keeps its photo texture: one cell per patch on a new atlas page, coloured
 * like the photo texture around the patch's rim (the mean over its rim vertices, read
 * at their UVs), else like their vertex colours. The patch's triangles get vertex copies
 * whose UVs point at the cell centre, and the new page's index.
 *
 * mesh: { nVerts, count, pos, idx, col?, uv, page } (UNTEXTURED marks the patches);
 * pages: the atlas as [{ width, height, data: RGBA }].
 * → { mesh, page: { width, height, data: RGBA }, patches } or null when no face lacks a page.
 */
export function paintCaps(mesh, pages) {
  const { idx, page, uv, pos, col } = mesh
  const F = idx.length / 3,
    nV = mesh.nVerts
  const capFaces = []
  for (let f = 0; f < F; f++) if (page[f] === UNTEXTURED) capFaces.push(f)
  if (!capFaces.length) return null
  // A vertex's page: that of any textured face using it (rim vertices have one).
  const vPage = new Int32Array(nV).fill(-1)
  for (let f = 0; f < F; f++) if (page[f] !== UNTEXTURED) for (let k = 0; k < 3; k++) vPage[idx[3 * f + k]] = page[f]
  // Patches: the untextured faces joined through shared vertices (union-find).
  const parent = new Int32Array(nV).map((_, i) => i)
  const find = (v) => {
    while (parent[v] !== v) v = parent[v] = parent[parent[v]]
    return v
  }
  for (const f of capFaces) {
    const a = find(idx[3 * f])
    for (let k = 1; k < 3; k++) {
      const b = find(idx[3 * f + k])
      if (a !== b) parent[b] = a
    }
  }
  const patchOf = new Map()
  for (const f of capFaces) {
    const r = find(idx[3 * f])
    if (!patchOf.has(r)) patchOf.set(r, patchOf.size)
  }
  const nP = patchOf.size
  // Each patch's colour: the atlas at its rim vertices, else their vertex colours.
  const sum = new Float64Array(nP * 3),
    n = new Uint32Array(nP),
    sumCol = new Float64Array(nP * 3),
    nCol = new Uint32Array(nP)
  const px = new Float64Array(4)
  const seen = new Uint8Array(nV)
  for (const f of capFaces) {
    const p = patchOf.get(find(idx[3 * f]))
    for (let k = 0; k < 3; k++) {
      const v = idx[3 * f + k]
      if (seen[v]) continue
      seen[v] = 1
      if (vPage[v] < 0) continue // a cap's own centre vertex
      const pg = pages?.[vPage[v]]
      if (pg) {
        sampleRgbaBilinear(
          pg.data,
          pg.width,
          pg.height,
          uv[2 * v] * pg.width - 0.5,
          uv[2 * v + 1] * pg.height - 0.5,
          px,
          0,
        )
        for (let c = 0; c < 3; c++) sum[3 * p + c] += px[c]
        n[p]++
      }
      if (col) {
        for (let c = 0; c < 3; c++) sumCol[3 * p + c] += col[3 * v + c]
        nCol[p]++
      }
    }
  }
  // The page: patches in a square of cells.
  const cols = Math.ceil(Math.sqrt(nP)),
    rows = Math.ceil(nP / cols)
  const W = cols * CAP_CELL,
    H = rows * CAP_CELL
  const data = new Uint8ClampedArray(W * H * 4)
  for (let p = 0; p < nP; p++) {
    const rgb = [0, 1, 2].map((c) => (n[p] ? sum[3 * p + c] / n[p] : nCol[p] ? sumCol[3 * p + c] / nCol[p] : 160))
    const x0 = (p % cols) * CAP_CELL,
      y0 = Math.floor(p / cols) * CAP_CELL
    for (let y = y0; y < y0 + CAP_CELL; y++)
      for (let x = x0; x < x0 + CAP_CELL; x++) {
        const o = 4 * (y * W + x)
        data[o] = rgb[0]
        data[o + 1] = rgb[1]
        data[o + 2] = rgb[2]
        data[o + 3] = 255
      }
  }
  // Vertex copies for the patches' corners, one per (patch, vertex), UV at the cell centre.
  const copyOf = new Map()
  const extra = []
  const outIdx = idx.slice()
  for (const f of capFaces) {
    const p = patchOf.get(find(idx[3 * f]))
    for (let k = 0; k < 3; k++) {
      const v = idx[3 * f + k]
      const key = p * nV + v
      let c = copyOf.get(key)
      if (c === undefined) {
        c = nV + extra.length
        copyOf.set(key, c)
        extra.push([v, p])
      }
      outIdx[3 * f + k] = c
    }
  }
  const m = nV + extra.length
  const outPos = new Float64Array(m * 3)
  outPos.set(pos.subarray(0, nV * 3))
  const outUv = new Float32Array(m * 2)
  outUv.set(uv.subarray(0, nV * 2))
  const outCol = col ? new Uint8Array(m * 3) : null
  if (outCol) outCol.set(col.subarray(0, nV * 3))
  for (let i = 0; i < extra.length; i++) {
    const [v, p] = extra[i],
      d = nV + i
    outPos.set(pos.subarray(3 * v, 3 * v + 3), 3 * d)
    if (outCol) outCol.set(col.subarray(3 * v, 3 * v + 3), 3 * d)
    outUv[2 * d] = ((p % cols) * CAP_CELL + CAP_CELL / 2) / W
    outUv[2 * d + 1] = (Math.floor(p / cols) * CAP_CELL + CAP_CELL / 2) / H
  }
  const outPage = page.slice()
  for (const f of capFaces) outPage[f] = pages.length
  return {
    mesh: { ...mesh, nVerts: m, pos: outPos, uv: outUv, col: outCol, idx: outIdx, page: outPage },
    page: { width: W, height: H, data },
    patches: nP,
  }
}
