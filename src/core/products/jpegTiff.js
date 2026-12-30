// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// An orthophoto as a JPEG-compressed tiled GeoTIFF, the form GDAL writes for imagery
// (COMPRESS=JPEG, PHOTOMETRIC=YCBCR): several times smaller than DEFLATE on photographs,
// at a small loss. Transparency is an internal mask, a 1-bit DEFLATE image beside each
// level (NewSubfileType 4, as GDAL writes and reads it), not a NODATA colour, which JPEG's
// rounding would smear at the edges. Overviews follow the source's levels.
//
// Pure: the caller encodes the tiles (a browser's JPEG encoder in the export worker,
// workers/ops/export.js exportOrthoJpeg) and deflates the masks; this module cuts the
// tiles, packs the masks, reads the encoder's chroma subsampling and lays out the file.

import { ghostArea } from './geotiff.js'

const SHORT = 3,
  LONG = 4,
  DOUBLE = 12,
  ASCII = 2
const SIZE = { [ASCII]: 1, [SHORT]: 2, [LONG]: 4, [DOUBLE]: 8 }

/** The chroma subsampling of a baseline or progressive JPEG (the luma component's
 *  sampling factors over the chroma's), as TIFF's YCbCrSubSampling: [2, 2] for 4:2:0,
 *  [2, 1] for 4:2:2, [1, 1] for 4:4:4. Throws when the stream has no frame header. */
export function jpegSubsampling(jpeg) {
  let p = 2
  while (p + 4 < jpeg.length) {
    if (jpeg[p] !== 0xff) throw new Error('jpegSubsampling: not a JPEG marker')
    const marker = jpeg[p + 1]
    const len = (jpeg[p + 2] << 8) | jpeg[p + 3]
    if (marker >= 0xc0 && marker <= 0xc2) {
      const n = jpeg[p + 9]
      if (n !== 3) throw new Error(`jpegSubsampling: ${n} components, not 3`)
      const y = jpeg[p + 11],
        c = jpeg[p + 14]
      return [(y >> 4) / (c >> 4), (y & 15) / (c & 15)]
    }
    p += 2 + len
  }
  throw new Error('jpegSubsampling: no frame header')
}

/** A tile of `size` × `size` cells cut from an RGBA window (`w` × `h`, its top-left at the
 *  tile's), the cells past the window left empty. → { rgb: RGBA with every alpha 255, the
 *  colours to encode, mask: one bit a cell, rows padded to whole bytes, set where the
 *  cell is opaque (alpha ≥ 128), any: whether any is }. The empty cells take the colour of
 *  the nearest opaque cell in their row, else of the nearest row that has one: JPEG codes
 *  8 × 8 blocks (16 × 16 for subsampled colour), and an empty cell left black would ring
 *  into the opaque cells sharing its block. */
export function cutJpegTile(rgba, w, h, size) {
  const rgb = new Uint8ClampedArray(size * size * 4)
  const stride = Math.ceil(size / 8)
  const mask = new Uint8Array(size * stride)
  const rowHas = new Uint8Array(size)
  let any = false
  for (let r = 0; r < size; r++) {
    let last = -1
    for (let c = 0; c < size; c++) {
      const o = (r * size + c) * 4
      rgb[o + 3] = 255
      if (r >= h || c >= w) continue
      const i = (r * w + c) * 4
      if (rgba[i + 3] < 128) continue
      rgb[o] = rgba[i]
      rgb[o + 1] = rgba[i + 1]
      rgb[o + 2] = rgba[i + 2]
      mask[r * stride + (c >> 3)] |= 0x80 >> (c & 7)
      // The empty cells since the last opaque one: each half from its nearer neighbour.
      for (let k = last + 1; k < c; k++) {
        const from = last >= 0 && k - last <= c - k ? last : c
        rgb.copyWithin((r * size + k) * 4, (r * size + from) * 4, (r * size + from) * 4 + 3)
      }
      last = c
      rowHas[r] = 1
      any = true
    }
    if (last >= 0)
      for (let k = last + 1; k < size; k++)
        rgb.copyWithin((r * size + k) * 4, (r * size + last) * 4, (r * size + last) * 4 + 3)
  }
  if (!any) return { rgb, mask, any }
  // Rows with no opaque cell: the nearest row that has one.
  for (let r = 0; r < size; r++) {
    if (rowHas[r]) continue
    let d = 1,
      from = -1
    while (from < 0) {
      if (r - d >= 0 && rowHas[r - d]) from = r - d
      else if (r + d < size && rowHas[r + d]) from = r + d
      d++
    }
    rgb.copyWithin(r * size * 4, from * size * 4, (from + 1) * size * 4)
  }
  return { rgb, mask, any }
}

/**
 * Lay out a classic (32-bit) tiled TIFF of several IFDs, each with its own tags and
 * tiles; TileOffsets and TileByteCounts are added here. `ifds`: [{ tags: [[tag, type,
 * values]] (values a number array, or a string for ASCII), tiles: [Uint8Array | { length,
 * part }] }], in IFD order. The tile data follows every IFD, the last IFD's first (GDAL's
 * COG order, overviews before full resolution). → the parts of a Blob. Throws past 4 GiB.
 */
