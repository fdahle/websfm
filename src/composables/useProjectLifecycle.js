// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet, prefRemove } from '../utils/localPrefs.js'
import { msg } from '../core/i18n/msg.js'
import { flushPersistence, pendingPersistence, retryPersistence, discardProjectFailures } from '../utils/persistence.js'
import * as opfs from '../utils/opfs.js'
import { computed, nextTick, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { crsInfo, ensureProjection } from '../core/crs.js'
import { formatBytes } from '../core/formatBytes.js'
import { clearProjectStores, restoreProjectStores } from '../stores/projectStores.js'
import { loadProgressView } from '../utils/loadProgress.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useLogStore } from '../stores/useLogStore.js'
import { useModalsStore } from '../stores/useModalsStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { usePosesStore } from '../stores/usePosesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useLog } from './useLog.js'
import { showToast } from './useToasts.js'
import { setStorageFullHandler } from '../utils/storageFull.js'
import { bigImportOffer, folderStorageSupported, isFolderProject, newFolderVerdict } from '../core/io/folderProject.js'
import { imageFileSize } from '../core/io/imageDuplicates.js'
import { FOLDER_OFFER_TUNING } from '../core/tuning.js'
import { chooseDialog, confirmDialog } from './useConfirmations.js'
import { rememberNewProjectDraft } from './newProjectDraft.js'
import { pluralize } from '../core/textFormat.js'
import { EXAMPLES, downloadExample } from '../core/examples.js'
import { useGuideStore } from '../stores/useGuideStore.js'
import { closedElsewhere, isOpenElsewhere } from './projectElsewhere.js'
import { preloadDialogSettings } from './useDialogSettings.js'
import { releaseIdleWorkers } from '../workers/computeClient.js'
import { startupChoice } from '../core/startupMemory.js'
import { render } from '../core/i18n/index.js'
import { t, tx, txError, fmtBytes } from './useI18n.js'

