// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The interop check (scripts/interop/README.md): WebSfM's exports opened by the tools
// users open them in. Writes the exports (make-exports.mjs), then
//   GDAL   its COG validator (full check), CRS, geotransform, nodata, values; its
//          GeoPackage validator, and the vector layer as GeoPackage, Shapefile and DXF
//          through OGR: counts, names, areas, heights, CRS (check_gdal.py)
//   PDAL   LAS, LAZ and COPC through readers.las, and the COPC through readers.copc:
//          point count, bounds, CRS, classes, 16-bit colour; the E57 through readers.e57
//          (libE57Format, which checks every page's checksum): count, bounds, colour
//   COLMAP bundle_adjuster on the text and binary models: its initial cost is COLMAP's own
//          reprojection of our points into our cameras, so it is ~0 only when poses,
//          intrinsics and observations mean in COLMAP what they mean in WebSfM;
//          point_triangulator on the database with its workspace model: COLMAP's own
//          triangulation of our keypoints and matches lands back on the points
//   glTF   Khronos's glTF validator on the GLB meshes
//   Tiles  Cesium's 3D Tiles validator on the point and mesh tilesets (and their GLBs)
//   MeshLab PLY (binary, ASCII), OBJ (coloured, textured with its MTL) and STL through
//          MeshLab's readers (pymeshlab, MESHLAB_PYTHON): every vertex, face, colour, UV
// and fails (exit 1) on any difference from expected.json.
//
//   node scripts/interop/check.mjs [outDir]
//
// Tools: Docker images by default (pinned below); set GDAL_PYTHON (a python3 with the GDAL
// bindings), PDAL_BIN or COLMAP_BIN to use local installs instead. Docker needs no network
// inside the containers. The two validators are npm packages, pinned below and installed
// with npm into VALIDATORS_DIR (default <outDir>/.validators; reused when present), not
// project dependencies.
import { spawnSync } from 'node:child_process'
import { readFile, mkdir, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const out = resolve(process.argv[2] ?? 'bench-out/interop')
const GDAL_IMAGE = 'ghcr.io/osgeo/gdal:ubuntu-small-3.13.0'
// PDAL publishes no version tags: the digest of pdal/pdal:latest when this was written (2.10.2).
const PDAL_IMAGE = 'pdal/pdal@sha256:3e38c3feaa100878a285a8dba721dea3995f335f2b70e930382586279e32e064'
const COLMAP_IMAGE = 'colmap/colmap:latest'
const VALIDATORS = { 'gltf-validator': '2.0.0-dev.3.10', '3d-tiles-validator': '0.6.1' }

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.error) throw r.error
  return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? ''), stdout: r.stdout ?? '' }
}
const docker = (image, mounts, cmd) =>
  run('docker', ['run', '--rm', '--network', 'none', ...mounts.flatMap((m) => ['-v', m]), image, ...cmd])

const fails = []
const check = (cond, msg) => cond || fails.push(msg)

console.log('== exports')
const made = run(process.execPath, [join(here, 'make-exports.mjs'), out])
if (made.code !== 0) throw new Error(made.out)
const exp = JSON.parse(await readFile(join(out, 'expected.json'), 'utf8'))

// ── GDAL ────────────────────────────────────────────────────────────────────────────
console.log('== GDAL')
const g = process.env.GDAL_PYTHON
  ? run(process.env.GDAL_PYTHON, [join(here, 'check_gdal.py'), out])
  : docker(GDAL_IMAGE, [`${out}:/data:ro`, `${here}:/s:ro`], ['python3', '/s/check_gdal.py', '/data'])
console.log(g.out.trim())
check(g.code === 0, 'GDAL check failed (above)')

