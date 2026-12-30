// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Where the match graph view (components/viewers/MatchGraph.vue) draws each photo.
// Pure: nodes are indices 0…n-1, edges carry the pair's inlier count, the result is
// plain coordinates. Deterministic: the same graph always gets the same picture, so
// Reset layout gives back the layout the view opened with.
//
// Two kinds of layout:
//   - by matches alone (Force): Pivot MDS (Brandes & Pich 2007) places the photos so
//     that distances on screen follow distances in the graph, which recovers the
//     shape of a flight grid, a strip or a ring of photos; a short spring pass then
//     evens out the local spacing. Separate groups of matched photos sit side by side,
//     largest first.
//   - from positions (Geographic, Model): each photo with a position is pinned there,
//     seen from above; a photo without one is placed among the photos it matches, and
//     a group with no position at all is laid out by matches beside the rest.
//
// The layout reads each photo's strongest pairs only (STRONG_PER_NODE of them, plus
// the strongest pairs that keep every group connected): with exhaustive matching a
// photo has weak pairs with photos far away, and giving those a pull of their own
// crumples the picture. The view still draws every pair.

import { fillArray } from './bigArray.js'

// World units per typical pair: the spacing the view's node and edge sizes suit.
export const LAYOUT_UNIT = 100

const STRONG_PER_NODE = 8 // pairs per photo that shape the layout (its strongest)
const STRONG_SHARE = 0.15 // …if they have at least this share of its best pair's inliers
const MAX_PIVOTS = 50 // Pivot MDS reference photos per group
const REFINE_ITERS = 120 // spring passes after the starting layout
const GROUP_GAP = 1.5 // gap between packed groups, in LAYOUT_UNITs

// mulberry32: a small deterministic PRNG, for jitter that must not change between runs.
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The pairs that shape the layout, each with a target length in LAYOUT_UNITs: every
// photo's STRONG_PER_NODE strongest pairs that have at least STRONG_SHARE of its best
// pair's inliers (a photo at the edge of a block has few good pairs, and a weak one
// must not fill its quota), plus a maximum spanning forest so the kept pairs connect
// exactly the photos all pairs connect. A pair stronger than the median
// is drawn shorter, a weaker one longer (by the square root of the ratio, within
// 0.6–2.5), so well-matched photos sit together.
//   edges: [{ a, b, weight }] → [{ a, b, len }]
export function layoutEdges(n, edges) {
  const valid = edges.filter((e) => e.a !== e.b && e.a >= 0 && e.b >= 0 && e.a < n && e.b < n)
  const keep = new Uint8Array(valid.length)
  const incident = Array.from({ length: n }, () => [])
  valid.forEach((e, i) => {
    incident[e.a].push(i)
    incident[e.b].push(i)
  })
  const byWeight = (i, j) => valid[j].weight - valid[i].weight || i - j
  for (const list of incident) {
    list.sort(byWeight)
    const floor = list.length ? valid[list[0]].weight * STRONG_SHARE : 0
    for (let k = 0; k < Math.min(STRONG_PER_NODE, list.length) && valid[list[k]].weight >= floor; k++) keep[list[k]] = 1
  }
  // Kruskal on the strongest pairs first: the forest joins what any pair joins.
  const parent = Int32Array.from({ length: n }, (_, i) => i)
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const order = valid.map((_, i) => i).sort(byWeight)
  for (const i of order) {
    const ra = find(valid[i].a),
      rb = find(valid[i].b)
    if (ra === rb) continue
    parent[ra] = rb
    keep[i] = 1
  }
  const kept = valid.filter((_, i) => keep[i])
  const weights = kept.map((e) => Math.max(1, e.weight)).sort((x, y) => x - y)
  const median = weights.length ? weights[weights.length >> 1] : 1
  return kept.map((e) => ({
    a: e.a,
    b: e.b,
    len: Math.min(2.5, Math.max(0.6, Math.sqrt(median / Math.max(1, e.weight)))),
  }))
}

// Connected groups of photos over the kept pairs, largest first (ties by first photo).
function components(n, adj) {
  const comp = new Int32Array(n).fill(-1)
  const groups = []
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue
    const members = [s]
    comp[s] = groups.length
    for (let h = 0; h < members.length; h++) {
      for (const { to } of adj[members[h]]) {
        if (comp[to] < 0) {
          comp[to] = groups.length
          members.push(to)
        }
      }
    }
    groups.push(members)
  }
  return groups.sort((g, h) => h.length - g.length || g[0] - h[0])
}

