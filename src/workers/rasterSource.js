// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

/* global FileReaderSync */
// Compute-image sources for the workers: a plain image URL (decoded whole, as
// always) or a tiled pyramid (core/io/rasterPyramid.js) for an image past the canvas
// limit. Worker-only (OffscreenCanvas, Compression/DecompressionStream).
//
// Tiles are the raw pixel bytes (1 channel for a gray scan, 3 for RGB), deflate-raw
// compressed — not PNG: reading one needs no image decode, only an inflate and a row
// copy, and a gray scan stays one byte per pixel instead of the canvas's four. Built
// with the native CompressionStream; read with fflate's synchronous inflate, so a
// window read is synchronous like a bitmap crop (the fiducial matcher's callback is).
//
//   descriptor = { kind: 'pyramid', index, blob }   (index: rasterPyramid buildIndex)

import {
  needsPyramid,
  planPyramid,
  buildIndex,
  createLevelCascade,
  levelFor,
  levelScale,
  levelServesAsIs,
  tilesForRect,
  tileRange,
  PYRAMID_TUNING,
} from '../core/io/rasterPyramid.js'
import { percentileRange } from '../core/io/tonalStretch.js'
import { readTiffTag } from '../utils/tiff.js'
import { inflateSync } from 'fflate'
import { RESIDENT_TUNING } from '../core/tuning.js'
import { resizeScale } from '../core/sfm/geometry.js'
import { MAX_BUFFER_BYTES } from '../core/bufferLimit.js'

export const isPyramid = (src) => src?.kind === 'pyramid'

async function deflate(bytes) {
  return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).blob()
}

let geotiffModule
async function openTiff(blob) {
  geotiffModule ??= import('geotiff')
  const g = await geotiffModule
  // fromBlob reads ranges with FileReader (browser); node tests hand small blobs whole.
  return typeof FileReader === 'undefined' ? g.fromArrayBuffer(await blob.arrayBuffer()) : g.fromBlob(blob)
}

// ── build ───────────────────────────────────────────────────────────────────

/**
 * Build a pyramid from a TIFF without decoding it whole: row bands are read by
 * window (geotiff), converted to 8-bit gray or RGB (16-bit: stretched between the
 * 0.5 / 99.5 % levels of an overview, as the full transcode does), and streamed
 * through the level cascade; each finished tile is compressed at once.
 * Returns { index, blob, displayBlob, thumbBlob, srcInfo }.
 */
