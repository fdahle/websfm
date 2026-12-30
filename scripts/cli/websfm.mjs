#!/usr/bin/env node
// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// WebSfM from the command line: a folder of photos in, the files Export writes out.
//
//   npm run cli -- photos --run "detect match sparse depth quality=low dense dem ortho"
//
// It opens the app itself in a browser without a window (Playwright's Chromium, else
// Chrome) and calls window.websfm, so a run is the app's, with its defaults, log and
// checks. docs/command-line.md explains it; args.mjs has the options.
import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { parseCli } from './args.mjs'
import { RUN_STAGE_NAMES, runStageHelp } from '../../src/core/help/consoleRun.js'

const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const PHOTO = /\.(jpe?g|png|tiff?|webp|heic|dng)$/i
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

class Refused extends Error {}
const say = (text) => console.log(text)

/** The app built from this copy, built again only when a source file is newer. → its folder */
async function buildApp() {
  const dir = join(repo, 'node_modules/.cache/websfm-cli')
  const newest = async (path) => {
    const s = await stat(path).catch(() => null)
    if (!s?.isDirectory()) return s?.mtimeMs ?? 0
    const names = await readdir(path)
    return Math.max(0, ...(await Promise.all(names.map((n) => newest(join(path, n))))))
  }
  const sources = ['src', 'index.html', 'package.json', 'vite.config.js'].map((f) => newest(join(repo, f)))
  if ((await newest(join(dir, 'index.html'))) > Math.max(...(await Promise.all(sources)))) return dir
  say('Building the app (once; about a minute) …')
  const r = spawnSync(
    process.execPath,
    [
      join(repo, 'node_modules/vite/bin/vite.js'),
      'build',
      '--config',
      'scripts/cli/vite.config.mjs',
      '--logLevel',
      'error',
    ],
    { cwd: repo, stdio: 'inherit', env: { ...process.env, WEBSFM_CLI_BUILD: dir } },
  )
  if (r.status !== 0) throw new Refused('The app could not be built')
  return dir
}

/** Serve the build on this computer only. → { address, close() } */
async function serve(dir) {
  const roots = [dir, join(repo, 'public')]
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = roots
      .map((root) => ({ root, at: resolve(root, `.${path === '/' ? '/index.html' : path}`) }))
      .find(({ root, at }) => at.startsWith(root + sep) && existsSync(at))?.at
    if (!file) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      // The page is isolated, so the solver can use threads.
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    })
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  })
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  return { address: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }
}

