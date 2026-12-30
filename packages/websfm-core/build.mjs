// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Builds the websfm-core package into dist/ from the app's own modules (src/core/) and
// WebAssembly (src/wasm/): the entries (package.json ▸ exports) with the chunks they
// share, the WebAssembly beside them, the types and the licenses. `npm run build:core` in the repository.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { INCLUDED } from '../../src/core/help/licenses.js'
import { buildNotices, packageEntry, packageOfModuleId } from '../../scripts/licenses/notices.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const wasmDir = join(root, 'src/wasm')
// The build tool Vite brings with it.
const esbuild = createRequire(createRequire(join(root, 'package.json')).resolve('vite'))('esbuild')

const MODULES = ['detection', 'matching', 'reconstruction', 'reconstruction-mt', 'mesh', 'mesh-64']
const CRATES = ['sift', 'matching', 'reconstruction', 'mesh']
// Entries of core/help/licenses.js whose code is in these modules.
const HAND_TAKEN = ['JAMA', 'MAGSAC++']

// The npm packages whose code may go into the package (small, without dependencies outside
// this list, their licenses in its notices). It has no dependencies to install.
const BUNDLED = ['delaunator', 'robust-predicates']

// What a user imports: websfm-core, and websfm-core/<name> for the others.
const ENTRIES = ['index', 'colmap', 'gpu', 'dense', 'products', 'tools', 'formats', 'learned', 'film']
// Entries that need WebAssembly in Node which the others do not.
const NODE_ALSO = { products: ['node-mesh'] }

// The app reads GeoTIFFs with the npm package geotiff; here only the package's own files are
// read back, by a small reader in its place.
// ONNX Runtime is the caller's (learned.js).
const REPLACED = { 'geotiff': join(here, 'src/ownTiff.js'), 'onnxruntime-web/webgpu': join(here, 'src/noOrt.js') }

/**
 * Bundles the entries as ES modules; the WebAssembly glue stays outside, in ./wasm/.
 * → the folders of the npm packages in them.
 */
async function bundle(dist) {
  const { metafile } = await esbuild.build({
    absWorkingDir: root,
    entryPoints: [...ENTRIES, 'node', ...Object.values(NODE_ALSO).flat()].map((name) =>
      join(here, 'src', `${name}.js`),
    ),
    outdir: dist,
    entryNames: '[name]',
    chunkNames: 'shared-[hash]',
    bundle: true,
    splitting: true,
    format: 'esm',
    target: 'es2022',
    platform: 'neutral',
    metafile: true,
    logLevel: 'warning',
    // Each file says where it comes from; `/*!` keeps it through another project's minifier.
    banner: {
      js: '/*! websfm-core, part of WebSfM (https://github.com/fdahle/websfm). Copyright (c) 2026 Felix Dahle. MIT License. */',
    },
    external: ['node:*'],
    plugins: [
      {
        name: 'wasm-beside-the-code',
        setup(b) {
          for (const [name, path] of Object.entries(REPLACED))
            b.onResolve({ filter: new RegExp(`^${name}$`) }, () => ({ path }))
          b.onResolve({ filter: /\/wasm\/[\w-]+\/[\w-]+\.js$/ }, (a) => {
            const path = relative(wasmDir, resolve(a.resolveDir, a.path)).replace(/\\/g, '/')
            if (!MODULES.includes(path.split('/')[0]))
              throw new Error(`${a.importer} needs ${path}, not in the package`)
            return { path: `./wasm/${path}`, external: true }
          })
          // Vite's `?raw`: a WebGPU shader as text.
          b.onResolve({ filter: /\.wgsl\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.slice(0, -4)) }))
          b.onLoad({ filter: /\.wgsl$/ }, async (a) => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' }))
        },
      },
    ],
  })
  // A module that starts to need another npm package stops the build.
  const npm = new Map(
    Object.keys(metafile.inputs)
      .filter((f) => f.includes('node_modules/'))
      .map((f) => packageOfModuleId(join(root, f)))
      .map(({ name, dir }) => [name, dir]),
  )
  const foreign = [...npm.keys()].filter((name) => !BUNDLED.includes(name))
  if (foreign.length) throw new Error(`The package would bundle npm code: ${foreign.join(', ')}`)
  // In Node an entry waits for the WebAssembly to be read from disk.
  await mkdir(join(dist, 'node'))
  await Promise.all(
    ENTRIES.map((name) => {
      const first = ['node', ...(NODE_ALSO[name] ?? [])].map((file) => `import '../${file}.js'\n`)
      return writeFile(join(dist, 'node', `${name}.js`), `${first.join('')}export * from '../${name}.js'\n`)
    }),
  )
  return [...npm.values()]
}