// ── PDAL ────────────────────────────────────────────────────────────────────────────
console.log('== PDAL')
const pdalInfo = (file, driver) => {
  const args = ['info', '--stats', '--metadata', '--enumerate', 'Classification', '--driver', driver]
  const r = process.env.PDAL_BIN
    ? run(process.env.PDAL_BIN, [...args, join(out, file)])
    : docker(PDAL_IMAGE, [`${out}:/data:ro`], ['pdal', ...args, `/data/${file}`])
  if (r.code !== 0) return { error: r.out.trim() }
  return JSON.parse(r.stdout)
}
const c = exp.cloud
const reads = [
  ['cloud.las', 'readers.las'],
  ['cloud.laz', 'readers.las'],
  ['cloud.copc.laz', 'readers.las'],
  ['cloud.copc.laz', 'readers.copc'],
]
for (const [file, driver] of reads) {
  const tag = `${file} (${driver})`
  const info = pdalInfo(file, driver)
  if (info.error) {
    check(false, `${tag}: PDAL could not read it: ${info.error}`)
    continue
  }
  // The header's count and bounds, and the same measured over the points PDAL decoded.
  const m = info.metadata
  const stat = Object.fromEntries(info.stats.statistic.map((x) => [x.name, x]))
  check(m.count === c.count, `${tag}: header says ${m.count} points, expected ${c.count}`)
  check(stat.X?.count === c.count, `${tag}: ${stat.X?.count} points decoded, expected ${c.count}`)
  for (const k of ['minx', 'maxx', 'miny', 'maxy', 'minz', 'maxz']) {
    const measured = stat[k.slice(3).toUpperCase()]?.[k.startsWith('min') ? 'minimum' : 'maximum']
    check(Math.abs(m[k] - c[k]) <= c.tolerance, `${tag}: header ${k} ${m[k]}, expected ${c[k]}`)
    check(Math.abs(measured - c[k]) <= c.tolerance, `${tag}: decoded ${k} ${measured}, expected ${c[k]}`)
  }
  const wkt = m.srs?.horizontal ?? ''
  check(new RegExp(`AUTHORITY\\["EPSG","${c.epsg}"\\]\\]$`).test(wkt), `${tag}: CRS is not EPSG:${c.epsg}`)
  check(
    JSON.stringify(stat.Classification?.values ?? []) === JSON.stringify(Object.keys(c.classes).map(Number)),
    `${tag}: classes ${JSON.stringify(stat.Classification?.values)}, expected ${Object.keys(c.classes)}`,
  )
  // LAS colour is 16-bit: an 8-bit 255 must arrive as 65535, not 255.
  check(stat.Red?.maximum === 65535, `${tag}: red maximum ${stat.Red?.maximum}, expected 65535 (16-bit colour)`)
  console.log(`  ${tag}: ${stat.X?.count} points, read by PDAL ${info.pdal_version}`)
}

// The same cloud as E57: coordinates and colour (E57 has no classes; its CRS is free text).
{
  const tag = 'cloud.e57 (readers.e57)'
  const info = pdalInfo('cloud.e57', 'readers.e57')
  if (info.error) check(false, `${tag}: PDAL could not read it: ${info.error}`)
  else {
    const stat = Object.fromEntries(info.stats.statistic.map((x) => [x.name, x]))
    check(stat.X?.count === c.count, `${tag}: ${stat.X?.count} points decoded, expected ${c.count}`)
    for (const k of ['minx', 'maxx', 'miny', 'maxy', 'minz', 'maxz']) {
      const measured = stat[k.slice(3).toUpperCase()]?.[k.startsWith('min') ? 'minimum' : 'maximum']
      check(Math.abs(measured - c[k]) <= c.tolerance, `${tag}: decoded ${k} ${measured}, expected ${c[k]}`)
    }
    // readers.e57 scales 8-bit colour to 16 bits from the file's colour limits.
    check(stat.Red?.maximum === 65535, `${tag}: red maximum ${stat.Red?.maximum}, expected 65535`)
    console.log(`  ${tag}: ${stat.X?.count} points, read by PDAL ${info.pdal_version}`)
  }
}

