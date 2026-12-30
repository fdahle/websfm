// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Which photos to match: every pair, neighbours in capture order, the nearest cameras, or
// the photos that look alike (Match Features ▸ Pairing).
import { preselectPairs } from '../../../src/core/features/preselect.js'
import { sequentialPairs } from '../../../src/core/features/sequentialPairs.js'
import {
  diverseSimilar,
  retrievalPairs,
  sampleImageRows,
  samplesPerImage,
  spreadExtras,
  trainCodebook,
  vladEncode,
} from '../../../src/core/features/retrieval.js'
import { descriptorsAsFloat } from '../../../src/core/features/siftDescriptors.js'
import { SIFT_DESC_LEN } from '../../../src/core/features/siftFeatures.js'
import { MATCH_DEFAULTS } from '../../../src/core/defaults.user.js'
import { RETRIEVAL_TUNING } from '../../../src/core/tuning.js'

const everyPair = (n) => {
  const out = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push([i, j])
  return out
}

function nearest(images, { neighbors = 10, maxDistance = Infinity }) {
  const items = images.map((im, i) => {
    const p = im.position
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) throw new TypeError(`Image "${im.id}" has no position`)
    return { uuid: String(i), pos: [p.x, p.y] }
  })
  return [...preselectPairs(items, { maxNeighbors: neighbors, maxDistance })]
    .map((key) => key.split('--').map(Number))
    .map(([a, b]) => (a < b ? [a, b] : [b, a]))
    .sort((p, q) => p[0] - q[0] || p[1] - q[1])
}

function similar(images, { neighbors = MATCH_DEFAULTS.retrievalNeighbors }) {
  const n = images.length,
    k = Math.max(1, Math.floor(neighbors)),
    width = k + spreadExtras(k)
  const kindOf = ({ features: f }) => `${f?.detector ?? 'sift'} ${f?.descriptorSize ?? SIFT_DESC_LEN}`
  if (images.some((im) => kindOf(im) !== kindOf(images[0])))
    throw new TypeError("method 'similar' needs features of one detector")
  if (n <= width + 1) return everyPair(n)
  const dim = images[0].features?.descriptorSize ?? SIFT_DESC_LEN
  const floats = (im) => {
    const d = im.features?.descriptors
    if (!d) throw new TypeError(`Image "${im.id}" has no descriptors: pass what detect() returned`)
    return descriptorsAsFloat(d)
  }
  const { seed, words: wanted, kmeansIterations: iterations, diversePool } = RETRIEVAL_TUNING
  const per = samplesPerImage(n)
  const parts = images.map((im, i) => sampleImageRows(floats(im), dim, per, seed, i))
  const samples = new Float32Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) {
    samples.set(p, at)
    at += p.length
  }
  const { codebook, words } = trainCodebook(samples, dim, { words: wanted, iterations, seed })
  const len = words * dim
  const vectors = new Float32Array(n * len)
  images.forEach((im, i) => vectors.set(vladEncode(floats(im), dim, codebook, words), i * len))
  const { index } = diverseSimilar(vectors, len, k, width - k, diversePool)
  return retrievalPairs(index, width)
}

const METHODS = {
  all: (images) => everyPair(images.length),
  sequence: (images, { overlap = 10, closed = false }) =>
    sequentialPairs(
      images.map((_, i) => i),
      { overlap, loopClosure: closed },
    ),
  position: nearest,
  similar,
}

/** The pairs of `images` worth matching, as [{ a, b }] of their ids. */
export function selectPairs(images, { method = 'all', ...options } = {}) {
  if (!Array.isArray(images)) throw new TypeError('selectPairs needs a list of images')
  if (!METHODS[method]) throw new RangeError(`method is ${Object.keys(METHODS).join(', ')}, not "${method}"`)
  return METHODS[method](images, options).map(([i, j]) => ({ a: images[i].id, b: images[j].id }))
}
