// The package as someone else gets it: packed, installed into an empty project and used
// from there, in Node, in a browser through Vite (its build and its development server, set
// up as the README says) and in a browser with no bundler,
// with and without the cross-origin isolation the solver's threads need. Every way must give
// the same model, bit for bit. `npm run test:core`; needs Playwright's Chromium
// (`--node` leaves the browsers out, `--all` adds Firefox and WebKit).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { drawRoom } from './room.js'

const pkg = resolve(fileURLToPath(new URL('..', import.meta.url)))
const root = resolve(pkg, '../..')
const withBrowser = !process.argv.includes('--node')
const otherBrowsers = process.argv.includes('--all') ? ['firefox', 'webkit'] : []
const dir = await mkdtemp(join(tmpdir(), 'websfm-core-'))
const run = (cmd, args, cwd = dir) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

// What each of them runs: the photos' pixels to a model, summed up as text.
const SOLVE = `
import { detect, match, reconstruct } from 'websfm-core'
import { colmapFiles } from 'websfm-core/colmap'
import { createGpuMatcher } from 'websfm-core/gpu'
export async function solve(photos, gpu = false) {
  const log = []
  const matcher = gpu ? await createGpuMatcher({ onLog: (e) => log.push(e.message) }) : { match }
  const images = []
  for (const p of photos) images.push({ id: p.id, features: await detect(p, { maxKeypoints: 1200 }) })
  const pairs = []
  for (let i = 0; i < images.length; i++)
    for (let j = i + 1; j < images.length; j++)
      pairs.push({ a: images[i].id, b: images[j].id, ...(await matcher.match(images[i].features, images[j].features, { quickReject: gpu })) })
  if (gpu && matcher?.backend !== 'gpu') throw new Error('not matched on the GPU: ' + log.join('; '))
  matcher.close?.()
  const model = await reconstruct({ images, pairs }, { onProgress: () => {}, onLog: () => {} })
  return colmapFiles(model, { format: 'txt' })
}
`
const TYPES = `
import { detect, match, reconstruct, type Features, type Reconstruction } from 'websfm-core'
import { colmapFiles } from 'websfm-core/colmap'
import { createGpuMatcher } from 'websfm-core/gpu'
export async function solve(photos: ImageData[]): Promise<Uint8Array> {
  const features: Features[] = await Promise.all(photos.map((p) => detect(p, { maxKeypoints: 1000 })))
  const pair = await match(features[0], features[1], { cameraA: { focal: 900, lens: { model: 'brown', k1: 0.1 } } })
  const matcher = await createGpuMatcher()
  if (matcher) console.log(matcher.adapter, (await matcher.match(features[0], features[1])).inliers)
  const model: Reconstruction = await reconstruct(
    { images: features.map((f, id) => ({ id, features: f })), pairs: [{ a: 0, b: 1, ...pair }] },
    { onProgress: ({ fraction }) => console.log(fraction.toFixed(2)) },
  )
  // @ts-expect-error a camera has no "focalLength"
  void reconstruct({ images: [{ id: 1, features: features[0], camera: { focalLength: 3 } }], pairs: [] })
  const text: string = colmapFiles(model, { format: 'txt' })['cameras.txt']
  return text ? colmapFiles(model)['cameras.bin'] : new Uint8Array()
}
`
const WORKER = `
import { solve } from './solve.js'
onmessage = async ({ data }) => {
  try {
    const list = await (await fetch('/photos.json')).json()
    const photos = await Promise.all(list.map(async (p) =>
      ({ ...p, data: new Uint8ClampedArray(await (await fetch('/' + p.file)).arrayBuffer()) })))
    postMessage({ files: await solve(photos, data.gpu) })
  } catch (err) { postMessage({ error: String(err.stack ?? err) }) }
}
`
const PAGE = `
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
window.result = new Promise((done) => { worker.onmessage = (e) => done(e.data) })
worker.onerror = (e) => console.error(e.message)
worker.postMessage({ gpu: location.search === '?gpu' })
`
const digest = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16)

// Each camera's rotation (as a quaternion) and translation, by name.
const posesOf = (files) =>
  new Map(
    files['images.txt']
      .split('\n')
      .map((l) => l.split(' '))
      .filter((f) => f.length === 10 && f[9].startsWith('room-'))
      .map((f) => [f[9], f.slice(1, 8).map(Number)]),
  )

// Firefox and Safari round Math.sin and its like differently from Chrome and Node, so their
// model is the same only to the solver's own precision.
function checkClose(name, files, reference) {
  const want = posesOf(reference)
  let worst = 0
  for (const [id, pose] of posesOf(files))
    pose.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - want.get(id)[i]))))
  if (posesOf(files).size !== 5 || !(worst < 1e-3)) throw new Error(`${name}: poses ${worst} from those in Node`)
  console.log(`${name}: 5 cameras, poses within ${worst.toExponential(0)} of those in Node`)
}

function check(name, files, wanted) {
  const cameras = files['images.txt'].split('\n').filter((l) => l.endsWith('jpg') || /room-\d$/.test(l)).length
  const got = digest(files)
  if (cameras !== 5) throw new Error(`${name}: ${cameras} of 5 cameras`)
  if (wanted && got !== wanted) throw new Error(`${name}: model ${got}, not ${wanted} as in Node`)
  console.log(`${name}: 5 cameras, model ${got}`)
  return got
}

