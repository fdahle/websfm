// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import {
  prepareCloudForExport,
  prepareMeshForExport,
  cloudToPlyParts,
  meshToPlyParts,
  meshToObjParts,
  meshToStlParts,
  meshToGlbParts,
  meshExportShift,
  objMaterialLibrary,
} from '../../core/products/exporters.js'
import { absolutePositions } from '../../core/products/flatAxes.js'
import { zipParts } from '../../utils/zip.js'
import { cloudToLasParts } from '../../core/io/las.js'
import { withVerticalWkt } from '../../core/verticalDatum.js'
import { cloudToLaz } from '../../core/io/laz.js'
import { lodToCopc, memoryCopcSource, copcBlob } from '../../core/lod/copcWrite.js'
import { epsgToWkt } from '../../core/products/wkt.js'
import { cloudToXyzParts } from '../../core/io/cloudText.js'
import { cloudToE57Parts } from '../../core/io/e57.js'
import { writeGeoPackage } from '../../core/io/vectorFormats.js'
import { partsToBlob } from '../../utils/blobParts.js'
import { assembleStripTiff, geoKeysForEpsg, createCogBuilder, demGdalMetadata } from '../../core/products/geotiff.js'
import { MAX_RASTER_SIDE } from '../../core/products/rasterSize.js'
import {
  warpGrid,
  warpSourceCoords,
  warpFootprints,
  regridGeometry,
  overviewForRatio,
  sourceWindow,
  sampleRgbaWarp,
  sampleHeightsWarp,
  sampleRgbaFiltered,
  sampleHeightsFiltered,
  boxPad,
  latticeAt,
} from '../../core/products/warp.js'
import { fromBlob } from 'geotiff'
import { cutJpegTile, jpegSubsampling, jpegTiffIfds, assembleTiledTiff } from '../../core/products/jpegTiff.js'
import proj4 from 'proj4'
import { gridEdgeDef, loadDatumGrids } from '../../core/datumGrids.js'
import { MAX_ORTHO_IMAGE_CELLS as MAX_IMAGE_CELLS } from '../../core/products/exporters.js'
import { openRaster, readWindowBytes, rowsPerBand } from '../cogRead.js'
import { pluralize } from '../../core/textFormat.js'
import { fillUncovered, orthoNodataByte, rgbaToRgb } from '../../core/products/orthoBands.js'
import { msg } from '../../core/i18n/msg.js'

async function deflatePart(bytes) {
  const part = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).blob()
  return { length: part.size, part }
}

