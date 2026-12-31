// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { acquireProjectLease, projectsOpenElsewhere } from '../utils/projectLease.js'
import { announceProjects, onProjectsAnnounced } from '../utils/projectChannel.js'
import { projectIndexChanges } from '../core/projectIndexChanges.js'
import { showToast } from '../composables/useToasts.js'
import {
  persistenceLock,
  trackPersistence,
  flushPersistence,
  discardPersistenceFailure,
  persistenceFailures,
} from '../utils/persistence.js'
import { mergeProjectIndex } from '../utils/projectIndex.ts'
import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import * as opfs from '../utils/opfs.js'
import { exportProjectArchive, importProjectArchive, peekArchiveManifest } from '../utils/projectFile.js'
import {
  buildManifest,
  validateManifest,
  archiveFileName,
  importedProjectName,
  duplicateProjectName,
  shouldArchivePath,
} from '../core/io/projectArchive.js'
import {
  STORAGE_FOLDER,
  STORAGE_OPFS,
  isFolderProject,
  folderOpenPlan,
  folderStorageSupported,
  adoptFolderVerdict,
  newFolderVerdict,
  copyVerified,
} from '../core/io/folderProject.js'
import { saveProjectHandle, loadProjectHandle, deleteProjectHandle } from '../utils/handleStore.js'
import { useLog } from '../composables/useLog.js'
import { INTERNAL_DIR, isLogPath } from '../core/projectLayout.js'
import { editCommand } from '../core/help/consoleEdits.js'

// A project's capture types (setSceneType); what a project lacking one is: aerial.
export const SCENE_TYPES = ['aerial', 'object']
import { version as appVersion } from '../../package.json'
import {
  PROJECT_FORMAT_VERSION,
  projectFormatOf,
  projectFormatProblem,
  stampNewestVersion,
} from '../core/projectFormat.js'
import { APP_BUILD, APP_VERSION } from '../utils/appBuild.js'
import { rememberCrsDefs, setFetchedDefListener } from '../core/crs.js'
import { msg } from '../core/i18n/msg.js'

// A project's entry in the list, from its own project.json (rebuildIndex).
const ENTRY_KEYS = ['crsDefs', 'createdWithVersion', 'location', 'lastExportedAt']
function listEntryOf(id, data) {
  const created = data.createdAt ?? data.lastModified ?? new Date().toISOString()
  const entry = {
    id,
    name: data.name || 'Project',
    sceneType: data.sceneType || 'aerial',
    crs: data.crs ?? null,
    createdAt: created,
    lastModified: data.lastModified ?? created,
  }
  for (const key of ENTRY_KEYS) if (data[key] != null) entry[key] = data[key]
  return entry
}

