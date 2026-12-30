// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Exports for the interop check (scripts/interop/README.md): known synthetic data
// written through the SAME functions the app's Export menu calls, plus what each file
// must contain (expected.json). The other tools (GDAL, PDAL, COLMAP) then read the files
// and check them against expected.json, so a file that only WebSfM can read fails.
//
//   node scripts/interop/make-exports.mjs <outDir>
//
// Writers exercised, as the app calls them:
//   DEM      core/products/exporters.js demToCog / demToGeoTiff (Export ▸ DEM ▸ COG / GeoTIFF),
//            core/products/geotiff.js createCogBuilder with the DEM product's spec (the
//            stored DEM of a large grid, workers/ops/products.js generateDemBlocks)
//   Ortho    exporters.js orthoToGeoTiff (Export ▸ Orthophoto ▸ GeoTIFF)
//   Cloud    workers/ops/export.js exportCloud: LAS, LAZ, COPC (Export ▸ Point Cloud)
//   COLMAP   core/io/colmapModel.js buildColmapModel + text / binary serializers
//            (Export ▸ SfM Project ▸ COLMAP), and core/io/colmapDatabase.js
//            writeColmapDatabase with the workspace model it goes with (COLMAP database)
//   Mesh     exporters.js meshToGlbParts with the CRS shift (Export ▸ Mesh ▸ GLB), and
//            meshToPlyParts / meshToObjParts / objMaterialLibrary / meshToStlParts as
//            workers/ops/export.js calls them (Export ▸ Mesh ▸ PLY, OBJ, STL)
//   3D Tiles core/lod/tiles3d.js lodToTiles (point cloud), core/products/tiles3dMesh.js
//            meshToTiles (mesh, untextured and textured) (Export ▸ 3D Tiles)
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { demToCog, demToGeoTiff, orthoToGeoTiff } from '../../src/core/products/exporters.js'
import { createCogBuilder, geoKeysForEpsg } from '../../src/core/products/geotiff.js'
import { makeExportOps } from '../../src/workers/ops/export.js'
import { makeLazCodec } from '../../src/workers/ops/laz.js'
import initLaz from '../../src/wasm/lazcodec/lazcodec.js'
import {
  buildColmapModel,
  serializeColmapModelParts,
  serializeColmapModelBinParts,
} from '../../src/core/io/colmapModel.js'
import { deflateTile } from '../../src/workers/deflateTile.js'
import { makePinholeToMark } from '../../src/core/sfm/displayFrame.js'
import { canonicalFrame } from '../../src/core/sfm/fiducials.js'
import {
  fitMetashapeFrame,
  fitMetashapeFilm,
  metashapeFiducials,
  metashapeFiducialMarks,
  metashapeCameraFrames,
  buildMetashapeXml,
  metashapeGeoFrame,
  WGS84_WKT,
} from '../../src/core/io/metashapeXml.js'
import { buildMetricFrame } from '../../src/core/products/localFrame.js'
import { applySimilarity } from '../../src/core/products/georef.js'
import proj4 from 'proj4'
import { writeColmapDatabase, imageIdsToPairId } from '../../src/core/io/colmapDatabase.js'
import {
  meshToGlbParts,
  meshExportShift,
  meshToPlyParts,
  meshToObjParts,
  meshToStlParts,
  objMaterialLibrary,
} from '../../src/core/products/exporters.js'
import { memoryLodReader, lodToTiles, exportOrigin } from '../../src/core/lod/tiles3d.js'
import { meshToTiles } from '../../src/core/products/tiles3dMesh.js'
import { lodToCopc, memoryCopcSource } from '../../src/core/lod/copcWrite.js'
import { lodToLas, lodToE57 } from '../../src/core/lod/exportStream.js'
import { geodeticToEcef } from '../../src/core/products/tiles3d.js'
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { vectorsToDxf, vectorsToShapefiles, writeGeoPackage } from '../../src/core/io/vectorFormats.js'
import { epsgToWkt } from '../../src/core/products/wkt.js'
import { deflateSync } from 'node:zlib'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const out = resolve(process.argv[2] ?? 'interop-out')
await mkdir(out, { recursive: true })
const expected = {}

const EPSG = 32632 // UTM 32N: a projected CRS every tool knows
const X0 = 500000,
  Y0 = 4400000,
  GSD = 0.5

// The same deflate the app's raster export uses (composables/exports/rasters.js).
async function deflateBytes(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
const blobBytes = async (b) => new Uint8Array(await b.arrayBuffer())
const toBytes = async (x) => (x instanceof Blob ? blobBytes(x) : x instanceof Uint8Array ? x : new Uint8Array(x))

// ── DEM: a tilted plane with a hole ───────────────────────────────────────────────────
// z(col, row) = 100 + 0.01·col − 0.02·row; NaN in a rectangle (nodata in the file).
// 1,100 × 700 cells: past one 512 tile, so the COG has overviews.
const W = 1100,
  H = 700
const z = (c, r) => 100 + 0.01 * c - 0.02 * r
const hole = (c, r) => c >= 200 && c < 260 && r >= 300 && r < 340
const demData = new Float32Array(W * H)
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) demData[r * W + c] = hole(c, r) ? NaN : z(c, r)
const dem = { width: W, height: H, gsd: GSD, originX: X0, originY: Y0, data: demData }
const crs = { code: EPSG, geographic: false }
await writeFile(
  join(out, 'dem.cog.tif'),
  await toBytes(await demToCog(dem, { crs, nodata: -9999, deflate: deflateBytes })),
)
await writeFile(
  join(out, 'dem.tif'),
  await toBytes(await demToGeoTiff(dem, { crs, nodata: -9999, deflate: deflateBytes })),
)