function adjacency(n, kept) {
  const adj = Array.from({ length: n }, () => [])
  for (const e of kept) {
    adj[e.a].push({ to: e.b, len: e.len })
    adj[e.b].push({ to: e.a, len: e.len })
  }
  return adj
}

// Shortest-path lengths from `src` over the kept pairs (Dijkstra, binary heap).
function dijkstra(n, adj, src, dist) {
  dist.fill(Infinity)
  dist[src] = 0
  const heap = [src]
  const key = (i) => dist[i]
  const up = (k) => {
    while (k > 0) {
      const p = (k - 1) >> 1
      if (key(heap[p]) <= key(heap[k])) break
      ;[heap[p], heap[k]] = [heap[k], heap[p]]
      k = p
    }
  }
  const down = (k) => {
    for (;;) {
      const l = 2 * k + 1,
        r = l + 1
      let m = k
      if (l < heap.length && key(heap[l]) < key(heap[m])) m = l
      if (r < heap.length && key(heap[r]) < key(heap[m])) m = r
      if (m === k) return
      ;[heap[m], heap[k]] = [heap[k], heap[m]]
      k = m
    }
  }
  const done = new Uint8Array(n)
  while (heap.length) {
    const u = heap[0]
    const last = heap.pop()
    if (heap.length) {
      heap[0] = last
      down(0)
    }
    if (done[u]) continue
    done[u] = 1
    for (const { to, len } of adj[u]) {
      const d = dist[u] + len
      if (d < dist[to]) {
        dist[to] = d
        heap.push(to)
        up(heap.length - 1)
      }
    }
  }
}

// Top eigenvectors of a symmetric k×k matrix (row-major), by power iteration with
// deflation; a fixed start keeps it deterministic.
function topEigen(M, k, count) {
  const vecs = []
  const vals = []
  for (let c = 0; c < count; c++) {
    let v = new Float64Array(k)
    for (let i = 0; i < k; i++) v[i] = 1 + ((i * 7919 + c * 104729) % 97) / 97
    let lambda = 0
    for (let it = 0; it < 300; it++) {
      const w = new Float64Array(k)
      for (let i = 0; i < k; i++) {
        let s = 0
        for (let j = 0; j < k; j++) s += M[i * k + j] * v[j]
        w[i] = s
      }
      for (const u of vecs) {
        let d = 0
        for (let i = 0; i < k; i++) d += w[i] * u[i]
        for (let i = 0; i < k; i++) w[i] -= d * u[i]
      }
      let norm = 0
      for (let i = 0; i < k; i++) norm += w[i] * w[i]
      norm = Math.sqrt(norm)
      if (norm < 1e-300) break
      let change = 0
      for (let i = 0; i < k; i++) {
        const x = w[i] / norm
        change += Math.abs(x - v[i])
        v[i] = x
      }
      lambda = norm
      if (change < 1e-10 * k) break
    }
    vecs.push(v)
    vals.push(lambda)
  }
  return { vecs, vals }
}