// A name OBJ/MTL can reference: letters, digits, `_`, `.` and `-` only (no spaces).
export const objSafeName = (name) =>
  String(name ?? '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'mesh'

// Cloud / mesh file exports off the main thread. The writers yield bounded parts
// (core/io/parts.js) and partsToBlob folds them into a Blob a batch at a time, so
// neither the page nor this worker ever holds an ASCII PLY of a 30 M-point cloud as
// one string (V8 caps a string at ~512 M chars) or a LAS as one buffer. The Blob
// goes home as a handle. The caller sends COPIES of its arrays, transferred in, so
// nothing needs round-tripping back.
export function makeExportOps({ lazCodec = null } = {}) {
  // args: [{ cloud: { count, pos, col?, nrm?, attributes? }, format, color, sim, cell,
  //          crsCode, crsWkt (the page's, from the EPSG catalog), geographic }] → { blob, count }
  // Georeference + voxel downsample run here too (prepareCloudForExport), since they
  // walk every point.
  async function exportCloud(
    [
      {
        cloud,
        format,
        color = true,
        sim = null,
        cell = 0,
        crsCode = null,
        crsWkt = null,
        geographic = false,
        vertical = null,
        name = 'points',
      },
    ],
    { emit },
  ) {
    const t0 = performance.now()
    const onLog = (m, l = 'info', c = 'Export') => emit('log', [m, l, c])
    const src = prepareCloudForExport(cloud, { sim, cell, onLog })
    let blob
    if (format === 'laz') {
      if (!lazCodec) throw new Error('LAZ export: the lazcodec module is not available')
      await lazCodec.ensure()
      // LASzip keeps one encoder across bounded pushes (core/io/laz.js).
      blob = new Blob(
        cloudToLaz(src, {
          crsCode,
          geographic,
          vertical,
          compress: lazCodec.compress,
          createCompressor: lazCodec.createCompressor,
          onLog,
          parts: true,
        }),
        { type: 'application/octet-stream' },
      )
    } else if (format === 'copc') {
      // COPC (core/lod/copcWrite.js): the octree built here, one LASzip chunk per node.
      if (!lazCodec) throw new Error('COPC export: the lazcodec module is not available')
      await lazCodec.ensure()
      const flat = {
        count: src.count ?? src.length,
        // The octree reads one array of absolute positions and knows no `origin`, which a
        // cloud past one plane has (flatAxes.js).
        pos: src.origin ? absolutePositions(src, src.count ?? src.length) : src.pos,
        col: color ? (src.col ?? null) : null,
        attributes: src.attributes ?? {},
      }
      const { reader, lod } = memoryCopcSource(flat)
      const wkt = crsCode ? withVerticalWkt(crsWkt ?? epsgToWkt(crsCode), vertical?.datum, vertical?.unit) : null
      if (crsCode && !wkt) onLog(`COPC: no WKT for EPSG:${crsCode}, so the file names no CRS`, 'warn')
      let encoder = null
      const out = lodToCopc(reader, lod, {
        createEncoder: (f, size) => (encoder = lazCodec.createCopcEncoder(f, size)),
        wkt,
        color,
      })
      try {
        if (out.dropped.length)
          onLog(`COPC: ${out.dropped.join(', ')} not written — no LAS extra-bytes type holds it`, 'warn')
        blob = await copcBlob(out)
      } finally {
        encoder?.free?.()
      }
      onLog(`COPC: ${reader.nodes.size.toLocaleString('en')} octree nodes, point format ${out.plan.format}`, 'info')
    } else if (format === 'las' || format === 'las14') {
      // LAS 1.4 (point format 6/7) names its CRS in WKT, the heights' geoid compounded in.
      const las14 = format === 'las14'
      const wkt =
        las14 && crsCode ? withVerticalWkt(crsWkt ?? epsgToWkt(crsCode), vertical?.datum, vertical?.unit) : null
      if (las14 && crsCode && !wkt) onLog(`LAS 1.4: no WKT for EPSG:${crsCode}, so the file names no CRS`, 'warn')
      blob = partsToBlob(
        cloudToLasParts(src, { crsCode, geographic, vertical, las14, wkt, onLog }),
        'application/octet-stream',
      )
    } else if (format === 'xyz') {
      blob = partsToBlob(cloudToXyzParts(src, { color }), 'text/plain;charset=utf-8')
    } else if (format === 'e57') {
      // E57 (core/io/e57.js): coordinates and colour; the attributes have no place in it.
      const wkt = crsCode ? (crsWkt ?? epsgToWkt(crsCode)) : null
      blob = partsToBlob(cloudToE57Parts(src, { color, name, crsWkt: wkt }), 'application/octet-stream')
      const attrs = Object.keys(src.attributes ?? {})
      if (attrs.length) onLog(`E57: ${attrs.join(', ')} not written — E57 holds coordinates and colour`, 'info')
    } else {
      const binary = format !== 'ply-ascii'
      blob = partsToBlob(
        cloudToPlyParts(src, { binary, color }),
        binary ? 'application/octet-stream' : 'text/plain;charset=utf-8',
      )
    }
    const count = src.count ?? src.length
    onLog(
      `${format.toUpperCase()} written: ${count.toLocaleString('en')} points, ` +
        `${(blob.size / 1024 ** 2).toFixed(1)} MB in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
      'info',
    )
    return { result: { blob, count } }
  }

  // args: [{ mesh: { nVerts, count, pos, idx, col?, uv? }, format, color, sim,
  //   texture?: { data, pages, groups }, name }] → { blob, count, ext }
  // A textured mesh: GLB embeds the atlas pages; OBJ becomes a zip of the .obj, its
  // .mtl and one JPEG per page (OBJ refers to images by file name). Other formats
  // write the geometry only.
  async function exportMesh([{ mesh, format, color = true, sim = null, texture = null, name = 'mesh' }], { emit }) {
    const t0 = performance.now()
    const onLog = (m, l = 'info', c = 'Export') => emit('log', [m, l, c])
    const src = prepareMeshForExport(mesh, { sim })
    const textured = !!(texture?.pages?.length && mesh.uv)
    const pages = textured
      ? texture.pages.map((p) => ({ ...p, bytes: texture.data.subarray(p.offset, p.offset + p.length) }))
      : []
    let blob,
      ext = format === 'glb' || format === 'obj' || format === 'stl' ? format : 'ply'
    // GLB and STL hold Float32 only: CRS-sized positions go relative to a shift (GLB
    // keeps it as the node's translation; STL names it in its header).
    const shift = format === 'glb' || format === 'stl' ? meshExportShift(src) : null
    if (shift)
      onLog(
        format === 'glb'
          ? `GLB: positions relative to (${shift.join(', ')}), stored as the node translation`
          : `STL: positions relative to (${shift.join(', ')}); add it back to place the mesh (also in the file header)`,
        'info',
      )
    if (format === 'glb') {
      blob = partsToBlob(
        meshToGlbParts(src, {
          color,
          texture: textured ? { pages, groups: texture.groups } : null,
          origin: shift,
          translation: shift,
        }),
        'model/gltf-binary',
      )
    } else if (format === 'obj' && textured) {
      // OBJ and MTL split their lines on whitespace: `mtllib My Project.mtl` names two
      // files. The names inside the zip (and so in the .obj and .mtl) are file-safe.
      const base = objSafeName(name)
      const files = pages.map((_, k) => `${base}_atlas${k}.jpg`)
      const obj = partsToBlob(
        meshToObjParts(src, { texture: { mtl: `${base}.mtl`, groups: texture.groups } }),
        'text/plain;charset=utf-8',
      )
      blob = new Blob(
        await zipParts([
          { name: `${base}.obj`, data: obj },
          { name: `${base}.mtl`, data: objMaterialLibrary(files) },
          ...pages.map((p, k) => ({ name: files[k], data: p.bytes })),
        ]),
        { type: 'application/zip' },
      )
      ext = 'zip'
    } else if (format === 'obj') blob = partsToBlob(meshToObjParts(src, { color }), 'text/plain;charset=utf-8')
    else if (format === 'stl') blob = partsToBlob(meshToStlParts(src, { shift }), 'model/stl')
    else {
      const binary = format !== 'ply-ascii'
      blob = partsToBlob(
        meshToPlyParts(src, { binary, color }),
        binary ? 'application/octet-stream' : 'text/plain;charset=utf-8',
      )
    }
    const count = src.count ?? src.idx.length / 3
    onLog(
      `Mesh ${format.toUpperCase()} written: ${count.toLocaleString('en')} triangles` +
        `${textured && (format === 'glb' || format === 'obj') ? `, ${pages.length} texture page${pages.length === 1 ? '' : 's'}` : ''}, ` +
        `${(blob.size / 1024 ** 2).toFixed(1)} MB in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
      'info',
    )
    if (textured && format !== 'glb' && format !== 'obj') {
      onLog(
        `${format.toUpperCase()} has no texture support here: geometry only (use GLB or OBJ for the texture)`,
        'warn',
      )
    }
    return { result: { blob, count, ext } }
  }

  // args: [{ file, format: 'geotiff'|'png'|'jpeg', deflate, quality, alpha, nodata,
  // crs: { code, geographic } }] → { blob, width, height }. A computed orthophoto lives
  // as its stored COG (RGBA, tiled, overviews); every other ortho file is made from it
  // here, read back a band of rows at a time. Without `alpha` (and always in a JPEG)
  // the uncovered pixels take the `nodata` byte instead (core/products/orthoBands.js).
  //   geotiff — a baseline GeoTIFF in strips (core/products/geotiff.js
  //             assembleStripTiff), optionally DEFLATE per strip; the 4 GiB classic-TIFF
  //             ceiling refuses an uncompressed one that would not fit.
  //   png/jpeg — the full-resolution image through a canvas, up to MAX_IMAGE_CELLS
  //             (a canvas and its encode must hold it whole); beyond that, refused.
  async function exportOrtho(
    [{ file, format, deflate = false, quality = 0.9, alpha = true, nodata = 0, crs = {} }],
    { emit },
  ) {
    const nodataByte = orthoNodataByte(nodata)
    const t0 = performance.now()
    const image = await openRaster(file)
    const width = image.getWidth(),
      height = image.getHeight()
    const [sx, sy] = image.getResolution(),
      [ox, oy] = image.getOrigin()
    if (format === 'geotiff') {
      const rows = rowsPerBand(width, 4)
      const n = Math.ceil(height / rows)
      const bands = alpha ? 4 : 3
      if (!deflate && width * height * bands > 0xffffffff - 65536) {
        throw new Error(
          'an uncompressed GeoTIFF of this orthophoto would exceed the 4 GiB classic-TIFF limit — choose DEFLATE, or the Cloud-Optimized GeoTIFF',
        )
      }
      const strips = []
      for (let i = 0; i < n; i++) {
        const y0 = i * rows,
          y1 = Math.min(height, y0 + rows)
        const rgba = await readWindowBytes(image, 0, y0, width, y1)
        const bytes = alpha ? rgba : rgbaToRgb(rgba, nodataByte)
        strips.push(deflate ? await deflatePart(bytes) : { length: bytes.length, part: new Blob([bytes]) })
        emit('progress', [i + 1, n, msg('progress.label.geotiffStrips')])
      }
      const parts = assembleStripTiff(
        {
          width,
          height,
          samples: Array.from({ length: bands }, () => ({ bits: 8, format: 1 })),
          photometric: 2,
          extraSamples: alpha ? [2] : null,
          gdalNoData: alpha ? undefined : String(nodataByte),
          pixelScale: [sx, -sy, 0],
          tiepoint: [0, 0, 0, ox, oy, 0],
          geoKeys: geoKeysForEpsg(crs.code, crs.geographic),
          compression: deflate ? 8 : 1,
          rowsPerStrip: rows,
        },
        strips,
        { parts: true },
      )
      const blob = new Blob(parts, { type: 'image/tiff' })
      emit('log', [
        `Ortho GeoTIFF: ${width}×${height}, ${alpha ? 'RGBA' : `RGB with NODATA ${nodataByte}`}, in ` +
          `${pluralize(n, 'strip')}, ${(blob.size / 1024 ** 2).toFixed(1)} MB ` +
          `in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
        'info',
        'Export',
      ])
      return { result: { blob, width, height } }
    }
    if (width * height > MAX_IMAGE_CELLS) {
      throw new Error(
        `a ${width.toLocaleString('en')}×${height.toLocaleString('en')} px orthophoto is too large for a ${format.toUpperCase()} ` +
          `(at most ${MAX_IMAGE_CELLS.toLocaleString('en')} px) — export a GeoTIFF instead`,
      )
    }
    const rgba = new Uint8ClampedArray(width * height * 4)
    const rows = rowsPerBand(width, 4)
    for (let y0 = 0; y0 < height; y0 += rows) {
      rgba.set(await readWindowBytes(image, 0, y0, width, Math.min(height, y0 + rows)), y0 * width * 4)
    }
    // JPEG has no alpha, so its uncovered cells always take the NODATA value.
    if (!alpha || format === 'jpeg') fillUncovered(rgba, nodataByte)
    const canvas = new OffscreenCanvas(width, height)
    canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(rgba, width, height), 0, 0)
    const blob = await canvas.convertToBlob({ type: format === 'jpeg' ? 'image/jpeg' : 'image/png', quality })
    emit('log', [
      `Ortho ${format.toUpperCase()}: ${width}×${height}, ${(blob.size / 1024 ** 2).toFixed(1)} MB ` +
        `in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
      'info',
      'Export',
    ])
    return { result: { blob, width, height } }
  }

  // An orthophoto as a JPEG-compressed tiled GeoTIFF (core/products/jpegTiff.js), from a
  // COG with overviews (the stored orthophoto, or a resampled copy): each level's 512 px
  // tiles read from the same level of the source, the colours encoded by the browser's
  // JPEG encoder (OffscreenCanvas) and the transparency kept as a 1-bit DEFLATE mask. One
  // worker: it reads one file in tile order, and the encodes are the browser's own
  // asynchronous encoder, JPEG_IN_FLIGHT tiles at a time.
  // args: [{ file, quality, crs: { code, geographic } }] → { blob, width, height, tiles }
  const JPEG_TILE = 512,
    JPEG_IN_FLIGHT = 8
  async function exportOrthoJpeg([{ file, quality = 0.9, crs = {} }], { emit }) {
    const t0 = performance.now()
    const tiff = await fromBlob(file)
    const n = await tiff.getImageCount()
    const images = []
    for (let i = 0; i < n; i++) images.push(await tiff.getImage(i))
    const base = images[0]
    const [sx, sy] = base.getResolution(),
      [ox, oy] = base.getOrigin()
    const counts = images.map((im) => Math.ceil(im.getWidth() / JPEG_TILE) * Math.ceil(im.getHeight() / JPEG_TILE))
    const total = counts.reduce((a, b) => a + b, 0)
    const canvases = Array.from({ length: JPEG_IN_FLIGHT }, () => new OffscreenCanvas(JPEG_TILE, JPEG_TILE))
    const encode = async (rgb, k) => {
      const canvas = canvases[k]
      canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(rgb, JPEG_TILE, JPEG_TILE), 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
      return { length: blob.size, part: blob }
    }
    let subsampling = null,
      done = 0
    const levels = []
    for (const image of images) {
      const width = image.getWidth(),
        height = image.getHeight()
      const across = Math.ceil(width / JPEG_TILE),
        down = Math.ceil(height / JPEG_TILE)
      const jpegs = [],
        masks = []
      for (let i = 0; i < across * down; i += JPEG_IN_FLIGHT) {
        const batch = []
        for (let k = i; k < Math.min(i + JPEG_IN_FLIGHT, across * down); k++) {
          const x0 = (k % across) * JPEG_TILE,
            y0 = Math.floor(k / across) * JPEG_TILE
          const x1 = Math.min(width, x0 + JPEG_TILE),
            y1 = Math.min(height, y0 + JPEG_TILE)
          batch.push(cutJpegTile(await readWindowBytes(image, x0, y0, x1, y1), x1 - x0, y1 - y0, JPEG_TILE))
        }
        const out = await Promise.all(batch.map(async (t, k) => [await encode(t.rgb, k), await deflatePart(t.mask)]))
        for (const [jpeg, mask] of out) {
          jpegs.push(jpeg)
          masks.push(mask)
        }
        if (!subsampling) subsampling = jpegSubsampling(new Uint8Array(await out[0][0].part.arrayBuffer()))
        done += batch.length
        emit('progress', [done, total, msg('progress.label.jpegTiles')])
      }
      levels.push({ width, height, jpegs, masks })
    }
    const ifds = jpegTiffIfds(levels, {
      tileSize: JPEG_TILE,
      subsampling,
      geo: {
        pixelScale: [sx, -sy, 0],
        tiepoint: [0, 0, 0, ox, oy, 0],
        geoKeys: geoKeysForEpsg(crs.code, crs.geographic),
      },
    })
    const blob = new Blob(assembleTiledTiff(ifds), { type: 'image/tiff' })
    const width = base.getWidth(),
      height = base.getHeight()
    emit('log', [
      `Ortho JPEG GeoTIFF: ${width.toLocaleString('en')} × ${height.toLocaleString('en')} px, quality ` +
        `${Math.round(quality * 100)}, chroma subsampled ${subsampling.join(' × ')}, ${pluralize(total, 'tile')} over ` +
        `${pluralize(levels.length, 'level')} with an internal mask, ${(blob.size / 1024 ** 2).toFixed(1)} MB ` +
        `in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'info',
      'Export',
    ])
    return { result: { blob, width, height, tiles: total } }
  }

  // A DEM or orthophoto on another grid: in another CRS (plan-dense-past-one-tab P5), at
  // another cell size, or both. The output grid is the source outline's box in the target
  // CRS (core/products/warp.js warpGrid) at `gsd`, else at the source's ground cell size;
  // in its own CRS it is the same box at `gsd` (regridGeometry). It is built block by
  // block into a Cloud-Optimized GeoTIFF, each block reading only the source window it
  // maps onto. Cells coarser than the source's are the mean over their footprint
  // (sampleHeightsFiltered), read from the stored COG's overview whose cells are the
  // largest no larger than the output's, so a much coarser copy reads little data.
  // Heights pass through unchanged (the horizontal CRS changes, the vertical datum does
  // not). The page resolved both CRS definitions (core/crs.js projDefinition): this
  // worker has no catalog of its own.
  // args: [{ kind: 'dem' | 'ortho', file?: Blob (the stored COG), plane?: { data } (a
  //   DEM's plane when it has no COG), geo: { width, height, gsd, originX, originY },
  //   gsd: the output cell size in the target CRS's units (0 = as built), snap: its
  //   corner on whole multiples of the cell (warp.js snapTo), shift: a DEM's height
  //   datum change, added to every height (a latticeAt lattice over the level-0 grid),
  //   from: { code, def }, to: { code, def, epsg, geographic } (both null = its own CRS),
  //   tags: { epsg, geographic } (the output's CRS when `to` is null), resampling,
  //   vertical: a DEM's { datum, unit }, tagged as they are }]
  //   → { blob, width, height, gsd, originX, originY }
  const WARP_BLOCK = 2048,
    WARP_TILE = 512,
    WARP_SUB = 4096,
    WARP_MAX_WINDOW = 64 * 1024 ** 2
  async function warpRaster(
    [
      {
        kind,
        file = null,
        plane = null,
        geo,
        gsd = 0,
        snap = false,
        shift = null,
        from = null,
        to = null,
        tags = null,
        resampling = 'bilinear',
        vertical = null,
      },
    ],
    { emit },
  ) {
    const t0 = performance.now()
    const reproject = !!to
    let forward = (x, y) => [x, y],
      inverse = (x, y) => [x, y]
    if (reproject) {
      // A definition that keeps a datum grid (the user loaded it): read it here too.
      await loadDatumGrids(from.def)
      await loadDatumGrids(to.def)
      proj4.defs(from.code, from.def)
      proj4.defs(to.code, to.def)
      const conv = proj4(from.code, to.code)
      // Outside a datum grid, the Helmert stand-in places a point (core/crs.js gridEdgeDef).
      const edgeFrom = gridEdgeDef(from.def),
        edgeTo = gridEdgeDef(to.def)
      const edge = edgeFrom || edgeTo ? proj4(edgeFrom ?? from.code, edgeTo ?? to.code) : null
      const ok = (p) => Number.isFinite(p[0]) && Number.isFinite(p[1])
      forward = (x, y) => {
        const p = conv.forward([x, y])
        return ok(p) || !edge ? p : edge.forward([x, y])
      }
      inverse = (x, y) => {
        const p = conv.inverse([x, y])
        return ok(p) || !edge ? p : edge.inverse([x, y])
      }
    }
    if (reproject && to.geographic) {
      // A pole inside the raster has no bounded box in degrees.
      for (const lat of [90, -90]) {
        const [px, py] = inverse(0, lat)
        if (
          px >= geo.originX &&
          px <= geo.originX + geo.width * geo.gsd &&
          py <= geo.originY &&
          py >= geo.originY - geo.height * geo.gsd
        ) {
          throw new Error(
            `the raster contains the ${lat > 0 ? 'North' : 'South'} Pole, which a geographic CRS cannot hold in one grid`,
          )
        }
      }
    }
    const geographic = !!to?.geographic
    const out = reproject ? warpGrid(geo, forward, { gsd, snap, geographic }) : regridGeometry(geo, gsd, { snap })
    const ortho = kind === 'ortho'
    const what = ortho ? 'orthophoto' : 'DEM'
    if (Math.max(out.width, out.height) > MAX_RASTER_SIDE) {
      throw new Error(
        `${reproject ? `in ${to.code} ` : ''}at ${out.gsd.toPrecision(4)} per px this ${what} would be ` +
          `${out.width.toLocaleString('en')} × ${out.height.toLocaleString('en')} px, past the ` +
          `${MAX_RASTER_SIDE.toLocaleString('en')} px a raster may have on a side; choose a larger cell size`,
      )
    }
    // Output cells per source cell, at the centre (the source's own size when reprojected).
    const native = reproject ? warpGrid(geo, forward, { geographic }).gsd : geo.gsd
    const ratio = out.gsd / native
    // The level to read: a stored COG's overview when the output cells are at least twice
    // as coarse (its cells are 2 × 2 box averages of the level below), else level 0.
    const nearest = resampling === 'nearest'
    let image = null,
      src = geo,
      level = 0
    if (file) {
      const tiff = await fromBlob(file)
      const n = await tiff.getImageCount()
      const images = []
      for (let i = 0; i < n; i++) images.push(await tiff.getImage(i))
      // Nearest keeps every value as measured, so it never reads an (averaged) overview.
      const pick = nearest
        ? { level: 0, scale: 1 }
        : overviewForRatio(
            images.map((im) => ({ width: im.getWidth(), height: im.getHeight() })),
            ratio,
          )
      level = pick.level
      image = images[level]
      src = {
        width: image.getWidth(),
        height: image.getHeight(),
        gsd: geo.gsd * pick.scale,
        originX: geo.originX,
        originY: geo.originY,
      }
    }
    const builder = createCogBuilder(
      {
        width: out.width,
        height: out.height,
        tileSize: WARP_TILE,
        ...(ortho
          ? {
              ArrayType: Uint8ClampedArray,
              samples: [0, 1, 2, 3].map(() => ({ bits: 8, format: 1 })),
              photometric: 2,
              extraSamples: [2],
            }
          : {
              ArrayType: Float32Array,
              samples: [{ bits: 32, format: 3 }],
              photometric: 1,
              gdalNoData: 'nan',
              gdalMetadata: (stats) => demGdalMetadata({ stats, unit: vertical?.unit }),
            }),
        pixelScale: [out.gsd, out.gsd, 0],
        tiepoint: [0, 0, 0, out.originX, out.originY, 0],
        geoKeys: geoKeysForEpsg(
          reproject ? to.epsg : (tags?.epsg ?? null),
          reproject ? to.geographic : !!tags?.geographic,
          ortho ? null : vertical,
        ),
      },
      { blockSize: WARP_BLOCK, compress: deflatePart },
    )
    const nb = Math.ceil(out.width / WARP_BLOCK) * Math.ceil(out.height / WARP_BLOCK)
    let done = 0,
      finest = Infinity,
      filtered = false
    // Source cells per output cell on the level read: the footprint where a block edge
    // leaves a cell without a neighbour.
    const levelRatio = (out.gsd / native) * (geo.gsd / src.gsd)
    // Sample output cells [c0, c0+w) × [r0, r0+h) into `part`; false when they reach no
    // source cell (`part` is then left as it was made).
    const samplePiece = async (c0, r0, w, h, part) => {
      const { sx, sy, step } = warpSourceCoords(out, src, inverse, c0, r0, w, h)
      finest = Math.min(finest, step)
      // Coarser than the cells read: the mean over each output cell's footprint.
      const foot = nearest ? null : warpFootprints(sx, sy, w, h, levelRatio)
      const wide = !!foot && foot.scale > 1.01
      if (wide) filtered = true
      const win = sourceWindow(sx, sy, src, wide ? boxPad(foot.reach) : 0)
      if (!win) return false
      let buf, ww, wh, x0, y0
      if (image) {
        ww = win.x1 - win.x0
        wh = win.y1 - win.y0
        if (ww * wh > WARP_MAX_WINDOW)
          throw new Error(
            `one output block reads ${ww.toLocaleString('en')} × ${wh.toLocaleString('en')} source cells; the CRS distorts this raster too much to warp`,
          )
        ;({ x0, y0 } = win)
        buf = ortho
          ? await readWindowBytes(image, win.x0, win.y0, win.x1, win.y1)
          : (await image.readRasters({ window: [win.x0, win.y0, win.x1, win.y1], samples: [0], interleave: false }))[0]
        if (!ortho && !(buf instanceof Float32Array)) buf = Float32Array.from(buf)
      } else {
        // A DEM's plane is in memory already: sample it in place.
        buf = plane.data
        ww = geo.width
        wh = geo.height
        x0 = y0 = 0
      }
      if (wide) {
        if (ortho) sampleRgbaFiltered(buf, ww, wh, x0, y0, sx, sy, foot.fu, foot.fv, part)
        else sampleHeightsFiltered(buf, ww, wh, x0, y0, sx, sy, foot.fu, foot.fv, part)
      } else if (ortho) sampleRgbaWarp(buf, ww, wh, x0, y0, sx, sy, part, { nearest })
      else sampleHeightsWarp(buf, ww, wh, x0, y0, sx, sy, part, { nearest })
      if (shift && !ortho) {
        // The lattice is over level 0: a position on the level read, in level-0 pixels.
        const k = src.gsd / geo.gsd
        for (let i = 0; i < part.length; i++)
          if (Number.isFinite(part[i])) part[i] += latticeAt(shift, (sx[i] + 0.5) * k - 0.5, (sy[i] + 0.5) * k - 0.5)
      }
      return true
    }
    const label = reproject ? `Reprojecting to ${to.code}…` : 'Resampling…'
    // An output block is sampled in square pieces small enough that the source window
    // each reads stays near WARP_SUB² cells, however much coarser the output is.
    const piece = Math.max(16, Math.min(WARP_BLOCK, Math.floor(WARP_SUB / Math.max(1, levelRatio))))
    for (let row0 = 0; row0 < out.height; row0 += WARP_BLOCK)
      for (let col0 = 0; col0 < out.width; col0 += WARP_BLOCK) {
        const w = Math.min(WARP_BLOCK, out.width - col0),
          h = Math.min(WARP_BLOCK, out.height - row0)
        const data = ortho ? new Uint8ClampedArray(w * h * 4) : new Float32Array(w * h).fill(NaN)
        for (let pr = 0; pr < h; pr += piece)
          for (let pc = 0; pc < w; pc += piece) {
            const pw = Math.min(piece, w - pc),
              ph = Math.min(piece, h - pr)
            const part =
              pw === w && ph === h ? data : ortho ? new Uint8ClampedArray(pw * ph * 4) : new Float32Array(pw * ph)
            const sampled = await samplePiece(col0 + pc, row0 + pr, pw, ph, part)
            if (part !== data) {
              const k = ortho ? 4 : 1
              if (!sampled && !ortho) part.fill(NaN)
              for (let r = 0; r < ph; r++)
                data.set(part.subarray(r * pw * k, (r + 1) * pw * k), ((pr + r) * w + pc) * k)
            }
          }
        await builder.addBlock({ col0, row0, width: w, height: h, data })
        emit('progress', [++done, nb, label])
      }
    const { parts } = await builder.finish()
    const blob = new Blob(parts, { type: 'image/tiff' })
    const how = [
      nearest ? 'nearest' : filtered ? 'bilinear, averaged over each cell' : 'bilinear',
      level > 0 && `read from overview ${level}`,
      finest > 1 && `positions interpolated every ${finest} px`,
      snap && 'snapped to whole cells',
      shift && 'heights shifted to the new datum',
    ].filter(Boolean)
    emit('log', [
      `${ortho ? 'Ortho' : 'DEM'} export: ${reproject ? `reprojected to ${to.code}, ` : 'resampled, '}` +
        `${out.width.toLocaleString('en')} × ${out.height.toLocaleString('en')} px ` +
        `at ${out.gsd.toPrecision(4)} per px from ${geo.width.toLocaleString('en')} × ${geo.height.toLocaleString('en')} px ` +
        `at ${geo.gsd.toPrecision(4)} (${how.join(', ')}), ` +
        `${(blob.size / 1024 ** 2).toFixed(1)} MB in ${((performance.now() - t0) / 1000).toFixed(1)} s` +
        (ortho || !reproject || shift ? '' : '; heights keep their vertical datum'),
      'info',
      'Export',
    ])
    return { result: { blob, ...out } }
  }

  // A vector layer as a GeoPackage (core/io/vectorFormats.js): SQLite, loaded here as the
  // MBTiles export loads it. args: [{ fc, table, srs, description }] → { blob }
  async function exportGeoPackage([{ fc, table, srs = null, description = '' }]) {
    const { default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm')
    const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
    const bytes = writeGeoPackage(sqlite3, fc, { table, srs, description })
    return { result: { blob: new Blob([bytes], { type: 'application/geopackage+sqlite3' }) } }
  }

  return { exportCloud, exportMesh, exportOrtho, exportOrthoJpeg, exportGeoPackage, warpRaster }
}