// The stored DEM product of a large grid: the block-by-block COG builder, its own spec
// (Float32, NaN nodata, 256 tiles, tile DEFLATE by deflateTile) as products.js sets it.
{
  const builder = createCogBuilder(
    {
      width: W,
      height: H,
      tileSize: 256,
      ArrayType: Float32Array,
      samples: [{ bits: 32, format: 3 }],
      photometric: 1,
      gdalNoData: 'nan',
      pixelScale: [GSD, GSD, 0],
      tiepoint: [0, 0, 0, X0, Y0, 0],
      geoKeys: geoKeysForEpsg(EPSG, false),
    },
    { blockSize: 512, compress: deflateTile },
  )
  for (let r0 = 0; r0 < H; r0 += 512)
    for (let c0 = 0; c0 < W; c0 += 512) {
      const bw = Math.min(512, W - c0),
        bh = Math.min(512, H - r0)
      const block = new Float32Array(bw * bh)
      for (let r = 0; r < bh; r++) for (let c = 0; c < bw; c++) block[r * bw + c] = demData[(r0 + r) * W + c0 + c]
      await builder.addBlock({ col0: c0, row0: r0, width: bw, height: bh, data: block })
    }
  const { parts } = await builder.finish()
  await writeFile(join(out, 'dem-product.cog.tif'), await blobBytes(new Blob(parts)))
}
const samples = [
  [0, 0],
  [W - 1, 0],
  [0, H - 1],
  [W - 1, H - 1],
  [517, 263],
  [1033, 611],
].map(([c, r]) => ({ col: c, row: r, z: Math.fround(z(c, r)) }))
expected.dem = {
  files: {
    'dem.cog.tif': { cog: true, nodata: -9999 },
    'dem.tif': { cog: false, nodata: -9999 },
    'dem-product.cog.tif': { cog: true, nodata: 'nan' },
  },
  epsg: EPSG,
  width: W,
  height: H,
  geotransform: [X0, GSD, 0, Y0, 0, -GSD],
  samples,
  hole: { col: 230, row: 320 },
}

// ── Ortho: an RGBA pattern with a transparent corner ──────────────────────────────────
const OW = 700,
  OH = 500
const rgba = new Uint8Array(OW * OH * 4)
const px = (c, r) => [c % 256, r % 256, (c + 2 * r) % 256, c < 50 && r < 40 ? 0 : 255]
for (let r = 0; r < OH; r++) for (let c = 0; c < OW; c++) rgba.set(px(c, r), (r * OW + c) * 4)
await writeFile(
  join(out, 'ortho.tif'),
  await toBytes(
    await orthoToGeoTiff(
      { width: OW, height: OH, rgba },
      { gsd: GSD, originX: X0, originY: Y0 },
      { crs, deflate: deflateBytes },
    ),
  ),
)
expected.ortho = {
  file: 'ortho.tif',
  epsg: EPSG,
  width: OW,
  height: OH,
  bands: 4,
  geotransform: [X0, GSD, 0, Y0, 0, -GSD],
  samples: [
    [0, 0],
    [123, 77],
    [699, 499],
    [300, 260],
  ].map(([c, r]) => ({ col: c, row: r, rgba: px(c, r) })),
}

// ── Point cloud: a known grid of points with colours and classes ──────────────────────
await initLaz({ module_or_path: await readFile(join(repo, 'src/wasm/lazcodec/lazcodec_bg.wasm')) })
const { exportCloud } = makeExportOps({ lazCodec: makeLazCodec() })
const N = 120_000
const pos = new Float64Array(N * 3),
  col = new Uint8Array(N * 3),
  cls = new Uint8Array(N)
for (let i = 0; i < N; i++) {
  const gx = i % 400,
    gy = Math.floor(i / 400)
  pos[i * 3] = X0 + gx * 0.25
  pos[i * 3 + 1] = Y0 - gy * 0.25
  pos[i * 3 + 2] = 100 + Math.sin(gx / 20) * 3 + gy * 0.01
  col.set([gx % 256, gy % 256, 128], i * 3)
  cls[i] = gx < 200 ? 2 : 5 // ground / high vegetation
}
let minZ = Infinity,
  maxZ = -Infinity
for (let i = 0; i < N; i++) {
  minZ = Math.min(minZ, pos[i * 3 + 2])
  maxZ = Math.max(maxZ, pos[i * 3 + 2])
}
const emit = () => {}
for (const format of ['las', 'laz', 'copc', 'e57']) {
  const cloud = { count: N, pos: pos.slice(), col: col.slice(), attributes: { classification: cls.slice() } }
  const { result } = await exportCloud([{ cloud, format, color: true, crsCode: EPSG, geographic: false }], { emit })
  const name = format === 'copc' ? 'cloud.copc.laz' : `cloud.${format}`
  await writeFile(join(out, name), await blobBytes(result.blob))
}
expected.cloud = {
  files: ['cloud.las', 'cloud.laz', 'cloud.copc.laz', 'cloud.e57'],
  count: N,
  epsg: EPSG,
  minx: X0,
  maxx: X0 + 399 * 0.25,
  miny: Y0 - (N / 400 - 1) * 0.25,
  maxy: Y0,
  minz: minZ,
  maxz: maxZ,
  classes: { 2: N / 2, 5: N / 2 },
  // LAS quantises coordinates; the writers pick their scale (≤ 1 mm here).
  tolerance: 0.002,
}

