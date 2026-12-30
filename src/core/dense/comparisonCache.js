// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The streamed consistency check's comparison cache (fusion.js fuseDepthMapsStreamed):
// depth planes held up to `cacheBytes`, evicting the plane wanted furthest ahead in the
// known request sequence (Belady's MIN). Each slab plans its own sequence (each visited
// reference's culled, nearest-first candidates), and a reference whose pixels all settle
// early passes over the rest of its requests unread. A plane's next use is therefore
// looked up when an eviction needs it, as the first position at or after the current
// one in the current sequence: a plane cached in an earlier slab, or one whose turn an
// early stop passed over, is judged by when this sequence wants it, not by a position
// that no longer comes. Only the choice of what to keep changes; the planes and their
// order of use do not, so neither does the cloud.

/**
 * load(ci) → the plane (sync or async); sizeOf(plane) → its bytes.
 * → { plan(seq), skip(n), take(ci), stats: { reads, hits, loadMs } }
 */
export function comparisonCache(cacheBytes, load, sizeOf, now = () => 0) {
  const cache = new Map() // ci → plane
  let uses = new Map(), // ci → { at: its positions in the sequence, ascending; k: cursor }
    pos = 0,
    cached = 0
  const stats = { reads: 0, hits: 0, loadMs: 0 }
  const nextUse = (ci) => {
    const u = uses.get(ci)
    if (!u) return Infinity
    while (u.k < u.at.length && u.at[u.k] < pos) u.k++
    return u.k < u.at.length ? u.at[u.k] : Infinity
  }
  return {
    stats,
    /** Start a new request sequence (a slab's), served from the planes already held. */
    plan(seq) {
      const lists = new Map()
      for (let p = 0; p < seq.length; p++) {
        let l = lists.get(seq[p])
        if (!l) lists.set(seq[p], (l = []))
        l.push(p)
      }
      uses = new Map()
      for (const [ci, l] of lists) uses.set(ci, { at: Int32Array.from(l), k: 0 })
      pos = 0
    },
    /** Pass over the next `n` requests without reading them. */
    skip(n) {
      pos += n
    },
    /** Serve the next request, plane `ci`. */
    async take(ci) {
      pos++
      const held = cache.get(ci)
      if (held) {
        stats.hits++
        return held
      }
      const t = now()
      const plane = await load(ci)
      stats.loadMs += now() - t
      stats.reads++
      cache.set(ci, plane)
      cached += sizeOf(plane)
      while (cached > cacheBytes && cache.size > 1) {
        let far = -1,
          farKey = -1
        for (const cj of cache.keys()) {
          if (cj === ci) continue
          const n = nextUse(cj)
          if (n > far) {
            far = n
            farKey = cj
          }
        }
        if (farKey < 0) break
        cached -= sizeOf(cache.get(farKey))
        cache.delete(farKey)
      }
      return plane
    },
  }
}