// ── PDAL: the cloud written from its octree with the Points filters ──────────────────
{
  const o = exp.octree
  for (const [file, driver] of o.files) {
    const tag = `${file} (${driver})`
    const info = pdalInfo(file, driver)
    if (info.error) {
      check(false, `${tag}: PDAL could not read it: ${info.error}`)
      continue
    }
    const stat = Object.fromEntries(info.stats.statistic.map((x) => [x.name, x]))
    check(stat.X?.count === o.count, `${tag}: ${stat.X?.count} points decoded, expected ${o.count}`)
    for (const k of ['minx', 'maxx', 'miny', 'maxy', 'minz', 'maxz']) {
      const measured = stat[k.slice(3).toUpperCase()]?.[k.startsWith('min') ? 'minimum' : 'maximum']
      check(Math.abs(measured - o[k]) <= o.tolerance, `${tag}: decoded ${k} ${measured}, expected ${o[k]}`)
      // LAS and COPC: the header's box is the written points' own, not the octree's.
      if (driver !== 'readers.e57')
        check(
          Math.abs(info.metadata[k] - o[k]) <= o.tolerance,
          `${tag}: header ${k} ${info.metadata[k]}, expected ${o[k]}`,
        )
    }
    if (driver !== 'readers.e57') {
      check(info.metadata.count === o.count, `${tag}: header says ${info.metadata.count} points, expected ${o.count}`)
      check(
        JSON.stringify(stat.Classification?.values ?? []) === JSON.stringify(o.classes),
        `${tag}: classes ${JSON.stringify(stat.Classification?.values)}, expected ${JSON.stringify(o.classes)}`,
      )
    }
    console.log(`  ${tag}: ${stat.X?.count} points (filtered from the octree), read by PDAL ${info.pdal_version}`)
  }
}

// ── PDAL: the cloud with attributes (point format, standard fields, extra bytes) ─────
const a = exp.attrs
for (const f of a.files) {
  const driver = f.format === 'copc' ? 'readers.copc' : f.format.startsWith('ply') ? 'readers.ply' : 'readers.las'
  const ply = f.format.startsWith('ply')
  const tag = `${f.name} (${driver})`
  const args = ['info', '--stats', '--metadata', '--enumerate', 'Classification', '--driver', driver]
  const r = process.env.PDAL_BIN
    ? run(process.env.PDAL_BIN, [...args, join(out, f.name)])
    : docker(PDAL_IMAGE, [`${out}:/data:ro`], ['pdal', ...args, `/data/${f.name}`])
  let info
  try {
    info = JSON.parse(r.stdout)
  } catch {
    check(false, `${tag}: PDAL could not read it: ${r.out.trim().split('\n').slice(-2).join(' | ')}`)
    continue
  }
  const m = info.metadata
  const stat = Object.fromEntries(info.stats.statistic.map((x) => [x.name, x]))
  // LAS and LAZ: format 3 (GPS time + RGB); COPC is LAS 1.4, so its format 7.
  const wantFormat = f.format === 'copc' ? 7 : a.pointFormat
  if (!ply) check(m.dataformat_id === wantFormat, `${tag}: point format ${m.dataformat_id}, expected ${wantFormat}`)
  // PLY names its properties as WebSfM's attributes are named (PDAL keeps the case).
  if (ply)
    for (const [from, to] of [
      ['intensity', 'Intensity'],
      ['gpsTime', 'GpsTime'],
      ['classification', 'Classification'],
    ])
      if (stat[from] && !stat[to]) stat[to] = stat[from]
  check(stat.X?.count === a.count, `${tag}: ${stat.X?.count} points decoded, expected ${a.count}`)
  check(
    stat.Intensity?.minimum === a.intensity.min && stat.Intensity?.maximum === a.intensity.max,
    `${tag}: intensity ${stat.Intensity?.minimum}–${stat.Intensity?.maximum}, expected ${a.intensity.min}–${a.intensity.max}`,
  )
  // PDAL prints its stats to 10 significant digits: 150000019.999 reads 150000020.
  // The values themselves are compared exactly by the re-import below.
  check(
    Math.abs(stat.GpsTime?.minimum - a.gpsTime.min) < 0.01 && Math.abs(stat.GpsTime?.maximum - a.gpsTime.max) < 0.01,
    `${tag}: GPS time ${stat.GpsTime?.minimum}–${stat.GpsTime?.maximum}, expected ${a.gpsTime.min}–${a.gpsTime.max}`,
  )
  // --enumerate lists the values present, not their counts.
  check(
    JSON.stringify(stat.Classification?.values ?? []) === JSON.stringify(Object.keys(a.classes).map(Number)),
    `${tag}: classes ${JSON.stringify(stat.Classification?.values)}, expected ${Object.keys(a.classes)}`,
  )
  // The float field arrives as a dimension of its own (extra bytes), not dropped. PDAL
  // reads the extra-bytes VLR only from a LAS 1.4 file, so this fails on a 1.2 header.
  const d = stat.distance
  check(d != null, `${tag}: no 'distance' dimension (extra bytes not written or not read)`)
  if (d) {
    // NaN past the cutoff is kept: PDAL counts it and its mean becomes NaN (not in the
    // ASCII PLY, which carries none: make-exports.mjs).
    check(
      d.count === a.count && (d.average === 'NaN') === f.nan,
      `${tag}: distance count ${d.count}, mean ${d.average}: ${f.nan ? 'NaN not kept' : 'unexpected NaN'}`,
    )
    check(
      Math.abs(d.minimum - a.distance.min) < 1e-6 && Math.abs(d.maximum - a.distance.max) < 1e-6,
      `${tag}: distance ${d.minimum}–${d.maximum}, expected ${a.distance.min}–${a.distance.max}`,
    )
  }
  check(!f.warnings.length, `${tag}: the export warned: ${f.warnings.join(' | ')}`)
  console.log(
    `  ${tag}: ${ply ? 'PLY' : `format ${m.dataformat_id}`}, ${stat.X?.count} points, intensity / GPS time / classes / distance as written`,
  )
}

