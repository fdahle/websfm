// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Project settings ▸ Project storage ▸ Check files: a project's files held against what
// its documents say.
// Pure: it takes a listing of the project folder and the documents read from it, and
// returns what it found, each finding with what may be done about it, and the rows the
// user reads (checkRows). The composable (composables/useProjectCheck.js) gathers the input and carries out the repairs.
//
// What it finds:
//   - a document's binary part that is missing or cut short (the data it holds is lost:
//     the finding says which step makes it again; no repair);
//   - a photo the project lists whose original is not in the folder (no repair);
//   - depth maps the index lists without their files (repair: leave them out of the
//     index, so Depth Maps makes them again);
//   - files nothing refers to: binary parts no document names, depth planes of maps no
//     index lists, a stage's staged planes with no run left to promote them, and per-photo
//     files (keypoints, descriptors, masks, previews, originals) of photos no longer in
//     the project (repair: remove them).
// A file younger than ORPHAN_MIN_AGE_MS is never taken for a left-over: a save in another
// tab writes its parts before the document that names them.
import { msg } from './i18n/msg.js'

export const ORPHAN_MIN_AGE_MS = 10 * 60 * 1000

const UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
// The folders that hold one or more files per photo, named by its uuid.
const PER_PHOTO_DIRS = ['images', 'images-derived', 'keypoints', 'keypoint_colors', 'descriptors', 'masks']
// A depth map's planes: the three every map has, and its normals when the index says so.
const DEPTH_PLANES = ['depth', 'cost', 'rgb']
// What makes a document's data again, by its folder (a key of projectCheck.redo).
const REDO = { reconstruction: 'reconstruction', matches: 'matches', products: 'products', depthmaps: 'depth' }

// The folders whose data has a name of its own (a key of projectCheck.what).
const WHAT = new Set(['reconstruction', 'matches', 'products'])

const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1)
const join = (dir, name) => (dir ? `${dir}/${name}` : name)

/**
 * @param {object} input
 * @param {{ path: string, bytes: number, modified?: number }[]} input.files  every file
 *   of the project folder, '/'-joined paths relative to it
 * @param {Record<string, object>} input.docs  the documents with binary parts, by path
 *   (their parsed JSON, `binaryFiles` among it)
 * @param {string[]} input.imageUuids  the photos project.json lists
 * @param {object|null} input.depthIndex  depthmaps/index.json, or null
 * @param {string[]} [input.journals]  the stages with a run journal (internal/runs/ or runs/)
 * @param {string[]} [input.unreadable]  documents that are there but could not be read now
 *   (project.json, depthmaps/index.json; a `docs` entry that is null counts too): what
 *   they would name is unknown, so nothing that depends on them is offered for removal
 * @param {number} input.now  the time of the listing (ms)
 * @returns {{ findings: object[], files: number, bytes: number }}
 */