async function launch(profile, { show, gpu }) {
  const options = {
    headless: !show,
    acceptDownloads: true,
    serviceWorkers: 'block',
    locale: 'en-US',
    args: gpu
      ? [
          '--enable-unsafe-webgpu',
          '--ignore-gpu-blocklist',
          ...(process.platform === 'linux' ? ['--enable-features=Vulkan'] : []),
        ]
      : [],
  }
  try {
    return await chromium.launchPersistentContext(profile, options)
  } catch (err) {
    if (!/Executable doesn't exist/.test(err.message)) throw err
    return await chromium.launchPersistentContext(profile, { ...options, channel: 'chrome' }).catch(() => {
      throw new Refused('No browser to compute in: run "npx playwright install chromium", or install Chrome')
    })
  }
}

/** Every log line as it comes, on screen and kept. → stop() → the lines */
function followLog(page) {
  const all = []
  // How often each line was shown: one that comes late is sorted in among the older ones.
  const shown = new Map()
  let ended = false
  const read = async () => {
    const r = await page.evaluate(() => window.websfm.read('read_log', { last: 2000 }))
    const now = new Map()
    for (const line of (r.text ?? '').split('\n').slice(1)) {
      const n = (now.get(line) ?? 0) + 1
      now.set(line, n)
      if (n <= (shown.get(line) ?? 0)) continue
      shown.set(line, n)
      all.push(line)
      say(`  ${line}`)
    }
  }
  const loop = (async () => {
    while (!ended) {
      await read().catch(() => {})
      await new Promise((r) => setTimeout(r, 1000))
    }
  })()
  return async () => {
    ended = true
    await loop
    await read().catch(() => {})
    return all
  }
}

/** Check an optional input file on disk; for a .shp file, collect its sibling parts too. */
async function resolveInputFiles(flag, rawPath) {
  if (!rawPath) return null
  const p = resolve(rawPath)
  const s = await stat(p).catch(() => null)
  if (!s?.isFile()) throw new Refused(`${flag}: there is no file ${p}`)
  if (!/\.shp$/i.test(p)) return [p]
  const dir = dirname(p)
  const stem = basename(p, extname(p)).toLowerCase()
  const siblings = (await readdir(dir).catch(() => [])).filter(
    (n) => /\.(shp|shx|dbf|prj|cpg)$/i.test(n) && basename(n, extname(n)).toLowerCase() === stem,
  )
  return siblings.length ? siblings.map((n) => join(dir, n)) : [p]
}

async function captureDownload(page, label, trigger, destPath = null, outDir = null) {
  const got = []
  const keep = (d) => {
    const target = destPath ?? join(outDir, d.suggestedFilename())
    got.push(
      mkdir(dirname(target), { recursive: true })
        .then(() => d.saveAs(target))
        .then(() => target),
    )
  }
  page.on('download', keep)
  try {
    await trigger()
    // The link is clicked before the call returns; its download starts just after.
    for (let i = 0; !got.length && i < 100; i++) await new Promise((r) => setTimeout(r, 100))
    await new Promise((r) => setTimeout(r, 300))
  } finally {
    page.off('download', keep)
  }
  const saved = await Promise.all(got)
  if (!saved.length) throw new Refused(`${label}: no file came`)
  return saved
}

async function run(o) {
  const folder = resolve(o.photos)
  const names = (await readdir(folder).catch(() => null))?.filter((n) => PHOTO.test(n)).sort()
  if (!names) throw new Refused(`There is no folder ${folder}`)
  if (!names.length) throw new Refused(`No photos in ${folder} (folders inside it are not read)`)
  const gcpFiles = await resolveInputFiles('--gcps', o.gcps)
  const calFiles = await resolveInputFiles('--calibration', o.calibration)
  const out = resolve(o.out ?? `${folder}-websfm`)
  await mkdir(out, { recursive: true })

  const served = o.app ? null : await serve(await buildApp())
  const profile = await mkdtemp(join(tmpdir(), 'websfm-cli-'))
  let browser = null
  const t0 = Date.now()
  const stopped = () => browser?.close().catch(() => {})
  process.once('SIGINT', stopped)
  try {
    browser = await launch(profile, o)
    const page = browser.pages()[0] ?? (await browser.newPage())
    page.setDefaultTimeout(0)
    await page.addInitScript(
      ({ gpu, workers }) => {
        localStorage.setItem('browserWarningDismissed', 'true')
        localStorage.setItem('websfm.ui.openLastProject', 'false')
        if (!gpu) localStorage.setItem('websfm.compute.useGpu', 'false')
        if (workers) localStorage.setItem('websfm.compute.workerCount', String(workers))
        // Files come as downloads: a browser without a window answers a save dialog with "no".
        delete window.showSaveFilePicker
      },
      { gpu: o.gpu, workers: o.workers },
    )
    await page.goto(o.app ?? served.address)
    await page.waitForFunction(() => window.websfm, null, { timeout: 60_000 })
    if (!(await page.evaluate(() => !!window.websfm.newProject)))
      throw new Refused(`The WebSfM at ${o.app} is too old for the command line`)

    const call = async (what, name, ...args) => {
      const r = await page.evaluate(([name, args]) => window.websfm[name](...args), [name, args])
      if (!r.ok) throw new Refused(`${what}: ${r.reason}`)
      return r
    }
    const stopLog = followLog(page)
    const steps = []
    const savedPaths = []
    let failure = null
    let photos = 0
    let crs = o.crs
    try {
      // A page that has just opened still reads its list of projects.
      await page.waitForFunction(() => window.websfm.check('run_detect') !== undefined)
      await call('New project', 'newProject', { name: o.name ?? basename(folder), type: o.type, crs: o.crs })
      say(`${names.length} photos from ${folder}`)
      await page.evaluate(() => {
        const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'websfm-cli' })
        input.hidden = true
        document.body.append(input)
      })
      await page.locator('#websfm-cli').setInputFiles(names.map((n) => join(folder, n)))
      const added = await page.evaluate(() => window.websfm.addPhotos(document.querySelector('#websfm-cli').files))
      if (!added.ok) throw new Refused(`Photos: ${added.reason}`)
      photos = added.photos
      crs ??= added.crs

      if (calFiles) {
        if (!(await page.evaluate(() => !!window.websfm.importCalibration)))
          throw new Refused(`The WebSfM at ${o.app} is too old for --calibration`)
        await page.locator('#websfm-cli').setInputFiles(calFiles)
        const cal = await page.evaluate(() =>
          window.websfm.importCalibration(document.querySelector('#websfm-cli').files[0]),
        )
        if (!cal.ok) throw new Refused(`Calibration: ${cal.reason}`)
      }

      if (gcpFiles) {
        if (!(await page.evaluate(() => !!window.websfm.importGcps)))
          throw new Refused(`The WebSfM at ${o.app} is too old for --gcps`)
        await page.locator('#websfm-cli').setInputFiles(gcpFiles)
        const gcp = await page.evaluate(
          (gcpCrs) => window.websfm.importGcps(document.querySelector('#websfm-cli').files, { crs: gcpCrs }),
          o.gcpCrs,
        )
        if (!gcp.ok) throw new Refused(`GCPs: ${gcp.reason}`)
      }

      for (const step of o.run) {
        const r = await page.evaluate(([id, s]) => window.websfm.run(id, s), [step.id, step.settings])
        steps.push({
          step: r.console ?? step.id,
          ok: r.ok,
          seconds: r.seconds,
          ...(r.reason ? { reason: r.reason } : {}),
        })
        if (!r.ok) throw new Refused(`${r.console ?? step.id}: ${r.reason}`)
      }
      for (const { kind, format } of o.exports) {
        const paths = await captureDownload(
          page,
          `Export ${kind}`,
          () => call(`Export ${kind}`, 'exportResult', kind, { format }),
          null,
          out,
        )
        savedPaths.push(...paths)
      }
      if (o.save) {
        if (!(await page.evaluate(() => !!window.websfm.saveProject)))
          throw new Refused(`The WebSfM at ${o.app} is too old for --save`)
        const dest =
          typeof o.save === 'string' ? resolve(/\.websfm$/i.test(o.save) ? o.save : `${o.save}.websfm`) : null
        const paths = await captureDownload(
          page,
          'Save project',
          () => call('Save project', 'saveProject', {}),
          dest,
          out,
        )
        savedPaths.push(...paths)
      }
    } catch (err) {
      failure = err
    }
    const log = await stopLog()
    await writeFile(join(out, 'log.txt'), `${log.join('\n')}\n`)
    const summary = await page.evaluate(() => window.websfm.read('project_summary', {})).catch(() => null)
    if (summary?.ok) await writeFile(join(out, 'summary.txt'), `${summary.text}\n`)
    const { version } = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
    const files = savedPaths.map((p) => {
      const rel = relative(out, p)
      return rel && !rel.startsWith('..') ? rel : p
    })
    const record = {
      websfm: await page.evaluate(() => window.websfm.version).catch(() => version),
      photos,
      crs,
      steps,
      files,
      seconds: Math.round((Date.now() - t0) / 1000),
      ...(failure ? { failed: failure.message } : {}),
    }
    await writeFile(join(out, 'run.json'), `${JSON.stringify(record, null, 2)}\n`)
    if (failure) throw failure
    say(`Done in ${record.seconds.toLocaleString('en')} s: ${files.length} files in ${out}`)
    for (let i = 0; i < savedPaths.length; i++)
      say(`  ${files[i]}  ${((await stat(savedPaths[i])).size / 1e6).toFixed(1)} MB`)
  } finally {
    process.off('SIGINT', stopped)
    await browser?.close().catch(() => {})
    served?.close()
    await rm(profile, { recursive: true, force: true })
  }
}

const o = parseCli(process.argv.slice(2))
if (o.error) {
  console.error(o.error)
  process.exit(2)
}
if (o.help) {
  const word = o.help.match(/^help\s*(\S*)$/)?.[1]
  if (word === undefined) say(o.help)
  else if (!word) say(`Steps: ${RUN_STAGE_NAMES.join(' ')}\n--run "help <step>" lists a step's settings`)
  else say(runStageHelp(word)?.join('\n') ?? `No step "${word}". Steps: ${RUN_STAGE_NAMES.join(' ')}`)
  process.exit(0)
}
run(o).catch((err) => {
  console.error(err instanceof Refused ? err.message : err)
  process.exitCode = 1
})