// ── WebSfM: the LAS and LAZ it wrote, read back by its own importer ─────────────────
console.log('== WebSfM re-import')
{
  const { parseLas } = await import('../../src/core/io/las.js')
  const { parseLaz } = await import('../../src/core/io/laz.js')
  const { makeLazCodec } = await import('../../src/workers/ops/laz.js')
  const initLaz = (await import('../../src/wasm/lazcodec/lazcodec.js')).default
  await initLaz({ module_or_path: await readFile(join(here, '../../src/wasm/lazcodec/lazcodec_bg.wasm')) })
  const codec = makeLazCodec()
  const src = JSON.parse(await readFile(join(out, 'attrs-source.json'), 'utf8'))
  for (const name of ['attrs.las', 'attrs.laz']) {
    const bytes = new Uint8Array(await readFile(join(out, name)))
    const c = name.endsWith('.laz') ? parseLaz(bytes, { decompress: codec.decompress }) : parseLas(bytes)
    const at = c.attributes ?? {}
    let posErr = 0
    for (let i = 0; i < src.pos.length; i++) posErr = Math.max(posErr, Math.abs(c.pos[i] - src.pos[i]))
    const same = (arr, ref) => arr && arr.length === ref.length && ref.every((v, i) => arr[i] === v)
    const sameDist =
      at.distance &&
      src.distance.every((v, i) => (v === null ? Number.isNaN(at.distance[i]) : Math.abs(at.distance[i] - v) < 1e-7))
    check(c.count === a.count, `${name} re-import: ${c.count} points, expected ${a.count}`)
    check(posErr <= exp.cloud.tolerance, `${name} re-import: coordinates up to ${posErr} m off`)
    check(same(c.col, src.col), `${name} re-import: colours differ from the source`)
    for (const k of ['intensity', 'gpsTime', 'classification'])
      check(same(at[k], src[k]), `${name} re-import: ${k} differs from the source`)
    check(sameDist, `${name} re-import: distance differs from the source (NaN kept as NaN)`)
    console.log(`  ${name}: coordinates within ${posErr.toExponential(1)} m, colour and every attribute identical`)
  }
}

