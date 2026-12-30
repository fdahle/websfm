// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// ODM reference run on a bench config's images: OpenDroneMap's official Docker image at its
// defaults, timed per stage with its peak memory, and scored with the SAME camera-position
// check the bench applies to WebSfM (ref/ref-score.mjs), so ODM sits beside COLMAP and Metashape
// in docs/BENCHMARKS.md.
//
//   node scripts/bench/ref/odm.mjs --config scripts/bench/configs/<cfg>.json
//        --mode sfm|full      sfm: pure SfM, no positions anywhere (GPS stripped from copies
//                             of the photos), stops after OpenSfM — the "positions not in the
//                             solve" tables. full: defaults as a user runs it, positions in
//                             (EXIF GPS, or geo.txt from the config's reference cameras), the
//                             whole pipeline with a DSM and a COPC cloud.
//        --mode georef        positions in as for full, stops after OpenSfM: the camera
//                             check with positions in the solve, without the dense hours.
//        [--ws <dir>]         workspace (default exp/<date>-scratch/<name>-<time>)
//        [--gpu]              ODM's GPU image (opendronemap/odm:gpu) with the NVIDIA GPU passed in
//        [--image <ref>]      Docker image (default opendronemap/odm:latest, or :gpu with --gpu)
//        [--keep]             keep the photo copies and ODM's intermediate folders
//        [--score-only]       score a finished workspace again (run.json keeps its time and memory)
//
// Photos without EXIF focal length (UseGeo) get the config's `sensor.focal` (px) as a 35 mm
// equivalent, the hint any user would give; ODM still self-calibrates from it.
// Docker runs rootless (`docker context use rootless`). Run it alone, not beside a bench
// run, or both timings lie.
import { spawn, spawnSync } from 'node:child_process'
import { readFile, writeFile, readdir, mkdir, link, rm, open } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { loadReference } from '../lib/reference.mjs'
import { checkOut, scratchOut } from '../lib/paths.mjs'
import { parseOpenSfm } from '../../../src/core/io/sfmInterop.js'
import { scoreCameraPositions, benchModel, stem } from './ref-score.mjs'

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
const cfg = JSON.parse(await readFile(args.config, 'utf8'))
const mode = args.mode ?? 'sfm'
if (!['sfm', 'georef', 'full'].includes(mode)) throw new Error('--mode sfm|georef|full')
const images = cfg.images
const name = args.name ?? `odm-${cfg.name ?? 'run'}-${mode}`
const ws = checkOut(args.ws ? resolve(args.ws) : scratchOut(name), '--ws')
const proj = join(ws, 'project')
const imgDir = join(proj, 'images')
const dockerImage = args.image ?? (args.gpu ? 'opendronemap/odm:gpu' : 'opendronemap/odm:latest')
// The GPU without NVIDIA's container toolkit (it needs root): the device files (mode 666 on
// this machine) and the host driver's libraries, mounted where the image looks for them.
function gpuFlags() {
  if (!args.gpu) return []
  const lib = '/usr/lib/x86_64-linux-gnu'
  const driver = sh('nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader']).trim().split('\n')[0]
  const devs = ['nvidia0', 'nvidiactl', 'nvidia-uvm', 'nvidia-uvm-tools'].flatMap((d) => ['--device', `/dev/${d}`])
  const libs = ['libcuda', 'libnvidia-ml', 'libnvidia-ptxjitcompiler'].flatMap((l) => [
    '-v',
    `${lib}/${l}.so.${driver}:${lib}/${l}.so.1:ro`,
  ])
  return [...devs, ...libs, '-v', '/usr/bin/nvidia-smi:/usr/bin/nvidia-smi:ro']
}
const scoreOnly = !!args['score-only']
await mkdir(imgDir, { recursive: true })