export function checkProject({ files, docs, imageUuids, depthIndex, journals = [], unreadable = [], now }) {
  const byPath = new Map(files.map((f) => [f.path, f]))
  const old = (f) => !(Number.isFinite(f.modified) && now - f.modified < ORPHAN_MIN_AGE_MS)
  const findings = []
  const sum = (list) => list.reduce((n, f) => n + (f.bytes ?? 0), 0)
  const orphan = (kind, list) => {
    if (list.length)
      findings.push({
        kind,
        level: 'info',
        fix: 'remove',
        paths: list.map((f) => f.path),
        bytes: sum(list),
      })
  }

  // A document there but unreadable (a sync client holding it, a broken write) names
  // nothing: what depends on it is not left over, it is unknown.
  const unread = new Set([...unreadable, ...Object.keys(docs).filter((p) => docs[p] == null)])
  if (unread.size)
    findings.push({
      kind: 'unreadable',
      level: 'error',
      fix: null,
      paths: [...unread],
      bytes: 0,
      message: msg('projectCheck.found.unreadable', { n: unread.size, doc: [...unread][0] }),
    })

  // ── Documents and their binary parts ──
  const named = new Set()
  for (const [path, doc] of Object.entries(docs)) {
    const dir = dirOf(path)
    const missing = []
    for (const [key, file] of Object.entries(doc?.binaryFiles ?? {})) {
      if (!file?.name || /[/\\]/.test(file.name)) continue
      // The model's parts may still sit at the folder's top (docs/project-format.md).
      const at = [join(dir, file.name), ...(dir === 'reconstruction' ? [file.name] : [])]
      at.forEach((p) => named.add(p))
      const found = at.map((p) => byPath.get(p)).find(Boolean)
      if (!found || (Number.isSafeInteger(file.bytes) && found.bytes !== file.bytes)) missing.push(key)
    }
    if (missing.length)
      findings.push({
        kind: 'missingPart',
        level: 'error',
        fix: null,
        paths: [path],
        bytes: 0,
        message: msg('projectCheck.found.missingPart', {
          what: msg(`projectCheck.what.${WHAT.has(dir.split('/')[0]) ? dir.split('/')[0] : 'other'}`),
          name: typeof doc?.name === 'string' && doc.name ? doc.name : 'none',
          n: missing.length,
          redo: msg(`projectCheck.redo.${REDO[dir.split('/')[0]] ?? 'other'}`),
        }),
      })
  }
  // A generation file (`<doc>.json.<generation>.<key>.bin`) no document names, unless a
  // document could not be read (it may name it).
  if (![...unread].some((p) => p in docs))
    orphan(
      'orphanParts',
      files.filter((f) => /\.json\.[^/]+\.bin$/.test(nameOf(f.path)) && !named.has(f.path) && old(f)),
    )

  // ── Photos ──
  const photos = new Set(imageUuids)
  const originals = new Set(files.filter((f) => dirOf(f.path) === 'images').map((f) => nameOf(f.path)))
  const projectRead = !unread.has('project.json')
  const lost = projectRead ? imageUuids.filter((u) => !originals.has(u)) : []
  if (lost.length)
    findings.push({
      kind: 'missingPhotos',
      level: 'error',
      fix: null,
      paths: lost.map((u) => `images/${u}`),
      bytes: 0,
      message: msg('projectCheck.found.missingPhotos', { n: lost.length }),
    })
  orphan(
    'orphanPhotoFiles',
    files.filter((f) => {
      if (!projectRead) return false
      const dir = dirOf(f.path),
        m = UUID.exec(nameOf(f.path))
      return PER_PHOTO_DIRS.includes(dir) && m && !photos.has(m[1]) && old(f)
    }),
  )

  // ── Depth maps ──
  const indexRead = !unread.has('depthmaps/index.json')
  const mapped = new Map((depthIndex?.maps ?? []).filter((m) => m?.uuid).map((m) => [m.uuid, m]))
  const depthFiles = files.filter((f) => dirOf(f.path) === 'depthmaps' && UUID.test(nameOf(f.path)))
  const has = new Set(depthFiles.map((f) => nameOf(f.path)))
  const incomplete = [...mapped.values()].filter((m) =>
    [...DEPTH_PLANES, ...(m.hasNormals ? ['nrm'] : [])].some((k) => !has.has(`${m.uuid}.${k}.bin`)),
  )
  if (incomplete.length)
    findings.push({
      kind: 'depthIncomplete',
      level: 'warn',
      fix: 'dropDepthMaps',
      uuids: incomplete.map((m) => m.uuid),
      paths: ['depthmaps/index.json'],
      bytes: 0,
      message: msg('projectCheck.found.depthIncomplete', { n: incomplete.length }),
    })
  // While a depth run's journal is there, its planes and staged planes are its own.
  if (indexRead && !journals.includes('depth')) {
    orphan(
      'orphanDepth',
      depthFiles.filter((f) => {
        const name = nameOf(f.path)
        const uuid = UUID.exec(name)[1]
        const staged = /^[^.]+\.[gf]\.[a-z]+\.bin$/.test(name)
        return (staged || !mapped.has(uuid)) && old(f)
      }),
    )
  }

  return { findings, files: files.length, bytes: sum(files) }
}

/**
 * The findings as the rows the user reads, each with at most one thing to do: every kind
 * of left-over file is one row (which folder it sat in does not matter to them), what is
 * missing comes first.
 * @param {{ findings: object[] }} result  checkProject's
 * @returns {{ id: string, level: string, message: object, action: 'remove'|'takeOut'|null,
 *   findings: object[], bytes: number }[]}
 */
export function checkRows({ findings }) {
  const rows = findings
    .filter((f) => f.fix !== 'remove')
    .map((f) => ({
      id: f.kind,
      level: f.level,
      message: f.message,
      action: f.fix === 'dropDepthMaps' ? 'takeOut' : null,
      findings: [f],
      bytes: 0,
    }))
  const unused = findings.filter((f) => f.fix === 'remove')
  if (unused.length)
    rows.push({
      id: 'unused',
      level: 'info',
      message: msg('projectCheck.found.unused', { n: unused.reduce((n, f) => n + f.paths.length, 0) }),
      action: 'remove',
      findings: unused,
      bytes: unused.reduce((n, f) => n + f.bytes, 0),
    })
  return rows
}

/** The index without the maps `uuids` (a depthIncomplete repair). */
export function depthIndexWithout(index, uuids) {
  const drop = new Set(uuids)
  return { ...index, maps: (index?.maps ?? []).filter((m) => !drop.has(m.uuid)) }
}
