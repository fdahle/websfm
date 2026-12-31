// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A cloud's positions in a product frame, a chunk at a time. The frame positions of a
// whole cloud are 24 bytes a point beside the cloud itself (5.8 GB at 240 M points); a
// step that reads the points in order, once or a few times over, needs one chunk of them.
//
// The list has the shape of a position array split in chunks (core/bufferLimit.js
// posChunks), so what reads those reads this: chunk k is computed when it is asked for,
// into one buffer, and stays valid until another chunk is asked for. Pure.

import { fromSfmPacked } from './projection.js'

const CHUNK_POINTS = 2 ** 18

/**
 * @param {ArrayLike<number>} pos  xyz per point, in the cloud's own coordinates
 * @param {number} count
 * @param {{ fromSfm: Function } | null} frame  null: the cloud's own coordinates
 * @param {{ chunkPoints?: number, onChunk?: () => void }} opts  points per chunk (a power
 *   of two); a call for each chunk read, for a progress bar
 * @returns {Float64Array[]}  the chunks, the last shorter
 */
export function framedChunks(pos, count, frame, { chunkPoints = CHUNK_POINTS, onChunk = null } = {}) {
  const chunks = []
  let buffer = null,
    held = -1
  const chunk = (k) => {
    const from = 3 * k * chunkPoints,
      to = 3 * Math.min(count, (k + 1) * chunkPoints)
    const fresh = held !== k
    held = k
    if (fresh) onChunk?.()
    const src = pos.subarray(from, to)
    if (!frame) return src
    buffer ??= new Float64Array(3 * Math.min(count, chunkPoints))
    const dst = buffer.subarray(0, to - from)
    return fresh ? fromSfmPacked(frame, src, dst, (to - from) / 3) : dst
  }
  for (let k = 0; k * chunkPoints < count; k++)
    Object.defineProperty(chunks, k, { get: () => chunk(k), enumerable: true, configurable: true })
  return chunks
}

/** `fn(chunk, n, first)` for each chunk of `pos` (one array, or a list of chunks): its
 *  first `n` points, the first of them being the cloud's point `first`. */
export function eachChunk(pos, count, fn) {
  const chunks = Array.isArray(pos) ? pos : [pos]
  for (let k = 0, first = 0; first < count; k++) {
    const c = chunks[k]
    const n = Math.min(count - first, c.length / 3)
    fn(c, n, first)
    first += n
  }
}