// Pivot MDS of one group (Brandes & Pich 2007): the squared graph distances from each
// photo to up to MAX_PIVOTS reference photos, double-centred, projected on their two
// leading directions. The pivots are spread by max-min: each next pivot is the photo
// farthest from those already chosen. Writes x, y for the group's members.
function pivotMds(members, adj, n, x, y) {
  const s = members.length
  const k = Math.min(MAX_PIVOTS, s)
  const local = new Int32Array(n).fill(-1)
  members.forEach((m, i) => (local[m] = i))
  const dist = new Float64Array(n)
  const C = new Float64Array(s * k) // squared distances, then double-centred
  const minD = fillArray(new Float64Array(s), Infinity)
  // Start from the photo farthest from the first member: a periphery photo.
  dijkstra(n, adj, members[0], dist)
  let pivot = members[0]
  for (const m of members) if (dist[m] > dist[pivot]) pivot = m
  for (let j = 0; j < k; j++) {
    dijkstra(n, adj, pivot, dist)
    for (let i = 0; i < s; i++) {
      const d = dist[members[i]]
      C[i * k + j] = d * d
      if (d < minD[i]) minD[i] = d
    }
    let far = 0
    for (let i = 1; i < s; i++) if (minD[i] > minD[far]) far = i
    pivot = members[far]
  }
  const rowMean = new Float64Array(s)
  const colMean = new Float64Array(k)
  let total = 0
  for (let i = 0; i < s; i++) {
    for (let j = 0; j < k; j++) {
      const v = C[i * k + j]
      rowMean[i] += v / k
      colMean[j] += v / s
      total += v / (s * k)
    }
  }
  for (let i = 0; i < s; i++) {
    for (let j = 0; j < k; j++) C[i * k + j] = -0.5 * (C[i * k + j] - rowMean[i] - colMean[j] + total)
  }
  const B = new Float64Array(k * k) // Cᵀ C
  for (let a = 0; a < k; a++) {
    for (let b = a; b < k; b++) {
      let sum = 0
      for (let i = 0; i < s; i++) sum += C[i * k + a] * C[i * k + b]
      B[a * k + b] = B[b * k + a] = sum
    }
  }
  const { vecs } = topEigen(B, k, 2)
  for (let i = 0; i < s; i++) {
    let px = 0,
      py = 0
    for (let j = 0; j < k; j++) {
      px += C[i * k + j] * vecs[0][j]
      py += C[i * k + j] * (vecs[1]?.[j] ?? 0)
    }
    x[members[i]] = px
    y[members[i]] = py
  }
}

// Scale and centre a group so its kept pairs have their target length on average
// (the median ratio), with its centre at the origin.
function normalise(members, kept, inGroup, x, y) {
  const ratios = []
  for (const e of kept) {
    if (!inGroup[e.a]) continue
    const d = Math.hypot(x[e.a] - x[e.b], y[e.a] - y[e.b])
    if (d > 0) ratios.push((e.len * LAYOUT_UNIT) / d)
  }
  ratios.sort((p, q) => p - q)
  const scale = ratios.length ? ratios[ratios.length >> 1] : 1
  let cx = 0,
    cy = 0
  for (const m of members) {
    cx += x[m]
    cy += y[m]
  }
  cx /= members.length
  cy /= members.length
  for (const m of members) {
    x[m] = (x[m] - cx) * scale
    y[m] = (y[m] - cy) * scale
  }
}

// A spring pass: each kept pair pulls toward its target length, photos closer than
// one unit push apart, and every move is capped by a temperature that cools to zero.
// Fixed photos (pinned at their position) do not move.
function refine(members, kept, inGroup, fixed, x, y, iters, rand) {
  const R = LAYOUT_UNIT
  const n = x.length
  const dx = new Float64Array(n),
    dy = new Float64Array(n)
  const groupEdges = kept.filter((e) => inGroup[e.a])
  for (let it = 0; it < iters; it++) {
    const temp = R * 0.5 * (1 - it / iters)
    for (const m of members) dx[m] = dy[m] = 0
    // Short-range repulsion over a grid of R-sized cells.
    const cells = new Map()
    for (const m of members) {
      const key = Math.floor(x[m] / R) * 73856093 + Math.floor(y[m] / R)
      let list = cells.get(key)
      if (!list) cells.set(key, (list = []))
      list.push(m)
    }
    for (const a of members) {
      const gx = Math.floor(x[a] / R),
        gy = Math.floor(y[a] / R)
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const list = cells.get((gx + ox) * 73856093 + gy + oy)
          if (!list) continue
          for (const b of list) {
            if (b <= a) continue
            let ex = x[a] - x[b],
              ey = y[a] - y[b]
            let d = Math.hypot(ex, ey)
            if (d >= R) continue
            if (d < 1e-6) {
              const t = rand() * 2 * Math.PI
              ex = Math.cos(t)
              ey = Math.sin(t)
              d = 1e-6
            } else {
              ex /= d
              ey /= d
            }
            const f = (R - d) * 0.5
            dx[a] += ex * f
            dy[a] += ey * f
            dx[b] -= ex * f
            dy[b] -= ey * f
          }
        }
      }
    }
    for (const e of groupEdges) {
      const ex = x[e.b] - x[e.a],
        ey = y[e.b] - y[e.a]
      const d = Math.hypot(ex, ey) || 1e-6
      const f = (d - e.len * R) * 0.25
      dx[e.a] += (ex / d) * f
      dy[e.a] += (ey / d) * f
      dx[e.b] -= (ex / d) * f
      dy[e.b] -= (ey / d) * f
    }
    for (const m of members) {
      if (fixed?.[m]) continue
      const len = Math.hypot(dx[m], dy[m])
      if (!len) continue
      const step = Math.min(len, temp)
      x[m] += (dx[m] / len) * step
      y[m] += (dy[m] / len) * step
    }
  }
}

