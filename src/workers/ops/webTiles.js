// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../../core/i18n/msg.js'
import { hillshadeRgba, rdBuColor } from '../../core/products/colormap.js'
import proj4 from 'proj4'
import { loadDatumGrids } from '../../core/datumGrids.js'
import { nextTo } from '../../core/longitude.js'
import { openRaster, readWindowBytes } from '../cogRead.js'
import { zipStream } from '../../utils/zip.js'
import {
  TILE,
  tileRange,
  tileColumn,
  tileSourceGrid,
  sampleTile,
  sampleHeights,
  downsampleChildren,
  downsampleHeights,
  heightGridPlan,
  packHeights,
  mbtilesMetadata,
  tmsRow,
} from '../../core/products/webTiles.js'

// Export ▸ Orthophoto ▸ MBTiles / XYZ tiles (core/products/webTiles.js): the Web
// Mercator pyramid of a computed orthophoto. The finest zoom is resampled from the
// stored COG, one window per tile; every coarser tile is its four children averaged,
// built depth first, so only a few tiles per zoom are held at once and the orthophoto is
// read once. MBTiles is SQLite (the same @sqlite.org/sqlite-wasm the COLMAP database
// uses, imported only here, when it is asked for); XYZ is a zip of {z}/{x}/{y} files.

const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' }
// Past this many tiles the run would take hours and the file gigabytes: ask for fewer zooms.
export const MAX_WEB_TILES = 400000

