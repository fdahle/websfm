// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The scripts run in plain Node (CI's test:wasm and interop, the bench, the release
// tools), which cannot load what only Vite resolves: an import with a query
// (`?url`, `?raw`, `?worker`, `?inline`) or a top-level `import.meta.glob` /
// `import.meta.env.X`. vitest resolves both, so a core module that gains one passes
// `npm run check` and breaks the scripts that load it. This test follows each script's
// imports through src/ and fails with the chain that reaches one.
//
// It reads the files without running them. It checks every import's specifier and
// follows the relative ones, a script's literal `import('…')` included (the scripts
// load src/ that way too); a dynamic import inside src/ is skipped, because it runs
// only when called. A computed import path or a package's own files are not seen.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rel = (f) => relative(root, f)

const VITE_QUERY = /\?(url|raw|worker|sharedworker|inline)\b/
// A statement at the top level (no indentation) that Node cannot evaluate.
const VITE_TOP_LEVEL = /^(?!\s|\/\/|\*).*import\.meta\.(glob\s*\(|env\.)/m

const STATIC = /^\s*(?:import|export)\s[^;]*?\sfrom\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm
const DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function scriptFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...scriptFiles(p))
    else if (/\.m?js$/.test(name) && !/\.test\.m?js$/.test(name)) out.push(p)
  }
  return out
}

function resolveRelative(from, spec) {
  const p = resolve(dirname(from), spec.replace(/\?.*$/, ''))
  if (existsSync(p) && statSync(p).isFile()) return p
  for (const ext of ['.js', '.mjs', '/index.js']) if (existsSync(p + ext)) return p + ext
  return null
}

// The imports of one file: [{ spec, dynamic }], packages' too (`pkg/file.json?url`).
function importsOf(file) {
  const src = readFileSync(file, 'utf8')
  const imports = []
  for (const m of src.matchAll(STATIC)) imports.push({ spec: m[1] ?? m[2], dynamic: false })
  for (const m of src.matchAll(DYNAMIC)) imports.push({ spec: m[1], dynamic: true })
  return { src, imports }
}

// Every Vite-only construct the script reaches, each with the import chain to it.
function viteOnlyReachedFrom(script) {
  const problems = []
  const parent = new Map([[script, null]])
  const chain = (f) => {
    const path = []
    for (let c = f; c; c = parent.get(c)) path.unshift(rel(c))
    return path.join(' → ')
  }
  const queue = [script]
  while (queue.length) {
    const file = queue.shift()
    const isScript = file === script
    const { src, imports } = importsOf(file)
    if (!isScript && VITE_TOP_LEVEL.test(src)) {
      problems.push(`${chain(file)}: top-level import.meta.${src.match(VITE_TOP_LEVEL)[1].replace(/\s*\($|\.$/, '')}`)
    }
    for (const { spec, dynamic } of imports) {
      // A dynamic import in src/ runs only when called: follow the script's own.
      if (dynamic && !isScript) continue
      if (VITE_QUERY.test(spec)) {
        problems.push(`${chain(file)}: imports '${spec}'`)
        continue
      }
      if (!spec.startsWith('.')) continue
      const target = resolveRelative(file, spec)
      if (target && !target.includes('node_modules') && !parent.has(target)) {
        parent.set(target, file)
        queue.push(target)
      }
    }
  }
  return problems
}

describe('scripts that run in plain Node', () => {
  const scripts = scriptFiles(join(root, 'scripts'))

  it('finds the scripts', () => {
    expect(scripts.map(rel)).toContain('scripts/check-laz-wasm.mjs')
    expect(scripts.map(rel)).toContain('scripts/interop/make-exports.mjs')
  })

  it('reach no import only Vite resolves', () => {
    const problems = [...new Set(scripts.flatMap(viteOnlyReachedFrom))]
    expect(problems).toEqual([])
  })
})