// ── COLMAP ──────────────────────────────────────────────────────────────────────────
console.log('== COLMAP')
const tmp = join(out, 'colmap-ba')
for (const dir of exp.colmap.dirs) {
  await rm(tmp, { recursive: true, force: true })
  await mkdir(tmp, { recursive: true })
  const r = process.env.COLMAP_BIN
    ? run(process.env.COLMAP_BIN, ['bundle_adjuster', '--input_path', join(out, dir), '--output_path', tmp])
    : docker(
        COLMAP_IMAGE,
        [`${out}:/data`],
        ['colmap', 'bundle_adjuster', '--input_path', `/data/${dir}`, '--output_path', '/data/colmap-ba'],
      )
  const residuals = Number(/Residuals\s*:\s*(\d+)/.exec(r.out)?.[1])
  const initial = Number(/Initial cost\s*:\s*([\d.eE+-]+)/.exec(r.out)?.[1])
  check(
    r.code === 0,
    `${dir}: COLMAP could not run bundle adjustment on it: ${r.out.trim().split('\n').slice(-3).join(' | ')}`,
  )
  // Two residuals (x, y) per observation.
  check(
    residuals === 2 * exp.colmap.observations,
    `${dir}: COLMAP sees ${residuals / 2} observations, expected ${exp.colmap.observations}`,
  )
  check(initial < 1e-6, `${dir}: COLMAP's reprojection of the exported model is ${initial} px, expected ~0`)
  console.log(`  ${dir}: ${residuals / 2} observations, COLMAP reprojection ${initial} px`)
}
await rm(tmp, { recursive: true, force: true })

// ── COLMAP: the database, read by its own triangulation ──────────────────────────────
// point_triangulator keeps the workspace model's poses, drops its points and triangulates
// again from the database's keypoints and matches: every point must come back on the
// scene's 0.5 m grid, seen by every photo at the same keypoint index (the model's points2D
// are the database's keypoints, index for index).
{
  const d = exp.colmapDb
  const tri = join(out, 'colmap-tri')
  await rm(tri, { recursive: true, force: true })
  await mkdir(tri, { recursive: true })
  const colmap = (args, mounts = [`${out}:/data`]) =>
    process.env.COLMAP_BIN
      ? run(process.env.COLMAP_BIN, args)
      : docker(COLMAP_IMAGE, mounts, [
          'colmap',
          ...args.map((a) => (a.startsWith(out) ? `/data${a.slice(out.length)}` : a)),
        ])
  const r = colmap([
    'point_triangulator',
    '--database_path',
    join(out, d.file),
    '--image_path',
    out,
    '--input_path',
    join(out, d.model),
    '--output_path',
    tri,
    '--clear_points',
    '1',
  ])
  check(
    r.code === 0,
    `${d.file}: COLMAP could not triangulate from it: ${r.out.trim().split('\n').slice(-3).join(' | ')}`,
  )
  const conv = colmap(['model_converter', '--input_path', tri, '--output_path', tri, '--output_type', 'TXT'])
  check(conv.code === 0, `${d.file}: COLMAP could not write the triangulated model as text`)
  const lines = existsSync(join(tri, 'points3D.txt'))
    ? readFileSync(join(tri, 'points3D.txt'), 'utf8')
        .split('\n')
        .filter((l) => l && !l.startsWith('#'))
    : []
  let worstM = 0,
    worstPx = 0,
    badTracks = 0
  for (const l of lines) {
    const v = l.trim().split(/\s+/).map(Number)
    for (const c of v.slice(1, 4)) worstM = Math.max(worstM, Math.abs(2 * c - Math.round(2 * c)) / 2)
    worstPx = Math.max(worstPx, v[7])
    const track = v.slice(8)
    const idx = track.filter((_, k) => k % 2 === 1)
    if (idx.length !== d.trackLength || idx.some((j) => j !== idx[0])) badTracks++
  }
  check(lines.length === d.points, `${d.file}: COLMAP triangulated ${lines.length} points, expected ${d.points}`)
  check(badTracks === 0, `${d.file}: ${badTracks} points not seen by every photo at one keypoint index`)
  // Keypoints are float32 in the database (a few 1e-5 px at 1,280 px).
  check(worstM < 1e-5, `${d.file}: a triangulated point lies ${worstM} m off the scene's grid`)
  check(worstPx < 1e-3, `${d.file}: COLMAP's reprojection error reaches ${worstPx} px`)
  console.log(
    `  ${d.file}: ${lines.length} points triangulated by COLMAP from its keypoints and matches, within ${worstM.toExponential(1)} m of the scene (reprojection ≤ ${worstPx.toExponential(1)} px)`,
  )
  await rm(tri, { recursive: true, force: true })
}