export async function buildPyramidFromTiff(
  file,
  {
    tileSize = PYRAMID_TUNING.tileSize,
    minLong = PYRAMID_TUNING.minLong,
    onProgress,
    displayMax = 8192,
    previews = true,
  } = {},
) {
  const tiff = await openTiff(file)
  const image = await tiff.getImage()
  const W = image.getWidth(),
    H = image.getHeight()
  const spp = image.getSamplesPerPixel()
  const fd = image.getFileDirectory()
  const bpsRaw = image.getBitsPerSample?.() ?? (await readTiffTag(fd, 'BitsPerSample'))
  const bps = Array.isArray(bpsRaw) ? bpsRaw[0] : bpsRaw
  const photometric = image.getPhotometricInterpretation?.() ?? (await readTiffTag(fd, 'PhotometricInterpretation'))
  const gray = (spp === 1 || spp === 2) && (photometric === 0 || photometric === 1)
  const channels = gray ? 1 : 3
  const plain = (bps === 8 || bps === 16) && (gray || photometric === 2)
  const srcInfo = {
    width: W,
    height: H,
    samplesPerPixel: spp,
    bitsPerSample: bps,
    photometric,
    srcBytes: file.size,
    channels,
  }

  // 16-bit: one stretch for the whole image, from a decimated overview.
  let range = null
  if (plain && bps === 16) {
    const s = Math.min(1, 2048 / Math.max(W, H))
    const ov = await image.readRasters({
      interleave: true,
      width: Math.max(1, Math.round(W * s)),
      height: Math.max(1, Math.round(H * s)),
    })
    range = percentileRange(ov, spp)
    srcInfo.stretch = range
  }
  const toChannels = (raw, rows) => {
    const n = W * rows,
      out = new Uint8Array(n * channels)
    if (!plain) {
      // readRGB: always 3 channels. A gray scan that is not 8/16-bit (1/4/12-bit,
      // float) comes back with R = G = B, so it keeps one channel: its R.
      if (channels === 3) {
        out.set(raw.subarray ? raw.subarray(0, n * 3) : Array.prototype.slice.call(raw, 0, n * 3))
        return out
      }
      for (let i = 0; i < n; i++) out[i] = raw[i * 3]
      return out
    }
    const lo = range?.lo ?? 0,
      span = range ? Math.max(1, range.hi - range.lo) : 1
    const invert = gray && photometric === 0
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < channels; c++) {
        let v = raw[i * spp + c]
        if (range) v = Math.min(255, Math.max(0, Math.round(((v - lo) * 255) / span)))
        out[i * channels + c] = invert ? 255 - v : v
      }
    }
    return out
  }

  const plan = planPyramid(W, H, { tileSize, minLong })
  const tiles = plan.levels.map((L) => new Array(L.cols * L.rows))
  const pending = []
  const cascade = createLevelCascade(plan, channels, (k, y0, rows, data) => {
    const L = plan.levels[k]
    const row = y0 / tileSize
    for (let col = 0; col < L.cols; col++) {
      const x0 = col * tileSize,
        w = Math.min(tileSize, L.width - x0)
      const t = new Uint8Array(w * rows * channels)
      for (let r = 0; r < rows; r++)
        t.set(data.subarray((r * L.width + x0) * channels, (r * L.width + x0 + w) * channels), r * w * channels)
      pending.push(
        deflate(t).then((b) => {
          tiles[k][row * L.cols + col] = b
        }),
      )
    }
  })
  for (let y = 0; y < H; y += tileSize) {
    const y1 = Math.min(H, y + tileSize)
    const window = [0, y, W, y1]
    const raw = plain
      ? await image.readRasters({ window, interleave: true })
      : await image.readRGB({ window, interleave: true })
    cascade.push(toChannels(raw, y1 - y), y1 - y)
    // Keep at most a few bands' tiles compressing at once.
    if (pending.length > 4 * plan.levels[0].cols) await Promise.all(pending.splice(0))
    onProgress?.(y1, H)
  }
  cascade.finish()
  await Promise.all(pending)
  const flat = tiles.flat()
  const index = buildIndex(
    plan,
    flat.map((b) => b.size),
    channels,
  )
  const desc = { kind: 'pyramid', index, blob: new Blob(flat) }

  if (!previews) return { ...desc, displayBlob: null, thumbBlob: null, srcInfo }
  // Display JPEG and thumbnail from the levels, never from native pixels.
  const levelAt = (maxLong) => plan.levels.findIndex((L) => Math.max(L.width, L.height) <= maxLong)
  const displayBlob = await encodeLevel(desc, Math.max(0, levelAt(displayMax)), 'image/jpeg', 0.9)
  const tk = levelAt(1024)
  const thumbBlob = await encodeLevel(desc, tk < 0 ? plan.levels.length - 1 : tk, 'image/jpeg', 0.7, 512)
  return { ...desc, displayBlob, thumbBlob, srcInfo }
}

async function encodeLevel(desc, k, type, quality, maxLong = Infinity) {
  const L = desc.index.levels[k]
  const r = readLevelRect(await openPyramid(desc), k, { x0: 0, y0: 0, x1: L.width, y1: L.height })
  // CPU canvases (as utils/maskCanvas.js maskFromSource): pixels in, an encode out.
  let canvas = new OffscreenCanvas(r.width, r.height)
  canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(r.data, r.width, r.height), 0, 0)
  if (Math.max(r.width, r.height) > maxLong) {
    const s = maxLong / Math.max(r.width, r.height)
    const small = new OffscreenCanvas(Math.max(1, Math.round(r.width * s)), Math.max(1, Math.round(r.height * s)))
    small.getContext('2d', { willReadFrequently: true }).drawImage(canvas, 0, 0, small.width, small.height)
    canvas = small
  }
  return canvas.convertToBlob({ type, quality })
}

// ── read ────────────────────────────────────────────────────────────────────

// Decoded tiles, bounded by bytes (RESIDENT_TUNING.rasterTileCacheMiB).
const TILE_CACHE_BYTES = RESIDENT_TUNING.rasterTileCacheMiB * 2 ** 20
const tileCache = new Map()
let tileCacheBytes = 0
/**
 * Open a pyramid for synchronous reads. In a worker each tile's bytes are sliced off
 * the Blob on demand with FileReaderSync — the container (1–3 GB for a native KH-9
 * frame) is never held whole. Without FileReaderSync (node tests) the Blob is read
 * once into memory.
 */