// ── Point cloud with attributes: intensity, GPS time, classes and a float field ───────
// An imported LiDAR cloud re-exported (standard fields, point format 3), and a cloud
// with a computed cloud-to-cloud distance (a float that only extra bytes hold; NaN past
// the cutoff). Through the real LASzip codec too: LAZ of format 3 with extra bytes.
const NA = 20_000
const posA = pos.slice(0, NA * 3)
const intensity = new Uint16Array(NA),
  gpsTime = new Float64Array(NA),
  clsA = new Uint8Array(NA),
  distance = new Float32Array(NA)
const CLASSES = [0, 1, 2, 7]
for (let i = 0; i < NA; i++) {
  intensity[i] = (i * 37) % 65536
  gpsTime[i] = 1.5e8 + i * 0.001 // adjusted standard GPS time, ms apart
  clsA[i] = CLASSES[i % 4]
  distance[i] = i % 10 === 9 ? NaN : (i % 1000) * 0.001 // 0 … 0.999 m, every tenth past the cutoff
}
let dMin = Infinity,
  dMax = -Infinity
for (const d of distance) if (!Number.isNaN(d)) ((dMin = Math.min(dMin, d)), (dMax = Math.max(dMax, d)))
const attrFiles = []
for (const format of ['las', 'laz', 'copc', 'ply-binary', 'ply-ascii']) {
  const cloud = {
    count: NA,
    pos: posA.slice(),
    col: col.slice(0, NA * 3),
    attributes: {
      intensity: intensity.slice(),
      gpsTime: gpsTime.slice(),
      classification: clsA.slice(),
      // ASCII PLY has no portable NaN: PDAL reads no spelling of it in text (CloudCompare
      // and MeshLab read "NaN"), so the text file carries the distances without the cutoff.
      distance: format === 'ply-ascii' ? distance.map((d) => (Number.isNaN(d) ? 0 : d)) : distance.slice(),
    },
  }
  const logs = []
  const { result } = await exportCloud([{ cloud, format, color: true, crsCode: EPSG, geographic: false }], {
    emit: (kind, args) => kind === 'log' && logs.push(args),
  })
  const name =
    format === 'copc' ? 'attrs.copc.laz' : format.startsWith('ply') ? `attrs-${format.slice(4)}.ply` : `attrs.${format}`
  await writeFile(join(out, name), await blobBytes(result.blob))
  attrFiles.push({
    name,
    format,
    nan: format !== 'ply-ascii',
    warnings: logs.filter((l) => l[1] === 'warn').map((l) => l[0]),
  })
}
expected.attrs = {
  files: attrFiles,
  count: NA,
  pointFormat: 3,
  intensity: { min: 0, max: Math.max(...intensity) },
  gpsTime: { min: gpsTime[0], max: gpsTime[NA - 1] },
  classes: Object.fromEntries(CLASSES.map((c) => [c, NA / 4])),
  distance: { min: dMin, max: dMax, nan: NA / 10 },
}
// The source arrays, to compare WebSfM's own re-import with (check.mjs).
await writeFile(
  join(out, 'attrs-source.json'),
  JSON.stringify({
    pos: Array.from(posA),
    col: Array.from(col.slice(0, NA * 3)),
    intensity: Array.from(intensity),
    gpsTime: Array.from(gpsTime),
    classification: Array.from(clsA),
    distance: Array.from(distance, (d) => (Number.isNaN(d) ? null : d)),
  }),
)

// ── Point cloud from its octree, with the Points filters ─────────────────────────────
// A streamed cloud is written node by node (core/lod/exportStream.js, copcWrite.js),
// each node cut to the points the filters keep: here class 5 left out and a Region up to
// x = X0 + 30 m, so the ground half's west 121 columns are left. The written points'
// own box goes in the LAS and COPC headers.
{
  const filter = { excludeClasses: [5], region: { min: [X0 - 1, Y0 - 1000, 0], max: [X0 + 30.1, Y0 + 1, 1000] } }
  const source = () =>
    memoryCopcSource(
      { count: N, pos: pos.slice(), col: col.slice(), attributes: { classification: cls.slice() } },
      { leafMax: 5000, grid: 8 },
    )
  const codec = makeLazCodec()
  const gather = async (parts) => {
    const out = []
    for await (const p of parts) out.push(p)
    return out
  }
  {
    const { reader, lod } = source()
    const w = lodToCopc(reader, lod, { createEncoder: codec.createCopcEncoder, wkt: epsgToWkt(EPSG), filter })
    const parts = await gather(w.parts)
    const { header, first, tail, evlr } = w.ends()
    await writeFile(join(out, 'octree.copc.laz'), await blobBytes(new Blob([header, first, ...parts, tail, evlr])))
  }
  {
    const { reader, lod } = source()
    const w = lodToLas(reader, lod, { filter })
    const parts = await gather(w.parts)
    await writeFile(join(out, 'octree.las'), await blobBytes(new Blob([w.header(), ...parts])))
  }
  {
    const { reader, lod } = source()
    const w = lodToE57(reader, lod, { filter, name: 'octree', crsWkt: epsgToWkt(EPSG) })
    const parts = await gather(w.parts)
    const { head, tail } = w.ends()
    await writeFile(join(out, 'octree.e57'), await blobBytes(new Blob([head, ...parts, ...tail])))
  }
  let count = 0,
    zLo = Infinity,
    zHi = -Infinity
  for (let i = 0; i < N; i++)
    if (cls[i] !== 5 && pos[i * 3] <= X0 + 30.1) {
      count++
      zLo = Math.min(zLo, pos[i * 3 + 2])
      zHi = Math.max(zHi, pos[i * 3 + 2])
    }
  expected.octree = {
    files: [
      ['octree.copc.laz', 'readers.copc'],
      ['octree.copc.laz', 'readers.las'],
      ['octree.las', 'readers.las'],
      ['octree.e57', 'readers.e57'],
    ],
    count,
    minx: X0,
    maxx: X0 + 120 * 0.25,
    miny: Y0 - (N / 400 - 1) * 0.25,
    maxy: Y0,
    minz: zLo,
    maxz: zHi,
    classes: [2],
    tolerance: 0.002,
  }
}