export function assembleTiledTiff(ifds) {
  const even = (n) => n + (n & 1)
  const ghost = ghostArea()
  const laid = ifds.map(({ tags, tiles }) => {
    const all = [...tags, [324, LONG, new Array(tiles.length).fill(0)], [325, LONG, tiles.map((t) => t.length)]]
    all.sort((a, b) => a[0] - b[0])
    return {
      tiles,
      entries: all.map(([tag, type, values]) => {
        const bytes =
          type === ASCII ? new TextEncoder().encode(values + '\0') : new Uint8Array(values.length * SIZE[type])
        if (type !== ASCII) {
          const d = new DataView(bytes.buffer)
          values.forEach((v, i) => {
            if (type === SHORT) d.setUint16(i * 2, v, true)
            else if (type === LONG) d.setUint32(i * 4, v, true)
            else d.setFloat64(i * 8, v, true)
          })
        }
        return { tag, type, count: type === ASCII ? bytes.length : values.length, bytes, offset: null }
      }),
    }
  })
  // IFDs and their external values, then the tiles.
  let cur = 8 + ghost.length
  for (const ifd of laid) {
    cur = even(cur)
    ifd.offset = cur
    cur += 2 + 12 * ifd.entries.length + 4
    for (const e of ifd.entries)
      if (e.bytes.length > 4) {
        cur = even(cur)
        e.offset = cur
        cur += e.bytes.length
      }
  }
  const headerLength = cur
  const placed = []
  for (let k = laid.length - 1; k >= 0; k--) {
    const offs = laid[k].entries.find((e) => e.tag === 324)
    const dv = new DataView(offs.bytes.buffer)
    laid[k].tiles.forEach((t, i) => {
      cur = even(cur)
      dv.setUint32(i * 4, cur, true)
      placed.push({ at: cur, tile: t })
      cur += t.length
    })
  }
  if (cur > 0xffffffff) throw new Error('the JPEG GeoTIFF would pass the 4 GiB a classic TIFF can hold')
  const out = new Uint8Array(headerLength)
  const dv = new DataView(out.buffer)
  out[0] = out[1] = 0x49
  dv.setUint16(2, 42, true)
  dv.setUint32(4, laid[0].offset, true)
  out.set(ghost, 8)
  laid.forEach((ifd, k) => {
    let p = ifd.offset
    dv.setUint16(p, ifd.entries.length, true)
    p += 2
    for (const e of ifd.entries) {
      dv.setUint16(p, e.tag, true)
      dv.setUint16(p + 2, e.type, true)
      dv.setUint32(p + 4, e.count, true)
      if (e.offset != null) {
        dv.setUint32(p + 8, e.offset, true)
        out.set(e.bytes, e.offset)
      } else out.set(e.bytes, p + 8)
      p += 12
    }
    dv.setUint32(p, k + 1 < laid.length ? laid[k + 1].offset : 0, true)
  })
  const parts = [out]
  let position = headerLength
  for (const { at, tile } of placed) {
    if (at > position) parts.push(new Uint8Array(at - position))
    parts.push(tile.part ?? tile)
    position = at + tile.length
  }
  return parts
}

/**
 * The IFDs of a JPEG orthophoto: per level (level 0 first), the image and its mask.
 * `levels`: [{ width, height, jpegs, masks }] with the tiles row-major; `subsampling`
 * from jpegSubsampling; `geo`: { pixelScale, tiepoint, geoKeys } for level 0.
 */
export function jpegTiffIfds(levels, { tileSize, subsampling, geo }) {
  const ifds = []
  levels.forEach(({ width, height, jpegs, masks }, li) => {
    const common = [
      [256, LONG, [width]],
      [257, LONG, [height]],
      [284, SHORT, [1]], // PlanarConfiguration: chunky
      [322, LONG, [tileSize]],
      [323, LONG, [tileSize]],
    ]
    const image = [
      [254, LONG, [li ? 1 : 0]], // NewSubfileType: reduced resolution for an overview
      ...common,
      [258, SHORT, [8, 8, 8]],
      [259, SHORT, [7]], // JPEG
      [262, SHORT, [6]], // YCbCr
      [277, SHORT, [3]],
      [339, SHORT, [1, 1, 1]],
      [530, SHORT, subsampling], // YCbCrSubSampling
    ]
    if (li === 0) {
      const dir = [1, 1, 0, geo.geoKeys.length]
      for (const k of geo.geoKeys) dir.push(...k)
      image.push([33550, DOUBLE, geo.pixelScale], [33922, DOUBLE, geo.tiepoint], [34735, SHORT, dir])
    }
    ifds.push({ tags: image, tiles: jpegs })
    ifds.push({
      tags: [
        [254, LONG, [li ? 5 : 4]], // NewSubfileType: transparency mask (of an overview)
        ...common,
        [258, SHORT, [1]],
        [259, SHORT, [8]], // DEFLATE
        [262, SHORT, [4]], // transparency mask
        [277, SHORT, [1]],
      ],
      tiles: masks,
    })
  })
  return ifds
}