export async function openPyramid(desc) {
  if (typeof FileReaderSync !== 'undefined') {
    const reader = new FileReaderSync()
    return {
      ...desc,
      readRange: (offset, length) => new Uint8Array(reader.readAsArrayBuffer(desc.blob.slice(offset, offset + length))),
    }
  }
  const bytes = new Uint8Array(await desc.blob.arrayBuffer())
  return { ...desc, readRange: (offset, length) => bytes.subarray(offset, offset + length) }
}

function tileBytes(src, k, col, row) {
  const key = `${src.index.bytes}:${src.blob.size}:${k}:${col}:${row}`
  const hit = tileCache.get(key)
  if (hit) {
    tileCache.delete(key)
    tileCache.set(key, hit)
    return hit
  }
  const { offset, length } = tileRange(src.index, k, col, row)
  const bytes = inflateSync(src.readRange(offset, length))
  tileCache.set(key, bytes)
  tileCacheBytes += bytes.length
  while (tileCacheBytes > TILE_CACHE_BYTES && tileCache.size > 1) {
    const [oldKey, old] = tileCache.entries().next().value
    tileCache.delete(oldKey)
    tileCacheBytes -= old.length
  }
  return bytes
}

/**
 * RGBA pixels of a level-pixel rect of level k (clipped to the level); `src` from
 * openPyramid. `one` with a one-channel (grey) pyramid: its one channel, 1 B a pixel,
 * the same values as the RGBA's red.
 */
export function readLevelRect(src, k, rect, { one = false } = {}) {
  const { index } = src
  const L = index.levels[k],
    C = index.channels,
    ts = index.tileSize
  const x0 = Math.max(0, Math.floor(rect.x0)),
    y0 = Math.max(0, Math.floor(rect.y0))
  const x1 = Math.min(L.width, Math.ceil(rect.x1)),
    y1 = Math.min(L.height, Math.ceil(rect.y1))
  const w = Math.max(0, x1 - x0),
    h = Math.max(0, y1 - y0)
  const grey = one && C === 1
  const out = new Uint8ClampedArray(w * h * (grey ? 1 : 4))
  for (const p of tilesForRect(index, k, { x0, y0, x1, y1 })) {
    const t = tileBytes(src, k, p.col, p.row)
    const tw = Math.min(ts, L.width - p.col * ts)
    if (grey) {
      for (let r = 0; r < p.sh; r++) {
        const s = (p.sy + r) * tw + p.sx
        out.set(t.subarray(s, s + p.sw), (p.dy + r) * w + p.dx)
      }
      continue
    }
    for (let r = 0; r < p.sh; r++) {
      let s = ((p.sy + r) * tw + p.sx) * C,
        d = ((p.dy + r) * w + p.dx) * 4
      for (let x = 0; x < p.sw; x++, s += C, d += 4) {
        if (C === 1) {
          out[d] = out[d + 1] = out[d + 2] = t[s]
        } else {
          out[d] = t[s]
          out[d + 1] = t[s + 1]
          out[d + 2] = t[s + 2]
        }
        out[d + 3] = 255
      }
    }
  }
  return { data: out, width: w, height: h }
}

// A grey result as rasterize's one-channel shape: `channel` (a Uint8Array, 1 B a pixel)
// in place of the RGBA `data`.
const asChannel = (data) => ({ data: null, channel: new Uint8Array(data.buffer, data.byteOffset, data.length) })

/**
 * rasterize() for a pyramid: the whole image, long side ≤ maxDim, with the same
 * result shape ({ data, width, height, scale, scaleXY, natW, natH }). `channel` with a
 * grey pyramid: its one channel as `channel` and no `data`, never widened to RGBA (four
 * times the bytes; a large film scan's RGBA alone is near one buffer).
 */
export function rasterizePyramid(src, maxDim, { channel = false } = {}) {
  const { width: natW, height: natH } = src.index
  const scale = Math.min(1, maxDim / Math.max(natW, natH))
  // Within 2 % of a level: that level as it is, no resample (and none of the canvas
  // copies a resample makes — each the size of the result).
  const k = levelFor(src.index, scale, { slack: LEVEL_SLACK })
  const L = src.index.levels[k]
  if (levelServesAsIs(src.index, k, scale, { slack: LEVEL_SLACK })) {
    const one = channel && src.index.channels === 1
    const lvl = readLevelRect(src, k, { x0: 0, y0: 0, x1: L.width, y1: L.height }, { one })
    // A level's pixel is exactly 2^k native pixels (rasterPyramid.js), whatever its
    // last partial column.
    const s = levelScale(k)
    const px = one ? asChannel(lvl.data) : { data: lvl.data }
    return { ...px, width: L.width, height: L.height, scale: s, scaleXY: [s, s], natW, natH }
  }
  const r = rasterizePyramidTo(src, Math.max(1, Math.round(natW * scale)), Math.max(1, Math.round(natH * scale)), {
    channel,
  })
  return { ...r, scale }
}
const LEVEL_SLACK = 0.02

