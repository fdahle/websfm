// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The order a depth run computes its maps in. A map reads its own photo's raster and its
// source views'; the raster cache (workers/ops/depthRasters.js) holds each raster from the
// map before its first use to the map after its last, so the order decides how many photos
// sit in memory at once (memBudget.js peakLiveRasterBytes). File-name order runs along a
// flight strip, and a photo is also a source to the next strip's maps, so the cache holds
// about a strip and a half; an order along the view graph keeps a photo's uses together.
// Each map's result does not depend on when it runs (its random streams are seeded from the
// photo itself, depthMap.js), and the run hands its maps back in image order, so the order
// changes the memory the run needs and nothing it makes.

import { peakLiveRasterBytes, depthRasterBytes } from './memBudget.js'
import { depthRasterMasked } from './depthMap.js'

// Each raster's maps: users[r] = the map positions whose `uses` list r.
function rasterUsers(uses, n) {
  const users = Array.from({ length: n }, () => [])
  uses.forEach((list, k) => {
    for (const r of list) if (r >= 0 && r < n) users[r].push(k)
  })
  return users
}

// The maps sharing a raster with map k (k itself left out), each once.
function neighbours(uses, users, k, seen) {
  const out = []
  for (const r of uses[k]) {
    const list = users[r]
    if (!list) continue
    for (const j of list) {
      if (j === k || seen[j] === k + 1) continue
      seen[j] = k + 1
      out.push(j)
    }
  }
  return out
}

/**
 * A Cuthill–McKee order (Cuthill and McKee 1969) of the maps over the graph "shares a raster": breadth first from a
 * pseudo-peripheral map (a far end of the block), neighbours by rising degree, so the run
 * sweeps across the block in fronts as narrow as the graph allows. Each component in turn.
 */
export function cuthillMcKeeOrder(uses, nRasters) {
  const m = uses.length
  const users = rasterUsers(uses, nRasters)
  const seen = new Int32Array(m)
  const adj = Array.from({ length: m }, (_, k) => neighbours(uses, users, k, seen))
  const degree = adj.map((a) => a.length)
  const byDegree = (a, b) => degree[a] - degree[b] || a - b
  for (const a of adj) a.sort(byDegree)
  const placed = new Uint8Array(m)
  const order = []
  // The last level of a breadth-first search from `s` over the unplaced maps.
  const levels = (s) => {
    const dist = new Int32Array(m).fill(-1)
    dist[s] = 0
    let front = [s],
      last = front
    while (front.length) {
      last = front
      const next = []
      for (const u of front)
        for (const v of adj[u]) {
          if (placed[v] || dist[v] >= 0) continue
          dist[v] = dist[u] + 1
          next.push(v)
        }
      front = next
    }
    return { depth: dist[last[0]], last }
  }
  for (;;) {
    let start = -1
    for (let k = 0; k < m; k++) if (!placed[k] && (start < 0 || byDegree(k, start) < 0)) start = k
    if (start < 0) break
    // A pseudo-peripheral start (George and Liu 1979): move to the far level's lowest-degree map
    // while that makes the graph deeper.
    let { depth, last } = levels(start)
    for (let it = 0; it < 4; it++) {
      const cand = last.reduce((a, b) => (byDegree(a, b) <= 0 ? a : b))
      const next = levels(cand)
      if (next.depth <= depth) break
      start = cand
      depth = next.depth
      last = next.last
    }
    placed[start] = 1
    order.push(start)
    for (let h = order.length - 1; h < order.length; h++)
      for (const v of adj[order[h]])
        if (!placed[v]) {
          placed[v] = 1
          order.push(v)
        }
  }
  return order
}

/**
 * A greedy order: from the first map of `seedOrder`, each next map is the one among those
 * sharing a raster with the held set that brings the fewest new bytes in, net of the bytes
 * it lets go (rasters it is the last user of); ties to the earlier position in `seedOrder`.
 * With nothing shared left, the next unplaced map of `seedOrder` starts again.
 */
export function greedyOrder(uses, bytes, seedOrder) {
  const m = uses.length
  const n = bytes.length
  const users = rasterUsers(uses, n)
  const rank = new Int32Array(m)
  seedOrder.forEach((k, i) => (rank[k] = i))
  const remaining = users.map((u) => u.length)
  const loaded = new Uint8Array(n)
  const placed = new Uint8Array(m)
  const frontier = new Set()
  const order = []
  let cursor = 0
  const score = (k) => {
    let s = 0
    for (const r of uses[k]) {
      if (!(r >= 0 && r < n)) continue
      if (!loaded[r]) s += bytes[r]
      if (remaining[r] === 1) s -= bytes[r]
    }
    return s
  }
  while (order.length < m) {
    let pick = -1,
      best = Infinity
    for (const k of frontier) {
      const s = score(k)
      if (s < best || (s === best && rank[k] < rank[pick])) {
        best = s
        pick = k
      }
    }
    if (pick < 0) {
      while (placed[seedOrder[cursor]]) cursor++
      pick = seedOrder[cursor]
    }
    placed[pick] = 1
    frontier.delete(pick)
    order.push(pick)
    for (const r of uses[pick]) {
      if (!(r >= 0 && r < n)) continue
      remaining[r]--
      if (!loaded[r]) {
        loaded[r] = 1
        for (const j of users[r]) if (!placed[j]) frontier.add(j)
      }
    }
  }
  return order
}

/**
 * The order to compute a depth run's maps in: of image order (`uses` as given), a
 * Cuthill–McKee order and a greedy one started from it, the one whose rasters held at once
 * (peakLiveRasterBytes) are fewest; image order on a tie. `uses[k]`: the rasters map k
 * reads, `bytes[r]` raster r's size. → { perm, peak, peakInOrder }: `perm` the positions
 * of `uses` in run order, `peak` its held bytes, `peakInOrder` image order's.
 */
export function depthRunOrder(uses, bytes) {
  const m = uses.length
  const identity = Array.from({ length: m }, (_, k) => k)
  const peakOf = (perm) =>
    peakLiveRasterBytes(
      bytes,
      perm.map((k) => uses[k]),
    )
  const peakInOrder = peakOf(identity)
  let perm = identity,
    peak = peakInOrder
  if (m > 2) {
    const cm = cuthillMcKeeOrder(uses, bytes.length)
    for (const cand of [cm, greedyOrder(uses, bytes, cm)]) {
      const p = peakOf(cand)
      if (p < peak) {
        peak = p
        perm = cand
      }
    }
  }
  return { perm, peak, peakInOrder }
}

/**
 * A depth run's order as the page plans it and the worker runs it: depthRunOrder over the
 * photos' native sizes (the order does not depend on the working size, so both find the
 * same one). `images`: [{ width, height, grey, … }] as depthRunViews takes them, `uses` its
 * result. → { perm, uses }: the positions of `uses` in run order, and `uses` in that order.
 */
export function depthRunOrderFor(images, uses) {
  const bytes = depthRasterBytes(
    images.map((im) => Math.max(1, (im.width || 1) * (im.height || 1))),
    images.map((im) => !!im.grey),
    images.map(depthRasterMasked),
  )
  const { perm } = depthRunOrder(uses, bytes)
  return { perm, uses: perm.map((k) => uses[k]) }
}
