// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Brings a project saved in an older format up to this version's
// (core/formatMigrations.js) when it is opened, in its own storage: browser storage or
// the user's folder.
//
// Restart-safe. Before it changes anything it writes `internal/format-migration.json`,
// listing the documents the project had, and a copy of each as
// `internal/backups/<path>.v<from>.bak`. (Before format version 3 both sat next to the
// documents, where an interrupted older run's are still found.) project.json
// is written last, with the new version. A tab that dies partway leaves the old version
// in project.json, so the next open runs the migration again, from the copies and the
// list rather than from the half-migrated documents. The copies stay afterwards, so a bad
// migration can still be undone by hand.
import { trackPersistence, persistenceLock, ignoreMissing } from '../persistence.js'
import { getProjectDir, readJson, readJsonDocument, writeJson } from './base.js'
import { BACKUPS_DIR, INTERNAL_DIR, MIGRATION_STATE } from '../../core/projectLayout.js'
import { PROJECT_FORMAT_VERSION, projectFormatOf } from '../../core/projectFormat.js'
import {
  FORMAT_MIGRATIONS,
  applyMigrations,
  changedDocuments,
  migrationPlan,
  planDocuments,
  splitDocumentPath,
} from '../../core/formatMigrations.js'

const STATE = MIGRATION_STATE
const backupName = (name, from) => `${name}.v${from}.bak`
const joinPath = (dir, name) => (dir ? `${dir}/${name}` : name)
const backupsOf = (dir) => (dir ? `${INTERNAL_DIR}/${BACKUPS_DIR}/${dir}` : `${INTERNAL_DIR}/${BACKUPS_DIR}`)

async function dirAt(root, rel, create = false) {
  let dir = root
  for (const part of rel ? rel.split('/') : []) dir = await dir.getDirectoryHandle(part, { create })
  return dir
}

async function dirOrNull(root, rel) {
  try {
    return await dirAt(root, rel)
  } catch (error) {
    ignoreMissing(error)
    return null
  }
}

// The documents the plan names, its `dir/*.json` patterns expanded over the folder. A
// document an earlier, interrupted run deleted still has its copy, which names it.
async function expandDocuments(root, patterns, from) {
  const paths = new Set()
  const suffix = backupName('', from) // '.v<from>.bak'
  for (const pattern of patterns) {
    const { dir, name, pattern: isPattern } = splitDocumentPath(pattern)
    if (!isPattern) {
      paths.add(joinPath(dir, name))
      continue
    }
    for (const handle of [await dirOrNull(root, dir), await dirOrNull(root, backupsOf(dir))]) {
      if (!handle?.keys) continue
      for await (const n of handle.keys()) {
        if (!dir && n === STATE) continue
        if (n.endsWith('.json')) paths.add(joinPath(dir, n))
        else if (n.endsWith('.json' + suffix)) paths.add(joinPath(dir, n.slice(0, -suffix.length)))
      }
    }
  }
  return [...paths]
}

/**
 * Migrate the project's documents from the version in `data` (its project.json) to
 * PROJECT_FORMAT_VERSION. Returns the new project.json and one note per step; a project
 * already in this version comes back unchanged with no notes.
 * @param {string} projectId
 * @param {object} data project.json as read
 * @param {{ steps?: import('../../core/formatMigrations.js').FormatMigration[], to?: number }} [opts]
 * @returns {Promise<{ data: object, notes: string[] }>}
 */
export async function migrateProjectFormat(
  projectId,
  data,
  { steps = FORMAT_MIGRATIONS, to = PROJECT_FORMAT_VERSION } = {},
) {
  const from = projectFormatOf(data)
  if (from == null) throw new Error(`project.json has an invalid format version (${data?.formatVersion})`)
  const plan = migrationPlan(from, to, steps)
  if (!plan.length) return { data, notes: [] }
  return trackPersistence('migrateProjectFormat:' + String(projectId), () =>
    persistenceLock(`project:${projectId}`, async () => {
      const root = await getProjectDir(projectId)
      const internal = await dirAt(root, INTERNAL_DIR, true)
      // An older version's interrupted run left its list at the folder's top.
      const state = (await readJson(internal, STATE)) ?? (await readJson(root, STATE))
      const resumed = state?.from === from && Array.isArray(state.present)
      const paths = await expandDocuments(root, planDocuments(plan), from)
      if (resumed) for (const p of state.present) if (!paths.includes(p)) paths.push(p)

      // The documents as they were before any migration touched them. One there but
      // unreadable is not taken for missing (it would stay unmigrated, at an older
      // format than project.json says): when its bytes could be set aside it is
      // migrated as absent and the notes say so; when not, nothing is migrated.
      const docs = {}
      const setAside = []
      for (const path of paths) {
        const { dir, name } = splitDocumentPath(path)
        const handle = await dirOrNull(root, dir)
        if (resumed && !state.present.includes(path)) {
          docs[path] = null // created by the interrupted run
          continue
        }
        const backups = await dirOrNull(root, backupsOf(dir))
        const kept =
          (backups ? await readJson(backups, backupName(name, from)) : null) ??
          (handle ? await readJson(handle, backupName(name, from)) : null)
        if (kept != null || !handle) {
          docs[path] = kept ?? null
          continue
        }
        const read = await readJsonDocument(handle, name)
        if (read.error && (!read.keptAs || path === 'project.json'))
          throw new Error(
            `${path} could not be read (${read.error?.message ?? read.error}); the project was left as it was: ` +
              'open it again',
          )
        if (read.error) setAside.push(`${path} could not be read; it is kept as ${path.replace(/[^/]+$/, read.keptAs)}`)
        docs[path] = read.data
      }
      if (!docs['project.json']) throw new Error('project.json is missing or unreadable')
      const present = paths.filter((p) => docs[p] != null)

      // Nothing is rewritten before the list and every copy are on disk.
      if (!resumed) await writeJson(internal, STATE, { from, to, present, startedAt: new Date().toISOString() })
      for (const path of present) {
        const { dir, name } = splitDocumentPath(path)
        const backups = await dirAt(root, backupsOf(dir), true)
        const legacy = await dirOrNull(root, dir)
        if (
          (await readJson(backups, backupName(name, from))) == null &&
          (legacy ? await readJson(legacy, backupName(name, from)) : null) == null
        )
          await writeJson(backups, backupName(name, from), docs[path])
      }

      const { docs: next, notes } = applyMigrations(docs, plan)
      notes.push(...setAside)
      for (const path of changedDocuments(docs, next)) {
        if (path === 'project.json') continue
        const { dir, name } = splitDocumentPath(path)
        if (next[path] == null) {
          const handle = await dirOrNull(root, dir)
          if (handle) await handle.removeEntry(name).catch(ignoreMissing)
        } else {
          await writeJson(await dirAt(root, dir, true), name, next[path])
        }
      }
      await writeJson(root, 'project.json', next['project.json'])
      await internal.removeEntry(STATE).catch(ignoreMissing)
      await root.removeEntry(STATE).catch(ignoreMissing)
      return { data: next['project.json'], notes }
    }),
  )
}