/**
 * The whole image resampled to exactly width × height: the coarsest level at or above
 * that scale, resampled over the native extent (edge-aligned, as drawImage of the
 * full image does), so `scaleXY` = target / native per axis exactly as for a URL.
 * `channel`: a grey pyramid's one channel, as rasterizePyramid.
 */
export function rasterizePyramidTo(src, width, height, { channel = false } = {}) {
  const { width: natW, height: natH } = src.index
  const one = channel && src.index.channels === 1
  const bytes = one ? 1 : 4
  // The result is one buffer; past one canvas it never meets a canvas (below).
  if (bytes * width * height > MAX_BUFFER_BYTES) {
    throw new Error(
      `rasterize: ${width}×${height} px of a ${natW}×${natH} image exceeds one buffer ` +
        `(${Math.floor(MAX_BUFFER_BYTES / bytes / 1e6)} MP${one ? '' : ' of RGBA'}) — use a lower resolution`,
    )
  }
  const shaped = (data) => (one ? asChannel(data) : { data })
  const k = levelFor(src.index, Math.max(width / natW, height / natH))
  const L = src.index.levels[k]
  // A level past one canvas (level 0 of a scan over ~200 MP, asked for more than half its
  // size), or a result past one (a depth map of a large scan in tiles), cannot be drawn:
  // average the level down in bands instead, never holding it whole.
  if ((needsPyramid(L.width, L.height) || needsPyramid(width, height)) && (width !== L.width || height !== L.height)) {
    const s = levelScale(k)
    const data = resampleLevelBands(src, k, natW * s, natH * s, width, height, { one })
    return {
      ...shaped(data),
      width,
      height,
      scale: width / natW,
      scaleXY: resizeScale(width, height, natW, natH),
      natW,
      natH,
    }
  }
  const same = width === L.width && height === L.height
  let data = readLevelRect(src, k, { x0: 0, y0: 0, x1: L.width, y1: L.height }, { one: one && same }).data
  if (!same) {
    const from = new OffscreenCanvas(L.width, L.height)
    from.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(data, L.width, L.height), 0, 0)
    const dst = new OffscreenCanvas(width, height)
    const ctx = dst.getContext('2d', { willReadFrequently: true })
    ctx.imageSmoothingQuality = 'high'
    // The native extent in level pixels (the last pixel may be partial).
    const s = levelScale(k)
    ctx.drawImage(from, 0, 0, natW * s, natH * s, 0, 0, width, height)
    data = ctx.getImageData(0, 0, width, height).data
    // A level within one canvas is small: its grey is the RGBA's red, taken here.
    if (one) data = firstOf4(data)
  }
  return {
    ...shaped(data),
    width,
    height,
    scale: width / natW,
    scaleXY: resizeScale(width, height, natW, natH),
    natW,
    natH,
  }
}

function firstOf4(data) {
  const v = new Uint8ClampedArray(data.length >> 2)
  for (let i = 0; i < v.length; i++) v[i] = data[i * 4]
  return v
}

// Area-average taps along one axis: output pixel i covers [i·f, (i+1)·f) of a source
// `extent` long (f = extent / n, the last source pixel may be partial), and each source
// pixel weighs the share of that span it covers. → start index, tap offsets, weights.
export function boxTaps(extent, n, limit) {
  const f = extent / n
  const start = new Int32Array(n),
    off = new Int32Array(n + 1),
    w = []
  for (let i = 0; i < n; i++) {
    const a = i * f,
      b = Math.min((i + 1) * f, limit)
    const j0 = Math.min(limit - 1, Math.floor(a)),
      j1 = Math.max(j0 + 1, Math.min(limit, Math.ceil(b)))
    start[i] = j0
    let sum = 0
    const k0 = w.length
    for (let j = j0; j < j1; j++) {
      const o = Math.max(0, Math.min(b, j + 1) - Math.max(a, j))
      w.push(o)
      sum += o
    }
    for (let t = k0; t < w.length; t++) w[t] = sum > 0 ? w[t] / sum : 1 / (w.length - k0)
    off[i + 1] = w.length
  }
  return { start, off, w: Float32Array.from(w) }
}