export function makeWebTilesOps() {
  // input { file (the orthophoto's COG Blob), geo: { width, height, gsd, originX, originY }
  //   (CRS units, top-left corner), from: { def, turn } (its proj4 definition and
  //   core/crs.js xTurn), bbox [w, s, e, n]
  //   (degrees), minZoom, maxZoom, tileFormat: 'png' | 'jpeg' | 'webp', quality,
  //   container: 'mbtiles' | 'xyz', name }
  // For Export ▸ Web Page also:
  //   prefix: a folder the zip's entries go under;
  //   tileFormat 'auto': WebP, or PNG where the browser cannot write WebP (Safari);
  //   renderZoom: the zoom the raster is read at, when maxZoom, the finest one written, is
  //     coarser: those tiles are averages of what is under them, not single samples;
  //   dem: { style, zMin, zMax, gsd, plane?, side }: `file` is a DEM's COG (NaN nodata), or
  //     `plane` its heights in memory; coloured with colormap.js hillshadeRgba (`style`: its
  //     options; `gsd`: the cell in the heights' unit), and its heights reduced to at most
  //     `side` px come along as <prefix>heights.bin (packHeights).
  // → { blob, tiles, minZoom, maxZoom, ext, heights? }
  async function exportWebTiles([input], { emit }) {
    const { turn = null } = input.from
    const { file, geo, from, bbox, minZoom, maxZoom, quality = 0.85, container, name, prefix = '', dem = null } = input
    const renderZoom = Math.max(maxZoom, input.renderZoom ?? maxZoom)
    const tileFormat = input.tileFormat === 'auto' ? await smallFormat() : (input.tileFormat ?? 'png')
    const t0 = performance.now()
    const image = file ? await openRaster(file) : null
    const bands = image?.getSamplesPerPixel()
    await loadDatumGrids(from.def) // a datum grid the definition keeps
    const toCrs = proj4('WGS84', from.def)
    const scaleX = geo.scaleX ?? geo.gsd
    const scaleY = geo.scaleY ?? -geo.gsd
    // An orthophoto in degrees or Web Mercator over the 180° meridian counts x past it.
    const centreX = geo.originX + (geo.width * scaleX) / 2
    const toSource = (lon, lat) => {
      const [x, Y] = toCrs.forward([lon, lat])
      if (!Number.isFinite(x) || !Number.isFinite(Y)) return null
      const X = turn ? nextTo(x, centreX, turn) : x
      return [(X - geo.originX) / scaleX - 0.5, (Y - geo.originY) / scaleY - 0.5]
    }
    const diff = dem?.diff ?? null
    let imageB = null,
      toSourceB = null
    if (diff) {
      imageB = diff.file ? await openRaster(diff.file) : null
      await loadDatumGrids(diff.from.def)
      const toCrsB = proj4('WGS84', diff.from.def)
      const sxB = diff.geo.scaleX ?? diff.geo.gsd
      const syB = diff.geo.scaleY ?? -diff.geo.gsd
      const turnB = diff.from.turn ?? null
      const centreXB = diff.geo.originX + (diff.geo.width * sxB) / 2
      toSourceB = (lon, lat) => {
        const [x, Y] = toCrsB.forward([lon, lat])
        if (!Number.isFinite(x) || !Number.isFinite(Y)) return null
        const X = turnB ? nextTo(x, centreXB, turnB) : x
        return [(X - diff.geo.originX) / sxB - 0.5, (Y - diff.geo.originY) / syB - 0.5]
      }
    }
    const ranges = []
    let total = 0,
      toWrite = 0
    for (let z = minZoom; z <= renderZoom; z++) {
      ranges[z] = tileRange(bbox, z)
      total += (ranges[z].x1 - ranges[z].x0 + 1) * (ranges[z].y1 - ranges[z].y0 + 1)
      if (z === maxZoom) toWrite = total
    }
    if (toWrite > MAX_WEB_TILES)
      throw new Error(
        `${toWrite.toLocaleString('en')} tiles from zoom ${minZoom} to ${maxZoom} is more than ${MAX_WEB_TILES.toLocaleString('en')}: ` +
          'export fewer zooms (a lower finest zoom)',
      )
    const inRange = (z, x, y) => {
      const r = ranges[z]
      return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1
    }

    const sink =
      container === 'mbtiles'
        ? await mbtilesSink(name, tileFormat, bbox, minZoom, maxZoom)
        : xyzSink(EXT[tileFormat], prefix)
    const heights = dem ? heightGridPlan(bbox, { maxZoom: renderZoom, side: dem.side }) : null
    if (heights) heights.data = new Float32Array(heights.width * heights.height).fill(NaN)
    const canvas = new OffscreenCanvas(TILE, TILE)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let written = 0,
      visited = 0
    const encode = async (rgba) => {
      if (tileFormat === 'jpeg') {
        // JPEG has no alpha: uncovered pixels go white, as a map's background.
        for (let i = 3; i < rgba.length; i += 4)
          if (rgba[i] < 255) {
            const a = rgba[i] / 255
            for (let k = 1; k <= 3; k++) rgba[i - k] = Math.round(rgba[i - k] * a + 255 * (1 - a))
            rgba[i] = 255
          }
      }
      ctx.putImageData(new ImageData(rgba, TILE, TILE), 0, 0)
      const blob = await canvas.convertToBlob({ type: MIME[tileFormat], quality })
      return new Uint8Array(await blob.arrayBuffer())
    }
    const put = async (z, x, y, rgba) => {
      await sink.add(z, tileColumn(x, z), y, await encode(new Uint8ClampedArray(rgba)))
      written++
    }

    // Heights from an open GeoTIFF or in-memory plane, nodata folded to NaN and scaled.
    const readWindowHeights = async (img, plane, width, opts, x0, y0, x1, y1) => {
      let raw
      if (img) raw = await img.readRasters({ window: [x0, y0, x1, y1], interleave: true })
      else {
        raw = new Float32Array((x1 - x0) * (y1 - y0))
        for (let r = y0; r < y1; r++) raw.set(plane.subarray(r * width + x0, r * width + x1), (r - y0) * (x1 - x0))
      }
      const nd = opts?.nodata
      const hasNd = nd != null && Number.isFinite(nd)
      const vs = opts?.vScale ?? 1
      const vo = opts?.vOffset ?? 0
      if (raw instanceof Float32Array && !hasNd && vs === 1 && vo === 0) return raw
      const out = raw instanceof Float32Array ? raw : new Float32Array(raw.length)
      for (let i = 0; i < raw.length; i++) {
        const v = raw[i]
        out[i] = !Number.isFinite(v) || (hasNd && Math.abs(v - nd) <= 1e-5) ? NaN : v * vs + vo
      }
      return out
    }
    const readHeights = (x0, y0, x1, y1) => readWindowHeights(image, dem?.plane, geo.width, dem, x0, y0, x1, y1)

    // Probe a symmetric ±limit for a DEM of difference when none was specified.
    let diffLimit = diff?.limit ?? (dem?.zMax > 0 ? dem.zMax : null)
    if (diff && !(diffLimit > 0)) {
      const samples = []
      const N = 16
      for (let j = 0; j < N; j++) {
        const lat = bbox[1] + ((j + 0.5) / N) * (bbox[3] - bbox[1])
        for (let i = 0; i < N; i++) {
          const lon = bbox[0] + ((i + 0.5) / N) * (bbox[2] - bbox[0])
          const a = toSource(lon, lat),
            b = toSourceB(lon, lat)
          if (!a || !b) continue
          const ax = Math.round(a[0]),
            ay = Math.round(a[1]),
            bx = Math.round(b[0]),
            by = Math.round(b[1])
          if (ax < 0 || ax >= geo.width || ay < 0 || ay >= geo.height) continue
          if (bx < 0 || bx >= diff.geo.width || by < 0 || by >= diff.geo.height) continue
          const va = (await readHeights(ax, ay, ax + 1, ay + 1))[0]
          const vb = (await readWindowHeights(imageB, diff.plane, diff.geo.width, diff, bx, by, bx + 1, by + 1))[0]
          if (Number.isFinite(va) && Number.isFinite(vb)) samples.push(Math.abs(va - vb))
        }
      }
      samples.sort((a, b) => a - b)
      const p98 = samples.length ? samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.98))] : 1
      diffLimit = Math.max(0.1, Number((p98 || 1).toPrecision(2)))
    }

    // A tile's part of the reduced height grid.
    const keepHeights = (x, y, z) => {
      for (let py = 0; py < TILE; py++) {
        const r = y * TILE + py - heights.y0
        if (r < 0 || r >= heights.height) continue
        for (let px = 0; px < TILE; px++) {
          const c = x * TILE + px - heights.x0
          if (c >= 0 && c < heights.width) heights.data[r * heights.width + c] = z[py * TILE + px]
        }
      }
    }

    const windowBounds = (grid, width, height, pad) => {
      let c0 = Infinity,
        c1 = -Infinity,
        r0 = Infinity,
        r1 = -Infinity
      for (let i = 0; i < grid.length; i += 2) {
        if (!Number.isFinite(grid[i])) continue
        c0 = Math.min(c0, grid[i])
        c1 = Math.max(c1, grid[i])
        r0 = Math.min(r0, grid[i + 1])
        r1 = Math.max(r1, grid[i + 1])
      }
      const x0 = Math.max(0, Math.floor(c0) - pad),
        y0 = Math.max(0, Math.floor(r0) - pad)
      const x1 = Math.min(width, Math.ceil(c1) + pad + 1),
        y1 = Math.min(height, Math.ceil(r1) + pad + 1)
      return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 } : null
    }

    // A finest-zoom tile, resampled from the raster. → { rgba, z? } or null
    const render = async (z, x, y) => {
      const grid = tileSourceGrid(z, x, y, toSource)
      // One cell more for a DEM: its hillshade takes the slope from a cell's neighbours.
      const win = windowBounds(grid, geo.width, geo.height, dem && !diff ? 2 : 1)
      if (!win) return null
      const { x0, y0, x1, y1, w, h } = win
      if (diff) {
        const gridB = tileSourceGrid(z, x, y, toSourceB)
        const winB = windowBounds(gridB, diff.geo.width, diff.geo.height, 1)
        if (!winB) return null
        const [dataA, dataB] = await Promise.all([
          readHeights(x0, y0, x1, y1),
          readWindowHeights(imageB, diff.plane, diff.geo.width, diff, winB.x0, winB.y0, winB.x1, winB.y1),
        ])
        const zA = new Float32Array(TILE * TILE),
          zB = new Float32Array(TILE * TILE),
          dz = new Float32Array(TILE * TILE)
        sampleHeights(grid, dataA, w, h, x0, y0, zA)
        sampleHeights(gridB, dataB, winB.w, winB.h, winB.x0, winB.y0, zB)
        const rgba = new Uint8ClampedArray(TILE * TILE * 4)
        let any = false
        for (let i = 0; i < dz.length; i++) {
          const d = zA[i] - zB[i]
          if (!Number.isFinite(d)) {
            dz[i] = NaN
            continue
          }
          any = true
          dz[i] = d
          const t = Math.max(0, Math.min(1, (d + diffLimit) / (2 * diffLimit)))
          const [cr, cg, cb] = rdBuColor(t)
          rgba[4 * i] = cr
          rgba[4 * i + 1] = cg
          rgba[4 * i + 2] = cb
          rgba[4 * i + 3] = 255
        }
        return any ? { rgba, z: dz } : null
      }
      let src,
        heightsAt = null
      if (dem) {
        const data = await readHeights(x0, y0, x1, y1)
        src = hillshadeRgba({ width: w, height: h, data, gsd: dem.gsd, zMin: dem.zMin, zMax: dem.zMax }, dem.style)
        heightsAt = new Float32Array(TILE * TILE)
        sampleHeights(grid, data, w, h, x0, y0, heightsAt)
      } else {
        src = await readWindowBytes(image, x0, y0, x1, y1)
        if (bands === 1) src = grayToRgba(src)
        else if (bands === 3) src = rgbToRgba(src)
        else if (bands > 4) src = multiToRgba(src, bands)
      }
      const rgba = new Uint8ClampedArray(TILE * TILE * 4)
      return sampleTile(grid, src, w, h, x0, y0, rgba) ? { rgba, z: heightsAt } : null
    }

    // Depth first: a tile's children, then the tile from them.
    const build = async (z, x, y) => {
      visited++
      if (visited % 64 === 0) emit('progress', [visited, total, msg('progress.label.webTiles')])
      let tile
      if (z === renderZoom) tile = await render(z, x, y)
      else {
        const children = []
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const cx = 2 * x + dx,
            cy = 2 * y + dy
          children.push(inRange(z + 1, cx, cy) ? await build(z + 1, cx, cy) : null)
        }
        const rgba = downsampleChildren(children.map((c) => c?.rgba ?? null))
        tile = rgba && {
          rgba,
          z: z >= (heights?.zoom ?? Infinity) ? downsampleHeights(children.map((c) => c?.z)) : null,
        }
      }
      if (tile && z <= maxZoom) await put(z, x, y, tile.rgba)
      if (tile?.z && z === heights.zoom) keepHeights(x, y, tile.z)
      return tile
    }
    const r = ranges[minZoom]
    // A run that throws (a read, a cancel) frees the SQLite statement and database it holds.
    try {
      for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) await build(minZoom, x, y)
    } catch (err) {
      sink.abort?.()
      throw err
    }

    let packed = null
    if (heights) {
      const { data, min, step } = packHeights(heights.data)
      sink.addFile('heights.bin', new Uint8Array(data.buffer))
      packed = {
        zoom: heights.zoom,
        x0: heights.x0,
        y0: heights.y0,
        width: heights.width,
        height: heights.height,
        min,
        step,
      }
    }
    const blob = await sink.finish()
    emit('log', [
      `${dem ? 'DEM' : 'Web'} map tiles: ${written.toLocaleString('en')} ${EXT[tileFormat].toUpperCase()} tiles, zoom ${minZoom}–${maxZoom}, ` +
        `${(blob.size / 1024 ** 2).toFixed(1)} MB in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'info',
      'Export',
    ])
    return {
      result: {
        blob,
        tiles: written,
        minZoom,
        maxZoom,
        ext: EXT[tileFormat],
        heights: packed,
        ...(diff ? { range: diffLimit } : {}),
      },
    }
  }

  return { exportWebTiles }
}

// WebP when this browser's canvas writes it, else PNG (Safari answers with a PNG).
async function smallFormat() {
  const canvas = new OffscreenCanvas(1, 1)
  canvas.getContext('2d', { willReadFrequently: true })
  const blob = await canvas.convertToBlob({ type: MIME.webp }).catch(() => null)
  return blob?.type === MIME.webp ? 'webp' : 'png'
}

function grayToRgba(gray) {
  const n = gray.length
  const out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const v = gray[i]
    out[4 * i] = v
    out[4 * i + 1] = v
    out[4 * i + 2] = v
    out[4 * i + 3] = 255
  }
  return out
}

function multiToRgba(src, bands) {
  const n = Math.floor(src.length / bands)
  const out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    out[4 * i] = src[bands * i]
    out[4 * i + 1] = src[bands * i + 1]
    out[4 * i + 2] = src[bands * i + 2]
    out[4 * i + 3] = 255
  }
  return out
}

function rgbToRgba(rgb) {
  const n = rgb.length / 3
  const out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    out[4 * i] = rgb[3 * i]
    out[4 * i + 1] = rgb[3 * i + 1]
    out[4 * i + 2] = rgb[3 * i + 2]
    out[4 * i + 3] = 255
  }
  return out
}

// {z}/{x}/{y}.ext in a zip, folded into a Blob a batch at a time.
function xyzSink(ext, prefix = '') {
  const zip = zipStream()
  const parts = []
  let blob = null,
    size = 0
  const fold = (p) => {
    parts.push(...p)
    size += p.reduce((s, b) => s + b.length, 0)
    if (size >= 64 << 20) {
      blob = new Blob(blob ? [blob, ...parts] : parts)
      parts.length = 0
      size = 0
    }
  }
  return {
    async add(z, x, y, bytes) {
      fold(zip.add(`${prefix}${z}/${x}/${y}.${ext}`, bytes))
    },
    addFile(name, bytes) {
      fold(zip.add(prefix + name, bytes))
    },
    async finish() {
      fold(zip.finish())
      return new Blob(blob ? [blob, ...parts] : parts, { type: 'application/zip' })
    },
  }
}

async function mbtilesSink(name, tileFormat, bbox, minZoom, maxZoom) {
  const { default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm')
  const sqlite = await sqlite3InitModule()
  const db = new sqlite.oo1.DB(':memory:', 'c')
  db.exec(
    'CREATE TABLE metadata (name TEXT, value TEXT);' +
      'CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);' +
      'CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);',
  )
  const format = { png: 'png', jpeg: 'jpg', webp: 'webp' }[tileFormat]
  for (const row of mbtilesMetadata({ name, format, bbox, minZoom, maxZoom, description: 'Orthophoto from WebSfM' }))
    db.exec({ sql: 'INSERT INTO metadata VALUES (?, ?)', bind: row })
  db.exec('BEGIN')
  const insert = db.prepare('INSERT INTO tiles VALUES (?, ?, ?, ?)')
  return {
    async add(z, x, y, bytes) {
      insert.bind([z, x, tmsRow(y, z), bytes]).stepReset()
    },
    async finish() {
      insert.finalize()
      db.exec('COMMIT')
      const bytes = sqlite.capi.sqlite3_js_db_export(db)
      db.close()
      return new Blob([bytes], { type: 'application/x-sqlite3' })
    },
    abort() {
      try {
        insert.finalize()
      } catch {
        // already finalized
      }
      try {
        db.close()
      } catch {
        // already closed
      }
    },
  }
}
