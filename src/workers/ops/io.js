// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import {
  assembleCog,
  geoKeysForEpsg,
  writeCogDeflate,
  ELLIPSOIDAL_VERTICAL_CODES,
  overviewSize,
} from '../../core/products/geotiff.js'
import { attributeBuffers } from '../../core/io/cloudAttributes.js'
import { GeoTIFF, fromArrayBuffer, fromBlob, fromUrl } from 'geotiff'
import { stretchBands } from '../../core/sentinel2.js'
import { mosaicDem, mosaicGrid, tileNextTo, tileWindow } from '../../core/copernicusDem.js'
import { ensureProjection, transformer } from '../../core/crs.js'
import { boxIn, gem15Grid, joinGem15 } from '../../core/gem15.js'
import { splitWindow } from '../../core/io/projectRasterWindow.js'
import { rasterWindow, overviewLayout } from '../../core/io/rasterWindow.js'
import { geoTransformFromTags, nodataForSampleType } from '../../core/io/rasterSample.js'
import { parseCloudSource, cloudStats, sniffCloudFormat } from '../../core/io/cloudImport.js'
import {
  MAX_BUFFER_BYTES,
  isBufferAllocationFailure,
  rasterTooLargeMessage,
  tooManyPointsMessage,
} from '../../core/bufferLimit.js'
import { blobSource } from '../../utils/blobParts.js'
import { classifyRasterKind } from '../../core/io/rasterKind.js'
import { hillshadeRgba } from '../../core/products/colormap.js'
import { rasterToDataUrl } from '../rasterPreview.js'
import { isAxisAlignedModelTransformation, readTiffTag } from '../../utils/tiff.js'
import {
  needsStyling,
  resolveRasterStyle,
  bandsUsedBy,
  resolveRange,
  composeStyledRgba,
  describeStyle,
} from '../../core/io/rasterStyle.js'
import { pluralize } from '../../core/textFormat.js'
import { readGeoPackage } from '../../core/io/vectorRead.js'
import { IMPORT_TUNING } from '../../core/tuning.js'
import { deflateBytes } from '../../utils/deflate.js'