// Level `k` averaged down to width × height (its native extent extW × extH level px), read
// in bands of rows so the level is never held whole. RGBA, alpha 255; `one` with a grey
// pyramid: its one channel, the same values as the RGBA's red (the same arithmetic).
const RESAMPLE_BAND_ROWS = 128
export function resampleLevelBands(src, k, extW, extH, width, height, { one = false } = {}) {
  const L = src.index.levels[k]
  const tx = boxTaps(extW, width, L.width),
    ty = boxTaps(extH, height, L.height)
  if (one && src.index.channels === 1) return resampleGreyBands(src, k, L, tx, ty, width, height)
  const out = new Uint8ClampedArray(width * height * 4)
  const acc = new Float32Array(width * 3)
  for (let oy0 = 0; oy0 < height; oy0 += RESAMPLE_BAND_ROWS) {
    const oy1 = Math.min(height, oy0 + RESAMPLE_BAND_ROWS)
    const sy0 = ty.start[oy0],
      sy1 = ty.start[oy1 - 1] + (ty.off[oy1] - ty.off[oy1 - 1])
    const strip = readLevelRect(src, k, { x0: 0, y0: sy0, x1: L.width, y1: sy1 }).data
    // Each source row of the band averaged across, once.
    const hz = new Float32Array((sy1 - sy0) * width * 3)
    for (let r = 0; r < sy1 - sy0; r++) {
      const sb = r * L.width * 4
      let h = r * width * 3
      for (let ox = 0; ox < width; ox++, h += 3) {
        let cr = 0,
          cg = 0,
          cb = 0
        for (let t = tx.off[ox], p = sb + tx.start[ox] * 4; t < tx.off[ox + 1]; t++, p += 4) {
          const wt = tx.w[t]
          cr += wt * strip[p]
          cg += wt * strip[p + 1]
          cb += wt * strip[p + 2]
        }
        hz[h] = cr
        hz[h + 1] = cg
        hz[h + 2] = cb
      }
    }
    for (let oy = oy0; oy < oy1; oy++) {
      acc.fill(0)
      for (let t = ty.off[oy], r = ty.start[oy] - sy0; t < ty.off[oy + 1]; t++, r++) {
        const wt = ty.w[t],
          hb = r * width * 3
        for (let i = 0; i < width * 3; i++) acc[i] += wt * hz[hb + i]
      }
      for (let x = 0, d = oy * width * 4; x < width; x++, d += 4) {
        out[d] = acc[x * 3]
        out[d + 1] = acc[x * 3 + 1]
        out[d + 2] = acc[x * 3 + 2]
        out[d + 3] = 255
      }
    }
  }
  return out
}

// resampleLevelBands of a grey pyramid's one channel.
function resampleGreyBands(src, k, L, tx, ty, width, height) {
  const out = new Uint8ClampedArray(width * height)
  const acc = new Float32Array(width)
  for (let oy0 = 0; oy0 < height; oy0 += RESAMPLE_BAND_ROWS) {
    const oy1 = Math.min(height, oy0 + RESAMPLE_BAND_ROWS)
    const sy0 = ty.start[oy0],
      sy1 = ty.start[oy1 - 1] + (ty.off[oy1] - ty.off[oy1 - 1])
    const strip = readLevelRect(src, k, { x0: 0, y0: sy0, x1: L.width, y1: sy1 }, { one: true }).data
    const hz = new Float32Array((sy1 - sy0) * width)
    for (let r = 0; r < sy1 - sy0; r++) {
      const sb = r * L.width
      for (let ox = 0, h = r * width; ox < width; ox++, h++) {
        let c = 0
        for (let t = tx.off[ox], p = sb + tx.start[ox]; t < tx.off[ox + 1]; t++, p++) c += tx.w[t] * strip[p]
        hz[h] = c
      }
    }
    for (let oy = oy0; oy < oy1; oy++) {
      acc.fill(0)
      for (let t = ty.off[oy], r = ty.start[oy] - sy0; t < ty.off[oy + 1]; t++, r++) {
        const wt = ty.w[t],
          hb = r * width
        for (let i = 0; i < width; i++) acc[i] += wt * hz[hb + i]
      }
      out.set(acc, oy * width)
    }
  }
  return out
}

/** RGBA of a native-pixel rect (fiducial / GCP windows), at level 0. */
export function readNativeRect(src, rect) {
  return readLevelRect(src, 0, rect)
}