// ── glTF and 3D Tiles: Khronos's and Cesium's validators ─────────────────────────────
console.log('== glTF and 3D Tiles validators')
{
  const vdir = resolve(process.env.VALIDATORS_DIR ?? join(out, '.validators'))
  const installed = (name) => {
    try {
      return JSON.parse(readFileSync(join(vdir, 'node_modules', name, 'package.json'), 'utf8')).version
    } catch {
      return null
    }
  }
  if (Object.entries(VALIDATORS).some(([n, v]) => installed(n) !== v)) {
    await mkdir(vdir, { recursive: true })
    const specs = Object.entries(VALIDATORS).map(([n, v]) => `${n}@${v}`)
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const r = run(npm, [
      'install',
      '--prefix',
      vdir,
      '--no-save',
      '--no-audit',
      '--no-fund',
      '--loglevel=error',
      ...specs,
    ])
    if (r.code !== 0) throw new Error(`Installing the validators failed: ${r.out}`)
  }
  // glTF: errors and warnings fail; infos and hints are reported.
  const gltf = createRequire(join(vdir, 'package.json'))('gltf-validator')
  for (const name of exp.gltf.files) {
    const bytes = new Uint8Array(await readFile(join(out, name)))
    const rep = await gltf.validateBytes(bytes, { uri: name })
    const i = rep.issues
    const first = i.messages.find((m) => m.severity <= 1)
    check(
      i.numErrors === 0 && i.numWarnings === 0,
      `${name}: glTF validator ${i.numErrors} errors, ${i.numWarnings} warnings${first ? ` (${first.code}: ${first.message})` : ''}`,
    )
    console.log(
      `  ${name}: glTF validator ${rep.validatorVersion}: ${i.numErrors} errors, ${i.numWarnings} warnings, ${i.numInfos} infos, ${i.numHints} hints`,
    )
  }
  // 3D Tiles: the tileset JSON, every external tileset and every tile's content
  // (its GLB through the validator's own glTF check). Infos are reported: an extension
  // the validator does not support (EXT_structural_metadata), atlas pages shared by URI.
  const tv = join(
    vdir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? '3d-tiles-validator.cmd' : '3d-tiles-validator',
  )
  for (const t of exp.tiles3d.tilesets) {
    const report = join(out, `${t.dir}.report.json`)
    const r = run(tv, ['--tilesetFile', join(out, t.dir, 'tileset.json'), '--reportFile', report])
    let rep
    try {
      rep = JSON.parse(readFileSync(report, 'utf8'))
    } catch {
      check(
        false,
        `${t.dir}: the 3D Tiles validator wrote no report: ${r.out.trim().split('\n').slice(-2).join(' | ')}`,
      )
      continue
    }
    const bad = (rep.issues ?? []).filter((x) => x.severity === 'ERROR' || x.severity === 'WARNING')
    check(
      rep.numErrors === 0 && rep.numWarnings === 0,
      `${t.dir}: 3D Tiles validator ${rep.numErrors} errors, ${rep.numWarnings} warnings${bad[0] ? ` (${bad[0].type}: ${bad[0].message})` : ''}`,
    )
    console.log(
      `  ${t.dir}: ${t.tiles} tiles; 3D Tiles validator ${VALIDATORS['3d-tiles-validator']}: ${rep.numErrors} errors, ${rep.numWarnings} warnings, ${rep.numInfos} infos`,
    )
  }
}