// ── COLMAP: three cameras around a cube of points, observations exact projections ─────
const K = { fx: 1200, fy: 1180, cx: 640.5, cy: 479.25 }
const rotY = (a) => [
  [Math.cos(a), 0, Math.sin(a)],
  [0, 1, 0],
  [-Math.sin(a), 0, Math.cos(a)],
]
const mulv = (M, v) => M.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2])
const cams = [-0.3, 0, 0.35].map((a, i) => {
  const R = rotY(a)
  const C = [Math.sin(a) * -10, 0.2 * i, -10 * Math.cos(a)] // centres on a circle, looking at the origin
  const t = mulv(R, C).map((v) => -v)
  return { uuid: `cam${i}`, name: `img_${i}.jpg`, width: 1280, height: 960, K, R, t }
})
const pts = []
for (let x = -2; x <= 2; x++)
  for (let y = -2; y <= 2; y++)
    for (let zc = -2; zc <= 2; zc++) {
      const X = [x * 0.5, y * 0.5, zc * 0.5]
      const views = cams.map((c) => {
        const p = mulv(c.R, X).map((v, k) => v + c.t[k])
        return { uuid: c.uuid, x: K.fx * (p[0] / p[2]) + K.cx, y: K.fy * (p[1] / p[2]) + K.cy }
      })
      pts.push({ xyz: X, color: [200, 100, 50], error: 0.5, views })
    }
const model = buildColmapModel({ images: cams, points: pts })
for (const [dir, files] of [
  ['colmap-txt', serializeColmapModelParts(model)],
  ['colmap-bin', serializeColmapModelBinParts(model)],
]) {
  await mkdir(join(out, dir), { recursive: true })
  for (const [name, parts] of Object.entries(files)) {
    const chunks = []
    for (const p of parts) chunks.push(typeof p === 'string' ? Buffer.from(p, 'utf8') : Buffer.from(p))
    await writeFile(join(out, dir, name), Buffer.concat(chunks))
  }
}
// ── COLMAP database: the same scene with every point a keypoint of each photo, as the
// database + workspace export writes them (composables/exports/sfmProject.js): the
// model's points2D are the database's keypoints, index for index, and each photo pair's
// matches join the keypoints of one point.
{
  const kp = cams.map((c) => pts.map((p) => p.views.find((v) => v.uuid === c.uuid)))
  const wsModel = buildColmapModel({
    images: cams.map((c, i) => ({ ...c, keypoints: kp[i].map((v) => ({ x: v.x, y: v.y })) })),
    points: pts.map((p, j) => ({ ...p, views: p.views.map((v) => ({ ...v, featureIdx: j })) })),
  })
  await mkdir(join(out, 'colmap-ws'), { recursive: true })
  for (const [name, parts] of Object.entries(serializeColmapModelParts(wsModel)))
    await writeFile(join(out, 'colmap-ws', name), [...parts].join(''))
  const same = Uint32Array.from(pts.flatMap((_, j) => [j, j]))
  const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
  const db = writeColmapDatabase(sqlite3, {
    cameras: wsModel.cameras,
    images: wsModel.images,
    features: wsModel.images.map((im, i) => ({ imageId: im.imageId, keypoints: kp[i], descriptors: null })),
    pairs: [
      [1, 2],
      [1, 3],
      [2, 3],
    ].map(([a, b]) => ({ pairId: imageIdsToPairId(a, b), matches: same, F: null, E: null, H: null })),
  })
  await writeFile(join(out, 'colmap.db'), db)
}

expected.colmapDb = { file: 'colmap.db', model: 'colmap-ws', points: pts.length, trackLength: cams.length }

expected.colmap = {
  dirs: ['colmap-txt', 'colmap-bin'],
  cameras: cams.map((c) => ({ name: c.name, width: c.width, height: c.height, K: c.K, R: c.R, t: c.t })),
  points: pts.length,
  observations: pts.length * cams.length,
  // One point and where each camera sees it: COLMAP's own projection must land there.
  probe: { xyz: pts[17].xyz, pixels: pts[17].views.map((v) => [v.x, v.y]) },
}