// Lay groups out by matches alone and pack them in rows, largest first, starting
// at (left, top). → the packed extent { right, bottom }.
function layoutGroups(groups, kept, adj, n, x, y, rand, left = 0, top = 0) {
  const inGroup = new Uint8Array(n)
  const boxes = []
  for (const members of groups) {
    for (const m of members) inGroup[m] = 1
    if (members.length === 1) {
      x[members[0]] = y[members[0]] = 0
    } else {
      pivotMds(members, adj, n, x, y)
      normalise(members, kept, inGroup, x, y)
      refine(members, kept, inGroup, null, x, y, REFINE_ITERS, rand)
    }
    for (const m of members) inGroup[m] = 0
    let minx = Infinity,
      miny = Infinity,
      maxx = -Infinity,
      maxy = -Infinity
    for (const m of members) {
      minx = Math.min(minx, x[m])
      maxx = Math.max(maxx, x[m])
      miny = Math.min(miny, y[m])
      maxy = Math.max(maxy, y[m])
    }
    boxes.push({ members, minx, miny, w: maxx - minx, h: maxy - miny })
  }
  // Shelf packing: rows about as wide as the largest group, or the square root of
  // the total area when the groups are many and small.
  const gap = GROUP_GAP * LAYOUT_UNIT
  const area = boxes.reduce((s, b) => s + (b.w + gap) * (b.h + gap), 0)
  const rowWidth = Math.max(boxes[0]?.w ?? 0, Math.sqrt(area))
  let cx = left,
    cy = top,
    rowH = 0,
    right = left
  for (const b of boxes) {
    if (cx > left && cx + b.w > left + rowWidth) {
      cx = left
      cy += rowH + gap
      rowH = 0
    }
    for (const m of b.members) {
      x[m] += cx - b.minx
      y[m] += cy - b.miny
    }
    cx += b.w + gap
    rowH = Math.max(rowH, b.h)
    right = Math.max(right, cx - gap)
  }
  return { right, bottom: cy + rowH }
}

// Turn, scale and shift `moving` onto `reference` (both { key: { x, y } }) by the 2D
// similarity, without reflection, that fits the keys they share best in the least-squares
// sense; every moving position goes along. Unchanged when they share fewer than two keys
// or the shared ones all sit on one spot. → { key: { x, y } }
export function alignPositions(moving, reference) {
  const keys = Object.keys(moving ?? {}).filter((k) => reference?.[k])
  if (keys.length < 2) return moving
  let mx = 0,
    my = 0,
    rx = 0,
    ry = 0
  for (const k of keys) {
    mx += moving[k].x
    my += moving[k].y
    rx += reference[k].x
    ry += reference[k].y
  }
  mx /= keys.length
  my /= keys.length
  rx /= keys.length
  ry /= keys.length
  let dot = 0,
    cross = 0,
    norm = 0
  for (const k of keys) {
    const px = moving[k].x - mx,
      py = moving[k].y - my
    const qx = reference[k].x - rx,
      qy = reference[k].y - ry
    dot += px * qx + py * qy
    cross += px * qy - py * qx
    norm += px * px + py * py
  }
  if (!(norm > 0)) return moving
  const angle = Math.atan2(cross, dot)
  const scale = Math.hypot(dot, cross) / norm
  const c = Math.cos(angle) * scale,
    s = Math.sin(angle) * scale
  const out = {}
  for (const [k, p] of Object.entries(moving)) {
    const px = p.x - mx,
      py = p.y - my
    out[k] = { x: rx + c * px - s * py, y: ry + s * px + c * py }
  }
  return out
}