// The project index: which projects exist, which one is open, and its metadata
// (name, scene type, working CRS). Foundational store — most other stores read
// `currentProjectId` / `persistenceAvailable` / `currentCrs` from here to decide
// whether and where to persist. It is the project *index*, not project content,
// so it is not itself a registry-driven project-scoped store.
export const useProjectsStore = defineStore('projects', () => {
  const { log } = useLog()

  // Persistence is always on; this only tracks whether OPFS is usable in this
  // environment. When false, the app runs transiently without a project.
  const persistenceAvailable = ref(true)
  const projects = ref([]) // [{ id, name, sceneType, createdAt, lastModified }]
  let leasedId = null
  let releaseLease = null
  const currentProjectId = ref(null)

  const currentProject = computed(() => projects.value.find((p) => p.id === currentProjectId.value) || null)
  const currentProjectName = computed(() => currentProject.value?.name || null)
  const currentSceneType = computed(() => currentProject.value?.sceneType || null)
  const currentCrs = computed(() => currentProject.value?.crs || 'EPSG:4326')

  // A coordinate system resolved from epsg.io while a project is open goes into the
  // project (`crsDefs`, on the entry the project document is written from, and into
  // project.json at once), so the project carries it to any browser (crs.js).
  setFetchedDefListener((code, def) => {
    const p = currentProject.value
    if (!p || !isPersisting.value || p.crsDefs?.[code] === def) return
    p.crsDefs = { ...p.crsDefs, [code]: def }
    const crsDefs = p.crsDefs
    opfs
      .updateProject(p.id, (data) => ({ ...data, crsDefs }))
      .catch((err) => log(`Saving the project's CRS definition failed: ${err?.message ?? err}`, 'warn', 'Project'))
  })

  // True when there is an open project AND OPFS is usable — the single gate every
  // project-scoped store checks before reading/writing persistence. Hoisted here
  // (was duplicated as a local `isPersisting()` in each store).
  // True from the moment switchProject commits a new id until the open sequence has
  // cleared the project being left (endSwitch, useProjectLifecycle.js openProject): a
  // saver that fired in between would write the old project's state into the new
  // project's folder, since savers read the id when they write.
  const switching = ref(false)
  const isPersisting = computed(() => persistenceAvailable.value && !!currentProjectId.value && !switching.value)
  const endSwitch = () => {
    switching.value = false
  }
  // Saves held until the next endSwitch, while a document put back on disk is read again
  // (Project Settings ▸ Automatic backups): a saver firing meanwhile would write over it.
  const holdSaves = () => {
    if (currentProjectId.value) switching.value = true
  }

  function setPersistenceAvailable(available) {
    persistenceAvailable.value = available
  }

  // Browser storage is best-effort until asked otherwise, and an eviction takes a
  // whole project — images, matches, depth maps — with it, which surfaces as blob:
  // URLs failing mid-session rather than as any kind of error. Ask once, at the
  // point the user commits to a project (create/open); opfs.ensureDurableStorage
  // memoizes the request, so this only logs the first verdict.
  let durableLogged = false
  function requestDurableOnce() {
    opfs
      .ensureDurableStorage()
      .then((r) => {
        if (durableLogged) return
        durableLogged = true
        if (!r.supported) {
          log(
            'Storage durability unsupported in this browser — project data is best-effort and the browser ' +
              'may evict it under disk pressure',
            'warn',
            'Project',
          )
        } else if (r.durable) {
          log(
            `Storage durability ${r.alreadyGranted ? 'already granted' : 'granted'} — project data will not be evicted`,
            'info',
            'Project',
          )
        } else {
          log(
            'Storage durability denied — the browser may evict project data under disk pressure. Keep a ' +
              '.websfm copy, or use a folder-backed project, for anything you cannot recompute',
            'warn',
            'Project',
          )
        }
      })
      .catch(() => {})
  }

  // ── Index I/O ───────────────────────────────────────────────────────────────

  let indexBaseline = []
  const snapshotOf = (value) => JSON.parse(JSON.stringify(value))

  async function loadIndex() {
    let index
    try {
      index = await opfs.readIndex()
    } catch (err) {
      // Nothing is taken for deleted: the next save reads the list again and adds to it.
      log(
        `Reading the project list failed: ${err?.message ?? err}. The projects are still in storage: ` +
          'reload the page to list them',
        'error',
        'Project',
      )
      showToast(msg('toast.projectListUnread'), {
        detail: msg('toast.projectListUnreadDetail'),
        kind: 'error',
        ms: 12000,
      })
      return null
    }
    if (index?.projects) projects.value = index.projects
    indexBaseline = snapshotOf(projects.value)
    if (!projects.value.length) await rebuildIndex(index)
    return index?.lastOpenedId || null
  }

  // A list that is missing, damaged or empty while browser storage holds projects is made
  // again from the projects themselves. Folder projects are not in browser storage: their
  // files are untouched, and Open existing ▸ Project folder lists them again.
  async function rebuildIndex(index) {
    const stored = await opfs.listStoredProjects().catch(() => [])
    if (index?.damaged)
      log(
        `The project list was damaged (${index.error?.message ?? index.error}); it is kept as ${index.keptAs}`,
        'warn',
        'Project',
      )
    if (!stored.length) return
    projects.value = stored
      .map(({ id, data }) => listEntryOf(id, data))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    log(
      `The project list was lost; rebuilt from the ${stored.length.toLocaleString('en')} projects in browser ` +
        'storage. A project kept in a folder comes back with Open existing, then Project folder',
      'warn',
      'Project',
    )
    showToast(msg('toast.projectListRebuilt'), {
      detail: msg('toast.projectListRebuiltDetail', { n: stored.length }),
      kind: 'info',
      ms: 12000,
    })
    await saveIndex().catch((err) => log(`Saving the project list failed: ${err?.message ?? err}`, 'warn', 'Project'))
  }

  function saveIndex() {
    const snapshot = snapshotOf(projects.value)
    const baseline = snapshotOf(indexBaseline)
    const lastOpenedId = currentProjectId.value
    return trackPersistence('project-index', () =>
      persistenceLock('project-index', async () => {
        // A list damaged since it was read is replaced by what this tab knows of it.
        const latest = await opfs.readIndex()
        const merged = mergeProjectIndex(latest?.damaged ? baseline : (latest?.projects ?? []), baseline, snapshot)
        await opfs.writeIndex({ version: 1, lastOpenedId, projects: merged })
        announceProjects('index')
        // Preserve edits made locally while the disk operation was in flight.
        projects.value = mergeProjectIndex(merged, snapshot, snapshotOf(projects.value))
        indexBaseline = snapshotOf(merged)
      }),
    )
  }

  // ── Other tabs ──────────────────────────────────────────────────────────────
  // Another tab that changed the project list, or opened or closed a project, says so
  // (utils/projectChannel.js): this tab reads the index again, keeping its own edits not
  // yet saved, names what happened to a project in a notice, and marks the projects
  // open elsewhere in its project list.

  const openElsewhere = ref([]) // ids of the projects another tab has open

  async function refreshOpenElsewhere() {
    openElsewhere.value = await projectsOpenElsewhere().catch(() => [])
  }

  // → the changes another tab made (core/projectIndexChanges.js)
  function syncIndex() {
    return persistenceLock('project-index', async () => {
      const index = await opfs.readIndex()
      if (index?.damaged) return []
      const latest = index?.projects ?? []
      const changes = projectIndexChanges(indexBaseline, latest)
      projects.value = mergeProjectIndex(latest, indexBaseline, snapshotOf(projects.value))
      indexBaseline = snapshotOf(latest)
      return changes
    })
  }

  const NOTICE = {
    renamed: (c) => msg('projectPicker.elsewhere.renamed', { from: c.from, name: c.name }),
    moved: (c) => msg('projectPicker.elsewhere.moved', { name: c.name, to: c.to }),
    deleted: (c) => msg('projectPicker.elsewhere.deleted', { name: c.name }),
  }

  // Called once by the app's start (App.vue), after the index is loaded.
  let stopSync = null
  function startProjectSync() {
    if (stopSync) return
    stopSync = onProjectsAnnounced(async ({ kind }) => {
      if (kind === 'lease') return refreshOpenElsewhere()
      // A tab closing: its leases are released only once it has gone.
      if (kind === 'closing') {
        for (const ms of [300, 1500]) setTimeout(refreshOpenElsewhere, ms)
        return
      }
      if (kind !== 'index') return
      const changes = await syncIndex().catch(() => [])
      for (const c of changes) if (NOTICE[c.kind]) showToast(NOTICE[c.kind](c), { kind: 'info', ms: 6000 })
      refreshOpenElsewhere()
    })
    globalThis.addEventListener?.('pagehide', () => announceProjects('closing'))
    // A tab that crashed releases its lease without a word.
    globalThis.document?.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshOpenElsewhere()
    })
    refreshOpenElsewhere()
  }

  // ── CRUD ────────────────────────────────────────────────────────────────────

  async function createProject(name, sceneType, crs = 'EPSG:4326') {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const entry = { id, name, sceneType, crs, createdAt: now, lastModified: now, createdWithVersion: appVersion }
    // Persist the project before exposing it as current. If storage fails the
    // caller remains in the old project instead of selecting a half-created one.
    const newLease = await acquireProjectLease(id)
    try {
      await opfs.writeProject(id, { ...entry, images: [], newestAppVersion: APP_VERSION })
    } catch (error) {
      newLease()
      discardPersistenceFailure(`writeProject:${id}`)
      throw error
    }
    const previousId = currentProjectId.value
    projects.value.push(entry)
    // Saves hold off until the caller has cleared the project being left (endSwitch),
    // as when opening one: a saver firing now would write that project into this one.
    if (previousId) switching.value = true
    currentProjectId.value = id
    try {
      await saveIndex()
    } catch (err) {
      switching.value = false
      projects.value = projects.value.filter((p) => p.id !== id)
      currentProjectId.value = previousId
      discardPersistenceFailure('project-index')
      await opfs.deleteProject(id).catch(() => {})
      newLease()
      throw err
    }
    releaseLease?.()
    releaseLease = newLease
    leasedId = id
    requestDurableOnce()
    return id
  }

  async function setProjectCrs(id, crs, onChanged) {
    const p = projects.value.find((p) => p.id === id)
    if (!p || p.crs === crs) return
    const prevCrs = p.crs || 'EPSG:4326'
    p.crs = crs
    p.lastModified = new Date().toISOString()
    await opfs.updateProject(id, (data) => ({ ...data, crs }))
    await saveIndex()
    await onChanged?.(prevCrs, crs)
  }

  // What the last open's format migration did: { id, notes }.
  let formatNotes = null
  function takeFormatNotes(id) {
    const taken = formatNotes?.id === id ? formatNotes.notes : []
    formatNotes = null
    return taken
  }

  // Returns the project.json payload, or null when it could not be read. For a
  // folder project that ALSO means "not connected" — the caller distinguishes
  // the two via `openPlan(id)`, which it must consult first.
  async function switchProject(id) {
    const p = projects.value.find((p) => p.id === id)
    if (!p) return null
    // Read first, commit second. Folder permission and corrupt/missing project
    // failures must not change lastOpenedId or abandon the active project.
    const newLease = leasedId === id ? null : await acquireProjectLease(id)
    let data
    try {
      data = await opfs.readProject(id)
      // A project in a format this version cannot read fails here, with the reason.
      const problem = data && projectFormatProblem(data, APP_BUILD)
      if (problem) throw new Error(problem)
      // An older format is brought up to this one before any store reads it. Its notes
      // wait for the open sequence (takeFormatNotes), which logs them into this
      // project's console rather than the one being left.
      if (data && projectFormatOf(data) < PROJECT_FORMAT_VERSION) {
        const migrated = await opfs.migrateProjectFormat(id, data)
        data = migrated.data
        formatNotes = { id, notes: migrated.notes }
      }
      // This version is now the newest to have opened it: an older one (a pinned copy
      // at /v/…) then leaves it alone. Not stamping only loses that guard, so a failed
      // write does not stop the opening.
      const stamped = data && stampNewestVersion(data, APP_VERSION)
      if (stamped) {
        if (await opfs.updateProject(id, (d) => stampNewestVersion(d, APP_VERSION) ?? d).catch(() => false))
          data = stamped
      }
    } catch (error) {
      newLease?.()
      throw error
    }
    if (!data) {
      newLease?.()
      return null
    }
    // Coordinate systems this project fetched from epsg.io, put back first, so they
    // resolve offline in a browser that never fetched them (crs.js rememberCrsDefs).
    if (data.crsDefs) {
      p.crsDefs = data.crsDefs
      await rememberCrsDefs(data.crsDefs).catch(() => {})
    }
    const previousId = currentProjectId.value
    const previousModified = p.lastModified
    // Saves hold off until the caller has cleared the project being left (endSwitch).
    if (previousId && previousId !== id) switching.value = true
    currentProjectId.value = id
    if (p) p.lastModified = new Date().toISOString()
    try {
      await saveIndex()
    } catch (err) {
      switching.value = false
      currentProjectId.value = previousId
      discardPersistenceFailure('project-index')
      p.lastModified = previousModified
      newLease?.()
      throw err
    }
    if (newLease) {
      releaseLease?.()
      releaseLease = newLease
      leasedId = id
    }
    requestDurableOnce()
    return data
  }

  // The capture type: 'aerial' (mapping, with a CRS and the map) or 'object'. It sets
  // the defaults that depend on it (detection resolution, depth-map consistent views,
  // the dense cloud's position, the aerial-only tools); results made before are kept.
  async function setSceneType(id, sceneType) {
    const p = projects.value.find((p) => p.id === id)
    if (!p || !SCENE_TYPES.includes(sceneType) || p.sceneType === sceneType) return false
    p.sceneType = sceneType
    p.lastModified = new Date().toISOString()
    await opfs.updateProject(id, (data) => ({ ...data, sceneType }))
    await saveIndex()
    log(`Capture type set to ${sceneType === 'object' ? 'object capture' : 'aerial survey'}`, 'info', 'Project', {
      channel: 'activity',
      command: editCommand('project type', [sceneType]),
    })
    return true
  }

  async function renameProject(id, newName) {
    const p = projects.value.find((p) => p.id === id)
    if (!p) return false
    p.name = newName
    p.lastModified = new Date().toISOString()
    await opfs.updateProject(id, (data) => ({ ...data, name: newName }))
    await saveIndex()
    return true
  }

  // For a folder project this FORGETS rather than deletes: the files are on the
  // user's own disk and removing them is not ours to do (opfs.deleteProject
  // enforces that; the picker's confirm text says so).
  async function deleteProjectById(id) {
    const temporaryLease = leasedId === id ? null : await acquireProjectLease(id)
    try {
      // Off the list only once its storage is gone: a failed removal leaves it listed.
      await opfs.deleteProject(id)
      projects.value = projects.value.filter((p) => p.id !== id)
      opfs.clearProjectRoot(id)
      await deleteProjectHandle(id)
      if (currentProjectId.value === id) currentProjectId.value = null
      await saveIndex()
      if (leasedId === id) {
        releaseLease?.()
        releaseLease = null
        leasedId = null
      }
      return projects.value[0]?.id || null
    } finally {
      temporaryLease?.()
    }
  }

  // ── Folder-backed projects ──────────────────────────────────────────────────
  // The project's files live in a directory the user picked instead of in OPFS.
  // The layout is identical, so all of this is about *reaching* the directory:
  // loading the stored handle, checking its permission, and re-registering it as
  // the project root (utils/opfs.js `setProjectRoot`) before anything restores.

  const folderSupported = computed(() => folderStorageSupported())

  function projectEntry(id) {
    return projects.value.find((p) => p.id === id) || null
  }

  // → { action: 'open' | 'reconnect' | 'repick', reason, handle }
  // Consult this BEFORE switchProject on any project that might be folder-backed:
  // reading project.json from an unpermitted handle just fails, and the failure
  // is indistinguishable from a corrupt project.
  async function openPlan(id) {
    const entry = projectEntry(id)
    if (!isFolderProject(entry)) return folderOpenPlan({ entry })
    const handle = await loadProjectHandle(id)
    let permission = null
    if (handle) {
      try {
        permission = await handle.queryPermission({ mode: 'readwrite' })
      } catch {
        permission = null
      }
    }
    const plan = folderOpenPlan({ entry, handle, permission })
    if (plan.action === 'open') opfs.setProjectRoot(id, handle)
    return { ...plan, handle }
  }

  // Must be called from a user gesture — `requestPermission` is rejected outright
  // without one, which is exactly why this is a separate action behind a button
  // rather than a retry inside openPlan.
  async function reconnectProjectFolder(id) {
    const handle = await loadProjectHandle(id)
    if (!handle) return { ok: false, error: msg('error.folder.linkLost') }
    let permission
    try {
      permission = await handle.requestPermission({ mode: 'readwrite' })
    } catch {
      permission = 'denied'
    }
    if (permission !== 'granted') return { ok: false, error: msg('error.folder.noPermission') }
    // A granted handle can still point at a folder that has since moved or been
    // deleted; probing it now turns that into an honest "pick it again".
    try {
      await handle.getFileHandle('project.json')
    } catch {
      return { ok: false, error: msg('error.folder.gone') }
    }
    opfs.setProjectRoot(id, handle)
    return { ok: true }
  }

  // Re-point an existing folder project at a freshly picked directory (folder
  // moved / renamed / handle lost).
  async function relinkProjectFolder(id, dirHandle) {
    const data = await opfs.readJsonAt(dirHandle, 'project.json')
    const verdict = adoptFolderVerdict({ hasProjectJson: !!data, isEmpty: await opfs.dirIsEmpty(dirHandle) })
    if (!verdict.ok) return verdict
    opfs.setProjectRoot(id, dirHandle)
    await saveProjectHandle(id, dirHandle)
    const entry = projectEntry(id)
    if (entry) {
      entry.storage = STORAGE_FOLDER
      entry.folderName = dirHandle.name
    }
    await saveIndex()
    return { ok: true }
  }

  // Create a brand-new project whose files live in `dirHandle`.
  async function createFolderProject(name, sceneType, crs, dirHandle, { confirmed = false } = {}) {
    const hasProjectJson = !!(await opfs.readJsonAt(dirHandle, 'project.json'))
    const verdict = newFolderVerdict({ isEmpty: await opfs.dirIsEmpty(dirHandle), hasProjectJson, confirmed })
    if (!verdict.ok) return verdict

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const entry = {
      id,
      name,
      sceneType,
      crs,
      createdAt: now,
      lastModified: now,
      createdWithVersion: appVersion,
      storage: STORAGE_FOLDER,
      folderName: dirHandle.name,
    }
    // As createProject: this tab holds the new project's lease, and a failure leaves the
    // old project current (the files written in the user's folder are left there).
    const newLease = await acquireProjectLease(id)
    const undoRoot = async () => {
      opfs.clearProjectRoot(id)
      await deleteProjectHandle(id).catch(() => {})
    }
    try {
      opfs.setProjectRoot(id, dirHandle)
      await saveProjectHandle(id, dirHandle)
      await opfs.writeProject(id, { ...entry, images: [], newestAppVersion: APP_VERSION })
    } catch (error) {
      await undoRoot()
      newLease()
      discardPersistenceFailure(`writeProject:${id}`)
      throw error
    }
    const previousId = currentProjectId.value
    projects.value.push(entry)
    // Saves hold off until the caller has cleared the project being left (endSwitch),
    // as when opening one: a saver firing now would write that project into this one.
    if (previousId) switching.value = true
    currentProjectId.value = id
    try {
      await saveIndex()
    } catch (err) {
      switching.value = false
      projects.value = projects.value.filter((p) => p.id !== id)
      currentProjectId.value = previousId
      discardPersistenceFailure('project-index')
      await undoRoot()
      newLease()
      throw err
    }
    releaseLease?.()
    releaseLease = newLease
    leasedId = id
    requestDurableOnce()
    return { ok: true, id }
  }

  // "Open folder as project": adopt a directory that already holds a project.
  // Its internal ids are kept (they are project-scoped), only the index entry is
  // new — so the same folder opened on two machines stays the same project.
  async function adoptFolderProject(dirHandle) {
    const data = await opfs.readJsonAt(dirHandle, 'project.json')
    const verdict = adoptFolderVerdict({ hasProjectJson: !!data, isEmpty: await opfs.dirIsEmpty(dirHandle) })
    if (!verdict.ok) return verdict

    // Re-adopting a folder already in the list re-links it instead of duplicating.
    const existing = projects.value.find((p) => p.id === data.id)
    if (existing) {
      const res = await relinkProjectFolder(existing.id, dirHandle)
      return res.ok ? { ok: true, id: existing.id } : res
    }

    const id = data.id || crypto.randomUUID()
    const now = new Date().toISOString()
    const entry = {
      id,
      name: data.name || dirHandle.name || 'Project',
      sceneType: data.sceneType || 'aerial',
      crs: data.crs ?? null,
      createdAt: data.createdAt || now,
      lastModified: now,
      createdWithVersion: data.createdWithVersion || null,
      storage: STORAGE_FOLDER,
      folderName: dirHandle.name,
    }
    opfs.setProjectRoot(id, dirHandle)
    await saveProjectHandle(id, dirHandle)
    if (data.id !== id) await opfs.writeProject(id, { ...data, id })
    projects.value.push(entry)
    await saveIndex()
    return { ok: true, id }
  }

  // ── Migration between backends ──────────────────────────────────────────────
  // A plain tree copy, because the two layouts are identical. The source is only
  // dropped once the copy is verified file-for-file and byte-for-byte — and only
  // when the source is OPFS. Files on the user's own disk are never deleted;
  // "move into browser storage" copies and detaches, leaving the folder in place.

  // The console log is appended to while a move runs (the move logs, so does a run), so
  // a copy that counted it would never verify: the tree is checked without it, and the
  // log follows as it is then (copyLogs).
  const isLogFile = (relPath) => isLogPath(relPath)
  async function copyLogs(from, to) {
    // The log's files at the top (version 2 and earlier) and in internal/ (its segments).
    const files = []
    for (const name of ['log.ndjson', 'log.json']) files.push([name, from, name])
    try {
      const internal = await from.getDirectoryHandle(INTERNAL_DIR)
      for await (const name of internal.keys())
        if (isLogPath(`${INTERNAL_DIR}/${name}`)) files.push([`${INTERNAL_DIR}/${name}`, internal, name])
    } catch {
      /* no internal/ folder */
    }
    for (const [path, dir, name] of files) {
      try {
        await opfs.writeFileAt(to, path, await (await dir.getFileHandle(name)).getFile())
      } catch {
        /* no log, or it could not be copied: the project does not need it */
      }
    }
  }

  // What both moves share. The project is where the saved list says, so the list is saved after
  // the copy is checked and before anything is written to the copy: a tab that dies at any
  // moment leaves a whole project where the list has it. A move that cannot be written down is
  // undone: the entry as it was, and the copy gone. What was saved to the old place during the
  // move is copied after it.
  // `enter(entry)` words the entry, `change()` makes the copy the project's root, `discard()`
  // removes the copy, `unverified` is the message key of a copy that does not add up.
  async function moveTree(id, source, target, { onProgress, unverified, enter, change, discard }) {
    const wasUnsaved = persistenceFailures.value.some((f) => f.key === 'project-index')
    let old = null // the entry before the move, once it was changed
    const undo = async (error) => {
      const now = old && projectEntry(id)
      if (now)
        for (const key of ['storage', 'folderName', 'browserCopyLeft', 'lastModified'])
          if (old[key] === undefined) delete now[key]
          else now[key] = old[key]
      await discard().catch((err) =>
        log(`Could not remove the unfinished copy of the project: ${err?.message ?? err}`, 'warn', 'Project'),
      )
      // Their Retry would write the move after all. An edit of the list not saved before stays so.
      discardPersistenceFailure(opfs.copyTreeKey(source))
      if (old) discardPersistenceFailure('project-index')
      if (old && wasUnsaved) await saveIndex().catch(() => {})
      return { ok: false, error }
    }
    try {
      const stamps = await opfs.treeStamps(source, { skip: isLogFile })
      const before = await opfs.measureTree(source, { skip: isLogFile })
      const copied = await opfs.copyTree(source, target, { onProgress, skip: isLogFile })
      if (!copyVerified(before, copied))
        return await undo(msg(unverified, { copied: copied.files, total: before.files }))
      await copyLogs(source, target)

      // The entry as it is now: another tab's change to the list during the copy replaced
      // the objects (syncIndex), and a change to the old one would never be saved.
      const entry = projectEntry(id)
      if (!entry) return await undo(msg('error.folder.projectNotFound'))
      old = snapshotOf(entry)
      await enter(entry)
      entry.lastModified = new Date().toISOString()
      await saveIndex()
      change()
      await copyLate(source, target, stamps).catch((err) =>
        log(`Changes saved during the move could not be copied: ${err?.message ?? err}`, 'error', 'Project'),
      )
      return { ok: true, ...copied }
    } catch (err) {
      return undo(String(err?.message ?? err))
    }
  }

  // The files written to `source` since `stamps`, unless the copy has a newer one: written
  // after the change of place, or copied after that write.
  async function copyLate(source, target, stamps) {
    const now = await opfs.treeStamps(source, { skip: isLogFile })
    const there = await opfs.treeStamps(target, { skip: isLogFile })
    const isLate = (path) => now.get(path) !== stamps.get(path) && !(there.get(path) > now.get(path))
    if (![...now.keys()].some(isLate)) return
    await opfs.copyTree(source, target, {
      skip: (path, kind) => isLogFile(path) || (kind !== 'directory' && !isLate(path)),
    })
  }

  // `keepBrowserCopy`: a move during a run (browser storage full) leaves the OPFS tree
  // in place, because the run still reads files from it; dropBrowserCopy deletes it
  // once the run has ended, or at the next open if the tab closed first.
  async function moveProjectToFolder(
    id,
    dirHandle,
    { confirmed = false, onProgress = null, keepBrowserCopy = false } = {},
  ) {
    const entry = projectEntry(id)
    if (!entry) return { ok: false, error: msg('error.folder.projectNotFound') }
    if (isFolderProject(entry)) return { ok: false, error: msg('error.folder.alreadyInFolder') }

    const hasProjectJson = !!(await opfs.readJsonAt(dirHandle, 'project.json'))
    const verdict = newFolderVerdict({ isEmpty: await opfs.dirIsEmpty(dirHandle), hasProjectJson, confirmed })
    if (!verdict.ok) return verdict

    const source = await opfs.getOpfsProjectDir(id)
    const theirs = new Set()
    for await (const name of dirHandle.keys()) theirs.add(name)
    const moved = await moveTree(id, source, dirHandle, {
      onProgress,
      unverified: 'error.folder.copyUnverifiedBrowser',
      async enter(e) {
        await saveProjectHandle(id, dirHandle)
        e.storage = STORAGE_FOLDER
        e.folderName = dirHandle.name
        e.browserCopyLeft = true // until it is deleted, by the next open if this tab dies first
      },
      change: () => opfs.setProjectRoot(id, dirHandle),
      // Only what the copy put there, so that the same folder can be picked again.
      async discard() {
        await deleteProjectHandle(id)
        const ours = []
        for await (const name of source.keys()) if (!theirs.has(name)) ours.push(name)
        for (const name of ours) await opfs.removeEntryAt(dirHandle, name)
      },
    })
    if (moved.ok && !keepBrowserCopy)
      await dropBrowserCopy(id).catch((err) =>
        log(`Could not delete the browser copy of the moved project: ${err?.message ?? err}`, 'warn', 'Project'),
      )
    return moved
  }

  // Delete the browser copy a move left behind (moveProjectToFolder).
  async function dropBrowserCopy(id) {
    const entry = projectEntry(id)
    if (!entry?.browserCopyLeft || !isFolderProject(entry)) return
    await opfs.deleteOpfsProjectTree(id)
    const now = projectEntry(id) // as it is after the delete (syncIndex may replace it)
    if (now) delete now.browserCopyLeft
    await saveIndex()
  }

  async function moveProjectToBrowser(id, { onProgress = null } = {}) {
    const entry = projectEntry(id)
    if (!entry) return { ok: false, error: msg('error.folder.projectNotFound') }
    if (!isFolderProject(entry)) return { ok: false, error: msg('error.folder.alreadyInBrowser') }

    const plan = await openPlan(id)
    if (plan.action !== 'open') return { ok: false, error: msg('error.folder.connectFirst') }

    await opfs.deleteOpfsProjectTree(id) // what an earlier move left there is not part of the project
    const moved = await moveTree(id, plan.handle, await opfs.getOpfsProjectDir(id, true), {
      onProgress,
      unverified: 'error.folder.copyUnverifiedFolder',
      enter(e) {
        e.storage = STORAGE_OPFS
        delete e.folderName
        delete e.browserCopyLeft
      },
      change: () => opfs.clearProjectRoot(id),
      discard: () => opfs.deleteOpfsProjectTree(id),
    })
    if (moved.ok) await deleteProjectHandle(id) // only now: until then the list has it in the folder
    return moved
  }

  // ── Duplicate ───────────────────────────────────────────────────────────────
  // A copy under a fresh id, to try other settings without touching the original: the
  // same verified tree copy as a move, into browser storage, or into `dirHandle` (a
  // folder project). Internal uuids are project-scoped, so only project.json's id, name
  // and dates are stamped over, as on import. A run journal belongs to the tab that ran
  // it and a format migration's leftovers undo it in the original only, so neither is
  // copied (shouldArchivePath, as for a project file); the console log follows as it is.
  // The original is leased meanwhile, so a tab that has it open cannot write into the
  // copy's source. Returns { ok, id, name, files, bytes } or { ok: false, error,
  // needsConfirm? } (a folder that is not empty, as for a move).
  async function duplicateProject(id, { dirHandle = null, confirmed = false, onProgress = null } = {}) {
    const entry = projectEntry(id)
    if (!entry) return { ok: false, error: msg('error.folder.projectNotFound') }
    let source
    if (isFolderProject(entry)) {
      const plan = await openPlan(id)
      if (plan.action !== 'open') return { ok: false, error: msg('error.folder.connectFirst') }
      source = plan.handle
    } else {
      source = await opfs.getOpfsProjectDir(id)
    }
    if (dirHandle) {
      const hasProjectJson = !!(await opfs.readJsonAt(dirHandle, 'project.json'))
      const verdict = newFolderVerdict({ isEmpty: await opfs.dirIsEmpty(dirHandle), hasProjectJson, confirmed })
      if (!verdict.ok) return verdict
    }
    const temporaryLease = leasedId === id ? null : await acquireProjectLease(id)
    const newId = crypto.randomUUID()
    const target = dirHandle ?? (await opfs.getOpfsProjectDir(newId, true))
    const folderWasEmpty = dirHandle ? await opfs.dirIsEmpty(dirHandle) : true
    // Never leave a half-made copy behind: its tree, or what it put into an empty folder.
    const discard = async () => {
      projects.value = projects.value.filter((p) => p.id !== newId)
      if (!dirHandle) return opfs.deleteOpfsProjectTree(newId).catch(() => {})
      opfs.clearProjectRoot(newId)
      await deleteProjectHandle(newId).catch(() => {})
      if (folderWasEmpty) await opfs.clearDirectory(dirHandle).catch(() => {})
    }
    try {
      if (id === currentProjectId.value) await flushPersistence()
      const skip = (relPath) => isLogFile(relPath) || !shouldArchivePath(relPath)
      const before = await opfs.measureTree(source, { skip })
      const copied = await opfs.copyTree(source, target, { onProgress, skip })
      if (!copyVerified(before, copied)) {
        await discard()
        return { ok: false, error: msg('error.folder.copyUnverified', { copied: copied.files, total: before.files }) }
      }
      await copyLogs(source, target)
      if (dirHandle) {
        opfs.setProjectRoot(newId, dirHandle)
        await saveProjectHandle(newId, dirHandle)
      }
      const now = new Date().toISOString()
      const name = duplicateProjectName(
        entry.name,
        projects.value.map((p) => p.name),
      )
      const copy = {
        id: newId,
        name,
        sceneType: entry.sceneType,
        crs: entry.crs ?? null,
        createdAt: now,
        lastModified: now,
        createdWithVersion: entry.createdWithVersion ?? null,
        ...(dirHandle ? { storage: STORAGE_FOLDER, folderName: dirHandle.name } : {}),
      }
      await opfs.updateProject(newId, (data) => ({ ...data, ...copy }))
      projects.value.push(copy)
      await saveIndex()
      return { ok: true, id: newId, name, ...copied }
    } catch (err) {
      await discard()
      discardPersistenceFailure('project-index')
      throw err
    } finally {
      temporaryLease?.()
    }
  }

  // ── Project file (.websfm) ──────────────────────────────────────────────────
  // Save/load is a zip/unzip of the project's own directory tree — see
  // core/io/projectArchive.js for why there is no separate format. The store's
  // only job either way is the *index*: the archive carries project content,
  // the index entry says the project exists.

  // → { cancelled } | { fileName, archiveBytes, … }. Throws with a user-facing
  // message (too large, no data, write failed) for the caller to surface.
  async function exportProject(id, { includeDerived = true, onProgress = null, onLog = null } = {}) {
    await flushPersistence()
    const project = projects.value.find((p) => p.id === id)
    if (!project) throw new Error('project not found')
    const res = await exportProjectArchive({
      projectId: id,
      manifest: buildManifest({ project, appVersion, includeDerived }),
      fileName: archiveFileName(project.name),
      includeDerived,
      onProgress,
      onLog,
    })
    // When it was last written to a project file, the backup a browser-stored project
    // has (Project settings shows it).
    if (res && !res.cancelled) {
      // Looked up again: the list may have been read anew during a long export (another
      // tab's change), and the entry from before it is no longer in it.
      const entry = projects.value.find((p) => p.id === id)
      if (entry) entry.lastExportedAt = new Date().toISOString()
      await saveIndex().catch((err) => log(`Saving the export date failed: ${err?.message ?? err}`, 'warn', 'Project'))
    }
    return res
  }

  // Unpack into a FRESH project id. Internal image/pair/cloud uuids are
  // project-scoped, so nothing inside needs rewriting — only `project.json`'s own
  // id (and the name, on a clash) are stamped over afterwards.
  // `dirHandle`: unpack into that folder on disk, which then is the project (a folder
  // project), instead of into browser storage — never through browser storage, so a
  // file larger than the browser allows still opens. The caller has checked the folder
  // (newFolderVerdict). Returns the new project id; the caller opens it through the
  // normal restore path.
  async function importProject(file, { onProgress = null, onLog = null, dirHandle = null } = {}) {
    if (!persistenceAvailable.value) throw new Error('browser storage is unavailable — cannot import a project')

    // Validate before writing a single byte: the manifest is the archive's first
    // entry, so this costs a few kB rather than a multi-GB unpack-then-reject.
    const peeked = await peekArchiveManifest(file)
    const verdict = validateManifest(peeked)
    if (!verdict.ok) throw new Error(verdict.error)

    const id = crypto.randomUUID()
    // A folder that held nothing is WebSfM's to empty again if the unpack fails; one
    // that held files (the user said to go ahead) keeps whatever is in it.
    const folderWasEmpty = dirHandle ? await opfs.dirIsEmpty(dirHandle) : false
    if (dirHandle) opfs.setProjectRoot(id, dirHandle)
    // Never leave a half-written project behind.
    const discard = async () => {
      if (!dirHandle) return opfs.deleteProject(id).catch(() => {})
      opfs.clearProjectRoot(id)
      if (folderWasEmpty) await opfs.clearDirectory(dirHandle).catch(() => {})
    }
    let manifest
    try {
      ;({ manifest } = await importProjectArchive({ file, projectId: id, onProgress, onLog }))
    } catch (err) {
      await discard()
      throw err
    }

    const data = await opfs.readProject(id)
    const problem = data ? projectFormatProblem(data, APP_BUILD) : 'project file is missing project.json'
    if (problem) {
      await discard()
      throw new Error(problem)
    }

    const name = importedProjectName(
      manifest.project?.name || data.name || 'Imported project',
      projects.value.map((p) => p.name),
    )
    const now = new Date().toISOString()
    const entry = {
      id,
      name,
      sceneType: data.sceneType || manifest.project?.sceneType || 'aerial',
      crs: data.crs ?? manifest.project?.crs ?? null,
      createdAt: data.createdAt || manifest.project?.createdAt || now,
      lastModified: now,
      createdWithVersion: data.createdWithVersion || null,
      ...(dirHandle ? { storage: STORAGE_FOLDER, folderName: dirHandle.name } : {}),
    }
    if (dirHandle) await saveProjectHandle(id, dirHandle)
    await opfs.writeProject(id, { ...data, ...entry })
    projects.value.push(entry)
    await saveIndex()
    return id
  }

  // Where the open project's photos were taken ([lon, lat], core/places.js
  // photosLocation), kept in the project index so the project list can name the town
  // without opening the project. Written when it moved by more than its rounding.
  function setProjectLocation(lonLat) {
    const p = currentProject.value
    if (!p) return
    const same =
      (!lonLat && !p.location) ||
      (lonLat &&
        p.location &&
        Math.abs(lonLat[0] - p.location[0]) < 0.002 &&
        Math.abs(lonLat[1] - p.location[1]) < 0.002)
    if (same) return
    if (lonLat) p.location = lonLat
    else delete p.location
    saveIndex()
  }

  async function touchProject() {
    const p = currentProject.value
    if (!p) return
    p.lastModified = new Date().toISOString()
    await saveIndex()
  }

  return {
    persistenceAvailable,
    projects,
    currentProjectId,
    currentProject,
    currentProjectName,
    currentSceneType,
    currentCrs,
    isPersisting,
    endSwitch,
    holdSaves,
    setPersistenceAvailable,
    loadIndex,
    openElsewhere,
    refreshOpenElsewhere,
    startProjectSync,
    saveIndex,
    createProject,
    setProjectCrs,
    switchProject,
    takeFormatNotes,
    setSceneType,
    renameProject,
    deleteProjectById,
    folderSupported,
    openPlan,
    reconnectProjectFolder,
    relinkProjectFolder,
    createFolderProject,
    adoptFolderProject,
    moveProjectToFolder,
    dropBrowserCopy,
    moveProjectToBrowser,
    duplicateProject,
    exportProject,
    importProject,
    touchProject,
    setProjectLocation,
  }
})