// ── Metashape XML: a Brown lens and three cameras, as Export ▸ SfM Project ▸ Metashape
// XML writes them (composables/exports/metashape.js: the lens fitted to Metashape's
// frame model, the camera frames, the document), and where WebSfM sees a few points ──
{
  const W = 4032,
    H = 3024
  const Km = { fx: 3000, fy: 3000, cx: 2015.5 + 12.3, cy: 1511.5 - 8.7 }
  const dist = { k1: -0.08, k2: 0.05, k3: -0.01, p1: 0.0005, p2: -0.0003 }
  const toMark = makePinholeToMark({ K: Km, dist })
  const fit = fitMetashapeFrame(toMark, Km, W, H)
  const camsM = [-0.25, 0.05, 0.3].map((a, i) => {
    const R = rotY(a)
    const C = [Math.sin(a) * -12, 0.3 * i - 0.3, -12 * Math.cos(a)]
    return { label: `ms_${i}`, R, t: mulv(R, C).map((v) => -v) }
  })
  const frames = metashapeCameraFrames(camsM, null, null, null)
  const xmlOf = (markers) =>
    buildMetashapeXml({
      sensors: [{ id: 0, label: 'phone', type: 'frame', width: W, height: H, calibration: fit.calibration }],
      cameras: camsM.map((c, i) => ({ id: i, label: c.label, sensorId: 0, transform: frames.transforms[i] })),
      markers,
    })
  // Points across the view, near the corners too (where the lens terms matter most).
  const probes = []
  for (const X of [
    [0, 0, 0],
    [2.5, 1.8, -0.5],
    [-2.6, -1.9, 0.4],
    [2.4, -1.7, 1],
    [-2.2, 1.6, -1],
    [0.8, -0.3, 2],
  ]) {
    const pixels = camsM.map((c) => {
      const p = mulv(c.R, X).map((v, k) => v + c.t[k])
      const m = toMark(Km.fx * (p[0] / p[2]) + Km.cx, Km.fy * (p[1] / p[2]) + Km.cy)
      return [m.x, m.y]
    })
    probes.push({ X, pixels })
  }
  // The same document with a marker on each probe, marked where WebSfM sees it in every
  // photo (a local model: marks only, no reference): Import Markers, and Metashape
  // triangulates each from those marks back onto the probe.
  await writeFile(join(out, 'metashape-cameras.xml'), xmlOf([]))
  await writeFile(
    join(out, 'metashape-markers.xml'),
    xmlOf(
      probes.map((pr, id) => ({
        id,
        label: `probe_${id}`,
        reference: null,
        locations: pr.pixels.map(([x, y], cameraId) => ({ cameraId, x, y })),
      })),
    ),
  )
  expected.metashape = {
    file: 'metashape-cameras.xml',
    markersFile: 'metashape-markers.xml',
    width: W,
    height: H,
    labels: camsM.map((c) => c.label),
    probes,
    fitRmsPx: fit.rmsPx,
  }
}

// ── Metashape XML, film: two scans of one film camera, as the export writes a film group
// (composables/exports/metashape.js): the calibration in the certificate's mm
// (fitMetashapeFilm), the certificate's marks as fiducial markers, each placed in each
// scan by its own scan affine (turned, sheared, shifted), and where WebSfM sees a few
// points in each scan through the whole chain (lens, then fiducial transform) ──
{
  const marks = [
    [-106, -106],
    [106, -106],
    [106, 106],
    [-106, 106],
    [0, -110],
    [110, 0],
    [0, 110],
    [-110, 0],
  ].map(([x, y], i) => ({ id: `F${i + 1}`, xMm: x, yMm: y }))
  const frame = canonicalFrame({ marks, focalMm: 152.03, ppxMm: 0.012, ppyMm: -0.021 }, 0.1, { yUp: true })
  const K = frame.K
  const selfCal = { k1: -0.03, k2: 0.004, k3: 0 }
  // Scan pixel → mm, per scan: about 0.1 mm a pixel, turned, a little sheared.
  const scanAffine = (deg, sx, sy, sh, cx, cy) => {
    const th = (deg * Math.PI) / 180
    const A = [sx * Math.cos(th), -sy * Math.sin(th) + sh, 0, sx * Math.sin(th), sy * Math.cos(th), 0]
    A[2] = -(A[0] * cx + A[1] * cy)
    A[5] = -(A[3] * cx + A[4] * cy)
    return A
  }
  const scans = [
    { label: 'film_0', A: scanAffine(0.7, 0.1003, 0.0998, 0.0004, 1200, 1150) },
    { label: 'film_1', A: scanAffine(-1.2, 0.0997, 0.1001, -0.0002, 1180, 1170) },
  ]
  const fit = fitMetashapeFilm(makePinholeToMark({ K, selfCal }), K, frame)
  const fids = metashapeFiducials(marks, frame)
  const placed = scans.map((s) => metashapeFiducialMarks(marks, frame, s.A))
  const camsF = scans.map((s, i) => {
    const R = rotY(0.05 * i)
    const C = [3 * i, 0, -1500]
    return { label: s.label, R, t: mulv(R, C).map((v) => -v) }
  })
  const frames = metashapeCameraFrames(camsF, null, null, null)
  await writeFile(
    join(out, 'metashape-film.xml'),
    buildMetashapeXml({
      sensors: [
        {
          id: 0,
          label: 'film',
          type: 'frame',
          film: true,
          pixelSize: frame.pitchMm,
          width: frame.width,
          height: frame.height,
          calibration: fit.calibration,
        },
      ],
      cameras: camsF.map((c, i) => ({ id: i, label: c.label, sensorId: 0, transform: frames.transforms[i] })),
      markers: fids.map((f, k) => ({
        id: k,
        label: f.label,
        fiducialOf: 0,
        reference: { x: f.x, y: f.y, z: 0, enabled: true },
        locations: placed.map((p, cameraId) => ({ cameraId, ...p.locations[k] })),
      })),
    }),
  )
  const probes = [
    [0, 0, 0],
    [600, 500, 10],
    [-650, -550, -20],
    [700, -600, 5],
    [-500, 650, 0],
  ].map((X) => ({
    X,
    pixels: camsF.map((c, i) => {
      const p = mulv(c.R, X).map((v, k) => v + c.t[k])
      const toMark = makePinholeToMark({ K, selfCal, fiducial: { A: scans[i].A, frame } })
      const m = toMark(K.fx * (p[0] / p[2]) + K.cx, K.fy * (p[1] / p[2]) + K.cy)
      return [m.x, m.y]
    }),
  }))
  expected.metashapeFilm = {
    file: 'metashape-film.xml',
    width: 2400,
    height: 2300,
    labels: camsF.map((c) => c.label),
    fiducials: fids.length,
    probes,
    fitRmsPx: fit.rmsPx,
  }
}

