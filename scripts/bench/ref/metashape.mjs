// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Metashape reference run on a bench config's images: Metashape's sparse alignment at its
// own defaults (metashape_align.py), timed per stage with its peak memory, and scored with
// the SAME camera-position check the bench applies to WebSfM (ref/ref-score.mjs), so the tools
// sit side by side in docs/BENCHMARKS.md (the scoreboard).
//
//   node scripts/bench/ref/metashape.mjs --config scripts/bench/configs/<cfg>.json
//        [--ws <dir>]          workspace (default exp/<date>-scratch/<name>-<time>)
//        [--python <exe>]      an interpreter with the Metashape module
//                              (default $METASHAPE_PYTHON, else ~/miniconda3/envs/hist_env3)
//        [--name <label>]
//        [--full]              the whole pipeline (metashape_full.py: depth maps, point cloud,
//                              textured mesh, DEM, orthomosaic) with the positions in the
//                              solve: the config's reference cameras with their accuracies
//                              (and, with recon.leverArm, the antenna offset), else EXIF
//        [--optimize]          sparse only: Optimize Cameras after alignment
//        [--cloud-crs <crs>]   with --full: also export the point cloud as LAS in this CRS
//                              (e.g. EPSG::32632, for the LiDAR check)
//
// As in ref/colmap.mjs, the one choice that mirrors the WebSfM run is pairing: when the
// config uses position preselection, Metashape's reference preselection pairs by the
// photos' positions too. With the config's `recon.posePriors: false` the positions are
// switched off in Metashape's solve as well (it uses enabled camera references). The summary carries the
// camera model as `stages.recon.model`, so camera-check.mjs scores it against ETH3D's
// or COLMAP's cameras like a bench result. Run it alone, not beside a bench run, or both
// timings lie.
import { spawnSync } from 'node:child_process'
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { loadReference } from '../lib/reference.mjs'
import { checkOut, scratchOut } from '../lib/paths.mjs'
import { parseColmapModel, readColmapModel } from '../../../src/core/io/colmapModel.js'
import { scoreCameraPositions, benchModel } from './ref-score.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = {}
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (!a.startsWith('--')) continue
  const k = a.slice(2),
    v = process.argv[i + 1]
  if (v == null || v.startsWith('--')) args[k] = true
  else {
    args[k] = v
    i++
  }
}
const cfg = args.config ? JSON.parse(await readFile(args.config, 'utf8')) : {}
const images = cfg.images
if (!images) throw new Error('config needs "images"')
const name = args.name ?? `metashape-${cfg.name ?? 'run'}`
const ws = checkOut(args.ws ? resolve(args.ws) : scratchOut(name), '--ws')
await mkdir(ws, { recursive: true })
const python = args.python ?? process.env.METASHAPE_PYTHON ?? join(homedir(), 'miniconda3/envs/hist_env3/bin/python')
const preselect = cfg.match?.strategy === 'preselect'
const noPriors = cfg.recon?.posePriors === false
const ref = await loadReference(cfg.reference)
const full = !!args.full

// The config's reference cameras (with their accuracies) replace the EXIF positions in
// Metashape's solve, as importPoses does for WebSfM, unless the positions are off.
// Positions in the solve without a reference file (photos with RTK positions in their EXIF):
// the positions and the per-photo accuracies WebSfM reads from the same tags
// (core/io/metadata.js: GPS position and altitude, RtkStd* / GPS*Accuracy), so Metashape
// weights each photo as WebSfM does instead of at its own 10 m default.
function exifPositions(dir) {
  const tags = ['GPSLatitude', 'GPSLongitude', 'GPSAltitude', 'GPSAltitudeRef', 'RtkStdLon', 'RtkStdLat']
  tags.push('RtkStdHgt', 'GPSXYAccuracy', 'GPSZAccuracy')
  const r = spawnSync(
    'exiftool',
    ['-j', '-n', '-ext', 'jpg', '-ext', 'jpeg', '-ext', 'tif', ...tags.map((t) => `-${t}`), dir],
    {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    },
  )
  const out = {}
  for (const e of JSON.parse(r.stdout || '[]')) {
    if (e.GPSLatitude == null || e.GPSLongitude == null || e.GPSAltitude == null) continue
    const name = String(e.SourceFile).split('/').pop()
    const p = { lat: e.GPSLatitude, lon: e.GPSLongitude, alt: e.GPSAltitudeRef === 1 ? -e.GPSAltitude : e.GPSAltitude }
    const se = e.RtkStdLon ?? e.GPSXYAccuracy
    const sn = e.RtkStdLat ?? e.GPSXYAccuracy
    const su = e.RtkStdHgt ?? e.GPSZAccuracy
    if (se != null && sn != null && su != null) Object.assign(p, { se, sn, su })
    out[name.replace(/\.[^.]+$/, '').toLowerCase()] = p
  }
  return out
}
const positions = ref?.positions ?? (cfg.recon?.posePriors === true && !noPriors ? exifPositions(images) : null)
if (positions && !ref?.positions)
  console.log(`== ${Object.keys(positions).length} positions from EXIF, with their RTK accuracies where given`)

