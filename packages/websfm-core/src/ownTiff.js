// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Reads back the GeoTIFFs this package writes (core/products/geotiff.js createCogBuilder: one
// band or RGBA, tiled, DEFLATE), with the part of the npm package geotiff's interface the
// app's code uses: the build puts this in its place (build.mjs), so an orthophoto over a DEM
// built in blocks needs no reader for every other TIFF there is.
const TYPE_BYTES = { 3: 2, 4: 4, 12: 8, 16: 8 }

async function viewOf(blob, from, length) {
  return new DataView(await blob.slice(from, from + length).arrayBuffer())
}

// One directory's tags as numbers: { tags: Map code → [values], next }.
async function readDirectory(blob, at, big) {
  const countBytes = big ? 8 : 2,
    entryBytes = big ? 20 : 12,
    wordBytes = big ? 8 : 4
  const word = (v, o) => (big ? Number(v.getBigUint64(o, true)) : v.getUint32(o, true))
  const head = await viewOf(blob, at, countBytes)
  const n = big ? Number(head.getBigUint64(0, true)) : head.getUint16(0, true)
  const v = await viewOf(blob, at + countBytes, n * entryBytes + wordBytes)
  const tags = new Map()
  for (let i = 0; i < n; i++) {
    const o = i * entryBytes
    const type = v.getUint16(o + 2, true),
      count = word(v, o + 4),
      size = TYPE_BYTES[type]
    if (!size) continue
    const inline = o + 4 + wordBytes
    const from = size * count <= wordBytes ? v : await viewOf(blob, word(v, inline), size * count)
    const base = from === v ? inline : 0
    tags.set(
      v.getUint16(o, true),
      Array.from({ length: count }, (_, k) => {
        const p = base + k * size
        if (type === 3) return from.getUint16(p, true)
        if (type === 4) return from.getUint32(p, true)
        return type === 12 ? from.getFloat64(p, true) : Number(from.getBigUint64(p, true))
      }),
    )
  }
  return { tags, next: word(v, n * entryBytes) }
}

async function inflate(blob) {
  return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()
}

function imageOf(blob, tags) {
  const one = (code, fallback) => tags.get(code)?.[0] ?? fallback
  const width = one(256),
    height = one(257),
    tileW = one(322),
    tileH = one(323)
  const spp = one(277, 1),
    bits = one(258),
    compression = one(259, 1)
  const Values = bits === 32 && one(339, 1) === 3 ? Float32Array : bits === 8 ? Uint8Array : null
  if (!tileW || !Values || ![1, 8].includes(compression)) throw new Error('This GeoTIFF was not written by websfm-core')
  const across = Math.ceil(width / tileW)
  const offsets = tags.get(324),
    sizes = tags.get(325)
  return {
    getWidth: () => width,
    getHeight: () => height,
    async readRasters({ window = [0, 0, width, height], samples = Array.from({ length: spp }, (_, i) => i) } = {}) {
      const [x0, y0, x1, y1] = window
      const w = x1 - x0,
        h = y1 - y0
      const out = samples.map(() => new Values(w * h))
      for (let ty = Math.floor(y0 / tileH); ty * tileH < y1; ty++)
        for (let tx = Math.floor(x0 / tileW); tx * tileW < x1; tx++) {
          const k = ty * across + tx
          // A tile without data is left out of the file.
          if (!sizes[k]) {
            if (Values === Float32Array) fill(out, NaN, tx, ty)
            continue
          }
          const part = blob.slice(offsets[k], offsets[k] + sizes[k])
          const tile = new Values(compression === 8 ? await inflate(part) : await part.arrayBuffer())
          each(tx, ty, (to, from) => samples.forEach((s, i) => (out[i][to] = tile[from * spp + s])))
        }
      return out

      function fill(planes, value, tx, ty) {
        each(tx, ty, (to) => planes.forEach((p) => (p[to] = value)))
      }
      function each(tx, ty, put) {
        const left = tx * tileW,
          top = ty * tileH
        for (let y = Math.max(y0, top); y < Math.min(y1, top + tileH); y++)
          for (let x = Math.max(x0, left); x < Math.min(x1, left + tileW); x++)
            put((y - y0) * w + x - x0, (y - top) * tileW + x - left)
      }
    },
  }
}

export async function fromBlob(blob) {
  const head = await viewOf(blob, 0, 16)
  const version = head.getUint16(2, true)
  if (head.getUint16(0, true) !== 0x4949 || ![42, 43].includes(version))
    throw new Error('This GeoTIFF was not written by websfm-core')
  const big = version === 43
  const images = []
  for (let at = big ? Number(head.getBigUint64(8, true)) : head.getUint32(4, true); at;) {
    const { tags, next } = await readDirectory(blob, at, big)
    images.push(imageOf(blob, tags))
    at = next
  }
  return { getImageCount: async () => images.length, getImage: async (i = 0) => images[i] }
}
