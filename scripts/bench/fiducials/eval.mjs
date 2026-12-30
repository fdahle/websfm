// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Automatic fiducial detection (core/sfm/fiducialAuto.js + fiducialFlight.js) against
// reference marks, in Node, on the scans themselves.
//
//   node scripts/bench/fiducials/eval.mjs <sets.json> [out.json] [--cache <dir>]
//
// sets.json: [{ name, csv: [reference CSVs], images: [scan paths], positions }]. A
// reference CSV has one row per scan: image_id, then <slot>_x, <slot>_y for the slots
// corner_top_left … midside_left (the HistoriX / hist_sfm2 layout), positions as
// pixel edges (the scan's top-left corner is 0, 0). positions: corners, sides or
// corners+sides. Each mark is scored good (≤ 5 px), near (≤ 20 px), wrong (accepted,
// further off) or missing; per set the first pass alone and after the flight stage.
// --cache keeps each scan's first pass (keyed by set and scan) for quicker reruns of
// the flight stage; delete it after a change to fiducialAuto.js.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fromFile } from 'geotiff'
import { detectScanFiducials } from '../../../src/core/sfm/fiducialAuto.js'
import { runFlight, markPatch, searchExemplar } from '../../../src/core/sfm/fiducialFlight.js'
import { slotsForPositions } from '../../../src/core/sfm/fiducialModel.js'

const COLUMNS = {
  corner_top_left: 'corner-tl',
  corner_top_right: 'corner-tr',
  corner_bottom_right: 'corner-br',
  corner_bottom_left: 'corner-bl',
  midside_top: 'side-top',
  midside_right: 'side-right',
  midside_bottom: 'side-bottom',
  midside_left: 'side-left',
}
const MAX_DIM = 1536 // the coarse copy, as workers/ops/film.js makes it

function readReference(paths) {
  const t = new Map()
  for (const p of paths) {
    const lines = readFileSync(p, 'utf8').trim().split(/\r?\n/)
    const head = lines[0].split(',')
    for (const l of lines.slice(1)) {
      const r = Object.fromEntries(l.split(',').map((v, i) => [head[i], v]))
      const m = t.get(r.image_id) ?? {}
      for (const [c, s] of Object.entries(COLUMNS)) if (r[`${c}_x`]) m[s] = [+r[`${c}_x`], +r[`${c}_y`]]
      t.set(r.image_id, m)
    }
  }
  return t
}

// The scan's first band at full resolution, its box-filtered coarse copy, and an exact
// crop that repeats the edge pixels outside the scan.
async function openScan(path) {
  const img = await (await fromFile(path)).getImage()
  const W = img.getWidth(),
    H = img.getHeight()
  const [band] = await img.readRasters({ samples: [0] })
  const scale = Math.min(1, MAX_DIM / Math.max(W, H))
  const w = Math.round(W * scale),
    h = Math.round(H * scale)
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const ya = Math.floor(y / scale),
      yb = Math.max(ya + 1, Math.min(H, Math.floor((y + 1) / scale)))
    for (let x = 0; x < w; x++) {
      const xa = Math.floor(x / scale),
        xb = Math.max(xa + 1, Math.min(W, Math.floor((x + 1) / scale)))
      let s = 0
      for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) s += band[yy * W + xx]
      data[y * w + x] = s / ((yb - ya) * (xb - xa))
    }
  }
  const crop = (x0, y0, cw, ch) => {
    const d = new Float32Array(cw * ch)
    for (let y = 0; y < ch; y++) {
      const yy = Math.min(H - 1, Math.max(0, y0 + y))
      for (let x = 0; x < cw; x++) d[y * cw + x] = band[yy * W + Math.min(W - 1, Math.max(0, x0 + x))]
    }
    return { data: d, width: cw, height: ch }
  }
  return { coarse: { data, width: w, height: h }, scale, natW: W, natH: H, crop }
}

function score(ref, marks, tally) {
  const row = {}
  for (const [slot, p] of Object.entries(ref)) {
    const d = marks[slot]
    if (!d) {
      tally.missing++
      row[slot] = 'miss'
      continue
    }
    const err = Math.hypot(d.x - p[0], d.y - p[1])
    const st = err <= 5 ? 'good' : err <= 20 ? 'near' : 'wrong'
    tally[st]++
    row[slot] = st === 'good' ? +err.toFixed(1) : `${st} ${Math.round(err)}`
  }
  return row
}

const args = process.argv.slice(2)
const cacheAt = args.indexOf('--cache')
const cacheDir = cacheAt >= 0 ? args.splice(cacheAt, 2)[1] : null
const [setPath, outPath] = args
if (!setPath) {
  console.error('usage: node scripts/bench/fiducials/eval.mjs <sets.json> [out.json] [--cache <dir>]')
  process.exit(2)
}
if (cacheDir) mkdirSync(cacheDir, { recursive: true })
const report = []
for (const set of JSON.parse(readFileSync(setPath, 'utf8'))) {
  const ref = readReference(set.csv)
  const slots = slotsForPositions(set.positions)
  const readers = [],
    perScan = [],
    names = []
  const first = { good: 0, near: 0, wrong: 0, missing: 0 }
  let firstMs = 0
  for (const path of set.images) {
    const name = basename(path)
    const reader = await openScan(path)
    const cf = cacheDir && join(cacheDir, `${set.name}-${name}.json`)
    let marks
    if (cf && existsSync(cf)) marks = JSON.parse(readFileSync(cf, 'utf8'))
    else {
      const t0 = Date.now()
      marks = detectScanFiducials(reader, { positions: set.positions }).marks
      firstMs += Date.now() - t0
      if (cf) writeFileSync(cf, JSON.stringify(marks))
    }
    readers.push(reader)
    perScan.push({ marks })
    names.push(name)
    score(ref.get(name) ?? {}, marks, first)
  }
  const t0 = Date.now()
  const flight = await runFlight({
    perScan,
    slots,
    span: Math.max(readers[0].natW, readers[0].natH),
    readPatches: async (i, pts, h) => pts.map((p) => markPatch(readers[i].crop, p.x, p.y, h)),
    search: async (i, items) =>
      items.map((it) => ({
        slot: it.slot,
        ...searchExemplar(readers[i].crop, it.exemplar, [it.px, it.py], it.radius),
      })),
  })
  const after = { good: 0, near: 0, wrong: 0, missing: 0 }
  const rows = names.map((n, i) => ({ scan: n, row: score(ref.get(n) ?? {}, flight.marks?.[i] ?? {}, after) }))
  console.log(
    `== ${set.name} (${names.length} scans): first pass ${JSON.stringify(first)} (${Math.round(firstMs / Math.max(1, names.length))} ms/scan) → flight ${JSON.stringify(after)} (${Date.now() - t0} ms)${flight.error ? ` ${flight.error}` : ''}`,
  )
  for (const r of rows)
    if (Object.values(r.row).some((v) => typeof v !== 'number')) console.log(`   ${r.scan} ${JSON.stringify(r.row)}`)
  report.push({ set: set.name, first, flight: after, exemplars: flight.exemplars, rows })
}
if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 1))