// File-interop ops: parse a dropped/picked point-cloud, mesh or georeferenced
// raster off the main thread (a 500 MB LAS — or a 200 MB REMA tile — parsed on
// the UI thread is the trap this avoids). Pure parsing/classification lives in
// core/io/*; this marshals bytes in and flat buffers out (all in `transfer` —
// no clones of dense-scale data).
export function makeIoOps({ lazCodec = null } = {}) {
  // Retain only small preview bands and percentile samples, never decoder tile
  // caches or full-resolution source planes. LRU budget survives style changes.
  const previewBands = new Map()
  let previewBytes = 0
  function rememberBand(key, entry) {
    if (!key) return
    if (previewBands.has(key)) previewBytes -= previewBands.get(key).bytes
    previewBands.delete(key)
    previewBands.set(key, entry)
    previewBytes += entry.bytes
    while (previewBytes > 32 * 1024 ** 2) {
      const oldest = previewBands.keys().next().value
      previewBytes -= previewBands.get(oldest).bytes
      previewBands.delete(oldest)
    }
  }
  // Find GCPs ▸ Sentinel-2 (core/sentinel2.js): one window of a scene's 10 m red,
  // green and blue COGs, read over HTTP ranges, stretched together to 8-bit RGB and
  // written as a tiled, deflated GeoTIFF in the scene's UTM CRS, ready to import.
  // One worker: the three reads run at once and are bound by the network, and the
  // stretch is one pass over the window.
  // args: [{ hrefs: { red, green, blue }, window: sceneWindow(), epsg, loQ, hiQ }]
  //   → { bytes: ArrayBuffer, lo, hi } (the stretch's reflectance range, ×10⁴)
  async function fetchSentinel2Window([{ hrefs, window: w, epsg, loQ, hiQ }]) {
    const box = [w.x, w.y, w.x + w.width, w.y + w.height]
    const bands = await Promise.all(
      ['red', 'green', 'blue'].map(async (k) => {
        const image = await (await fromUrl(hrefs[k])).getImage()
        return (await image.readRasters({ window: box, samples: [0] }))[0]
      }),
    )
    const { rgb, lo, hi } = stretchBands(bands, { loQ, hiQ })
    const bytes = await writeCogDeflate(
      {
        width: w.width,
        height: w.height,
        samples: [0, 1, 2].map(() => ({ bits: 8, format: 1 })),
        photometric: 2,
        data: rgb,
        pixelScale: [w.res, w.res, 0],
        tiepoint: [0, 0, 0, w.originX, w.originY, 0],
        geoKeys: geoKeysForEpsg(epsg, false),
        gdalNoData: '0',
        tileSize: 256,
      },
      deflateBytes,
    )
    const buffer = bytes.buffer.byteLength === bytes.byteLength ? bytes.buffer : bytes.slice().buffer
    return { result: { bytes: buffer, lo, hi }, transfer: [buffer] }
  }
  // Co-register DEM ▸ Copernicus DEM (core/copernicusDem.js): the 1° tiles over a box,
  // each read over HTTP ranges for its window only, joined on the finest tile grid and
  // written as a tiled, deflated Float32 GeoTIFF in WGS 84 (EPSG:4326, NaN no data),
  // ready to import as a reference DEM. One worker: the reads run at once and are bound
  // by the network, and the join is one pass over the grid.
  // args: [{ hrefs: string[] (signed), bbox: [w, s, e, n], maxPx }]
  //   → { bytes: ArrayBuffer, width, height, tiles, min, max }
  async function fetchCopDemMosaic([{ hrefs, bbox, maxPx }]) {
    const windows = (
      await Promise.all(
        hrefs.map(async (href) => {
          const image = await (await fromUrl(href)).getImage()
          // From the tags, PixelIsPoint included: the Copernicus tiles name their samples'
          // centres on whole degrees, which getBoundingBox() would take for the edges,
          // half a cell (≈ 15 m) off.
          const geo = await readGeoTransform(image, image.fileDirectory)
          if (!geo) throw new Error('a Copernicus DEM tile carries no geotransform')
          const width = image.getWidth(),
            height = image.getHeight()
          const at = { west: geo.originX, north: geo.originY, dx: geo.scaleX, dy: -geo.scaleY, width, height }
          const tile = tileNextTo(at, bbox)
          const win = tileWindow(tile, bbox)
          if (!win) return null
          const [data] = await image.readRasters({ window: [win.x0, win.y0, win.x1, win.y1], samples: [0] })
          return {
            west: tile.west + win.x0 * tile.dx,
            north: tile.north - win.y0 * tile.dy,
            dx: tile.dx,
            dy: tile.dy,
            width: win.x1 - win.x0,
            height: win.y1 - win.y0,
            data: data instanceof Float32Array ? data : Float32Array.from(data),
          }
        }),
      )
    ).filter(Boolean)
    const grid = mosaicGrid(windows, bbox, { maxPx })
    const data = mosaicDem(windows, grid)
    let min = Infinity,
      max = -Infinity
    for (const v of data) {
      if (v < min) min = v
      if (v > max) max = v
    }
    if (!(max >= min)) throw new Error('The Copernicus DEM has no heights over this area')
    const bytes = await writeCogDeflate(
      {
        width: grid.width,
        height: grid.height,
        samples: [{ bits: 32, format: 3 }],
        photometric: 1,
        data,
        pixelScale: [grid.dx, grid.dy, 0],
        tiepoint: [0, 0, 0, grid.west, grid.north, 0],
        geoKeys: geoKeysForEpsg(4326, true),
        gdalNoData: 'nan',
        tileSize: 256,
      },
      deflateBytes,
    )
    const buffer = bytes.buffer.byteLength === bytes.byteLength ? bytes.buffer : bytes.slice().buffer
    return {
      result: { bytes: buffer, width: grid.width, height: grid.height, tiles: windows.length, min, max },
      transfer: [buffer],
    }
  }
  // GEM-15 (core/gem15.js): the 1° cells over a box, each read over HTTP ranges for its
  // window only, joined on one 15 m grid in `crs` (UTM) and written as a tiled, deflated
  // Float32 GeoTIFF (NaN no data). One worker, as fetchCopDemMosaic: the network is the wait.
  // args: [{ hrefs: string[], bbox: [w, s, e, n] (degrees), crs, maxPx }]
  //   → { bytes: ArrayBuffer, width, height, min, max, filled (share of cells with a height) }
  //     | { tooWide: km } | { empty: true }
  async function fetchGem15Mosaic([{ hrefs, bbox, crs, maxPx }]) {
    await ensureProjection(crs)
    const grid = gem15Grid(boxIn(bbox, transformer('EPSG:4326', crs)), { maxPx })
    if (grid.tooWide) return { result: grid }
    const windows = (
      await Promise.all(
        hrefs.map(async (href) => {
          const image = await (await fromUrl(href)).getImage()
          const geo = await readGeoTransform(image, image.fileDirectory)
          const own = readCrs(image.getGeoKeys() ?? {})
          if (!geo || !own) throw new Error('a GEM-15 cell carries no position')
          await ensureProjection(own)
          const tile = {
            west: geo.originX,
            north: geo.originY,
            dx: geo.scaleX,
            dy: -geo.scaleY,
            width: image.getWidth(),
            height: image.getHeight(),
          }
          // Two cells more on each side, for the bilinear step at the edges.
          const at = boxIn(bbox, transformer('EPSG:4326', own))
          const win = tileWindow(tile, [
            at.west - 2 * tile.dx,
            at.south - 2 * tile.dy,
            at.east + 2 * tile.dx,
            at.north + 2 * tile.dy,
          ])
          if (!win) return null
          const [data] = await image.readRasters({ window: [win.x0, win.y0, win.x1, win.y1], samples: [0] })
          return {
            west: tile.west + win.x0 * tile.dx,
            north: tile.north - win.y0 * tile.dy,
            dx: tile.dx,
            dy: tile.dy,
            width: win.x1 - win.x0,
            height: win.y1 - win.y0,
            data: data instanceof Float32Array ? data : Float32Array.from(data),
            project: own === crs ? null : transformer(crs, own),
          }
        }),
      )
    ).filter(Boolean)
    const data = joinGem15(windows, grid)
    let min = Infinity,
      max = -Infinity,
      filled = 0
    for (const v of data) {
      if (!Number.isFinite(v)) continue
      filled++
      if (v < min) min = v
      if (v > max) max = v
    }
    if (!filled) return { result: { empty: true } }
    const bytes = await writeCogDeflate(
      {
        width: grid.width,
        height: grid.height,
        samples: [{ bits: 32, format: 3 }],
        photometric: 1,
        data,
        pixelScale: [grid.dx, grid.dy, 0],
        tiepoint: [0, 0, 0, grid.west, grid.north, 0],
        geoKeys: geoKeysForEpsg(Number(crs.slice(5)), false),
        gdalNoData: 'nan',
        tileSize: 256,
      },
      deflateBytes,
    )
    const buffer = bytes.buffer.byteLength === bytes.byteLength ? bytes.buffer : bytes.slice().buffer
    return {
      result: { bytes: buffer, width: grid.width, height: grid.height, min, max, filled: filled / data.length },
      transfer: [buffer],
    }
  }
  async function readRasterWindow([options]) {
    const result = await readWindowFromFile(options.file, options)
    return { result, transfer: [...new Set(result.channels.map((c) => c.buffer))] }
  }
  // args: [{ file: File|Blob, name: string }] → { parsed, stats }
  // parsed: cloud { count, pos, col?, nrm? } | mesh { nVerts, count, pos, idx, col? }
  // The File itself comes over (a handle, no bytes): text formats are decoded and
  // parsed a chunk at a time and LAS records read a slice at a time, so neither the
  // page nor this worker ever holds the file as one buffer or one string.
  async function parseCloud([{ file, name = file?.name ?? '' }], { emit }) {
    const t0 = performance.now()
    const source = blobSource(file, name)
    // A LAZ needs the LASzip codec; load it only when the file actually is one
    // (the sniff reads the header's high bit, not the extension).
    if (lazCodec && sniffCloudFormat(await source.read(0, Math.min(256, file.size)), name) === 'laz') {
      await lazCodec.ensure()
    }
    let parsed
    try {
      parsed = await parseCloudSource(source, {
        onLog: (m, l, c) => emit('log', [m, l, c]),
        lazDecompress: lazCodec?.decompress ?? null,
      })
    } catch (err) {
      if (!isBufferAllocationFailure(err)) throw err
      throw new Error(
        `${tooManyPointsMessage(name || 'This file')} Import it as LAS or LAZ, which streams ` +
          'into a level-of-detail octree, or thin it first.',
        { cause: err },
      )
    }
    const stats = cloudStats(parsed)
    emit('log', [
      `Parsed ${name}: ${stats.points.toLocaleString('en')} points` +
        `${stats.faces ? `, ${stats.faces.toLocaleString('en')} faces` : ''}` +
        ` in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
      'info',
      'Import',
    ])
    const transfer = [parsed.pos.buffer, ...attributeBuffers(parsed)]
    if (parsed.col) transfer.push(parsed.col.buffer)
    if (parsed.nrm) transfer.push(parsed.nrm.buffer)
    if (parsed.idx) transfer.push(parsed.idx.buffer)
    return { result: { parsed, stats }, transfer }
  }

  // ── Georeferenced raster (reference DEM / orthophoto) ────────────────────────
  //
  // Decode a GeoTIFF, classify it DEM-vs-ortho from its own tags, and return the
  // metadata + a single flat plane. The classifier (core/io/rasterKind.js) is
  // pure and gets only extracted tags + a decimated sample, so it stays unit
  // testable without a decode.
  //
  // args: [{ buffer, name, forceKind? }]
  //   forceKind — 'dem' | 'ortho', set when the user answered the import modal or
  //               flipped the kind afterwards; skips classification.
  // → { meta, plane } with `plane` transferred:
  //     DEM   — Float32Array(width·height), nodata folded to NaN
  //     ortho — Uint8Array(width·height·4) RGBA (this IS the display data; an
  //             ortho needs no separate value plane, only geometry)
  // `window` ([x0, y0, x1, y1], pixels of the full raster): read only that part (a raster
  // too large for one plane, cropped to the project: useExternalStore importRasterNow),
  // `factor` cells as one (resampled bilinearly) when even that part needs it to fit one
  // plane. The meta then describes what was read (its size, its geotransform) and names it.
  // `around` (columns in a turn): the window goes on over the 180° meridian at the raster's
  // first column (projectRasterWindow.js); a DEM's only, as only a DEM is read in a window.
  async function parseRaster(
    [
      {
        buffer,
        file,
        name,
        forceKind = null,
        style = null,
        previewOnly = false,
        window = null,
        factor = 1,
        around = null,
      },
    ],
    { emit },
  ) {
    const t0 = performance.now()
    const log = (m, l = 'info') => emit('log', [m, l, 'Import'])

    const tiff = file ? await fromBlob(file) : await fromArrayBuffer(buffer)
    const image = await tiff.getImage()
    const fd = image.getFileDirectory()
    const geoKeys = image.getGeoKeys() || {}

    const fullWidth = image.getWidth()
    const fullHeight = image.getHeight()
    const bands = image.getSamplesPerPixel()
    // Tags must be read through readTiffTag — geotiff 3.x IFDs are lazy, and
    // plain `fd.SampleFormat` reads undefined, collapsing every raster to the
    // "int8, no nodata" defaults and feeding the classifier garbage.
    const sampleFormat = (await readTiffTag(fd, 'SampleFormat'))?.[0] ?? 1
    const bitsPerSample = image.getBitsPerSample?.() ?? (await readTiffTag(fd, 'BitsPerSample'))?.[0] ?? 8
    // As the band stores it (a Float32 band holds fround(−9999.9), not −9999.9).
    const nodata = nodataForSampleType(parseNodata(await readTiffTag(fd, 'GDAL_NODATA')), sampleFormat, bitsPerSample)

    const fullTransform = await readGeoTransform(image, fd)
    if (!fullTransform) throw new Error(`${name} carries no geotransform — not a georeferenced raster`)
    // The part read: the whole raster, or `window` clamped to it, its origin moved to the
    // window's corner.
    const win = window
      ? [
          Math.max(0, Math.floor(window[0])),
          Math.max(0, Math.floor(window[1])),
          Math.min(around ? around + fullWidth : fullWidth, Math.ceil(window[2])),
          Math.min(fullHeight, Math.ceil(window[3])),
        ]
      : null
    if (win && !(win[2] > win[0] && win[3] > win[1])) throw new Error(`${name}: the project lies outside the raster`)
    const f = win ? Math.max(1, Math.floor(factor)) : 1
    const parts = win ? splitWindow(win, around, f) : null
    if (parts?.length > 1 && forceKind === 'ortho')
      throw new Error(`${name}: an image is not read in two parts over the 180° meridian`)
    const width = parts ? parts.reduce((n, p) => n + p.width, 0) : fullWidth
    const height = win ? Math.ceil((win[3] - win[1]) / f) : fullHeight
    const geoTransform = win
      ? {
          originX: fullTransform.originX + win[0] * fullTransform.scaleX,
          originY: fullTransform.originY + win[1] * fullTransform.scaleY,
          scaleX: (fullTransform.scaleX * (win[2] - win[0])) / width,
          scaleY: (fullTransform.scaleY * (win[3] - win[1])) / height,
        }
      : fullTransform
    // Full-plane reads: the window at the read size. A preview read sizes itself, so it
    // takes only the window.
    const rd = win ? { window: win, ...(f > 1 ? { width, height, resampleMethod: 'bilinear' } : {}) } : {}
    const rdWindow = win ? { window: win } : {}
    const crs = readCrs(geoKeys)

    // Decimated sample from band 0 for the classifier's histogram tier. geotiff
    // resamples on read, so this never materialises the full plane.
    const sampledValues = await readDecimatedSample(image, nodata)

    const guess = classifyRasterKind({
      bands,
      sampleFormat,
      bitsPerSample,
      nodata,
      geoKeys,
      sampledValues,
      fileName: name,
    })
    const kind = forceKind || guess.kind
    // The reasons are messages: the store logs them in English (stores/external/rasterImport.js).
    log(`Raster ${name}: ${kind.toUpperCase()} (${guess.confidence} confidence)${forceKind ? ', user-specified' : ''}`)
    log(
      `Raster ${name}: ${width}×${height}, ${pluralize(bands, 'band')}, ` +
        `${sampleFormat === 3 ? 'float' : 'int'}${bitsPerSample}, CRS ${crs || 'unknown'}` +
        `, origin ${geoTransform.originX.toPrecision(8)}/${geoTransform.originY.toPrecision(8)}` +
        `, scale ${geoTransform.scaleX}/${geoTransform.scaleY}`,
    )

    // Every path but the ortho preview builds one full-resolution plane of 4 bytes a cell
    // (Float32 elevations or RGBA), and first reads each band whole in its native type
    // (a Float64 DEM: 8 bytes a cell). Refuse before reading rather than fail on the buffer.
    const cellBytes = Math.max(4, sampleBytes(bitsPerSample))
    // Too large for one plane: say so with what the caller needs to ask for a window (the
    // full size, geotransform and CRS), rather than throw (a worker's error crosses as its
    // message only).
    if (!(kind === 'ortho' && previewOnly) && width * height * cellBytes > MAX_BUFFER_BYTES) {
      const message = rasterTooLargeMessage(name, width, height, cellBytes)
      if (win) throw new Error(message)
      const meta = { name, kind, crs, width, height, geoTransform, cellBytes, tooLarge: true, message }
      return { result: { meta, plane: null }, transfer: [] }
    }

    let plane,
      zMin = null,
      zMax = null,
      previewDataUrl,
      dtype
    // The style actually used, echoed back on the meta so the Style modal opens
    // on what is on screen rather than on a guess it has to re-derive.
    let resolvedStyle = null

    if (kind === 'ortho' && previewOnly) {
      dtype = 'uint8'
      plane = null
      if (style || needsStyling({ bands, bitsPerSample, sampleFormat })) {
        const result = await restyleRasterPreview([{ buffer, file, name, style }], { emit })
        resolvedStyle = result.result.style
        previewDataUrl = result.result.previewDataUrl
      } else {
        const ratio = Math.min(1, PREVIEW_MAX / Math.max(width, height))
        const w = Math.max(1, Math.round(width * ratio)),
          h = Math.max(1, Math.round(height * ratio))
        const rgb = await image.readRGB({ width: w, height: h, interleave: true, ...rdWindow })
        const rgba = new Uint8ClampedArray(w * h * 4)
        for (let i = 0; i < w * h; i++) {
          rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4)
          rgba[i * 4 + 3] = 255
        }
        previewDataUrl = await rasterToDataUrl(rgba, w, h)
      }
    } else if (kind === 'dem') {
      dtype = 'float32'
      const [band] =
        parts?.length > 1
          ? [await readJoined(image, parts, width, height)]
          : await image.readRasters({ samples: [0], interleave: false, ...rd })
      plane = new Float32Array(width * height)
      let lo = Infinity,
        hi = -Infinity,
        valid = 0
      for (let i = 0; i < plane.length; i++) {
        const v = band[i]
        // Nodata → NaN once, here, so nothing downstream has to remember the
        // sentinel (and so a -9999 can never be averaged into a bilinear sample).
        if (!Number.isFinite(v) || (nodata != null && v === nodata)) {
          plane[i] = NaN
          continue
        }
        plane[i] = v
        if (v < lo) lo = v
        if (v > hi) hi = v
        valid++
      }
      if (!valid) throw new Error(`${name} contained no valid elevation samples`)
      zMin = lo
      zMax = hi
      const nodataPct = (100 * (plane.length - valid)) / plane.length
      log(`Raster ${name}: elevation ${lo.toPrecision(6)}…${hi.toPrecision(6)}` + `, ${nodataPct.toFixed(1)}% nodata`)
      previewDataUrl = await makePreview(
        (w, h, sub) =>
          hillshadeRgba({
            width: w,
            height: h,
            data: sub,
            gsd: Math.abs(geoTransform.scaleX) * (width / w),
            zMin: lo,
            zMax: hi,
          }),
        plane,
        width,
        height,
      )
    } else if (!style && !needsStyling({ bands, bitsPerSample, sampleFormat })) {
      dtype = 'uint8'
      // Fast path, unchanged: an 8-bit 1–3 band image is already display-ready.
      // readRGB resolves photometric interpretation (RGB / grey / palette / CMYK
      // / YCbCr) to 8-bit RGB — the same call utils/tiff.js leans on.
      const rgb = await image.readRGB({ interleave: true, ...rd })
      plane = new Uint8Array(width * height * 4)
      for (let i = 0, n = width * height; i < n; i++) {
        plane[i * 4] = rgb[i * 3]
        plane[i * 4 + 1] = rgb[i * 3 + 1]
        plane[i * 4 + 2] = rgb[i * 3 + 2]
        plane[i * 4 + 3] = 255
      }
      previewDataUrl = await makeRgbaPreview(plane, width, height)
    } else {
      dtype = 'uint8'
      // Band-math path: >3 bands or deeper than 8-bit, so readRGB would divide
      // by the declared bit depth and render black (Sentinel-2 reflectance ~3000
      // over a 65535 range). Read only the bands the style names, stretch each
      // from its own decimated sample, compose.
      resolvedStyle = resolveRasterStyle(style, { bands, bitsPerSample, sampleFormat })
      const used = bandsUsedBy(resolvedStyle)
      const channels = await image.readRasters({ samples: used, interleave: false, ...rd })

      // Ranges come from a DECIMATED sample per band, not the full plane: the
      // percentile needs a sort, and sorting 25 M values per channel to pick two
      // numbers is minutes of work for a result that a 10k sample fixes to well
      // within a pixel value.
      const ranges = []
      if (resolvedStyle.mode !== 'index') {
        for (let c = 0; c < used.length; c++) {
          const sample = await readDecimatedSample(image, nodata, 10000, used[c])
          const manual = resolvedStyle.manual?.[c] ?? null
          ranges.push(resolveRange(sample ?? channels[c], resolvedStyle, manual))
        }
      }
      resolvedStyle.ranges = ranges
      plane = composeStyledRgba({ width, height, style: resolvedStyle, channels, ranges, nodata })
      log(
        `Raster ${name}: ${describeStyle(resolvedStyle)}` +
          (ranges.length
            ? ` — range ${ranges.map((r) => (r ? `${r[0].toPrecision(4)}…${r[1].toPrecision(4)}` : '—')).join(', ')}`
            : ''),
      )
      previewDataUrl = await makeRgbaPreview(plane, width, height)
    }

    // The vertical datum, defaulted from the geokey when it's there. `unknown` is
    // NOT a cosmetic default — ellipsoid-vs-geoid runs tens of metres in
    // Antarctica, so the store flags it and every report derived from it says so.
    const verticalDatum = readVerticalDatum(geoKeys)
    if (kind === 'dem' && verticalDatum === 'unknown') {
      log(
        `Raster ${name}: vertical datum not declared — elevations may be offset ` +
          '(ellipsoid vs geoid is tens of metres in polar regions). Set it on the dataset row.',
        'warn',
      )
    }

    const meta = {
      name,
      kind,
      width,
      height,
      bands,
      dtype,
      bitsPerSample,
      sampleFormat,
      photometric: await readTiffTag(fd, 'PhotometricInterpretation'),
      // null on the 8-bit fast path and on DEMs — "this raster has no band math"
      // is a meaningful state, distinct from "styled with the defaults".
      style: resolvedStyle,
      styleable: kind !== 'dem' && needsStyling({ bands, bitsPerSample, sampleFormat }),
      crs,
      geoTransform,
      // The part of the file this describes, when it is a window of a larger raster.
      ...(win
        ? {
            window: {
              x0: win[0],
              y0: win[1],
              x1: win[2],
              y1: win[3],
              factor: f,
              fullWidth,
              fullHeight,
              ...(around ? { around } : {}),
            },
          }
        : {}),
      rawNodata: nodata,
      nodata: kind === 'dem' ? null : nodata, // folded to NaN for DEMs
      zMin,
      zMax,
      verticalDatum,
      classification: { ...guess, forced: !!forceKind },
      previewDataUrl,
    }
    log(`Raster ${name}: parsed in ${((performance.now() - t0) / 1000).toFixed(1)}s`)
    return { result: { meta, plane }, transfer: plane ? [plane.buffer] : [] }
  }

  // Recompute ONLY the display preview for a new style, without ever
  // materialising the full-resolution plane.
  //
  // This is what makes restyling feel immediate. `parseRaster` re-decodes every
  // used band at full res (seconds on a 5000² uint16 scene, plus an OPFS write)
  // — but the map and the raster tab both draw `previewDataUrl`, a ≤1024 px PNG.
  // geotiff resamples on read, so asking for the bands directly at preview size
  // is the *whole* cost: tens of milliseconds, no full plane, no write.
  //
  // The full plane is not recomputed here — it's invalidated, and
  // useExternalStore.ensureRasterLoaded re-decodes it at full res on first
  // sample/readWindow. Sampling is the only consumer that needs it, and it is
  // already lazy by design.
  //
  // **The ranges must be resolved exactly as parseRaster resolves them** — from
  // a decimated sample of the FULL image, not from the preview-sized read. A
  // percentile over the downsampled preview is a different percentile, and the
  // preview would then not predict the plane the sampler later builds.
  // args: [{ buffer, name, style }] → { style, previewDataUrl }
  async function restyleRasterPreview([{ buffer, file, cacheKey, name, style, rangesOnly = false }], { emit }) {
    const t0 = performance.now()
    const log = (m, l = 'info') => emit('log', [m, l, 'Import'])

    const tiff = file ? await fromBlob(file) : await fromArrayBuffer(buffer)
    const image = await tiff.getImage()
    const fd = image.getFileDirectory()

    const width = image.getWidth()
    const height = image.getHeight()
    const bands = image.getSamplesPerPixel()
    const sampleFormat = (await readTiffTag(fd, 'SampleFormat'))?.[0] ?? 1
    const bitsPerSample = image.getBitsPerSample?.() ?? (await readTiffTag(fd, 'BitsPerSample'))?.[0] ?? 8
    const nodata = nodataForSampleType(parseNodata(await readTiffTag(fd, 'GDAL_NODATA')), sampleFormat, bitsPerSample)

    const resolvedStyle = resolveRasterStyle(style, { bands, bitsPerSample, sampleFormat })
    const used = bandsUsedBy(resolvedStyle)

    const step = Math.max(1, Math.ceil(Math.max(width, height) / PREVIEW_MAX))
    const pw = Math.max(1, Math.floor(width / step))
    const ph = Math.max(1, Math.floor(height / step))
    const channels = [],
      samples = []
    let decodedBands = 0
    for (const band of used) {
      const key = cacheKey ? `${cacheKey}:${band}` : null
      let entry = key ? previewBands.get(key) : null
      if (!entry) {
        decodedBands++
        const [plane] = await image.readRasters({ samples: [band], interleave: false, width: pw, height: ph })
        const sample = await readDecimatedSample(image, nodata, 10000, band)
        entry = { plane, sample, bytes: plane.byteLength + (sample?.length || 0) * 8 }
      }
      rememberBand(key, entry)
      channels.push(entry.plane)
      samples.push(entry.sample)
    }

    const ranges = []
    if (resolvedStyle.mode !== 'index') {
      for (let c = 0; c < used.length; c++) {
        const sample = samples[c]
        const manual = resolvedStyle.manual?.[c] ?? null
        ranges.push(resolveRange(sample ?? channels[c], resolvedStyle, manual))
      }
    }
    resolvedStyle.ranges = ranges

    if (rangesOnly) return { result: { style: resolvedStyle, decodedBands, ms: performance.now() - t0 } }
    const rgba = composeStyledRgba({ width: pw, height: ph, style: resolvedStyle, channels, ranges, nodata })
    const previewDataUrl = await rasterToDataUrl(new Uint8ClampedArray(rgba), pw, ph)

    log(
      `Raster ${name}: preview restyled — ${describeStyle(resolvedStyle)}` +
        ` (${pw}×${ph}, ${(performance.now() - t0).toFixed(0)} ms)`,
    )
    return { result: { style: resolvedStyle, previewDataUrl, decodedBands, ms: performance.now() - t0 } }
  }

  async function prepareRasterCog([{ file, meta, budget = IMPORT_TUNING.rasterConversionMiB * 2 ** 20 }]) {
    const started = performance.now()
    // Cache source blocks within this one job. For an untiled TIFF a block may
    // be the full image; the preflight bounds that cache before decoding.
    const tiff = await GeoTIFF.fromSource(
        {
          fetch: (slices) =>
            Promise.all(slices.map(({ offset, length }) => file.slice(offset, offset + length).arrayBuffer())),
        },
        { cache: true },
      ),
      image = await tiff.getImage()
    const count = await tiff.getImageCount()
    if (image.isTiled && count > 1) return { result: { file, reused: true, ms: performance.now() - started } }
    // The conversion below reads the file from its first cell, and the meta describes a part of it.
    if (meta.window) throw new Error('Only a window of this raster was read')
    const gt = meta.geoTransform
    if (!(gt.scaleX > 0 && gt.scaleY < 0)) throw new Error('Tiled conversion requires a north-up raster')
    const fd = image.getFileDirectory(),
      photometric = await readTiffTag(fd, 'PhotometricInterpretation')
    if (![1, 2].includes(photometric)) throw new Error('This photometric interpretation uses the original GeoTIFF')
    const bits = await readTiffTag(fd, 'BitsPerSample')
    const formats = await readTiffTag(fd, 'SampleFormat')
    const supported = meta.sampleFormat === 3 ? [32, 64] : [8, 16, 32]
    if (
      !supported.includes(meta.bitsPerSample) ||
      (bits && !Array.from(bits).every((b) => b === meta.bitsPerSample)) ||
      (formats && !Array.from(formats).every((f) => f === meta.sampleFormat))
    )
      throw new Error('Packed or mixed sample types use the original GeoTIFF')
    const sampleBytes = meta.bitsPerSample / 8
    const estimated = meta.width * meta.height * meta.bands * sampleBytes + 32 * 1024 * 1024
    if (estimated > budget)
      throw new Error(
        `Source decoding needs approximately ${Math.ceil(estimated / 1048576)} MiB; using the original file within the ${Math.floor(budget / 1048576)} MiB conversion budget`,
      )
    const nodata = parseNodata(await readTiffTag(fd, 'GDAL_NODATA'))
    const tileSize = 256,
      levels = [{ width: meta.width, height: meta.height }]
    while (levels.at(-1).width > tileSize || levels.at(-1).height > tileSize) {
      const last = levels.at(-1)
      levels.push({ width: overviewSize(last.width), height: overviewSize(last.height) })
    }
    const tileCounts = levels.map((l) => Math.ceil(l.width / tileSize) * Math.ceil(l.height / tileSize))
    const order = [],
      packed = []
    for (let li = levels.length - 1; li >= 0; li--) {
      const level = levels[li],
        factor = 2 ** li
      let ti = 0
      for (let y = 0; y < level.height; y += tileSize)
        for (let x = 0; x < level.width; x += tileSize) {
          const w = Math.min(tileSize, level.width - x),
            h = Math.min(tileSize, level.height - y)
          const raw = await image.readRasters({
            interleave: true,
            window: [
              x * factor,
              y * factor,
              Math.min(meta.width, (x + w) * factor),
              Math.min(meta.height, (y + h) * factor),
            ],
            width: w,
            height: h,
            resampleMethod: 'nearest',
          })
          const tile = new raw.constructor(tileSize * tileSize * meta.bands)
          if (nodata != null) tile.fill(nodata)
          for (let row = 0; row < h; row++)
            tile.set(raw.subarray(row * w * meta.bands, (row + 1) * w * meta.bands), row * tileSize * meta.bands)
          const blob = await new Response(
            new Blob([tile]).stream().pipeThrough(new CompressionStream('deflate')),
          ).blob()
          order.push({ li, ti: ti++ })
          packed.push({ length: blob.size, part: blob })
        }
    }
    const plan = {
      levels,
      tileCounts,
      order,
      spp: meta.bands,
      samples: Array.from({ length: meta.bands }, () => ({ bits: meta.bitsPerSample, format: meta.sampleFormat })),
      photometric,
      extraSamples: await readTiffTag(fd, 'ExtraSamples'),
      tileSize,
      pixelScale: [gt.scaleX, -gt.scaleY, 0],
      tiepoint: [0, 0, 0, gt.originX, gt.originY, 0],
      geoKeys: geoKeysForEpsg(Number(meta.crs?.split(':')[1]) || null, image.getGeoKeys()?.GTModelTypeGeoKey === 2),
      gdalNoData: nodata == null ? undefined : String(nodata),
    }
    const parts = assembleCog(plan, packed, { compression: 8, parts: true })
    return { result: { file: new Blob(parts, { type: 'image/tiff' }), reused: false, ms: performance.now() - started } }
  }

  // A GeoPackage's feature tables as GeoJSON features (core/io/vectorRead.js), read in
  // the worker so the SQLite module never loads on the page.
  // input { file: File } → { layers: [{ table, features, crs, srsName, wkt, skipped }] }
  async function readGeoPackageFile([{ file }]) {
    const { default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm')
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    return { result: { layers: readGeoPackage(sqlite3, new Uint8Array(await file.arrayBuffer())) } }
  }

  return {
    readGeoPackageFile,
    parseCloud,
    parseRaster,
    restyleRasterPreview,
    readRasterWindow,
    prepareRasterCog,
    fetchSentinel2Window,
    fetchCopDemMosaic,
    fetchGem15Mosaic,
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────

// Band 0 of a window read in parts (splitWindow), side by side in one plane.
async function readJoined(image, parts, width, height) {
  let plane = null,
    at = 0
  for (const p of parts) {
    const [band] = await image.readRasters({
      samples: [0],
      interleave: false,
      window: p.window,
      width: p.width,
      height,
      resampleMethod: 'bilinear',
    })
    plane ??= new band.constructor(width * height)
    for (let row = 0; row < height; row++)
      plane.set(band.subarray(row * p.width, (row + 1) * p.width), row * width + at)
    at += p.width
  }
  return plane
}

// A bounded raw read of a GeoTIFF window (rasterWindow.js). `overviews` lets a
// downsampled read come from the coarsest reduced-resolution IFD that still has
// its sampling — values are then the overview's (box-averaged for our COGs), so
// it is for looking at pixels (matching, previews), never for measuring them.
// Without it every read decodes the full-resolution window and resamples it.
export async function readWindowFromFile(file, { rect, maxDim = 2048, bands = [0], overviews = false } = {}) {
  const tiff = await fromBlob(file)
  const image = await tiff.getImage()
  let layout = rasterWindow(
    { width: image.getWidth(), height: image.getHeight(), bands: image.getSamplesPerPixel() },
    rect,
    maxDim,
    bands,
  )
  let source = image
  if (overviews && (layout.scaleX > 1.5 || layout.scaleY > 1.5)) {
    const levels = [image]
    for (let i = 1, n = await tiff.getImageCount(); i < n; i++) {
      const level = await tiff.getImage(i)
      // NewSubfileType bit 2 marks a transparency mask, not an overview.
      if (!((Number(await readTiffTag(level.getFileDirectory(), 'NewSubfileType')) || 0) & 4)) levels.push(level)
    }
    layout = overviewLayout(
      layout,
      levels.map((l) => ({ width: l.getWidth(), height: l.getHeight() })),
    )
    source = levels[layout.level]
  }
  const channels = await source.readRasters({
    window: layout.levelWindow ?? layout.window,
    width: layout.width,
    height: layout.height,
    samples: bands,
    interleave: false,
  })
  const nodata = await bandNodata(image, image.getFileDirectory())
  return { ...layout, bands, data: channels[0], channels: Array.from(channels), nodata }
}

// GDAL_NODATA is an ASCII string tag ("-9999", "nan").
function parseNodata(raw) {
  if (raw == null) return null
  const v = parseFloat(String(raw).trim())
  return Number.isFinite(v) ? v : null
}

// GDAL_NODATA of band 0 as that band's sample type holds it (rasterSample.js
// nodataForSampleType), for comparisons with the values readRasters returns.
async function bandNodata(image, fd) {
  const sampleFormat = (await readTiffTag(fd, 'SampleFormat'))?.[0] ?? 1
  const bitsPerSample = image.getBitsPerSample?.() ?? (await readTiffTag(fd, 'BitsPerSample'))?.[0] ?? 8
  return nodataForSampleType(parseNodata(await readTiffTag(fd, 'GDAL_NODATA')), sampleFormat, bitsPerSample)
}

// Bytes a decoded sample takes (geotiff's typed array for the bit depth).
export function sampleBytes(bitsPerSample) {
  const b = Number(bitsPerSample) || 8
  return b <= 8 ? 1 : b <= 16 ? 2 : b <= 32 ? 4 : 8
}

// ModelTiepoint + ModelPixelScale, or an axis-aligned ModelTransformation, read from the
// tags themselves (core/io/rasterSample.js geoTransformFromTags: geotiff's
// getResolution() flips the matrix's y step). Non-axis-aligned matrices are rejected
// because the raster model has no affine cross-terms.
async function readGeoTransform(image, fd) {
  const matrix = await readTiffTag(fd, 'ModelTransformation')
  if (matrix?.length && !isAxisAlignedModelTransformation(matrix)) {
    throw new Error('rotated, sheared or perspective GeoTIFF transforms are not supported')
  }
  return geoTransformFromTags({
    matrix: matrix?.length ? matrix : null,
    pixelScale: await readTiffTag(fd, 'ModelPixelScale'),
    tiepoint: await readTiffTag(fd, 'ModelTiepoint'),
    rasterType: image.getGeoKeys?.()?.GTRasterTypeGeoKey ?? 1,
  })
}

// The horizontal CRS as an EPSG string. Projected wins over geographic; 32767
// ("user-defined") is not a real code. Resolving it to a proj4 definition is the
// *store's* job (core/crs.js `ensureProjection` may fetch a def over the
// network, which has no business happening inside a worker op).
function readCrs(geoKeys) {
  const code = geoKeys.ProjectedCSTypeGeoKey || geoKeys.GeographicTypeGeoKey
  if (!code || code === 32767) return null
  return `EPSG:${code}`
}

// VerticalCSTypeGeoKey → a datum of core/verticalDatum.js. The EGM codes are the
// ones that actually show up; any other declared vertical CS is a national or
// local height system: orthometric, but not one we can convert.
function readVerticalDatum(geoKeys) {
  const v = geoKeys.VerticalCSTypeGeoKey ?? geoKeys.VerticalDatumGeoKey
  if (v == null) return 'unknown'
  // A 3D geographic CRS (ellipsoidal heights, as GDAL writes them) or the WGS 84 ellipsoid.
  if (ELLIPSOIDAL_VERTICAL_CODES.includes(v)) return 'ellipsoidal'
  if (v === 5773) return 'geoid:EGM96'
  if (v === 3855) return 'geoid:EGM2008'
  return 'orthometric'
}

// ~10k decimated values from one band (band 0 by default) for the classifier's
// histogram tier and the style stretch, with nodata stripped (a plane that is
// 60% -9999 would otherwise read as "elevation range -9999…2000" and defeat
// every range test — and would peg a percentile stretch to the nodata value).
async function readDecimatedSample(image, nodata, target = 10000, bandIndex = 0) {
  try {
    const w = image.getWidth(),
      h = image.getHeight()
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / target)))
    const sw = Math.max(1, Math.floor(w / step))
    const sh = Math.max(1, Math.floor(h / step))
    const [band] = await image.readRasters({ samples: [bandIndex], interleave: false, width: sw, height: sh })
    const out = []
    for (let i = 0; i < band.length; i++) {
      const v = band[i]
      if (!Number.isFinite(v)) continue
      if (nodata != null && v === nodata) continue
      out.push(v)
    }
    return out
  } catch {
    return null // classifier just skips the histogram tier
  }
}

// Downsample a value plane to ≤1024 px on the long side, then colourise. A
// full-res preview of a 40k×40k REMA tile is neither renderable nor storable.
const PREVIEW_MAX = 1024
async function makePreview(colourise, plane, width, height) {
  const step = Math.max(1, Math.ceil(Math.max(width, height) / PREVIEW_MAX))
  const w = Math.max(1, Math.floor(width / step))
  const h = Math.max(1, Math.floor(height / step))
  const sub = new Float32Array(w * h)
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) sub[r * w + c] = plane[r * step * width + c * step]
  }
  return rasterToDataUrl(colourise(w, h, sub), w, h)
}

async function makeRgbaPreview(rgba, width, height) {
  const step = Math.max(1, Math.ceil(Math.max(width, height) / PREVIEW_MAX))
  if (step === 1) return rasterToDataUrl(new Uint8ClampedArray(rgba), width, height)
  const w = Math.max(1, Math.floor(width / step))
  const h = Math.max(1, Math.floor(height / step))
  const sub = new Uint8ClampedArray(w * h * 4)
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const s = (r * step * width + c * step) * 4
      const d = (r * w + c) * 4
      sub[d] = rgba[s]
      sub[d + 1] = rgba[s + 1]
      sub[d + 2] = rgba[s + 2]
      sub[d + 3] = rgba[s + 3]
    }
  }
  return rasterToDataUrl(sub, w, h)
}
