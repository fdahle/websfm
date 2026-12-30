// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Cut a release: move CHANGELOG.md's [Unreleased] entries under a new version with
// today's date, set that version in package.json (and package-lock.json) and in
// CITATION.cff, commit those files and tag the commit `v<version>`. Nothing is pushed. Run it for every
// release of websfm.app (docs/development.md ▸ Releases), so the version
// in About and the dates in Help ▸ What's New match what is live. Pushing the tag
// deploys websfm.app (.github/workflows/verify.yml ▸ deploy).
//
//   npm run release                 # 0.4.0 → 0.5.0
//   npm run release -- patch        # 0.4.0 → 0.4.1  (also: major, or an exact 1.0.0)
//   npm run release -- --dry-run    # show what would happen, change nothing
//
// It first lists the feat / fix / perf commits since the last tag, as a checklist:
// a user-visible change among them without a changelog entry should get one first.
// Then the hand-written documents, each with how often it changed since that tag: read
// them against the new version's CHANGELOG section before the tag (a script cannot tell
// whether prose is still true). The dry run is for both lists.
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { bumpVersion, cutRelease, stampCitation } from '../src/core/help/changelog.js'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const kind = args.find((a) => !a.startsWith('-')) ?? 'minor'

const root = new URL('../', import.meta.url)
const FILES = ['CHANGELOG.md', 'package.json', 'package-lock.json', 'CITATION.cff']
// The documents written by hand that describe the app or the code. Left out: the generated
// ones (docs/features.md, README's results table), the record (CHANGELOG.md,
// docs/BENCHMARKS.md) and the notes for agents (AGENTS.md, CLAUDE.md).
const DOCS = [
  'README.md',
  'ARCHITECTURE.md',
  'CONTRIBUTING.md',
  'THIRD_PARTY.md',
  'SECURITY.md',
  'docs/METHODS.md',
  'docs/conventions.md',
  'docs/deployment.md',
  'docs/development.md',
  'docs/project-format.md',
  'docs/terms.md',
]
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trimEnd()

function fail(message) {
  console.error(`release: ${message}`)
  process.exit(1)
}

// Anything else is refused: an ignored `--help` cut a real release once.
const unknown = args.filter((a) => a !== '--dry-run' && a !== kind)
if (unknown.length)
  fail(`unknown argument ${unknown.join(' ')}. Usage: npm run release -- [minor|patch|major|x.y.z] [--dry-run]`)

// Only the release files must be clean; other work in progress may stay uncommitted.
const dirty = git('status', '--porcelain', '--', ...FILES)
if (dirty) fail(`commit or stash these first:\n${dirty}`)

const pkgUrl = new URL('package.json', root)
const pkg = JSON.parse(await readFile(pkgUrl, 'utf8'))
const version = bumpVersion(pkg.version, kind)
const date = new Date().toISOString().slice(0, 10)
const tag = `v${version}`
if (git('tag', '--list', tag)) fail(`tag ${tag} already exists`)

const changelogUrl = new URL('CHANGELOG.md', root)
const changelog = cutRelease(await readFile(changelogUrl, 'utf8'), version, date)
const citationUrl = new URL('CITATION.cff', root)
const citation = stampCitation(await readFile(citationUrl, 'utf8'), version, date)

let since = ''
try {
  since = git('describe', '--tags', '--abbrev=0', '--match', 'v*')
} catch {
  // no release tag yet: list nothing rather than the whole history
}
if (since) {
  const log = git('log', `${since}..HEAD`, '--format=%h %s', '-E', '--grep', '^(feat|fix|perf)(\\(|!|:)')
  console.log(`feat / fix / perf commits since ${since}: is each one in the changelog, if a user would notice it?`)
  console.log(log ? log.replace(/^/gm, '  ') : '  (none)')
  console.log()

  console.log(`Documents to read against this release's CHANGELOG section (docs/development.md ▸ Releases):`)
  const width = Math.max(...DOCS.map((d) => d.length))
  for (const doc of DOCS) {
    const n = git('rev-list', '--count', `${since}..HEAD`, '--', doc)
    const last = git('log', '-1', '--format=%cs', '--', doc)
    const changed = n === '0' ? `not changed since ${since}` : `${n} commit${n === '1' ? '' : 's'} since ${since}`
    console.log(`  ${doc.padEnd(width)}  last changed ${last}, ${changed}`)
  }
  console.log()
}

console.log(`${pkg.version} → ${version} (${date}), tag ${tag}`)
if (dryRun) {
  console.log('Dry run: nothing changed.')
  process.exit(0)
}

await writeFile(changelogUrl, changelog)
await writeFile(citationUrl, citation)
pkg.version = version
await writeFile(pkgUrl, `${JSON.stringify(pkg, null, 2)}\n`)
const lockUrl = new URL('package-lock.json', root)
const lock = JSON.parse(await readFile(lockUrl, 'utf8'))
lock.version = version
if (lock.packages?.['']) lock.packages[''].version = version
await writeFile(lockUrl, `${JSON.stringify(lock, null, 2)}\n`)

git('commit', '--quiet', '-m', `release: ${tag}`, '--', ...FILES)
git('tag', '-a', tag, '-m', `WebSfM ${version}`)
console.log(`Committed and tagged ${tag}. Push with: git push && git push origin ${tag}`)
console.log('Pushing the tag deploys websfm.app (GitHub Actions ▸ deploy).')
