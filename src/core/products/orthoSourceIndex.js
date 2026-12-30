// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The orthophoto's source index: which photo coloured each cell, kept at a coarse
// scale with the ortho, and the photo regions and seamlines drawn from it.
//
// A mosaic (blend 'best' or 'mosaic') colours each cell from one photo; its blocks
// carry that photo's map index per cell (NO_LABEL where none). The index keeps one
// label per `scale`×`scale` cells, sampled at the block of cells' centre, so it stays
// at most `maxDim` a side whatever the ortho's size (2,048² labels are 8 MB).

export const NO_SOURCE = 0xffff

// → { add(block), finish() → { width, height, scale, labels } | null }
// block: { col0, row0, width, height, labels } as the ortho's onBlock gives it.
export function createSourceIndex(width, height, { maxDim = 2048 } = {}) {
  const scale = Math.max(1, Math.ceil(Math.max(width, height) / maxDim))
  const gw = Math.ceil(width / scale),
    gh = Math.ceil(height / scale)
  const half = scale >> 1
  let labels = null
  // The ortho cell a coarse cell samples: its centre, inside the ortho.
  const px = (g, n) => Math.min(n - 1, g * scale + half)
  return {
    add(b) {
      if (!b.labels) return
      labels ??= new Uint16Array(gw * gh).fill(NO_SOURCE)
      const gy0 = Math.max(0, Math.floor((b.row0 - half) / scale)),
        gx0 = Math.max(0, Math.floor((b.col0 - half) / scale))
      for (let gy = gy0; gy < gh; gy++) {
        const y = px(gy, height) - b.row0
        if (y >= b.height) break
        if (y < 0) continue
        for (let gx = gx0; gx < gw; gx++) {
          const x = px(gx, width) - b.col0
          if (x >= b.width) break
          if (x < 0) continue
          labels[gy * gw + gx] = b.labels[y * b.width + x]
        }
      }
    },
    finish: () => (labels ? { width: gw, height: gh, scale, labels } : null),
  }
}

// Directions on the grid's corners (y down): east, south, west, north.
const DX = [1, 0, -1, 0],
  DY = [0, 1, 0, -1]

// The rings around each label's cells: a list of { label, rings: [[x, y]…] } with the
// rings in corner coordinates (y down), an outer ring clockwise on screen (positive
// shoelace area with y down) and a hole anticlockwise. Cells touching only at a corner
// are separate regions (4-connected), so a ring never crosses itself.
export function labelRegions(labels, width, height) {
  const W1 = width + 1
  // Each label's boundary edges, keyed by label and start corner → directions out.
  const out = new Map()
  const at = (c, r) => (c < 0 || r < 0 || c >= width || r >= height ? NO_SOURCE : labels[r * width + c])
  const key = (l, x, y) => l * W1 * (height + 1) + y * W1 + x
  const addEdge = (l, x, y, d) => {
    const k = key(l, x, y)
    const list = out.get(k)
    if (list) list.push(d)
    else out.set(k, [d])
  }
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++) {
      const l = labels[r * width + c]
      if (l === NO_SOURCE) continue
      // Clockwise round the cell, the cell on the right of each edge.
      if (at(c, r - 1) !== l) addEdge(l, c, r, 0)
      if (at(c + 1, r) !== l) addEdge(l, c + 1, r, 1)
      if (at(c, r + 1) !== l) addEdge(l, c + 1, r + 1, 2)
      if (at(c - 1, r) !== l) addEdge(l, c, r + 1, 3)
    }
  const rings = []
  const span = W1 * (height + 1)
  for (const [k0, list0] of out) {
    while (list0.length) {
      const l = Math.floor(k0 / span),
        v0 = k0 % span
      let x = v0 % W1,
        y = Math.floor(v0 / W1)
      const sx = x,
        sy = y,
        d0 = list0.pop()
      let d = d0
      const ring = [[x, y]]
      for (;;) {
        x += DX[d]
        y += DY[d]
        const home = x === sx && y === sy
        const list = out.get(key(l, x, y)) ?? []
        // At a corner two regions of the label touch: turn right, towards the cells
        // this ring encloses, so each region keeps its own ring. Back at the start,
        // the ring closes when its first edge is the turn it would take.
        let next = -1
        for (const t of [(d + 1) & 3, d, (d + 3) & 3]) {
          if (home && t === d0) break
          const i = list.indexOf(t)
          if (i >= 0) {
            next = t
            list.splice(i, 1)
            break
          }
        }
        if (next < 0) {
          if (!home) ring.push([x, y]) // an open chain (never on a whole grid): keep its end
          break
        }
        if (next !== d) ring.push([x, y])
        d = next
      }
      // The walk ends where it began: drop the start corner when the ring runs
      // straight through it.
      if (ring.length > 2 && d === d0) {
        const [a, b, c] = [ring[ring.length - 1], ring[0], ring[1]]
        if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) ring.shift()
      }
      rings.push({ label: l, ring })
    }
  }
  return rings
}

// Twice the signed area of a ring (shoelace).
function ringArea(ring) {
  let s = 0
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x0, y0] = ring[i],
      [x1, y1] = ring[(i + 1) % n]
    s += x0 * y1 - x1 * y0
  }
  return s
}

function inside([px, py], ring) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

// The index as polygons: one per connected region of a photo, with its holes, in the
// ortho's CRS. geom: { originX, originY, gsd } of the ortho (its top-left corner);
// nameOf(label) → the photo's name. → GeoJSON features { name, photo (its index) }:
// outer rings anticlockwise, holes clockwise (RFC 7946).
export function sourceIndexPolygons(index, geom, nameOf = (l) => String(l)) {
  const { width, height, scale, labels } = index
  const cell = geom.gsd * scale
  const regions = labelRegions(labels, width, height)
  const outers = [],
    holes = []
  for (const r of regions) {
    const a = ringArea(r.ring)
    ;(a > 0 ? outers : holes).push({ ...r, area: Math.abs(a), holes: [] })
  }
  for (const h of holes) {
    // A point just off the hole's first edge, on the side away from the label: inside
    // the hole, on no grid line, so strictly inside the ring that holds the hole.
    const [x0, y0] = h.ring[0],
      [x1, y1] = h.ring[1]
    const dx = Math.sign(x1 - x0),
      dy = Math.sign(y1 - y0)
    // The label lies on the right of the edge (y down): right of (dx, dy) is (-dy, dx).
    const p = [x0 + dx * 0.5 + dy * 0.25, y0 + dy * 0.5 - dx * 0.25]
    let best = null
    for (const o of outers) if (o.label === h.label && (!best || o.area < best.area) && inside(p, o.ring)) best = o
    best?.holes.push(h.ring)
  }
  const toCrs = (ring) => {
    const pts = ring.map(([x, y]) => [geom.originX + x * cell, geom.originY - y * cell])
    // Flipping y keeps how a ring looks (clockwise on screen, clockwise on the map):
    // reversed, outer rings run anticlockwise as RFC 7946 wants, holes clockwise.
    pts.reverse()
    pts.push(pts[0])
    return pts
  }
  return outers.map((o) => ({
    type: 'Feature',
    properties: { name: nameOf(o.label), photo: o.label },
    geometry: { type: 'Polygon', coordinates: [toCrs(o.ring), ...o.holes.map(toCrs)] },
  }))
}
