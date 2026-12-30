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
import { basename, extname, join, resolve, sep } from 'node:path'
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

async function run(o) {
  const folder = resolve(o.photos)
  const names = (await readdir(folder).catch(() => null))?.filter((n) => PHOTO.test(n)).sort()
  if (!names) throw new Refused(`There is no folder ${folder}`)
  if (!names.length) throw new Refused(`No photos in ${folder} (folders inside it are not read)`)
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
    const files = []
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
        const got = []
        const keep = (d) => got.push(d.saveAs(join(out, d.suggestedFilename())).then(() => d.suggestedFilename()))
        page.on('download', keep)
        await call(`Export ${kind}`, 'exportResult', kind, { format })
        // The link is clicked before the call returns; its download starts just after.
        for (let i = 0; !got.length && i < 100; i++) await new Promise((r) => setTimeout(r, 100))
        await new Promise((r) => setTimeout(r, 300))
        page.off('download', keep)
        const saved = await Promise.all(got)
        if (!saved.length) throw new Refused(`Export ${kind}: no file came`)
        files.push(...saved)
      }
    } catch (err) {
      failure = err
    }
    const log = await stopLog()
    await writeFile(join(out, 'log.txt'), `${log.join('\n')}\n`)
    const summary = await page.evaluate(() => window.websfm.read('project_summary', {})).catch(() => null)
    if (summary?.ok) await writeFile(join(out, 'summary.txt'), `${summary.text}\n`)
    const { version } = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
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
    for (const f of files) say(`  ${f}  ${((await stat(join(out, f))).size / 1e6).toFixed(1)} MB`)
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
