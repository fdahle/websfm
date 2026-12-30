// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The notice at the top of every source file, so a file copied into another project still says
// where it comes from and under which license. `npm run notices` adds it where it is missing;
// file-notices.test.js fails on a file without it.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))

const LINES = [
  'Part of WebSfM, https://github.com/fdahle/websfm',
  'Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT',
]

// Written by others or by a tool: these files say themselves what they are
// (THIRD_PARTY.md ▸ Code taken into WebSfM's source).
const NOT_OURS = [
  'src/wasm/',
  'crates/mesh/vendor/',
  'src/core/sfm/tags/tag36h11.js',
  'src/core/sfm/tags/aruco.js',
  'src/core/radiometry/micasense.js',
  'src/core/ocr/dictEn.js',
]

const slashes = LINES.map((l) => `// ${l}`).join('\n')
const hashes = LINES.map((l) => `# ${l}`).join('\n')
const NOTICE = {
  ...Object.fromEntries(['js', 'mjs', 'cjs', 'ts', 'rs', 'wgsl'].map((ext) => [ext, slashes])),
  ...Object.fromEntries(['py', 'sh'].map((ext) => [ext, hashes])),
  css: `/* ${LINES.join('\n   ')} */`,
  vue: `<!-- ${LINES.join('\n     ')} -->`,
}

/** The notice for `path`, or null when the file has none (another type, or not WebSfM's own). */
export function noticeFor(path) {
  if (NOT_OURS.some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p))) return null
  return NOTICE[path.split('.').pop()] ?? null
}

const START = /^(#!.*\n)?/

/** Whether `text` starts with `notice` (after a `#!` line). */
export const hasNotice = (text, notice) => text.replace(/\r\n/g, '\n').replace(START, '').startsWith(`${notice}\n`)

/** `text` with `notice` at its top (after a `#!` line), once. */
export function withNotice(text, notice) {
  if (hasNotice(text, notice)) return text
  return text.replace(START, (shebang) => `${shebang}${notice}\n\n`)
}

/** The repository's source files that carry a notice: [{ path, notice }]. */
export function noticedFiles(root = ROOT) {
  return execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1e8 })
    .split('\n')
    .filter((path) => path && existsSync(join(root, path)))
    .map((path) => ({ path, notice: noticeFor(path) }))
    .filter((f) => f.notice)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let added = 0
  for (const { path, notice } of noticedFiles()) {
    const text = readFileSync(join(ROOT, path), 'utf8')
    const next = withNotice(text, notice)
    if (next === text) continue
    writeFileSync(join(ROOT, path), next)
    added++
  }
  console.log(added ? `Added the notice to ${added} files` : 'Every source file has its notice')
}