// ── Metashape XML, georeferenced: a nadir block in UTM 32N with GCPs, as the export
// writes a project in a projected CRS (composables/exports/metashape.js): the model in
// the local metric frame the georeference is fitted in (core/products/localFrame.js,
// `sim.local`), the chunk in WGS 84 geocentric (metashapeGeoFrame), the GCPs' surveyed
// coordinates as marker references in longitude, latitude and ellipsoidal height. West
// of the central meridian, where the grid's scale (0.99964) and convergence (about
// −0.6°) would show in every check if the frame were wrong. The surveyed coordinates
// are a few cm off the true points: that is WebSfM's residual. Two GCPs are control,
// three checkpoints, written with their reference off as the export writes them (a
// control marker's estimate in Metashape leans on its reference, by the accuracies); a
// checkpoint's error in Metashape must be WebSfM's residual. ──
{
  const W = 4032,
    H = 3024
  const Km = { fx: 3000, fy: 3000, cx: 2015.5 + 12.3, cy: 1511.5 - 8.7 }
  const dist = { k1: -0.08, k2: 0.05, k3: -0.01, p1: 0.0005, p2: -0.0003 }
  const toMark = makePinholeToMark({ K: Km, dist })
  const fit = fitMetashapeFrame(toMark, Km, W, H)
  const utm = '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs'
  const toLonLat = (xy) => proj4(utm, 'EPSG:4326', xy)
  const fromLonLat = (ll) => proj4('EPSG:4326', utm, ll)
  const local = buildMetricFrame(toLonLat, 440000, 5400000, { radius: 100 })
  const sim = {
    scale: 1,
    R: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    t: [0, 0, 0],
    local,
  }
  const toGrid = (p) => applySimilarity(sim, p)
  const geo = metashapeGeoFrame({ toLonLat, fromLonLat, sim }) // heights ellipsoidal: none shifted
  const lonLatH = (p) => geo.toGeodetic(toGrid(p))
  const ground = 200
  // Nadir cameras (x east, y south, z down), tilted a little, 120 m above the ground.
  const rot = (ax, a) => {
    const c = Math.cos(a),
      s = Math.sin(a)
    return ax === 'x'
      ? [
          [1, 0, 0],
          [0, c, -s],
          [0, s, c],
        ]
      : [
          [c, -s, 0],
          [s, c, 0],
          [0, 0, 1],
        ]
  }
  const mul3 = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]))
  const nadir = [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ]
  const camsG = [
    [-30, -20, 0.02, 0.1],
    [30, -20, -0.03, 0.05],
    [-30, 20, 0.01, -0.08],
    [30, 20, -0.02, 0],
  ].map(([dx, dy, tilt, kappa], i) => {
    const R = mul3(rot('x', tilt), mul3(rot('z', kappa), nadir))
    const C = [dx, dy, ground + 120 + i * 0.5]
    return { label: `geo_${i}`, R, t: mulv(R, C).map((v) => -v), C }
  })
  const frames = metashapeCameraFrames(camsG, sim, applySimilarity, geo)
  const project = (X) =>
    camsG.map((c) => {
      const p = mulv(c.R, X).map((v, k) => v + c.t[k])
      const m = toMark(Km.fx * (p[0] / p[2]) + Km.cx, Km.fy * (p[1] / p[2]) + Km.cy)
      return [m.x, m.y]
    })
  // Ground points every camera sees, and the survey's offsets in the frame (m).
  const points = [
    [-25, -15, ground + 1.2],
    [24, -16, ground - 0.8],
    [-22, 17, ground + 2.5],
    [26, 14, ground],
    [1, -2, ground + 0.4],
  ]
  const offsets = [
    [0.03, -0.02, 0.05],
    [-0.015, 0.01, -0.04],
    [0.0, 0.025, 0.02],
    [0.02, 0.02, -0.01],
    [0, 0, 0],
  ]
  const gcps = points.map((X, i) => ({
    label: `gcp_${i}`,
    X,
    pixels: project(X),
    surveyed: X.map((v, k) => v + offsets[i][k]),
  }))
  const markers = gcps.map((g, id) => {
    const [x, y, z] = lonLatH(g.surveyed)
    return {
      id,
      label: g.label,
      reference: { x, y, z, sxy: 0.02, sz: 0.03, enabled: id < 2 },
      locations: g.pixels.map(([px, py], cameraId) => ({ cameraId, x: px, y: py })),
    }
  })
  await writeFile(
    join(out, 'metashape-georef.xml'),
    buildMetashapeXml({
      sensors: [{ id: 0, label: 'drone', type: 'frame', width: W, height: H, calibration: fit.calibration }],
      cameras: camsG.map((c, i) => ({ id: i, label: c.label, sensorId: 0, transform: frames.transforms[i] })),
      markers,
      chunk: frames.chunk,
      wkt: WGS84_WKT,
      label: 'georef',
    }),
  )
  expected.metashapeGeo = {
    file: 'metashape-georef.xml',
    width: W,
    height: H,
    labels: camsG.map((c) => c.label),
    // Where each camera is, and where WebSfM sees each GCP's true point in every photo.
    centres: camsG.map((c) => lonLatH(c.C)),
    gcps: gcps.map((g, i) => ({
      label: g.label,
      check: i >= 2,
      true: lonLatH(g.X),
      surveyed: lonLatH(g.surveyed),
      pixels: g.pixels,
    })),
    // The grid's scale at the block: what a wrong frame would leave in the checks.
    gridScale: local.k,
    fitRmsPx: fit.rmsPx,
  }
}