// Everything that opens, creates, switches, moves, saves or deletes a project,
// lifted out of App.vue. Owns the blocking load overlay (`projectLoading` +
// friends) because it is driven by nothing else.
//
// The three storage flavours all funnel through `openProject`:
//   • OPFS — the default.
//   • folder-backed — must clear `openPlan` first; `requestPermission` needs a
//     user gesture, so an un-grantable handle raises `folderPrompt` (reconnect /
//     repick) instead of failing in a way indistinguishable from a corrupt project.
//   • `.websfm` archive — imported into a fresh project, then opened normally.
//
// Injected (these live in App.vue, not a store):
//   resetToViewer     — from useTabs; drop tabs back to the 3D viewer
//   clearViewerScene  — blank the Three.js scene (viewerRef.clearReconstructionData)
//   isBusy            — true while a compute run or workflow is in flight
//   onProjectOpened   — called with the id once a project has opened (useStoppedRuns)
export function useProjectLifecycle({
  resetToViewer,
  clearViewerScene,
  isBusy = () => false,
  onProjectOpened = null,
  onExampleOpened = null,
}) {
  const { log } = useLog()
  const projectsStore = useProjectsStore()
  const { projects, currentProjectId, currentProjectName } = storeToRefs(projectsStore)
  const {
    createProject,
    switchProject,
    endSwitch,
    takeFormatNotes,
    deleteProjectById,
    exportProject,
    importProject,
    openPlan,
    reconnectProjectFolder,
    relinkProjectFolder,
    createFolderProject,
    adoptFolderProject,
    moveProjectToFolder,
    dropBrowserCopy,
    moveProjectToBrowser,
    duplicateProject,
    setProjectCrs,
  } = projectsStore
  const gcpsStore = useGcpsStore()
  const footprintsStore = useFootprintsStore()
  const posesStore = usePosesStore()
  const reconstructionStore = useReconstructionStore()
  const { projectPickerOpen, newProjectOpen, newProjectCanCancel, saveProjectOpen } = storeToRefs(useModalsStore())

  const imagesStore = useImagesStore()
  const matchesStore = useMatchesStore()
  const { images } = storeToRefs(imagesStore)
  const { clearAll, restoreImages, flushPendingWork } = imagesStore
  const externalStore = useExternalStore()
  const sensorsStore = useSensorsStore()
  const { clearSensors, restoreSensors } = sensorsStore

  const logStore = useLogStore()

  // The project left behind takes its failed saves with it: the user went on without
  // them (flushBeforeLeaving), and the next project's "Unsaved changes" card and Retry
  // are about its own.
  watch(currentProjectId, (id, left) => {
    if (!left || left === id) return
    const n = discardProjectFailures(left)
    if (n)
      log(
        `${n.toLocaleString('en')} unsaved ${n === 1 ? 'change' : 'changes'} of the project left behind ${n === 1 ? 'was' : 'were'} let go`,
        'warn',
        'Project',
      )
  })

  // Runs before currentProjectId moves, so every queued write — console lines
  // included — still lands in the project that produced it.
  async function flushProjectWork() {
    await Promise.all([flushPendingWork(), externalStore.flushPendingWork()])
    await nextTick() // run store watchers that schedule autosaves
    await Promise.all([flushPersistence(), logStore.flushNow()])
  }
  // Before leaving the open project: its writes land, or, when a save failed (the
  // "Unsaved changes" card), the user decides whether to go on and lose those changes.
  // → true to go on. It threw before, an unhandled rejection that silently stopped
  // the open, create or import.
  // `action`: an id of toast.action (open, create, move …), as refuseWhileBusy takes.
  async function flushBeforeLeaving(action) {
    try {
      await flushProjectWork()
      return true
    } catch (err) {
      const label = render(msg(`toast.action.${action}`))
      log(
        `${label.charAt(0).toUpperCase()}${label.slice(1)}: the open project has changes that could not be saved (${err?.message ?? err})`,
        'warn',
        'Project',
      )
      return confirmDialog({
        title: t('ask.unsaved.title'),
        message: t('ask.unsaved.message', { why: txError(err), action: tx(msg(`toast.action.${action}`)) }),
        confirmLabel: t('ask.unsaved.confirm'),
      })
    }
  }

  // A run captures the open project's data and writes its result back on finish;
  // tearing that project down underneath it would land the result in the next one.
  // The progress overlay already blocks the UI, so this is the backstop for any
  // path that gets past it (keyboard, a workflow between stages).
  // `action`: an id of toast.action (open, create, move …); the log names it in English.
  function refuseWhileBusy(action) {
    if (!isBusy()) return false
    const label = render(msg(`toast.action.${action}`))
    log(
      `${label.charAt(0).toUpperCase()}${label.slice(1)}: not while a computation is running — cancel it or wait for it to finish`,
      'warn',
      'Project',
    )
    showToast(msg('toast.busy', { action: msg(`toast.action.${action}`) }), {
      detail: msg('toast.busyDetail'),
      kind: 'error',
      ms: 5000,
    })
    return true
  }

  // ── Blocking load overlay ───────────────────────────────────────────────────
  // Restoring a model still does a burst of synchronous work (decoding point
  // buffers, rebuilding tracks); the overlay stops the user acting on a
  // half-loaded project and then hitting the freeze mid-click.
  const projectLoading = ref(false)
  const projectLoadingProgress = ref(null)
  const projectLoadingLabel = ref(msg('loading.project'))

  // Run `fn` behind the overlay under `label`, always restoring the default label.
  // `await nextTick()` before the work so the overlay actually paints first.
  async function withLoadingOverlay(label, fn) {
    projectLoadingLabel.value = label
    projectLoading.value = true
    try {
      await nextTick()
      return await fn()
    } finally {
      projectLoading.value = false
      projectLoadingProgress.value = null
      projectLoadingLabel.value = msg('loading.project')
    }
  }

  // Progress sink shared by the two migration paths and the archive import, which
  // all report a running file count rather than a known total.
  const fileProgress = ({ files, done, label }) => {
    const n = files ?? done ?? 0
    projectLoadingProgress.value = { done: n, total: 0, label: msg('loading.files', { n, label }) }
  }

  // Drop all in-memory project state. Never purges: leaving a project to open
  // another must leave everything it saved on disk.
  function resetInMemoryProject() {
    clearAll(resetToViewer)
    clearSensors()
    clearProjectStores()
    clearViewerScene()
    // The compute workers keep what the last project left in them: model sessions,
    // decoded raster tiles, and garbage an idle worker never collects. A fresh pool
    // starts the next project with the tab's memory back (computeClient.js).
    releaseIdleWorkers()
  }

  // What a reopened project holds — the data that once filled the renderer's ~4 GB
  // V8 heap. Keypoints and matches are typed (24 B per keypoint, 8 B per
  // match, outside the heap) and live on disk, loaded on demand:
  // the counts are what the project holds, the cache figures what is resident now.
  // A DevTools heap snapshot is the measurement.
  function logHeapInventory() {
    let keypoints = 0
    for (const img of images.value) keypoints += img.kpCount ?? 0
    let matches = 0
    for (const entry of matchesStore.matchStore.values()) matches += entry.nMatches ?? 0
    const kc = imagesStore.keypointCacheStats(),
      mc = matchesStore.matchCacheStats()
    const mem = globalThis.performance?.memory
    log(
      `Heap inventory: ${keypoints.toLocaleString('en')} keypoints (${pluralize(kc.entries, 'image')} resident, ` +
        `${formatBytes(kc.bytes)} typed), ${matches.toLocaleString('en')} matches (${pluralize(mc.entries, 'pair')} resident, ` +
        `${formatBytes(mc.bytes)} typed)` +
        (mem?.usedJSHeapSize
          ? ` · JS memory (heap + ArrayBuffers) ${formatBytes(mem.usedJSHeapSize)}, heap limit ${formatBytes(mem.jsHeapSizeLimit)}`
          : ''),
      'info',
      'Project',
    )
  }

  // ── Open ────────────────────────────────────────────────────────────────────
  // → true when the project is open, false when it was refused, failed or waits on a
  // folder prompt.
  // One open at a time: a second click on a project (or a project file dropped while
  // one opens) would interleave two teardowns and restores. It is refused, not queued.
  let opening = false
  const nameOf = (id) => projects.value.find((p) => p.id === id)?.name ?? id
  async function openProject(id) {
    if (opening) return false
    opening = true
    try {
      return await openProjectNow(id)
    } finally {
      opening = false
    }
  }
  async function openProjectNow(id) {
    if (refuseWhileBusy('open')) return false
    if (!(await closedElsewhere(id, { name: nameOf(id) }))) return false
    const loadStarted = performance.now()
    if (!(await flushBeforeLeaving('open'))) return false
    // A folder-backed project has to be reachable before anything reads it: the
    // stored directory handle may need a permission grant (which needs a user
    // gesture) or may be dead. `openPlan` registers the root when it can and
    // otherwise tells us which prompt to raise — reading project.json first would
    // just fail in a way indistinguishable from a corrupt project.
    let plan
    try {
      plan = await openPlan(id)
    } catch (err) {
      const detail = String(err?.message ?? err)
      log(`Could not prepare project: ${detail}`, 'error', 'Project')
      showToast(msg('toast.openFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
      return false
    }
    if (plan.action !== 'open') {
      // Not opened yet: the folder prompt opens it once the user answers.
      folderPrompt.value = { id, action: plan.action, error: '' }
      return false
    }
    let projectData
    try {
      projectData = await switchProject(id)
    } catch (err) {
      const detail = String(err?.message ?? err)
      log(`Could not open project: ${detail}`, 'error', 'Project')
      showToast(msg('toast.openFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
      return false
    }
    if (!projectData) {
      log('Could not open project: project.json is missing or unreadable', 'error', 'Project')
      showToast(msg('toast.openFailed'), {
        detail: msg('toast.noProjectJson'),
        kind: 'error',
        ms: 6000,
      })
      return false
    }
    // A move during a run whose tab closed before the run ended left its browser copy.
    // Only now, with this tab holding the project's lease, can no other tab be using it.
    await dropBrowserCopy(id).catch(() => {})
    // endSwitch runs inside once the old project is cleared; the finally covers a
    // failure before that, so saving is never left held.
    try {
      await loadInto()
    } finally {
      endSwitch()
    }
    async function loadInto() {
      return withLoadingOverlay(msg('loading.project'), async () => {
        const timings = []
        const timed = async (phase, fn) => {
          const started = performance.now()
          const result = await fn()
          timings.push({ phase, ms: performance.now() - started })
          return result
        }
        if (projectData.crs) {
          await timed('projection', () => ensureProjection(projectData.crs).catch(() => {}))
        }
        // The destination is reachable and readable; only now is it safe to tear
        // down the project being left. Saves resume after (switchProject held them).
        try {
          resetInMemoryProject()
        } finally {
          endSwitch()
        }
        for (const note of takeFormatNotes(id)) log(`Project upgraded: ${note}`, 'info', 'Project')
        // Let the overlay actually paint before the synchronous restore work runs.
        await nextTick()
        await new Promise((r) => requestAnimationFrame(() => r()))
        // Restore sensors before images: EXIF auto-grouping reacts to the image list,
        // so the saved sensors must already be in place or it would mint duplicates
        // and clobber manual sensor assignments. Both have bespoke restore signatures,
        // so they stay manual; every other project-scoped store restores through the
        // registry below (matches, reconstruction, GCPs, footprints, poses).
        await timed('sensors', () => restoreSensors(id))
        // Sensors restore outside the registry (images depend on them); same rule as
        // restoreProjectStores: a read that finished after a switch must not stay.
        if (currentProjectId.value !== id) clearSensors()
        // restoreImages publishes the image list (ids + names) synchronously before
        // its first await; only previews and keypoints load after that. The registry
        // stores need the list, never the pixels, so both phases run concurrently.
        // Both phases feed one overlay view (utils/loadProgress.js), refreshed at most
        // once per frame: match restore reports once per pair file.
        let imagesState = { done: 0, total: projectData.images?.length ?? 0, label: '' }
        const storeStates = new Map()
        let refreshQueued = false
        const refreshProgress = () => {
          refreshQueued = false
          if (projectLoading.value && currentProjectId.value === id) {
            projectLoadingProgress.value = loadProgressView(imagesState, storeStates)
          }
        }
        const queueProgress = () => {
          if (refreshQueued) return
          refreshQueued = true
          requestAnimationFrame(refreshProgress)
        }
        const imagesDone = timed('images', () =>
          restoreImages(
            projectData.images || [],
            id,
            (done, total, label) => {
              imagesState = { done, total, label }
              queueProgress()
            },
            { groups: projectData.imageGroups, detectRun: projectData.detectRun },
          ),
        ).then(() => {
          imagesState = null
          refreshProgress()
        })
        const storesDone = timed('project stores', () =>
          restoreProjectStores({
            projectId: id,
            projectData,
            isCurrent: () => currentProjectId.value === id,
            onProgress: (store, state) => {
              storeStates.set(store, state)
              queueProgress()
            },
          }),
        )
        const [, storeTimings] = await Promise.all([imagesDone, storesDone])
        const detail = [...timings, ...storeTimings.map(({ store, ms }) => ({ phase: store, ms }))]
          .sort((a, b) => b.ms - a.ms)
          .map(({ phase, ms }) => `${phase} ${Math.round(ms)} ms`)
          .join(' · ')
        log(
          `Project load timing: ${Math.round(performance.now() - loadStarted)} ms total — ${detail}`,
          'info',
          'Project',
        )
        preloadDialogSettings(id)
        logHeapInventory()
        // restore() sets selectedCloud, which the watcher pushes into the viewer.
      })
    }
    // Not awaited: what follows the open (the Continue prompt of a stopped run) waits
    // for the user, and the open itself is done.
    if (currentProjectId.value === id) onProjectOpened?.(id)
    return true
  }

  // ── New project ─────────────────────────────────────────────────────────────
  async function handleCreateProject({ name, sceneType, crs, dirHandle = null }) {
    if (refuseWhileBusy('create')) return
    newProjectOpen.value = false
    if (!(await flushBeforeLeaving('create'))) return
    return withLoadingOverlay(msg('loading.creating'), async () => {
      if (crs) await ensureProjection(crs).catch(() => {})
      if (!dirHandle) {
        try {
          await createProject(name, sceneType, crs)
          try {
            resetInMemoryProject()
          } finally {
            endSwitch()
          }
        } catch (err) {
          const detail = String(err?.message ?? err)
          log(`Could not create project: ${detail}`, 'error', 'Project')
          showToast(msg('toast.createFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
          // The reopened dialog is a fresh mount: hand it what was typed (newProjectDraft.js).
          rememberNewProjectDraft({ name, sceneType, crs, dirHandle })
          newProjectCanCancel.value = !!currentProjectId.value
          newProjectOpen.value = true
        }
        return
      }

      // Folder-backed: the directory must be empty (websfm writes a whole tree into
      // it and prunes stale sidecars), so a non-empty one asks once.
      let res
      try {
        res = await createFolderProject(name, sceneType, crs, dirHandle)
      } catch (err) {
        res = { ok: false, error: String(err?.message ?? err) }
      }
      if (
        !res.ok &&
        res.needsConfirm &&
        (await confirmDialog({
          title: t('ask.folderNotEmpty.title'),
          message: t('ask.folderNotEmpty.create', { name: dirHandle.name }),
          confirmLabel: t('ask.folderNotEmpty.confirmCreate'),
        }))
      ) {
        try {
          res = await createFolderProject(name, sceneType, crs, dirHandle, { confirmed: true })
        } catch (err) {
          res = { ok: false, error: String(err?.message ?? err) }
        }
      }
      if (res.ok) {
        try {
          resetInMemoryProject()
        } finally {
          endSwitch()
        }
        log(`Project "${name}" created in folder "${dirHandle.name}"`, 'info', 'Project')
        return
      }
      log(`Could not create project in folder: ${render(res.error)}`, 'error', 'Project')
      showToast(msg('toast.folderFailed'), { detail: res.error, kind: 'error', ms: 6000 })
      rememberNewProjectDraft({ name, sceneType, crs, dirHandle })
      newProjectCanCancel.value = !!currentProjectId.value
      newProjectOpen.value = true
    })
  }

  // ── Example project ─────────────────────────────────────────────────────────
  // Download first (core/examples.js), so a failed download leaves no empty project
  // behind; then create the project, import the images as a drop would, and open
  // the example's walkthrough in the guide.
  async function openExample(id) {
    if (refuseWhileBusy('example')) return
    const example = EXAMPLES[id]
    projectPickerOpen.value = false
    newProjectOpen.value = false
    let files
    try {
      files = await withLoadingOverlay(msg('loading.example', { name: example.title }), () =>
        downloadExample(id, {
          onProgress: ({ done, total, bytes, totalBytes }) => {
            projectLoadingProgress.value = {
              done,
              total,
              label: msg('loading.examplePhotos'),
              detail: msg('loading.bytesOf', { done: fmtBytes(bytes), total: fmtBytes(totalBytes) }),
            }
          },
        }),
      )
    } catch (err) {
      const detail = String(err?.message ?? err)
      log(`Could not download the example: ${detail}`, 'error', 'Project')
      showToast(msg('toast.exampleFailed'), { detail: txError(err), kind: 'error', ms: 8000 })
      // Back to where the user came from, never to an empty, project-less app.
      if (!currentProjectId.value) {
        if (projects.value.length) projectPickerOpen.value = true
        else {
          newProjectCanCancel.value = false
          newProjectOpen.value = true
        }
      }
      return
    }
    const before = currentProjectId.value
    await handleCreateProject({ name: example.title, sceneType: example.sceneType, crs: example.crs })
    if (!currentProjectId.value || currentProjectId.value === before) return
    log(
      `Example "${example.title}": ${files.length} photos by ${example.credit} (${example.dataset}, ${example.license})`,
      'info',
      'Project',
    )
    await imagesStore.addImages(files)
    // The walkthrough's first steps are on the Reconstruct tab.
    onExampleOpened?.(id)
    if (example.tutorial) useGuideStore().openOp(example.tutorial)
  }

  // Cancelling the New Project dialog falls back to the picker when no project is
  // open yet, so the user is never left in an empty, project-less state.
  function handleCancelNewProject() {
    newProjectOpen.value = false
    if (!currentProjectId.value && projects.value.length > 0) {
      projectPickerOpen.value = true
    }
  }

  // ── Folder-backed projects ──────────────────────────────────────────────────
  // { id, action: 'reconnect' | 'repick', error } while a folder project is
  // waiting to be reached, else null. Held here (not in the modals store) because
  // it is a step *inside* opening a project, not a modal the user opens.
  const folderPrompt = ref(null)

  const folderPromptProject = computed(() =>
    folderPrompt.value ? projects.value.find((p) => p.id === folderPrompt.value.id) || null : null,
  )

  async function pickDirectory() {
    try {
      return await window.showDirectoryPicker({ mode: 'readwrite' })
    } catch (err) {
      if (err?.name !== 'AbortError') {
        log(`Choosing a folder failed: ${err?.message ?? err}`, 'error', 'Project')
      }
      return null
    }
  }

  // "Connect" in the reconnect dialog — the user gesture requestPermission needs.
  async function onFolderConnect() {
    const prompt = folderPrompt.value
    if (!prompt) return
    const res = await reconnectProjectFolder(prompt.id)
    if (!res.ok) {
      folderPrompt.value = { ...prompt, action: 'repick', error: res.error }
      return
    }
    folderPrompt.value = null
    await openProject(prompt.id)
  }

  // "Choose folder…" — re-point the project at a freshly picked directory.
  async function onFolderRepick() {
    const prompt = folderPrompt.value
    if (!prompt) return
    const dirHandle = await pickDirectory()
    if (!dirHandle) return
    const res = await relinkProjectFolder(prompt.id, dirHandle)
    if (!res.ok) {
      folderPrompt.value = { ...prompt, error: res.error }
      return
    }
    folderPrompt.value = null
    await openProject(prompt.id)
  }

  // "Cancel": back to the open project, or to the project list when none is open, so
  // the user is never left in an empty, project-less app.
  function cancelFolderPrompt() {
    folderPrompt.value = null
    if (currentProjectId.value) return
    if (projects.value.length) projectPickerOpen.value = true
    else {
      newProjectCanCancel.value = false
      newProjectOpen.value = true
    }
  }

  // Adopt a directory that already holds a project.json — the Dropbox/git sharing
  // path. Its internal ids are kept, so the same folder is the same project
  // wherever it is opened.
  async function openProjectFolder() {
    const dirHandle = await pickDirectory()
    if (!dirHandle) return
    const res = await adoptFolderProject(dirHandle)
    if (!res.ok) {
      log(`Opening the project folder failed: ${render(res.error)}`, 'error', 'Project')
      showToast(msg('toast.notProject'), { detail: res.error, kind: 'error', ms: 6000 })
      return
    }
    projectPickerOpen.value = false
    await openProject(res.id)
  }

  // Migration between backends. Both directions are a verified tree copy; only the
  // OPFS source is deleted afterwards — files on the user's disk are never removed
  // by websfm, so "move into browser storage" leaves the folder in place.
  //
  // The open project is then reopened from its new root. Its stores hold File handles
  // into the old one (image copies, masks, depth previews, products, LOD files,
  // reference rasters, the match document): a move to a folder deletes the tree they
  // point at, and a move back stops writing to it. The copies have the same names, and
  // the open path is the one place that fetches all of them.
  // Writes that failed before the move (browser storage full) are retried first: they
  // now land in the new root, and an open refuses to leave unsaved changes behind.
  // Project Settings ▸ Automatic backups put a document back on disk: the open project is read again,
  // as on open. → false when it could not be.
  async function reopenCurrentProject() {
    const id = currentProjectId.value
    return id ? openProject(id) : false
  }

  async function reopenMoved(id) {
    if (id !== currentProjectId.value) return
    await retryPersistence().catch((err) =>
      log(`Saving the unsaved changes again failed: ${err?.message ?? err}`, 'warn', 'Project'),
    )
    log('Reopening the project from its new location', 'info', 'Project')
    await openProject(id).catch((err) =>
      log(`Reopening the project failed: ${err?.message ?? err}`, 'error', 'Project'),
    )
  }

  // The move behind the overlay, said in the log and a toast. A folder that is not
  // empty is asked about between two attempts, outside the overlay, which would
  // otherwise cover the question. → true when the project moved.
  async function moveToFolder(id, dirHandle, opts = {}) {
    const attempt = (confirmed) =>
      withLoadingOverlay(msg('loading.toFolder'), () =>
        moveProjectToFolder(id, dirHandle, { ...opts, confirmed, onProgress: fileProgress }),
      )
    let res = await attempt(false)
    if (
      !res.ok &&
      res.needsConfirm &&
      (await confirmDialog({
        title: t('ask.folderNotEmpty.title'),
        message: t('ask.folderNotEmpty.move', { name: dirHandle.name }),
        confirmLabel: t('ask.folderNotEmpty.confirmMove'),
      }))
    ) {
      res = await attempt(true)
    }
    if (res.ok) {
      log(`Project moved to folder "${dirHandle.name}" (${res.files} files)`, 'info', 'Project')
      showToast(msg('toast.moved'), { detail: dirHandle.name })
    } else if (!res.needsConfirm) {
      log(`Move to folder failed: ${render(res.error)}`, 'error', 'Project')
      showToast(msg('toast.moveFailed'), { detail: res.error, kind: 'error', ms: 6000 })
    }
    return res.ok
  }

  async function moveCurrentProjectToFolder(id = currentProjectId.value) {
    if (!id || refuseWhileBusy('move')) return false
    // Failed writes do not stop a move (a full browser storage is the reason to move):
    // the copy holds what was saved, and reopenMoved retries the rest in the folder.
    await flushProjectWork().catch(() => {})
    const dirHandle = await pickDirectory()
    if (!dirHandle) return false
    if (!(await moveToFolder(id, dirHandle))) return false
    await reopenMoved(id)
    return true
  }

  // ── A big batch of photos into browser storage ──────────────────────────────
  // Before photos are added to a project in browser storage that will then hold
  // FOLDER_OFFER_TUNING.photosGiB of them or more, offer a folder on disk: the browser
  // may cap or clear its storage, and the products come to several times the photos.
  // Asked once per project and page; Keep in browser adds them as before. Firefox and
  // Safari cannot write folders, so there the log says it once.
  const bigImportAsked = new Set()
  async function offerFolderBeforeImport(files) {
    const id = currentProjectId.value
    const entry = projects.value.find((p) => p.id === id)
    const batchBytes = files.reduce((n, f) => n + (f.size || 0), 0)
    const projectBytes = useImagesStore().images.reduce((n, img) => n + (imageFileSize(img) ?? 0), 0)
    const verdict = bigImportOffer({
      entry,
      folderSupported: folderStorageSupported(),
      batchBytes,
      projectBytes,
      minBytes: FOLDER_OFFER_TUNING.photosGiB * 1024 ** 3,
      asked: bigImportAsked.has(id),
    })
    if (verdict.reason === 'no-folder-access') {
      bigImportAsked.add(id)
      log(
        `The project's photos come to ${formatBytes(verdict.totalBytes)}, all kept in browser storage; ` +
          'with its depth maps and products it will take several times that. Chrome and Edge can keep a project in a folder on disk instead.',
        'warn',
        'Project',
      )
      return
    }
    if (!verdict.offer) return
    bigImportAsked.add(id)
    const move = await confirmDialog({
      title: t('ask.bigImport.title'),
      message: t('ask.bigImport.message', { n: files.length, size: fmtBytes(verdict.totalBytes) }),
      confirmLabel: t('ask.bigImport.confirm'),
      cancelLabel: t('ask.bigImport.cancel'),
      danger: false,
    })
    if (!move) {
      log(`Adding ${formatBytes(batchBytes)} of photos to browser storage (the folder was declined)`, 'info', 'Project')
      return
    }
    if (!(await moveCurrentProjectToFolder(id)))
      log('The project stayed in browser storage; adding the photos there', 'info', 'Project')
  }

  // Duplicate: a browser project's copy goes into browser storage, a folder project's
  // into a folder the user picks (its data is on disk, often more than the browser
  // holds). The open project stays open; the copy is in the project list.
  async function duplicateProjectById(id) {
    const entry = projects.value.find((p) => p.id === id)
    if (!entry || refuseWhileBusy('duplicate')) return
    if (id === currentProjectId.value && !(await flushBeforeLeaving('duplicate'))) return
    const dirHandle = isFolderProject(entry) ? await pickDirectory() : null
    if (isFolderProject(entry) && !dirHandle) return
    const attempt = (confirmed) =>
      withLoadingOverlay(msg('loading.duplicating'), () =>
        duplicateProject(id, { dirHandle, confirmed, onProgress: fileProgress }),
      )
    let res
    try {
      res = await attempt(false)
      if (
        !res.ok &&
        res.needsConfirm &&
        (await confirmDialog({
          title: t('ask.folderNotEmpty.title'),
          message: t('ask.folderNotEmpty.duplicate', { name: dirHandle.name }),
          confirmLabel: t('ask.folderNotEmpty.confirmDuplicate'),
        }))
      ) {
        res = await attempt(true)
      }
    } catch (err) {
      res = { ok: false, error: err?.message ?? String(err) }
    }
    if (res.ok) {
      log(`Project "${entry.name}" duplicated as "${res.name}" (${res.files} files)`, 'info', 'Project')
      showToast(msg('toast.duplicated'), { detail: msg('toast.duplicatedDetail', { name: res.name }) })
    } else if (!res.needsConfirm) {
      log(`Duplicate project failed: ${render(res.error)}`, 'error', 'Project')
      showToast(msg('toast.duplicateFailed'), { detail: res.error, kind: 'error', ms: 6000 })
    }
  }

  // ── Browser storage full ─────────────────────────────────────────────────────
  // Any write that finds browser storage full asks here (utils/storageFull.js, through
  // utils/persistence.js for every tracked write): move the project to a folder on disk,
  // and the write — and a run in progress — carries on there. The browser copy stays
  // until nothing runs or waits to be saved, because a run still reads its files; then
  // it goes, and the project reopens from the folder as after any move. A tab closed
  // before that drops it at the next open (openProject).
  let movedDuringRun = null
  async function offerMoveOnStorageFull({ projectId = currentProjectId.value } = {}) {
    const entry = projects.value.find((p) => p.id === projectId)
    if (!entry || projectId !== currentProjectId.value || isFolderProject(entry)) return false
    if (typeof window.showDirectoryPicker !== 'function') return false
    const running = isBusy()
    for (;;) {
      const move = await confirmDialog({
        title: t('ask.storageFull.title'),
        message: t(running ? 'ask.storageFull.running' : 'ask.storageFull.idle'),
        confirmLabel: t('ask.storageFull.confirm'),
        cancelLabel: t(running ? 'ask.storageFull.stopRun' : 'ask.storageFull.notNow'),
        danger: false,
      })
      if (!move) {
        log(
          running
            ? 'Browser storage full: the run was stopped instead of moving the project to a folder'
            : 'Browser storage full: the project stayed in the browser; the changes are not saved',
          'warn',
          'Project',
        )
        return false
      }
      const dirHandle = await pickDirectory()
      if (dirHandle && (await moveToFolder(projectId, dirHandle, { keepBrowserCopy: true }))) {
        movedDuringRun = projectId
        log(
          running ? 'The run continues with the project in its folder' : 'The changes are saved in the folder',
          'info',
          'Project',
        )
        return true
      }
      // No folder picked, or the move failed: ask again, so stopping stays a choice.
    }
  }
  setStorageFullHandler(offerMoveOnStorageFull)
  // Nothing runs and nothing waits to be saved: the moved project's writes have all landed.
  watch([isBusy, pendingPersistence], async ([busy, pending]) => {
    if (busy || pending || !movedDuringRun) return
    const id = movedDuringRun
    movedDuringRun = null
    await dropBrowserCopy(id).catch((err) =>
      log(`Could not delete the browser copy of the moved project: ${err?.message ?? err}`, 'warn', 'Project'),
    )
    await reopenMoved(id)
  })

  async function moveCurrentProjectToBrowser(id = currentProjectId.value) {
    if (!id || refuseWhileBusy('move')) return
    if (!(await flushBeforeLeaving('move'))) return
    if (
      !(await confirmDialog({
        title: t('ask.toBrowser.title'),
        message: t('ask.toBrowser.message'),
        confirmLabel: t('ask.toBrowser.confirm'),
      }))
    )
      return
    let moved = false
    await withLoadingOverlay(msg('loading.toBrowser'), async () => {
      const res = await moveProjectToBrowser(id, { onProgress: fileProgress })
      if (res.ok) {
        moved = true
        log(`Project moved into browser storage (${res.files} files)`, 'info', 'Project')
        showToast(msg('toast.movedToBrowser'))
      } else {
        log(`Move into browser storage failed: ${render(res.error)}`, 'error', 'Project')
        showToast(msg('toast.moveFailed'), { detail: res.error, kind: 'error', ms: 6000 })
      }
    })
    if (moved) await reopenMoved(id)
  }

  // ── Project file (.websfm) ──────────────────────────────────────────────────
  // Save/load of a whole project as one file. Both directions block the UI behind
  // the same overlay as a project open: they rewrite (or create) a project on
  // disk, and a half-unpacked project must not be clickable.

  async function saveProjectFile({ includeDerived = true } = {}) {
    const id = currentProjectId.value
    if (!id) throw new Error('No project is open')
    await flushProjectWork()
    return exportProject(id, { includeDerived, onLog: (m, l, c) => log(m, l, c ?? 'Export') })
  }

  async function onSaveProject({ includeDerived }) {
    saveProjectOpen.value = false
    if (!currentProjectId.value) return
    try {
      const res = await saveProjectFile({ includeDerived })
      if (res?.cancelled) return
      showToast(msg('toast.fileWritten'), { detail: `${res.fileName} · ${fmtBytes(res.archiveBytes)}` })
    } catch (err) {
      const detail = String(err?.message ?? err)
      log(`Export project file failed: ${detail}`, 'error', 'Project')
      showToast(msg('toast.exportFileFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
    }
  }

  // Where an opened project file goes, where folders are possible: → a directory
  // handle (a folder checked to take it), false (browser storage) or null (cancelled).
  // A ZIP cannot be worked on in place, so it is always unpacked somewhere.
  async function pickProjectFilePlace(file) {
    if (!projectsStore.folderSupported) return false
    for (;;) {
      const where = await chooseDialog({
        title: t('ask.openFile.title'),
        message: t('ask.openFile.message', { name: file.name, size: fmtBytes(file.size) }),
        confirmLabel: t('ask.openFile.confirm'),
        altLabel: t('ask.openFile.alt'),
        danger: false,
      })
      if (where !== 'confirm') return where === 'alt' ? false : null
      const dirHandle = await pickDirectory()
      if (!dirHandle) continue
      const hasProjectJson = !!(await opfs.readJsonAt(dirHandle, 'project.json'))
      const verdict = newFolderVerdict({ isEmpty: await opfs.dirIsEmpty(dirHandle), hasProjectJson })
      if (verdict.ok) return dirHandle
      if (
        verdict.needsConfirm &&
        (await confirmDialog({
          title: t('ask.folderNotEmpty.title'),
          message: t('ask.folderNotEmpty.unpack', { name: dirHandle.name }),
          confirmLabel: t('ask.folderNotEmpty.confirmUnpack'),
          danger: false,
        }))
      )
        return dirHandle
      if (!verdict.needsConfirm) showToast(msg('toast.pickAnother'), { detail: verdict.error, kind: 'error', ms: 6000 })
    }
  }

  // A `.websfm` file always lands as a NEW project — never merged into the open
  // one. Importing then switching is therefore non-destructive, so it needs no
  // confirmation: the current project is untouched and still in the picker.
  async function importProjectFile(file) {
    if (!file || refuseWhileBusy('openFile')) return
    const dirHandle = await pickProjectFilePlace(file)
    if (dirHandle === null) return
    if (!(await flushBeforeLeaving('openFile'))) return
    const id = await withLoadingOverlay(msg('loading.file'), async () => {
      try {
        return await importProject(file, {
          onLog: (m, l, c) => log(m, l, c ?? 'Project'),
          onProgress: fileProgress,
          dirHandle: dirHandle || null,
        })
      } catch (err) {
        const detail = String(err?.message ?? err)
        log(`Open project file failed: ${detail}`, 'error', 'Project')
        showToast(msg('toast.openFileFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
        return null
      }
    })
    if (!id) return
    projectPickerOpen.value = false
    // Only when it opened: a failed open has shown its own error.
    if (await openProject(id)) showToast(msg('toast.opened'), { detail: currentProjectName.value || '' })
  }

  function onProjectFilePick(event) {
    const file = event.target.files?.[0]
    if (file) importProjectFile(file)
    event.target.value = ''
  }

  // ── Coordinate system ───────────────────────────────────────────────────────
  // Changing the project CRS re-projects everything stored in it, after a
  // confirmation that says what that touches: a CRS picked by accident while
  // searching must not silently move every GCP and camera. Resolves true once applied.
  async function handleSetCrs(crs) {
    if (!currentProjectId.value) return false
    const prevCrs = projects.value.find((p) => p.id === currentProjectId.value)?.crs || 'EPSG:4326'
    if (crs === prevCrs) return false
    await ensureProjection(crs).catch(() => {})
    if (
      !(await confirmDialog({
        title: t('ask.crs.title'),
        message: crsChangeMessage(prevCrs, crs),
        confirmLabel: t('ask.crs.confirm'),
      }))
    )
      return false
    await changeCrs(crs)
    return true
  }

  // The change itself: the project's CRS, with what is in it moved along.
  async function changeCrs(crs) {
    await ensureProjection(crs).catch(() => {})
    const prevCrs = projects.value.find((p) => p.id === currentProjectId.value)?.crs || 'EPSG:4326'
    await setProjectCrs(currentProjectId.value, crs, async (fromCrs, toCrs) => {
      await gcpsStore.reprojectGcps(fromCrs, toCrs)
      await footprintsStore.reprojectFootprints(fromCrs, toCrs)
      await posesStore.reprojectPoses(fromCrs, toCrs)
    })
    log(`Project CRS: ${prevCrs} → ${crs}`, 'info', 'Project')
  }

  function crsChangeMessage(fromCrs, toCrs) {
    const named = (code) => {
      const name = crsInfo(code).name
      return name && name !== code ? msg('ask.crs.named', { code, name }) : code
    }
    const polygons = footprintsStore.sets.reduce((n, s) => n + s.footprints.length, 0)
    const moved = [
      gcpsStore.gcps.length && msg('ask.crs.gcps', { n: gcpsStore.gcps.length }),
      posesStore.poses.length && msg('ask.crs.poses', { n: posesStore.poses.length }),
      polygons && msg('ask.crs.polygons', { n: polygons }),
    ].filter(Boolean)
    return [
      t('ask.crs.switch', { from: named(fromCrs), to: named(toCrs) }),
      moved.length ? t('ask.crs.reprojected', { what: moved }) : t('ask.crs.nothing'),
      reconstructionStore.georef && t('ask.crs.georef'),
      t('ask.crs.rasters'),
    ]
      .filter(Boolean)
      .join(' ')
  }

  // The one-click projected CRS offered while the project CRS is geographic
  // (reconstructionStore.crsSuggestion, core/crsSuggest.js). Same path as picking it
  // by hand; the log line carries the derived value and its inputs.
  async function applyCrsSuggestion(suggestion) {
    if (!suggestion?.code) return
    if (!(await handleSetCrs(suggestion.code))) return
    log(
      `Project CRS ${suggestion.code} (${suggestion.name}) was suggested from the median of ` +
        `${pluralize(suggestion.count, 'camera position')} at ${suggestion.lat.toFixed(4)}, ${suggestion.lon.toFixed(4)} (lat, lon)`,
      'info',
      'Project',
    )
  }

  // ── On start ────────────────────────────────────────────────────────────────
  // The project open last, kept in this browser so the next start can open it again
  // (Settings ▸ General ▸ On start). OPENING_KEY is set while that opening runs and
  // cleared when it returns: still set at the next start, the opening never finished
  // (the tab crashed or was closed), and the project list shows instead.
  const LAST_PROJECT_KEY = 'websfm.ui.lastProject'
  const OPENING_KEY = 'websfm.ui.openingProject'
  const readKey = (key) => {
    try {
      return prefGet(key)
    } catch {
      return null
    }
  }
  const writeKey = (key, value) => {
    try {
      if (value == null) prefRemove(key)
      else prefSet(key, value)
    } catch {
      // Storage blocked: the next start shows the project list.
    }
  }
  watch(currentProjectId, (id) => id && writeKey(LAST_PROJECT_KEY, id))

  // What the app shows once the project index is loaded: the first project's dialog,
  // the last project, or the project list (core/startupMemory.js startupChoice).
  async function openOnStart({ openLast }) {
    const interruptedId = readKey(OPENING_KEY)
    writeKey(OPENING_KEY, null)
    const choice = startupChoice({
      openLast,
      lastId: readKey(LAST_PROJECT_KEY),
      projectIds: projects.value.map((p) => p.id),
      interruptedId,
    })
    if (choice.action === 'new') {
      newProjectCanCancel.value = false
      newProjectOpen.value = true
      return
    }
    // Nobody asked for the last project: where another tab has it, this one shows the
    // list, which marks it.
    if (choice.action === 'open' && !(await isOpenElsewhere(choice.id))) {
      const name = nameOf(choice.id)
      log(`Opening the last project, "${name}" (Settings ▸ General ▸ On start)`, 'info', 'Project')
      writeKey(OPENING_KEY, choice.id)
      let opened
      try {
        opened = await openProject(choice.id)
      } finally {
        writeKey(OPENING_KEY, null)
      }
      // A folder project waiting for its permission has its own prompt, which falls
      // back to the list when cancelled.
      if (opened || folderPrompt.value) return
    }
    if (choice.reason === 'interrupted') {
      const name = nameOf(choice.id)
      log(
        `"${name}" did not finish opening the last time, so it was not opened again. Open it from the project list.`,
        'warn',
        'Project',
      )
      showToast(msg('toast.notReopened', { name }), { kind: 'info', ms: 8000 })
    }
    projectPickerOpen.value = true
  }

  // ── Project picker actions ──────────────────────────────────────────────────
  async function handleSwitchProject(id) {
    if (id === currentProjectId.value) {
      projectPickerOpen.value = false
      return
    }
    projectPickerOpen.value = false
    await openProject(id)
  }

  async function handleDeleteProject(id) {
    if (refuseWhileBusy('delete')) return
    // A failed save of the open project does not stop a delete: that project's
    // "Unsaved changes" card stays, and a deleted project's changes go with it.
    await flushProjectWork().catch(() => {})
    // Capture before deleting: deleteProjectById nulls currentProjectId itself.
    const wasCurrent = id === currentProjectId.value
    try {
      await deleteProjectById(id)
    } catch (err) {
      const detail = String(err?.message ?? err)
      log(`Deleting the project failed: ${detail}`, 'error', 'Project')
      showToast(msg('toast.deleteFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
      return
    }

    // Deleting the last project leaves nothing to pick — close the picker and go
    // straight to project creation (non-cancellable), never an empty list.
    if (projects.value.length === 0) {
      projectPickerOpen.value = false
      resetInMemoryProject()
      newProjectCanCancel.value = false
      newProjectOpen.value = true
      return
    }

    if (wasCurrent) {
      // Deleting the open project blanks the background and returns to the picker
      // (now non-dismissible, since currentProjectId is null) rather than silently
      // switching into some other project the user didn't choose.
      resetInMemoryProject()
      projectPickerOpen.value = true
    }
  }

  return {
    openOnStart,
    projectLoading,
    projectLoadingProgress,
    projectLoadingLabel,
    handleCreateProject,
    handleCancelNewProject,
    openExample,
    folderPrompt,
    folderPromptProject,
    onFolderConnect,
    onFolderRepick,
    cancelFolderPrompt,
    openProjectFolder,
    moveCurrentProjectToFolder,
    offerFolderBeforeImport,
    duplicateProjectById,
    moveCurrentProjectToBrowser,
    saveProjectFile,
    onSaveProject,
    importProjectFile,
    onProjectFilePick,
    handleSwitchProject,
    handleDeleteProject,
    handleSetCrs,
    changeCrs,
    applyCrsSuggestion,
    reopenCurrentProject,
  }
}