// ── MeshLab: the PLY, OBJ and STL meshes through MeshLab's own readers (pymeshlab).
// MESHLAB_PYTHON is a python that imports pymeshlab (CI installs it with pip). ──
if (process.env.MESHLAB_PYTHON) {
  console.log('== MeshLab')
  const r = spawnSync(process.env.MESHLAB_PYTHON, [join(here, 'check_meshlab.py'), out], { encoding: 'utf8' })
  const line = (r.stdout ?? '')
    .trim()
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .at(-1)
  const ml = line ? JSON.parse(line) : null
  check(
    ml && r.status === 0,
    `MeshLab: ${ml ? ml.problems.join('; ') : (r.stderr ?? '').trim().split('\n').slice(-2).join(' | ')}`,
  )
  for (const x of ml?.results ?? []) {
    // PLY and OBJ carry the coordinates as written (PLY in doubles at this size), STL in
    // Float32 after its shift; OBJ's colours are 0–1 with three decimals.
    const posTol = x.file.endsWith('.stl') ? 1e-4 : 1e-6
    check(x.maxPosM <= posTol, `MeshLab: ${x.file}: a vertex is ${x.maxPosM} m off (tolerance ${posTol} m)`)
    if (x.maxColour != null) {
      const colTol = x.file.endsWith('.obj') ? 1 : 0
      check(x.maxColour <= colTol, `MeshLab: ${x.file}: a colour is ${x.maxColour} levels off`)
    }
    if (x.maxUv != null) check(x.maxUv <= 1e-5, `MeshLab: ${x.file}: a UV is ${x.maxUv} off`)
    console.log(
      `  ${x.file}: ${x.vertices.toLocaleString('en')} vertices, ${x.faces.toLocaleString('en')} faces; positions within ` +
        `${x.maxPosM.toExponential(1)} m` +
        (x.maxColour != null ? `, colours within ${x.maxColour}` : '') +
        (x.maxUv != null ? `, UVs within ${x.maxUv.toExponential(1)}, ${x.textures.length} pages` : ''),
    )
  }
}