// ── Meshes and 3D Tiles: a terrain in UTM, as GLB and as tilesets ─────────────────────
// A minimal RGB PNG (a texture page).
function png(w, h, rgb) {
  const T = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b) => {
    let c = 0xffffffff
    for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (t, d) => {
    const l = Buffer.alloc(4)
    l.writeUInt32BE(d.length)
    const td = Buffer.concat([Buffer.from(t), d]),
      c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([l, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc((3 * w + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb(x, y), y * (3 * w + 1) + 1 + 3 * x)
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return new Uint8Array(
    Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]),
  )
}
// n × n cells of 1 m from (X0, Y0), a gentle wave; textured: the right half's triangles
// on a second atlas page, their vertices copied (a chart seam, as the texturer makes).
function terrain(n, textured) {
  const nV = (n + 1) * (n + 1)
  const pos = new Float64Array(3 * nV),
    col = new Uint8Array(3 * nV),
    uv = new Float32Array(2 * nV)
  for (let y = 0; y <= n; y++)
    for (let x = 0; x <= n; x++) {
      const v = y * (n + 1) + x
      pos.set([X0 + x, Y0 + y, 100 + 4 * Math.sin(x / 9) * Math.cos(y / 7)], 3 * v)
      col.set([(x * 2) & 255, (y * 2) & 255, 99], 3 * v)
      uv.set([(x / n) * 0.98 + 0.01, (y / n) * 0.98 + 0.01], 2 * v)
    }
  const tris = []
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = y * (n + 1) + x
      tris.push([a, a + 1, a + n + 2], [a, a + n + 2, a + n + 1])
    }
  const plain = { nVerts: nV, count: tris.length, pos, idx: Uint32Array.from(tris.flat()), col }
  if (!textured) return { mesh: plain, texture: null }
  const P = Array.from(pos),
    U = Array.from(uv),
    copy = new Map(),
    left = [],
    right = []
  for (const tri of tris) {
    if (!tri.every((v) => pos[3 * v] - X0 >= n / 2)) {
      left.push(tri)
      continue
    }
    right.push(
      tri.map((v) => {
        if (!copy.has(v)) {
          copy.set(v, P.length / 3)
          P.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2])
          U.push(uv[2 * v], uv[2 * v + 1])
        }
        return copy.get(v)
      }),
    )
  }
  const m = P.length / 3
  return {
    mesh: {
      nVerts: m,
      count: left.length + right.length,
      pos: Float64Array.from(P),
      idx: Uint32Array.from([...left, ...right].flat()),
      col: new Uint8Array(3 * m).fill(128),
      uv: Float32Array.from(U),
    },
    texture: {
      pages: [
        { type: 'image/png', bytes: png(64, 64, (x, y) => [x * 4, y * 4, 0]) },
        { type: 'image/png', bytes: png(64, 64, (x, y) => [0, x * 4, y * 4]) },
      ],
      groups: [
        { page: 0, start: 0, count: left.length },
        { page: 1, start: left.length, count: right.length },
      ],
    },
  }
}
// The tiles' placement: east-north-up at 9° E 48° N, column-major (the app composes its
// own from the project's CRS; the validators check the tileset, not where it stands).
function enuTransform(lonDeg, latDeg, h) {
  const lon = (lonDeg * Math.PI) / 180,
    lat = (latDeg * Math.PI) / 180
  const E = [-Math.sin(lon), Math.cos(lon), 0]
  const N = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)]
  const U = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
  return [...E, 0, ...N, 0, ...U, 0, ...geodeticToEcef(lonDeg, latDeg, h), 1]
}
const writeAt = async (dir, name, bytes) => {
  await mkdir(dirname(join(dir, name)), { recursive: true })
  await writeFile(join(dir, name), bytes)
}
{
  const glbs = []
  for (const [name, textured, opts] of [
    ['mesh-coloured.glb', false, { color: true }],
    ['mesh-plain.glb', false, { color: false }],
    ['mesh-textured.glb', true, {}],
  ]) {
    const { mesh, texture } = terrain(60, textured)
    const shift = meshExportShift(mesh)
    const parts = [...meshToGlbParts(mesh, { ...opts, texture, origin: shift, translation: shift })]
    await writeFile(join(out, name), Buffer.concat(parts.map((p) => Buffer.from(p))))
    glbs.push(name)
  }
  const tilesets = []
  // Point cloud: random points over the terrain, coloured, with classes and intensity.
  {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const n = 60_000
    const pos = new Float64Array(3 * n),
      col = new Uint8Array(3 * n),
      cls = new Uint8Array(n),
      intensity = new Uint16Array(n)
    for (let i = 0; i < n; i++) {
      const x = X0 + rnd() * 300,
        y = Y0 + rnd() * 200
      pos.set([x, y, 100 + 4 * Math.sin(x / 40) + rnd() * 0.1], 3 * i)
      col.set([i & 255, (i >> 8) & 255, 128], 3 * i)
      cls[i] = i % 3 ? 2 : 6
      intensity[i] = i % 65536
    }
    const { reader, lod } = memoryLodReader({ count: n, pos, col, attributes: { classification: cls, intensity } })
    const dir = join(out, 'tiles-points')
    const res = await lodToTiles(reader, lod, {
      origin: exportOrigin(lod.bounds, null),
      transform: enuTransform(9, 48, 100),
      color: true,
      curvatureR: 6371000,
      emit: (name, bytes) => writeAt(dir, name, bytes),
    })
    await writeFile(join(dir, 'tileset.json'), JSON.stringify(res.tileset))
    for (const e of res.external) await writeAt(dir, e.name, JSON.stringify(e.json))
    tilesets.push({ dir: 'tiles-points', tiles: res.contentTiles })
  }
  // Meshes: small tiles, so the hierarchy has levels even on a small terrain.
  for (const textured of [false, true]) {
    const dir = join(out, textured ? 'tiles-mesh-textured' : 'tiles-mesh')
    const { mesh, texture } = terrain(160, textured)
    const res = await meshToTiles(mesh, texture, {
      origin: [X0 + 80, Y0 + 80, 100],
      transform: enuTransform(9, 48, 100),
      color: true,
      tileTriangles: 8000,
      emit: (name, bytes) => writeAt(dir, name, bytes),
    })
    await writeFile(join(dir, 'tileset.json'), JSON.stringify(res.tileset))
    for (const e of res.external ?? []) await writeAt(dir, e.name, JSON.stringify(e.json))
    tilesets.push({ dir: dir.split('/').at(-1), tiles: res.tiles, levels: res.levels })
  }
  expected.gltf = { files: glbs }
  expected.tiles3d = { tilesets }

  // The same terrain as PLY, OBJ and STL, as the export worker writes them (MeshLab reads
  // them: check_meshlab.py). Each file with what a reader must find: counts, every
  // vertex (the STL's shift added back), the faces, the colours, a textured OBJ's UVs
  // and pages.
  const join8 = (parts) => Buffer.concat([...parts].map((p) => Buffer.from(p)))
  const { mesh: plain } = terrain(60, false)
  const { mesh: tmesh, texture } = terrain(60, true)
  const shift = meshExportShift(plain)
  const meshFiles = [
    ['mesh-binary.ply', join8(meshToPlyParts(plain, { binary: true, color: true })), { color: true }],
    ['mesh-ascii.ply', join8(meshToPlyParts(plain, { binary: false, color: true })), { color: true }],
    ['mesh-coloured.obj', join8(meshToObjParts(plain, { color: true })), { color: true }],
    ['mesh.stl', join8(meshToStlParts(plain, { shift })), { shift }],
  ]
  for (const [name, bytes] of meshFiles) await writeFile(join(out, name), bytes)
  const pageFiles = texture.pages.map((_, k) => `mesh-textured_atlas${k}.png`)
  await writeFile(
    join(out, 'mesh-textured.obj'),
    join8(meshToObjParts(tmesh, { texture: { mtl: 'mesh-textured.mtl', groups: texture.groups } })),
  )
  await writeFile(join(out, 'mesh-textured.mtl'), objMaterialLibrary(pageFiles))
  for (const [k, page] of texture.pages.entries()) await writeFile(join(out, pageFiles[k]), page.bytes)
  const meshTruth = (m) => ({
    vertices: m.nVerts,
    faces: m.count,
    pos: Array.from(m.pos),
    idx: Array.from(m.idx),
    col: m.col ? Array.from(m.col) : null,
  })
  expected.meshes = {
    plain: meshTruth(plain),
    files: meshFiles.map(([file, , o]) => ({ file, mesh: 'plain', color: !!o.color, shift: o.shift ?? null })),
    textured: {
      file: 'mesh-textured.obj',
      ...meshTruth(tmesh),
      col: null,
      uv: Array.from(tmesh.uv),
      pages: pageFiles,
      groups: texture.groups,
    },
  }
}