async function copyWasm(dist) {
  for (const name of MODULES) {
    const to = join(dist, 'wasm', name)
    await cp(join(wasmDir, name), to, {
      recursive: true,
      filter: (f) => !/(package\.json|\.gitignore|_bg\.wasm\.d\.ts)$/.test(f),
    })
  }
  // The threads' helper imports the folder it is in, which only a bundler resolves; the
  // file's own name works without one too.
  const snippets = join(dist, 'wasm/reconstruction-mt/snippets')
  for (const dir of await readdir(snippets)) {
    const file = join(snippets, dir, 'src/workerHelpers.js')
    const code = await readFile(file, 'utf8')
    if (!code.includes("import('../../..')")) throw new Error(`${file} no longer imports '../../..'`)
    await writeFile(file, code.replace("import('../../..')", "import('../../../reconstruction.js')"))
  }
}

/** The crates `names` are built from, by name, out of Cargo.lock. */
async function cratesOf(names) {
  const lock = await readFile(join(root, 'crates/Cargo.lock'), 'utf8')
  const deps = new Map()
  for (const block of lock.split('[[package]]').slice(1)) {
    const name = /^name = "(.+)"$/m.exec(block)[1]
    const list = /^dependencies = \[([\s\S]*?)^\]/m.exec(block)?.[1] ?? ''
    const own = [...list.matchAll(/^ "([^" ]+)/gm)].map((m) => m[1])
    deps.set(name, [...(deps.get(name) ?? []), ...own])
  }
  const found = new Set()
  const visit = (name) => {
    if (!deps.has(name)) throw new Error(`Cargo.lock has no crate ${name}`)
    if (found.has(name)) return
    found.add(name)
    for (const d of deps.get(name)) visit(d)
  }
  names.forEach(visit)
  return found
}

async function writeNotices(dist, packageDirs) {
  const { crates, texts } = JSON.parse(await readFile(join(wasmDir, 'third-party.json'), 'utf8'))
  const wanted = await cratesOf(CRATES)
  const hand = INCLUDED.flatMap((g) => g.items).filter((it) => HAND_TAKEN.includes(it.name))
  if (hand.length !== HAND_TAKEN.length) throw new Error('core/help/licenses.js no longer names all of HAND_TAKEN')
  const { txt } = buildNotices(
    [
      {
        group: 'Code in websfm-core’s own source',
        items: await Promise.all(
          hand.map(async ({ textFiles = [], ...it }) => ({
            ...it,
            texts: await Promise.all(
              textFiles.map(async (file) => ({ file, text: await readFile(join(root, file), 'utf8') })),
            ),
          })),
        ),
      },
      {
        group: 'npm packages (bundled)',
        items: packageDirs.map((dir) => packageEntry(dir, { root })),
      },
      {
        group: 'Rust crates (in the WebAssembly modules)',
        items: crates
          .filter((c) => c.name === 'Rust standard library' || wanted.has(c.name))
          .map(({ authors: _a, vendored: _v, texts: refs, ...c }) => ({
            ...c,
            texts: refs.map(({ file, id }) => ({ file, text: texts[id] })),
          })),
      },
    ],
    { title: 'Third-party software in websfm-core' },
  )
  await writeFile(join(dist, 'THIRD_PARTY_NOTICES.txt'), txt)
  await cp(join(root, 'LICENSE'), join(dist, 'LICENSE'))
}

export async function build(dist = join(here, 'dist')) {
  await rm(dist, { recursive: true, force: true })
  await mkdir(dist, { recursive: true })
  await Promise.all([
    bundle(dist).then((packageDirs) => writeNotices(dist, packageDirs)),
    copyWasm(dist),
    ...ENTRIES.map((name) => cp(join(here, 'src', `${name}.d.ts`), join(dist, `${name}.d.ts`))),
  ])
  return dist
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = await build()
  // On stderr: `npm pack --json` prints its result on stdout, and npm 10 lets this through.
  console.error(`websfm-core built into ${relative(process.cwd(), dist) || dist}`)
}