async function browser(wanted, reference) {
  const vite = await import('vite')
  const playwright = await import('@playwright/test')
  await writeFile(join(dir, 'index.html'), '<!doctype html><script type="module" src="./page.js"></script>')
  await vite.build({
    root: dir,
    base: '/bundled/',
    logLevel: 'warn',
    worker: { format: 'es' },
    build: { outDir: 'bundled' },
  })
  // No bundler: the package's files as they are, its name resolved by hand (a worker has no import map).
  await mkdir(join(dir, 'plain'))
  await cp(join(dir, 'node_modules/websfm-core/dist'), join(dir, 'plain/websfm-core'), { recursive: true })
  const plain = SOLVE.replace("'websfm-core'", "'./websfm-core/index.js'").replace(
    /'websfm-core\/(\w+)'/g,
    "'./websfm-core/$1.js'",
  )
  await writeFile(join(dir, 'plain/solve.js'), plain)
  for (const f of ['worker.js', 'page.js', 'index.html']) await cp(join(dir, f), join(dir, 'plain', f))

  const served = new Set()
  let isolated = true
  const TYPE = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.wasm': 'application/wasm',
    '.json': 'application/json',
  }
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    try {
      const file = resolve(dir, `.${path.endsWith('/') ? `${path}index.html` : path}`)
      if (!file.startsWith(dir)) throw new Error('outside')
      const body = await readFile(file)
      served.add(path)
      res.writeHead(200, {
        'Content-Type': TYPE[extname(file)] ?? 'application/octet-stream',
        ...(isolated
          ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
          : {}),
      })
      res.end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  const own = `http://127.0.0.1:${server.address().port}`
  const dev = await vite.createServer({
    root: dir,
    configFile: false,
    logLevel: 'warn',
    cacheDir: join(dir, '.vite'),
    optimizeDeps: { exclude: ['websfm-core'] },
    worker: { format: 'es' },
    server: {
      host: '127.0.0.1',
      port: 0,
      headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
    },
  })
  dev.middlewares.use((req, _res, next) => (served.add(req.url), next()))
  dev.middlewares.stack.unshift(dev.middlewares.stack.pop())
  await dev.listen()
  // WebGPU in software, which every machine has.
  const chrome = await playwright.chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'],
  })
  const others = []
  try {
    for (const name of otherBrowsers) others.push([name, await playwright[name].launch()])
    for (const [name, url, threads, engine = chrome] of [
      ['Browser, Vite build, threads', `${own}/bundled/`, true],
      ['Browser, Vite development server, threads', dev.resolvedUrls.local[0], true],
      ['Browser, no bundler, threads', `${own}/plain/`, true],
      ['Browser, no bundler, one thread', `${own}/plain/`, false],
      ['Browser, Vite build, matched on the GPU', `${own}/bundled/?gpu`, true],
      ...others.map(([name, b]) => [`${name}, Vite build, threads`, `${own}/bundled/`, true, b]),
      ...others.map(([name, b]) => [`${name}, no bundler, one thread`, `${own}/plain/`, false, b]),
    ]) {
      isolated = threads
      served.clear()
      const page = await (await engine.newContext()).newPage()
      const problems = []
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()))
      page.on('pageerror', (e) => problems.push(e.message))
      await page.goto(url)
      const result = await page.evaluate(() =>
        Promise.race([
          window.result,
          new Promise((r) => setTimeout(() => r({ error: 'no answer in 2 min' }), 120_000)),
        ]),
      )
      if (result.error) throw new Error(`${name}: ${result.error}\n${problems.join('\n')}`)
      if (engine === chrome) check(name, result.files, wanted)
      else checkClose(name, result.files, reference)
      // The threaded build starts only with isolation, and then its helper has to be there.
      const helper = [...served].some((p) => /workerHelpers/.test(p))
      if (helper !== threads)
        throw new Error(`${name}: the threads ${helper ? 'started' : 'did not start'}\n${problems.join('\n')}`)
      const real = problems.filter((p) => !/favicon|404/.test(p))
      if (real.length) throw new Error(`${name}: ${real.join('\n')}`)
      await page.close()
    }
  } finally {
    await Promise.all([chrome, ...others.map(([, b]) => b)].map((b) => b.close()))
    server.close()
    await dev.close()
  }
}

try {
  const [{ filename, size, files }] = JSON.parse(
    run('npm', ['pack', '--json', '--silent', '--pack-destination', dir], pkg),
  )
  console.log(`${filename}: ${files.length} files, ${(size / 1e6).toFixed(2)} MB packed`)
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }))
  run('npm', ['install', '--offline', '--no-audit', '--no-fund', '--silent', `./${filename}`])

  const photos = drawRoom(5)
  await Promise.all(photos.map((p) => writeFile(join(dir, `${p.id}.rgba`), p.data)))
  const list = photos.map(({ id, width, height }) => ({ id, width, height, file: `${id}.rgba` }))
  await writeFile(join(dir, 'photos.json'), JSON.stringify(list))
  await writeFile(join(dir, 'solve.js'), SOLVE)
  await writeFile(join(dir, 'worker.js'), WORKER)
  await writeFile(join(dir, 'page.js'), PAGE)
  await writeFile(
    join(dir, 'node.js'),
    `import { readFileSync } from 'node:fs'
import { solve } from './solve.js'
const list = JSON.parse(readFileSync('photos.json', 'utf8'))
const files = await solve(list.map((p) => ({ ...p, data: new Uint8Array(readFileSync(p.file)) })))
process.stdout.write(JSON.stringify(files))`,
  )
  const reference = JSON.parse(run(process.execPath, ['node.js']))
  const wanted = check('Node', reference)

  await writeFile(join(dir, 'types.ts'), TYPES)
  const options = '--noEmit --strict --target es2022 --module esnext --moduleResolution bundler --lib es2022,dom'
  run(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), ...options.split(' '), 'types.ts'])
  console.log('Types: a TypeScript project compiles against them')
  if (withBrowser) await browser(wanted, reference)
} finally {
  await rm(dir, { recursive: true, force: true })
}