// Lay out the match graph.
//   n: photo count; edges: [{ a, b, weight }] (weight: the pair's inlier count)
//   positions: optional array of n { x, y } | null, in metres or model units with y
//     north (or the model's "up" view); the photos that have one are pinned there.
// → { x: Float64Array, y: Float64Array, pinned: Uint8Array }, y growing downward as
//   on a canvas; any scale (the view fits it), one LAYOUT_UNIT for a typical pair.
export function layoutMatchGraph({ n, edges = [], positions = null, seed = 1 }) {
  const x = new Float64Array(n),
    y = new Float64Array(n)
  const pinned = new Uint8Array(n)
  if (!n) return { x, y, pinned }
  const rand = rng(seed)
  const kept = layoutEdges(n, edges)
  const adj = adjacency(n, kept)
  const groups = components(n, adj)

  const hasPos = (i) => positions?.[i] && Number.isFinite(positions[i].x) && Number.isFinite(positions[i].y)
  const anyPos = positions && Array.from({ length: n }, (_, i) => i).some(hasPos)
  if (!anyPos) {
    layoutGroups(groups, kept, adj, n, x, y, rand)
    return { x, y, pinned }
  }

  // Pinned photos, north up, scaled so pinned pairs are a unit long on average.
  const lens = []
  for (const e of kept) {
    if (hasPos(e.a) && hasPos(e.b)) {
      const d = Math.hypot(positions[e.a].x - positions[e.b].x, positions[e.a].y - positions[e.b].y)
      if (d > 0) lens.push(d / e.len)
    }
  }
  lens.sort((p, q) => p - q)
  let scale = lens.length ? LAYOUT_UNIT / lens[lens.length >> 1] : 0
  if (!scale) {
    // No pair between two pinned photos: spread the positions over a square that
    // gives each photo about a unit of room.
    let minx = Infinity,
      miny = Infinity,
      maxx = -Infinity,
      maxy = -Infinity,
      count = 0
    for (let i = 0; i < n; i++) {
      if (!hasPos(i)) continue
      count++
      minx = Math.min(minx, positions[i].x)
      maxx = Math.max(maxx, positions[i].x)
      miny = Math.min(miny, positions[i].y)
      maxy = Math.max(maxy, positions[i].y)
    }
    const span = Math.max(maxx - minx, maxy - miny)
    scale = span > 0 ? (LAYOUT_UNIT * Math.sqrt(count)) / span : 1
  }
  for (let i = 0; i < n; i++) {
    if (!hasPos(i)) continue
    x[i] = positions[i].x * scale
    y[i] = -positions[i].y * scale
    pinned[i] = 1
  }

  // Unpinned photos in a group with pinned ones: breadth-first from the pinned, each
  // at the mean of its placed neighbours plus a little deterministic jitter.
  const placed = Uint8Array.from(pinned)
  const looseGroups = []
  const inGroup = new Uint8Array(n)
  for (const members of groups) {
    const seeds = members.filter((m) => pinned[m])
    if (!seeds.length) {
      looseGroups.push(members)
      continue
    }
    const queue = [...seeds]
    for (let h = 0; h < queue.length; h++) {
      for (const { to } of adj[queue[h]]) {
        if (placed[to]) continue
        let sx = 0,
          sy = 0,
          c = 0
        for (const { to: nb } of adj[to]) {
          if (!placed[nb]) continue
          sx += x[nb]
          sy += y[nb]
          c++
        }
        x[to] = sx / c + (rand() - 0.5) * LAYOUT_UNIT * 0.5
        y[to] = sy / c + (rand() - 0.5) * LAYOUT_UNIT * 0.5
        placed[to] = 1
        queue.push(to)
      }
    }
    if (seeds.length < members.length) {
      for (const m of members) inGroup[m] = 1
      refine(members, kept, inGroup, pinned, x, y, REFINE_ITERS, rand)
      for (const m of members) inGroup[m] = 0
    }
  }

  // Groups with no position at all: by matches, packed below the positioned photos.
  if (looseGroups.length) {
    let minx = Infinity,
      maxy = -Infinity
    for (let i = 0; i < n; i++) {
      if (!placed[i]) continue
      minx = Math.min(minx, x[i])
      maxy = Math.max(maxy, y[i])
    }
    layoutGroups(looseGroups, kept, adj, n, x, y, rand, minx, maxy + GROUP_GAP * 2 * LAYOUT_UNIT)
  }
  return { x, y, pinned }
}