// ── A vector layer: GeoPackage, Shapefile and DXF (core/io/vectorFormats.js) ─────────
// Two footprints (one with a hole, one with a UTF-8 name) and two contours, one an index.
{
  const sq = (x, y, s) => [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
    [x, y],
  ]
  const fc = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'IMG_0001.JPG' },
        geometry: { type: 'Polygon', coordinates: [sq(X0, Y0, 100), sq(X0 + 40, Y0 + 40, 20).reverse()] },
      },
      {
        type: 'Feature',
        properties: { name: 'Bild_ä_€.jpg' },
        geometry: { type: 'Polygon', coordinates: [sq(X0 + 150, Y0, 50)] },
      },
      {
        type: 'Feature',
        properties: { elevation: 105.5, index: true },
        geometry: {
          type: 'LineString',
          coordinates: [
            [X0, Y0 + 200],
            [X0 + 50, Y0 + 210],
            [X0 + 100, Y0 + 200],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { elevation: 106, index: false },
        geometry: {
          type: 'LineString',
          coordinates: [
            [X0, Y0 + 220],
            [X0 + 100, Y0 + 220],
          ],
        },
      },
    ],
  }
  const wkt = epsgToWkt(EPSG)
  const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} })
  const srs = { id: EPSG, organization: 'EPSG', orgId: EPSG, name: `EPSG:${EPSG}`, wkt }
  await writeFile(join(out, 'vectors.gpkg'), writeGeoPackage(sqlite3, fc, { table: 'vectors', srs }))
  for (const f of vectorsToShapefiles(fc, { base: 'vectors', prj: wkt })) await writeFile(join(out, f.name), f.data)
  await writeFile(join(out, 'vectors.dxf'), vectorsToDxf(fc, { layer: 'vectors' }))
  expected.vectors = {
    epsg: EPSG,
    // Per layer: feature count, the names or the elevations, the first polygon's area
    // (its hole taken out) and the layers' envelope.
    polygons: { count: 2, names: ['IMG_0001.JPG', 'Bild_ä_€.jpg'], area: 100 * 100 - 20 * 20 },
    lines: { count: 2, elevations: [105.5, 106], index: [1, 0] },
    gpkg: { file: 'vectors.gpkg', polygons: 'vectors', lines: 'vectors_lines' },
    shp: { polygons: 'vectors.shp', lines: 'vectors_lines.shp' },
    dxf: { file: 'vectors.dxf', polylines: 5, layers: ['VECTORS', 'VECTORS_INDEX'] },
  }
}

await writeFile(join(out, 'expected.json'), JSON.stringify(expected, null, 2))
console.log(`exports written to ${out}`)