const refArgs = []
if (positions && Object.keys(positions).length && !noPriors) {
  // loadReference turns the antenna offset into the OpenCV camera frame; Metashape wants
  // its own axes back (x right, y up, z back: flip y and z).
  const arm = cfg.recon?.leverArm && ref?.leverArm ? [ref.leverArm[0], -ref.leverArm[1], -ref.leverArm[2]] : null
  await writeFile(join(ws, 'reference.json'), JSON.stringify({ positions, leverArm: arm }))
  refArgs.push('--reference', join(ws, 'reference.json'))
}

// The config's `sensor` (a dataset's own calibration, for photos without EXIF focal): the
// calibration WebSfM starts from is Metashape's initial one too, adjusted as usual.
const s = cfg.sensor
const calibArgs =
  s?.focalUnit === 'px' && s.focal && s.cx != null && s.cy != null
    ? ['--calibration', `${s.focal},${s.cx},${s.cy}`]
    : []

let pyArgs
if (full) {
  pyArgs = [join(here, 'metashape_full.py'), '--images', images, '--ws', ws, ...refArgs, ...calibArgs]
  if (args['cloud-crs']) pyArgs.push('--cloud-crs', args['cloud-crs'])
} else {
  pyArgs = [
    join(here, 'metashape_align.py'),
    '--images',
    images,
    '--ws',
    ws,
    ...(preselect ? ['--preselect-reference'] : []),
    ...(noPriors ? ['--no-pose-priors'] : []),
    ...refArgs,
    ...calibArgs,
    ...(args.optimize ? ['--optimize'] : []),
  ]
}

console.log(`== ${full ? 'metashape_full.py' : 'metashape_align.py'} on ${images}`)
const r = spawnSync(python, pyArgs, {
  env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' },
  encoding: 'utf8',
  maxBuffer: 1 << 30,
})
await writeFile(join(ws, 'metashape.log'), (r.stdout ?? '') + (r.stderr ?? ''))
if (r.status !== 0)
  throw new Error(
    `${full ? 'metashape_full.py' : 'metashape_align.py'} failed (exit ${r.status}); see ${join(ws, 'metashape.log')}`,
  )
const ms = JSON.parse(await readFile(join(ws, 'metashape.json'), 'utf8'))

const txt = join(ws, 'colmap/sparse/0')
const files = Object.fromEntries(
  await Promise.all(
    ['cameras.txt', 'images.txt', 'points3D.txt'].map(async (f) => [f, await readFile(join(txt, f), 'utf8')]),
  ),
)
const model = readColmapModel(parseColmapModel(files))
const { pc, positionSource } = await scoreCameraPositions(model, images, ref)
const nFiles = (await readdir(images)).filter((f) => /\.(jpe?g|png|tiff?)$/i.test(f)).length

const out = {
  name,
  config: args.config ?? null,
  metashape: {
    version: ms.metashape,
    gpus: ms.gpus,
    settings: full
      ? 'API defaults: Align High, generic + reference preselection; depth maps Medium, mild; model high; texture 8192; DEM; ortho on the model'
      : 'High (downscale 1), 40,000 key / 4,000 tie points, generic preselection',
    full,
    referencePreselection: ms.referencePreselection,
    posePriors: ms.posePriors,
  },
  images: nFiles,
  registered: model.images.length,
  points: model.points.length,
  pointsGe3: model.points.filter((p) => (p.views?.length ?? 0) >= 3).length,
  seconds: ms.seconds,
  ...(full ? { densePoints: ms.densePoints, faces: ms.faces, referenced: ms.referenced } : {}),
  peakRssMiB: ms.peakRssMiB,
  positionCheck: pc,
  positionSource,
  // The positions in the solve (the scoreboard's positions column): Metashape reads the
  // photos' EXIF positions itself unless they are switched off or a reference replaces them.
  positionsInSolve: noPriors ? 'none' : ref?.positions ? 'reference file' : 'EXIF',
  stages: { recon: { model: benchModel(model) } },
}
await writeFile(join(ws, 'summary.json'), JSON.stringify(out, null, 2))
const { stages: _omit, ...shown } = out
console.log(JSON.stringify(shown, null, 2))
console.log(`summary: ${join(ws, 'summary.json')}`)