const sh = (cmd, a, opts = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 30, ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${a.slice(0, 3).join(' ')} … failed: ${r.stderr || r.stdout}`)
  return r.stdout
}

// ── photos ──────────────────────────────────────────────────────────────────────────
const files = (await readdir(images)).filter((f) => /\.(jpe?g|tiff?)$/i.test(f)).sort()
const exif0 = JSON.parse(
  sh('exiftool', ['-j', '-n', '-FocalLength', '-GPSLatitude', '-ImageWidth', '-ImageHeight', join(images, files[0])]),
)[0]
const needsFocal = !exif0.FocalLength && cfg.sensor?.focalUnit === 'px' && cfg.sensor?.focal
const needsCopy = mode === 'sfm' || needsFocal
const have = new Set(await readdir(imgDir))
if (scoreOnly) {
  // nothing to prepare
} else if (needsCopy) {
  // exiftool -o writes new files: the test data is never touched.
  const todo = files.filter((f) => !have.has(f))
  if (todo.length) {
    const edits = []
    if (mode === 'sfm') edits.push('-gps:all=')
    if (needsFocal) {
      const w = Math.max(exif0.ImageWidth, exif0.ImageHeight)
      edits.push(`-FocalLengthIn35mmFormat=${Math.round((cfg.sensor.focal / w) * 36)}`)
    }
    console.log(`== copying ${todo.length} photos (${edits.join(' ')})`)
    for (let i = 0; i < todo.length; i += 50)
      sh('exiftool', ['-q', ...edits, '-o', imgDir + '/', ...todo.slice(i, i + 50).map((f) => join(images, f))])
  }
} else {
  // Hard links: same disk, no space, and ODM never writes into images/.
  for (const f of files) if (!have.has(f)) await link(join(images, f), join(imgDir, f))
}

// geo.txt when the positions live in a reference file (PUTI, UseGeo). The reference's
// per-camera standard deviations go in as ODM's horizontal and vertical accuracy, as a user
// with RTK data would write them: without them ODM weights every position at its 3 m
// --gps-accuracy default and an RTK block keeps its bend (PUTI, 2026-11-08: 97 cm vertical).
// geo.txt's columns: name x y z yaw pitch roll horz vert; nan orientation = none.
const ref = cfg.reference ? await loadReference(cfg.reference) : null
const extra = []
if (mode !== 'sfm' && !exif0.GPSLatitude && ref?.positions) {
  const byStem = new Map(files.map((f) => [stem(f), f]))
  const lines = ['EPSG:4326']
  for (const [s, p] of Object.entries(ref.positions))
    if (byStem.has(s)) {
      const acc = p.sn ? ` nan nan nan ${Math.hypot(p.sn, p.se) / Math.SQRT2} ${p.su}` : ''
      lines.push(`${byStem.get(s)} ${p.lon} ${p.lat} ${p.alt}${acc}`)
    }
  await writeFile(join(proj, 'geo.txt'), lines.join('\n') + '\n')
  extra.push('--geo', '/datasets/project/geo.txt')
  console.log(`== geo.txt: ${lines.length - 1} positions from the reference file`)
}

// The config's `sensor` with a principal point (a dataset's own calibration): ODM starts
// from it as WebSfM does, through --cameras, and still refines it. OpenSfM keys a camera by
// "v2 <make> <model> <w> <h> <projection> <focal ratio>" and ignores an override whose key
// does not match, so the run checks afterwards that it started from these values.
let cameraOverride = null
if (cfg.sensor?.focalUnit === 'px' && cfg.sensor.focal && cfg.sensor.cx != null && cfg.sensor.cy != null) {
  const tags = JSON.parse(sh('exiftool', ['-j', '-n', '-Make', '-Model', join(images, files[0])]))[0]
  const w = exif0.ImageWidth
  const h = exif0.ImageHeight
  const m = Math.max(w, h)
  const f35 = needsFocal ? Math.round((cfg.sensor.focal / m) * 36) : null
  const ratio = (f35 != null ? f35 / 36 : cfg.sensor.focal / m).toFixed(4)
  const make = String(tags.Make ?? '').toLowerCase()
  const model = String(tags.Model ?? '').toLowerCase()
  const key = `v2 ${make} ${model} ${w} ${h} brown ${ratio}`
  const fx = cfg.sensor.focal / m
  cameraOverride = { key, focal_x: fx, c_x: (cfg.sensor.cx - w / 2) / m, c_y: (cfg.sensor.cy - h / 2) / m }
  const cam = { projection_type: 'brown', width: w, height: h, focal_x: fx, focal_y: fx }
  Object.assign(cam, { c_x: cameraOverride.c_x, c_y: cameraOverride.c_y, k1: 0, k2: 0, p1: 0, p2: 0, k3: 0 })
  await writeFile(join(proj, 'cameras-start.json'), JSON.stringify({ [key]: cam }, null, 2))
  console.log(
    `== initial calibration for "${key}": f ${cfg.sensor.focal} px, principal point ${cfg.sensor.cx}, ${cfg.sensor.cy}`,
  )
}

// ── run ─────────────────────────────────────────────────────────────────────────────
const odmArgs = [
  '--project-path',
  '/datasets',
  'project',
  '--max-concurrency',
  String(args.threads ?? 20),
  ...(mode === 'full' ? ['--dsm', '--pc-copc'] : ['--end-with', 'opensfm']),
  ...(cameraOverride ? ['--cameras', '/datasets/project/cameras-start.json'] : []),
  ...extra,
]
const digest = sh('docker', ['image', 'inspect', '--format', '{{index .RepoDigests 0}}', dockerImage]).trim()
const version = sh('docker', ['run', '--rm', '--entrypoint', 'cat', dockerImage, '/code/VERSION']).trim()
const cname = `odm-${name}-${process.pid}`.replace(/[^a-zA-Z0-9_.-]/g, '-')
const runFile = join(ws, 'run.json')
const { seconds, peakMiB } = scoreOnly ? JSON.parse(await readFile(runFile, 'utf8')) : await runOdm()
async function runOdm() {
  console.log(`== docker ${dockerImage} ${odmArgs.join(' ')}`)
  const t0 = Date.now()
  const logLines = []
  let peakMiB = 0
  const proc = spawn('docker', [
    'run',
    '--rm',
    '--name',
    cname,
    ...gpuFlags(),
    '-v',
    `${ws}:/datasets`,
    dockerImage,
    ...odmArgs,
  ])
  const onData = (d) => {
    const s = d.toString()
    logLines.push(s)
    process.stdout.write(s)
  }
  proc.stdout.on('data', onData)
  proc.stderr.on('data', onData)
  // Peak memory: the container's cgroup usage, sampled every 2 s.
  const toMiB = (s) => {
    const m = /([\d.]+)\s*([KMGT]i?B)/.exec(s)
    if (!m) return 0
    return Number(m[1]) * { KiB: 1 / 1024, MiB: 1, GiB: 1024, TiB: 1 << 20, kB: 1 / 1000, MB: 1, GB: 1000 }[m[2]]
  }
  const sampler = setInterval(() => {
    const r = spawnSync('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', cname], { encoding: 'utf8' })
    if (r.status === 0) peakMiB = Math.max(peakMiB, toMiB(r.stdout.split('/')[0]))
  }, 2000)
  const code = await new Promise((res) => proc.on('close', res))
  clearInterval(sampler)
  const seconds = (Date.now() - t0) / 1000
  await writeFile(join(ws, 'odm.log'), logLines.join(''))
  if (code !== 0) throw new Error(`ODM failed (exit ${code}); see ${join(ws, 'odm.log')}`)
  await writeFile(runFile, JSON.stringify({ seconds, peakMiB }))
  return { seconds, peakMiB }
}

// The override took: OpenSfM's starting camera models are the ones given.
if (cameraOverride) {
  const start = JSON.parse(await readFile(join(proj, 'opensfm/camera_models.json'), 'utf8'))
  const got = start[cameraOverride.key]
  if (!got || Math.abs(got.focal_x - cameraOverride.focal_x) > 1e-6 || Math.abs(got.c_x - cameraOverride.c_x) > 1e-6)
    throw new Error(
      `ODM did not start from the given calibration (keys: ${Object.keys(start).join(', ')}; expected "${cameraOverride.key}")`,
    )
}

// ── score ───────────────────────────────────────────────────────────────────────────
const recon = JSON.parse(await readFile(join(proj, 'opensfm/reconstruction.json'), 'utf8'))
const model = parseOpenSfm(recon)
// Scored against the reference file, or the ORIGINAL photos' EXIF GPS (the copies have none).
const { pc, positionSource } = await scoreCameraPositions(model, images, ref)
// ODM's benchmark.txt: `<stage> runtime: <s> seconds`, one line per stage.
const bench = await readFile(join(proj, 'benchmark.txt'), 'utf8').catch(() => '')
const stageSeconds = Object.fromEntries(
  [...bench.matchAll(/^(\w+) runtime: ([\d.e+-]+) seconds$/gm)].map((m) => [m[1], Math.round(Number(m[2]))]),
)
// The dense cloud's point count (full mode), from the LAZ header: no need to unpack it.
let densePoints = null
if (mode === 'full') {
  try {
    const fh = await open(join(proj, 'odm_georeferencing/odm_georeferenced_model.laz'), 'r')
    const buf = Buffer.alloc(375)
    await fh.read(buf, 0, 375, 0)
    await fh.close()
    // LAS: the u32 count at 107; LAS 1.4 may leave it 0 with the u64 count at 247.
    const n32 = buf.readUInt32LE(107)
    densePoints = n32 || (buf[25] >= 4 ? Number(buf.readBigUInt64LE(247)) : null)
  } catch {
    densePoints = null
  }
}
const out = {
  name,
  config: args.config,
  odm: {
    version,
    image: digest,
    gpu: !!args.gpu,
    mode,
    args: odmArgs.join(' '),
    focalHint: needsFocal ? cfg.sensor.focal : null,
    initialCalibration: cameraOverride,
  },
  images: files.length,
  registered: model.images.length,
  reconstructions: Array.isArray(recon) ? recon.length : 1,
  points: model.points.length,
  densePoints,
  seconds: Math.round(seconds),
  stageSeconds,
  peakMemMiB: Math.round(peakMiB),
  positionCheck: pc,
  positionSource,
  // The positions in the solve (the scoreboard's positions column): sfm mode strips them;
  // otherwise ODM takes the photos' EXIF GPS, or geo.txt from the reference file.
  positionsInSolve:
    mode === 'sfm' ? 'none' : exif0.GPSLatitude ? 'EXIF' : extra.includes('--geo') ? 'reference file' : 'none',
  stages: { recon: { model: benchModel(model) } },
}
await writeFile(join(ws, 'summary.json'), JSON.stringify(out, null, 2))
if (!args.keep && needsCopy && !scoreOnly) await rm(imgDir, { recursive: true })
const { stages: _omit, ...shown } = out
console.log(JSON.stringify(shown, null, 2))
console.log(`summary: ${join(ws, 'summary.json')}`)