// ── Metashape (local only: set METASHAPE_PYTHON to a python that imports Metashape) ──
if (process.env.METASHAPE_PYTHON) {
  console.log('== Metashape')
  const r = spawnSync(process.env.METASHAPE_PYTHON, [join(here, 'check_metashape.py'), out], {
    encoding: 'utf8',
    env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' },
  })
  const line = (r.stdout ?? '')
    .trim()
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .at(-1)
  const ms = line ? JSON.parse(line) : null
  const m = exp.metashape
  check(
    ms && r.status === 0,
    `Metashape: could not import the cameras: ${(r.stderr ?? '').trim().split('\n').slice(-2).join(' | ')} ${ms ? JSON.stringify(ms.missing) : ''}`,
  )
  if (ms) {
    check(ms.cameras === m.labels.length, `Metashape: ${ms.cameras} cameras placed, expected ${m.labels.length}`)
    // The lens is fitted to Metashape's model (fitRmsPx over the photo); a probe agrees
    // within a few times that, and far below a pixel.
    const tol = Math.max(0.01, 4 * m.fitRmsPx)
    check(ms.maxPx <= tol, `Metashape: a point projects ${ms.maxPx} px from where WebSfM sees it (tolerance ${tol} px)`)
    // Each marker triangulated from WebSfM's marks lands on its probe (a 4.8-m-wide scene
    // seen from 12 m: half a pixel off in every mark, a wrong convention, is about 2e-3).
    check(
      ms.markers === m.probes.length,
      `Metashape: ${ms.markers} of ${m.probes.length} markers imported with every mark`,
    )
    check(ms.markerMaxM <= 1e-4, `Metashape: a marker triangulates ${ms.markerMaxM} from its point`)
    console.log(
      `  metashape-markers.xml: ${ms.markers} markers, triangulated by Metashape within ${ms.markerMaxM.toExponential(1)} of the points WebSfM marked`,
    )
    console.log(
      `  metashape-cameras.xml: ${ms.cameras} cameras in Metashape ${ms.version}; ${ms.projections} projections within ${ms.maxPx.toExponential(1)} px of WebSfM's (lens fit ${m.fitRmsPx.toExponential(1)} px RMS)`,
    )
    // Georeferenced: a wrong frame (grid metres taken for ground metres, the convergence
    // left out or turned the wrong way) moves the cameras or the points by centimetres
    // and the projections by tenths of a pixel to pixels.
    const g = exp.metashapeGeo,
      mg = ms.geo
    check(mg, 'Metashape: the georeferenced document was not checked')
    if (g && mg) {
      check(mg.crs === 'WGS 84', `Metashape: the georeferenced chunk is in ${mg.crs}, expected WGS 84`)
      check(
        mg.cameras === g.labels.length,
        `Metashape: ${mg.cameras} of ${g.labels.length} georeferenced cameras placed`,
      )
      check(mg.centreMaxM <= 1e-4, `Metashape: a camera sits ${mg.centreMaxM} m from where WebSfM puts it`)
      const gtol = Math.max(0.01, 4 * g.fitRmsPx)
      check(
        mg.maxPx <= gtol,
        `Metashape: a GCP projects ${mg.maxPx} px from where WebSfM sees it (tolerance ${gtol} px)`,
      )
      check(
        mg.control + mg.checks === g.gcps.length && mg.checks === g.gcps.filter((x) => x.check).length,
        `Metashape: ${mg.control} control and ${mg.checks} check markers, expected ${g.gcps.length} with ${g.gcps.filter((x) => x.check).length} checks`,
      )
      check(
        mg.referenceMaxM <= 1e-4,
        `Metashape: a marker's reference is ${mg.referenceMaxM} m from the surveyed point`,
      )
      check(
        mg.errorVsResidualMaxM <= 1e-3,
        `Metashape: a checkpoint's error differs from WebSfM's residual by ${mg.errorVsResidualMaxM} m`,
      )
      console.log(
        `  ${g.file}: WGS 84, ${mg.cameras} cameras within ${mg.centreMaxM.toExponential(1)} m, ${mg.projections} GCP projections within ${mg.maxPx.toExponential(1)} px; ` +
          `${mg.checks} checkpoint errors equal WebSfM's residuals within ${mg.errorVsResidualMaxM.toExponential(1)} m (grid scale ${g.gridScale.toFixed(5)})`,
      )
    }
    const f = exp.metashapeFilm,
      mf = ms?.film
    check(mf, 'Metashape: the film document was not checked')
    if (mf) {
      check(mf.film, 'Metashape: the film scans came in without a film camera')
      check(mf.fiducials === f.fiducials, `Metashape: ${mf.fiducials} fiducials, expected ${f.fiducials}`)
      check(mf.cameras === f.labels.length, `Metashape: ${mf.cameras} of ${f.labels.length} film scans placed`)
      // Metashape fits each scan's affine from the fiducial marks: a probe agrees to the
      // lens fit plus that fit's rounding.
      const ftol = 1e-3 + 3 * f.fitRmsPx
      check(
        mf.projections === f.labels.length * f.probes.length && mf.maxPx <= ftol,
        `Metashape: a point projects ${mf.maxPx} px into a film scan from where WebSfM sees it (tolerance ${ftol} px)`,
      )
      console.log(
        `  ${f.file}: ${mf.cameras} film scans, ${mf.fiducials} fiducials, f ${mf.f} mm; ${mf.projections} projections within ${mf.maxPx.toExponential(1)} px of WebSfM's`,
      )
    }
  }
}

if (fails.length) {
  console.log(`\nInterop check FAILED:\n  ${fails.join('\n  ')}`)
  process.exit(1)
}
console.log(
  '\nInterop check passed: GDAL, PDAL, COLMAP, MeshLab and the glTF and 3D Tiles validators read every export as written',
)
