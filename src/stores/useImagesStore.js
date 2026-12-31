// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computeSourceOf, pyramidSource } from '../utils/image.js'
import { photosLocation } from '../core/places.js'
import { needsPyramid } from '../core/io/rasterPyramid.js'
import { ref, markRaw, computed } from 'vue'
import { createIngest } from './images/ingest.js'
import { createDetection } from './images/detection.js'
import { createImageFiducials } from './images/fiducials.js'
import { createImageGroups } from './images/imageGroups.js'
import { createMaskImport } from './images/maskImport.js'
import { createPhotoText } from './images/photoText.js'
import { createKeypointCache } from './images/keypointCache.js'
import { defineStore } from 'pinia'
import { isTiff, canDecodeTiffNatively, nativeTiffBitsOk, nativeTiffDecodeResult } from '../utils/tiff.js'
import {
  transcodeTiff,
  buildPyramid,
  POOL_SIZE,
  imageQuality as imageQualityWorker,
  maskCompose,
  maskPaintLayer,
} from '../workers/computeClient.js'
import { encodeSignature, decodeSignature, nearDuplicates } from '../core/features/imageQuality.js'
import { captureSeconds } from '../core/sfm/rollingShutter.js'
import { dataUrlToBlob } from '../utils/maskCanvas.js'
import { useLog } from '../composables/useLog.js'
import * as opfs from '../utils/opfs.js'
import { createDocumentSaver } from '../utils/documentSaver.js'
import { useProjectsStore } from './useProjectsStore.js'
import { useMatchesStore } from './useMatchesStore.js'
import { mapConcurrent } from '../utils/concurrency.js'
import { normalizeImageGroups } from '../utils/imageGroups.js'
import { createImageThumbnails } from './images/thumbnails.js'
import { pluralize } from '../core/textFormat.js'
import { PROJECT_FORMAT_VERSION } from '../core/projectFormat.js'
import { APP_VERSION } from '../utils/appBuild.js'
import { imageIndexCsv } from '../core/io/imageIndex.js'
import { editCommand } from '../core/help/consoleEdits.js'
import { cleanNote, noteGist, noteForCommand } from '../core/notes.js'

// Reading one byte forces the browser to validate the file behind a blob (a File
// handle is re-checked on every read), so a moved or deleted file shows up here.
// Chromium does not throw for a deleted file's slice: the read comes back empty,
// so the byte has to actually arrive.
async function blobReadable(blob) {
  if (!blob?.size) return false
  try {
    return (await blob.slice(0, 1).arrayBuffer()).byteLength === 1
  } catch {
    return false
  }
}

// The same for a compute source: a pyramid descriptor's container Blob, or a
// blob: URL, whose first chunk is read and the rest left unread.
async function sourceReadable(source) {
  if (!source) return false
  if (typeof source !== 'string') return blobReadable(source.blob)
  try {
    const reader = (await fetch(source)).body.getReader()
    await reader.read()
    reader.cancel().catch(() => {})
    return true
  } catch {
    return false
  }
}

// The image set: source images, their metadata, keypoints, masks, depth maps, and
// sensor assignments. Project-scoped and persisted, but its restore/clear have
// bespoke signatures (and a strict ordering relative to sensors), so it is driven
// directly from App.vue rather than through the project-store registry for now.
export const useImagesStore = defineStore('images', () => {
  // What other stores do when a photo is removed (the reconstruction store forgets its
  // depth map): registered with onImageRemoved, so this store does not import the
  // stores that import it.
  const imageRemovedHooks = new Set()
  /** Run `fn(uuid)` when a photo is removed; returns the unregister. */
  function onImageRemoved(fn) {
    imageRemovedHooks.add(fn)
    return () => imageRemovedHooks.delete(fn)
  }
  const { log } = useLog()
  const projects = useProjectsStore()

  const images = ref([])
  const selectedId = ref(null)
  // User-named folders for the sidebar list — display only, never read by the
  // pipeline (see utils/imageGroups.js). Membership is `img.groupId`.
  const imageGroups = ref([])
  // The last finished Detect Features run over the photos: { wallMs, images, workers }
  // (images/detection.js), for the Quality Report's Runs; absent ⇒ not recorded.
  const detectRun = ref(null)
  // Gates read the COUNT, never the buffer: keypoints are loaded per image on demand
  // (below), so "not resident" says nothing about "not detected". A restore whose
  // keypoint file is missing sets kpStatus 'error' / kpCount 0 (restoreImages).
  const hasKeypoints = (img) => img?.kpStatus === 'done' && (img.kpCount ?? 0) > 0
  const keypointReadyImages = computed(() => images.value.filter(hasKeypoints))

  // Persist only when a project is open and OPFS is usable (see useProjectsStore).
  const isPersisting = () => projects.isPersisting

  // Keypoints: on disk, resident in a byte-budgeted LRU (images/keypointCache.js).
  const {
    residentKeypoints,
    holdKeypoints,
    ensureKeypoints,
    readKeypoints,
    resetKeypointCache,
    keypointCache,
    keypointCacheStats,
  } = createKeypointCache({
    hasKeypoints,
    imageById,
    isPersisting,
    log,
    projects,
    save,
  })

  // TIFF compute-source readiness. A TIFF's `computeUrl` (lossless PNG) is encoded
  // *after* the display JPEG so the viewer is usable sooner (see addImages), which
  // means a detection/dense request can race ingest and find `computeUrl` still
  // null. Compute consumers must `await whenComputeReady(img)` first. Keyed by
  // uuid; absent ⇒ ready now (non-TIFF, native-decode, restored-from-cache, or the
  // PNG already landed). Plain Map (never reactive, never persisted).
  const computeReady = new Map() // uuid -> { promise, resolve, reject }
  const activeImports = new Set()
  let restoreGeneration = 0
  const pendingWrites = new Set()
  const pendingWorkCount = ref(0)

  function trackWrite(promise) {
    pendingWorkCount.value++
    const tracked = Promise.resolve(promise).finally(() => {
      pendingWrites.delete(tracked)
      pendingWorkCount.value--
    })
    pendingWrites.add(tracked)
    return tracked
  }

  // Lifecycle operations call this before switching, exporting, moving or
  // deleting a project. Loop because a TIFF import can enqueue derived writes
  // after its original-image write has already completed. (project.json saves are
  // tracked persistence operations; the flushPersistence() that follows waits.)
  async function flushPendingWork() {
    while (activeImports.size || pendingWrites.size) {
      const pending = [...activeImports, ...pendingWrites]
      if (pending.length) await Promise.allSettled(pending)
      else await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  function markComputePending(uuid) {
    let resolve, reject
    const promise = new Promise((res, rej) => {
      resolve = res
      reject = rej
    })
    // Swallow the "unhandled rejection" warning if nothing is awaiting at the
    // moment we reject; real awaiters await `promise` directly and still see it.
    promise.catch(() => {})
    computeReady.set(uuid, { promise, resolve, reject })
  }
  function resolveComputeReady(uuid) {
    const e = computeReady.get(uuid)
    if (e) {
      computeReady.delete(uuid)
      e.resolve()
    }
  }
  function rejectComputeReady(uuid, err) {
    const e = computeReady.get(uuid)
    if (e) {
      computeReady.delete(uuid)
      e.reject(err)
    }
  }
  // Compute entry points call this before reading `computeUrl`. Resolves
  // immediately for anything that never had a pending PNG encode.
  async function whenComputeReady(img) {
    const e = computeReady.get(img?.uuid)
    if (e) await e.promise
  }

  // Write the project document with the current image list (project record +
  // per-image metadata). Was App.vue's `syncProject`; lives here now since this
  // store owns the image content. Other stores that mutate image-borne data (e.g.
  // sensor assignments) call this to re-persist.
  //
  // `save()` is fired from many concurrent async callbacks (per-image metadata
  // `.then`, per-map `updateDepth`), and each call rewrites the *whole* project
  // doc, so it goes through the shared document saver (utils/documentSaver.js):
  // coalesced to ≤ 2 ordered writes, each built from the state at write time.
  // `expectedProjectId` lets an async caller (an ingest batch) save only if its
  // project is still the open one.
  const saveProjectDocument = createDocumentSaver({
    label: 'project',
    currentProjectId: () => projects.currentProjectId,
    isPersisting,
    build: () => projectDocument(projects.currentProjectId),
    write: async (pid, doc) => {
      if (!doc) return
      await opfs.writeProject(pid, doc)
      await writeImageIndex(pid, doc.images)
    },
  })

  // images/index.csv (core/io/imageIndex.js) follows the document, and is written on
  // open for a project saved before it existed. Rewritten only when the files and
  // names changed since this tab last wrote it; chained, so writes land in call order.
  let indexChain = Promise.resolve()
  let writtenIndex = { pid: null, text: '' }
  function writeImageIndex(pid, list) {
    const text = imageIndexCsv(list)
    indexChain = indexChain
      .then(async () => {
        if (writtenIndex.pid === pid && writtenIndex.text === text) return
        await opfs.writeImageIndex(pid, text)
        writtenIndex = { pid, text }
      })
      .catch((err) => log(`Could not write images/index.csv: ${err?.message ?? err}`, 'warn', 'Project'))
    return indexChain
  }
  function save(expectedProjectId = projects.currentProjectId) {
    if (!isPersisting() || projects.currentProjectId !== expectedProjectId) return Promise.resolve()
    pendingWorkCount.value++
    return saveProjectDocument().finally(() => {
      pendingWorkCount.value--
    })
  }

  // A restored photo whose files are still loading (restoreImages): its mask and depth
  // preview are not on the record yet, only the saved flags.
  const restoringRecord = (img) => img.loading && img.file == null

  // A photo's status without the detection it is in: a document saved meanwhile (another photo
  // ended) says what the photo has, its features of before or none. A 'running' in it would
  // outlive the tab, and no later run would take the photo.
  const restingStatus = ({ kpStatus, kpCount }) => (kpStatus !== 'running' ? kpStatus : kpCount > 0 ? 'done' : 'idle')
  // Photos whose new features are not all on disk yet (images/detection.js writeFeatures): the
  // document says that they have none until they are.
  const unsavedFeatures = new Map()
  const hasUnsavedFeatures = (img) => unsavedFeatures.has(img.uuid)

  function projectDocument(pid) {
    const proj = projects.projects.find((p) => p.id === pid)
    if (!proj) return null
    return {
      ...proj,
      // Written from memory, so in this version's format (core/projectFormat.js). This
      // version opened it, so it is the newest that did (switchProject stamped it).
      formatVersion: PROJECT_FORMAT_VERSION,
      newestAppVersion: APP_VERSION,
      lastModified: new Date().toISOString(),
      imageGroups: imageGroups.value.map((g) => ({ id: g.id, name: g.name, collapsed: !!g.collapsed })),
      ...(detectRun.value ? { detectRun: { ...detectRun.value } } : {}),
      images: images.value.map((img) => {
        // eslint-disable-next-line no-unused-vars
        const { raw: _raw, ...metaToSave } = img.meta ?? {}
        const unsaved = hasUnsavedFeatures(img)
        return {
          id: img.id,
          uuid: img.uuid,
          name: img.name,
          sourceName: img.sourceName ?? img.name,
          kpStatus: unsaved ? 'idle' : restingStatus(img),
          kpCount: unsaved ? 0 : img.kpCount,
          kpMs: img.kpMs,
          detector: img.detector ?? null,
          descDim: img.descDim ?? null,
          descNorm: img.descNorm ?? null,
          detectScale: img.detectScale ?? null,
          detectSettings: img.detectSettings ?? null,
          // Tools ▸ Images ▾ ▸ Image quality; absent ⇒ never measured.
          quality: img.quality ?? null,
          // Right-click ▸ Note… (core/notes.js); absent ⇒ none.
          ...(img.note ? { note: img.note } : {}),
          // A photo still restoring has not loaded its mask or depth preview yet; a save
          // then (sensor auto-grouping during an open) keeps what its record said, or
          // the next open would never load them.
          hasMask: img.mask ? true : restoringRecord(img) ? !!img.hasMaskRecord : false,
          // The mask's content hash (Keep valid depth maps keys on it); absent ⇒ not known.
          maskHash: img.mask || (restoringRecord(img) && img.hasMaskRecord) ? (img.maskHash ?? null) : null,
          // Painted by hand (core/mask.js ▸ Layers): masks/<uuid>.paint.png and, with a
          // base, <uuid>.base.png beside the mask; absent ⇒ the mask is all base.
          ...(maskLayersRecord(img) ?? {}),
          hasDepth: img.depth ? true : restoringRecord(img) ? !!img.hasDepthRecord : false,
          sensorId: img.sensorId ?? null,
          groupId: img.groupId ?? null,
          // Disabled: left out of every later run (core/imageEnabled.js); absent ⇒ on.
          ...(img.enabled === false ? { enabled: false } : {}),
          // The text read on the photo (images/photoText.js); absent ⇒ never read.
          ...(img.textLines ? { textLines: img.textLines } : {}),
          // Fiducial detections (F4) are spots on the raster — tiny, and persisted
          // inline (independent of keypoint indices).
          fiducialDetections: img.fiducialDetections?.length ? img.fiducialDetections.map((d) => ({ ...d })) : [],
          // The marks a detection run left for review (core/sfm/fiducialReview.js); absent ⇒ none.
          ...(img.fiducialDrafts?.length ? { fiducialDrafts: img.fiducialDrafts.map((d) => ({ ...d })) } : {}),
          // The tiled pyramid's index for an image past the canvas limit (its tiles
          // are the images-derived/{uuid}.pyramid file).
          ...(img.pyramidIndex ? { pyramidIndex: img.pyramidIndex } : {}),
          meta: img.meta ? metaToSave : null,
        }
      }),
    }
  }

  // id → image, rebuilt lazily when the list changes. Per-image calls in a batch
  // (a depth run's updateDepth, a group's updateMask, the thumbnail queue) were each
  // a linear scan of the reactive list: O(N²) over thousands of images.
  const imageIndex = computed(() => {
    const m = new Map()
    for (const img of images.value) if (!m.has(img.id)) m.set(img.id, img)
    return m
  })
  function imageById(id) {
    return imageIndex.value.get(id) ?? null
  }

  const thumbnails = createImageThumbnails({
    imageById,
    currentProjectId: () => projects.currentProjectId,
    isPersisting,
    trackWrite,
    log,
    healImage: (id) => reportImageLoadError(id),
  })
  // Release every per-image object URL (display, compute, overlays, thumbnail).
  function releaseImageUrls(img) {
    URL.revokeObjectURL(img.url)
    if (img.computeUrl && img.computeUrl !== img.url) URL.revokeObjectURL(img.computeUrl)
    releasePreview(img.mask)
    releasePreview(img.depth)
    thumbnails.release(img.thumb)
  }

  function selectImage(id) {
    selectedId.value = id
  }

  // Adding images (images/ingest.js).
  const { addImages } = createIngest({
    activeImports,
    images,
    isPersisting,
    log,
    markComputePending,
    pendingWorkCount,
    projects,
    rejectComputeReady,
    resolveComputeReady,
    save,
    thumbnails,
    trackWrite,
  })

  function removeImage(id, onRemoved) {
    const idx = images.value.findIndex((img) => img.id === id)
    if (idx === -1) return false
    const img = images.value[idx]
    releaseImageUrls(img)
    images.value.splice(idx, 1)
    keypointCache.delete(img.uuid)
    if (selectedId.value === id) selectedId.value = null
    log(`Removed image: ${img.name}`, 'info', 'Images')
    useMatchesStore().removeMatchesForImage(img.uuid)
    dropFeatureSaves(img.uuid)
    for (const fn of imageRemovedHooks) fn(img.uuid)
    if (isPersisting()) {
      const pid = projects.currentProjectId
      opfs.deleteImage(pid, img.uuid).catch(() => {})
      opfs.deleteImageDerived(pid, img.uuid).catch(() => {})
      opfs.deleteKeypoints(pid, img.uuid).catch(() => {})
      opfs.deleteDescriptors(pid, img.uuid).catch(() => {})
      opfs.deleteMask(pid, img.uuid).catch(() => {})
      opfs.deleteDepth(pid, img.uuid).catch(() => {})
      save()
    }
    onRemoved?.(id)
    return true
  }

  // Rename is label-only. The stable id/uuid continue to key tabs, matches,
  // observations and persisted binary assets, so changing the display name does
  // not break any links to the image.
  function renameImage(id, name) {
    const img = imageById(id)
    const trimmed = name?.trim()
    if (!img || !trimmed || trimmed === img.name) return false
    const previous = img.name
    img.name = trimmed
    log(`Renamed image "${previous}" → "${trimmed}"`, 'info', 'Images', {
      channel: 'activity',
      command: editCommand('image rename', [previous, trimmed]),
    })
    if (isPersisting()) save()
    return true
  }

  // Right-click ▸ Note… (core/notes.js): a photo's note; blank text removes it.
  function setImageNote(id, text) {
    const img = imageById(id)
    const note = cleanNote(text)
    if (!img || note === (img.note ?? '')) return false
    img.note = note || null
    log(note ? `Note on "${img.name}": ${noteGist(note)}` : `Note on "${img.name}" removed`, 'info', 'Images', {
      channel: 'activity',
      command: editCommand('image note', note ? [img.name, noteForCommand(note)] : [img.name]),
    })
    if (isPersisting()) save()
    return true
  }

  // Disable / Enable (core/imageEnabled.js): the flag only; each run reads it.
  // → how many images changed.
  function setImagesEnabled(ids, enabled) {
    const changed = []
    for (const id of ids) {
      const img = imageById(id)
      if (!img || (img.enabled !== false) === !!enabled) continue
      img.enabled = !!enabled
      changed.push(img)
    }
    if (!changed.length) return 0
    const what = changed.length === 1 ? `"${changed[0].name}"` : `${changed.length} images`
    log(
      enabled ? `Enabled ${what}: later runs use it again` : `Disabled ${what}: later runs leave it out`,
      'info',
      'Images',
      {
        channel: 'activity',
        command: editCommand(`image ${enabled ? 'enable' : 'disable'}`, [changed.map((img) => img.name)]),
      },
    )
    if (isPersisting()) save()
    return changed.length
  }

  // Image groups (images/imageGroups.js).
  const {
    createImageGroup,
    renameImageGroup,
    removeImageGroup,
    setImagesGroup,
    setImageGroupCollapsed,
    moveImageGroup,
  } = createImageGroups({
    imageGroups,
    images,
    isPersisting,
    log,
    save,
  })

  // ── Image source liveness ─────────────────────────────────────────────────
  // `img.url` is a blob: URL, which is a handle to a FILE — not a copy of the
  // bytes. An in-session image's handle points at the user's original file on
  // disk (utils/image.js), a restored one's at the OPFS copy (opfs.getFile());
  // both are re-validated by the browser on every read. So either can die
  // mid-session — the original is moved/renamed/re-synced/cleaned up, best-effort
  // OPFS is evicted — and the browser then fails the <img> with
  // ERR_FILE_NOT_FOUND. Nothing else notices: matching reads descriptors rather
  // than pixels, so a long run can finish against images the viewer can no longer
  // show, and the first symptom is a blank tab.
  //
  // Every <img> bound to `img.url` reports its failure here. The OPFS copy is
  // written at ingest and is the authority, so the first response is to re-create
  // the URL from it; only when that fails too is the image flagged lost. One heal
  // attempt per image per session — the fresh URL re-renders the <img>, and a
  // second failure must land on the flag instead of looping.
  //
  // The PROMISE is cached, not just the fact of an attempt: several views can
  // render one image at once (viewer + metadata table + mask manager), so their
  // error events arrive together, and a second caller that skipped the in-flight
  // heal would flag the image as lost while the first is busy repairing it.
  const urlHeal = new Map() // uuid → Promise<boolean>

  function healImageUrl(img) {
    let attempt = urlHeal.get(img.uuid)
    if (!attempt) {
      attempt = refreshImageUrl(img)
        .then((healed) => {
          if (healed) {
            log(
              `Image source recovered from project storage: ${img.name} — the file it was ` +
                'loaded from is no longer readable (moved, renamed, or deleted)',
              'warn',
              'Images',
            )
          }
          return healed
        })
        .catch((err) => {
          log(`Recovering ${img.name} from project storage failed: ${err?.message ?? err}`, 'error', 'Images')
          return false
        })
      urlHeal.set(img.uuid, attempt)
    }
    return attempt
  }

  // Re-create `url` (and `computeUrl`) from the OPFS copy. Returns false when
  // there is nothing to heal from, leaving the image untouched.
  async function refreshImageUrl(img) {
    const projectId = projects.currentProjectId
    if (!projectId || !isPersisting()) return false

    // Read before use, so a heal can't hand back a second dead URL that fails
    // on first paint.
    const readable = blobReadable
    let displayBlob, computeBlob
    if (img.computePyramid) {
      // Its compute pixels are the pyramid (a Blob, not a URL); only the display heals.
      displayBlob = await opfs.loadImageDerivedBlob(projectId, img.uuid, 'display')
      if (!(await readable(displayBlob))) return false
      URL.revokeObjectURL(img.url)
      img.url = URL.createObjectURL(displayBlob)
      return true
    } else if (
      isTiff(img.sourceName ?? img.name) &&
      (nativeTiffDecodeResult() !== true || (img.computeUrl && img.computeUrl !== img.url))
    ) {
      // A non-native engine can't decode the raw TIFF, and a 16-bit one was transcoded
      // even where it can (canUseNativeTiff), so only the transcode cache is usable here. Re-transcoding is what reopening the project does;
      // it isn't worth running from an <img> error handler.
      ;[displayBlob, computeBlob] = await Promise.all([
        opfs.loadImageDerivedBlob(projectId, img.uuid, 'display'),
        opfs.loadImageDerivedBlob(projectId, img.uuid, 'compute'),
      ])
      if (!(await readable(displayBlob)) || !(await readable(computeBlob))) return false
    } else {
      displayBlob = await opfs.loadImageBlob(projectId, img.uuid).catch(() => null)
      if (!(await readable(displayBlob))) return false
      computeBlob = displayBlob
    }

    const hadSeparateCompute = img.computeUrl && img.computeUrl !== img.url
    URL.revokeObjectURL(img.url)
    if (hadSeparateCompute) URL.revokeObjectURL(img.computeUrl)
    img.url = URL.createObjectURL(displayBlob)
    img.computeUrl = computeBlob === displayBlob ? img.url : URL.createObjectURL(computeBlob)
    return true
  }

  // Called by every <img> that renders `img.url` (viewer, metadata table, image
  // info, mask manager, auto-mask) from its @error handler.
  async function reportImageLoadError(id) {
    const img = imageById(id)
    // previewPending is the TIFF transcode's own placeholder window: the raw blob
    // is expected to fail there and the transcode is already on its way.
    if (!img || img.previewFailed || img.previewPending) return false

    if (await healImageUrl(img)) return true

    // Re-resolve: the image may have been removed, or already flagged by a
    // sibling view, while the heal attempt ran.
    const still = imageById(id)
    if (!still || still.previewFailed) return false
    still.previewFailed = true
    still.previewFailReason = 'source-lost'
    log(
      `Image unavailable: ${still.name} — the browser can no longer read its pixels, and there ` +
        'is no usable copy in project storage. Re-add the file to restore it; detection, dense ' +
        'MVS and orthophoto generation will fail for this image until you do.',
      'error',
      'Images',
    )
    return false
  }

  // Before a long run (the Workflow Builder's start): is every image's compute
  // source still readable? A dead one is otherwise only found when a stage reads
  // its pixels, possibly an hour in. One small read per image, the same test the
  // heal uses; an unreadable image goes through the <img> error path, so it is
  // healed from project storage where it can be and flagged lost where it cannot.
  // → the images that will fail
  async function probeImageSources() {
    const lost = []
    await mapConcurrent([...images.value], 8, async (img) => {
      if (img.previewFailReason === 'source-lost') {
        lost.push(img)
        return
      }
      if (await sourceReadable(computeSourceOf(img))) return
      if (await reportImageLoadError(img.id)) return
      if (imageById(img.id)?.previewFailReason === 'source-lost') lost.push(img)
    })
    return lost
  }

  // `persist` false updates only the in-memory mask (so undo/redo, the viewer
  // overlay, and the sidebar badge stay live) WITHOUT the OPFS write, log line,
  // or project save — used for the many intermediate commits during a mask-edit
  // session, which flushes once (persist true) when editing closes.
  // A mask or depth preview on an image record: `{ blob, url }`. The Blob holds the
  // PNG bytes outside the V8 heap (after a restore it is the OPFS File itself, read
  // only when something decodes it); `url` is its blob: URL for the viewers, and
  // workers are handed the Blob. Never a base64 data URL: that was one heap string
  // per image for the whole session. `source` is a Blob/File or a
  // data: URL (a canvas export), decoded once here.
  function previewOf(source) {
    if (!source) return null
    const blob = typeof source === 'string' ? dataUrlToBlob(source) : source
    return markRaw({ blob, url: URL.createObjectURL(blob) })
  }
  function releasePreview(p) {
    if (p?.url) URL.revokeObjectURL(p.url)
  }

  // A photo's mask layers as its record keeps them, or null for none; a photo still
  // restoring keeps what its record said.
  function maskLayersRecord(img) {
    if (img.maskLayers) return { maskPaint: true, ...(img.maskLayers.base ? { maskBase: true } : {}) }
    if (restoringRecord(img) && img.maskLayersRecord) return { ...img.maskLayersRecord }
    return null
  }

  // ── Masks (core/mask.js ▸ Layers) ─────────────────────────────────────────────
  // `img.mask` is the mask every run reads, a preview record as above. `img.maskLayers`
  // is null while that mask is all base (rules, mask files, or a mask kept from before
  // layers), and { base, paint } (PNG Blobs or null) once the photo was painted by hand:
  // the mask is then the base with the painting on top, and rules or files run again
  // change the base alone. `pending` marks hand edits still only in memory (mask edit
  // open), whose painted layer is worked out when they are saved.
  //
  // Each change takes a number per photo, so a compose that resolves after a newer
  // change is dropped.
  const maskSeq = new Map()
  const nextMaskSeq = (img) => {
    const n = (maskSeq.get(img.id) ?? 0) + 1
    maskSeq.set(img.id, n)
    return n
  }
  const isMaskSeq = (img, n) => maskSeq.get(img.id) === n
  const asBlob = (source) => (!source ? null : typeof source === 'string' ? dataUrlToBlob(source) : source)

  /** The base of a photo's mask: what rules and files made (its mask while unpainted). */
  function maskBaseOf(img) {
    return img.maskLayers ? img.maskLayers.base : (img.mask?.blob ?? null)
  }
  /** Whether a photo's mask has hand painting on top of its base. */
  function hasMaskPaint(img) {
    return !!img.maskLayers
  }

  // The mask itself (`source` a Blob, data URL or null); written with its layers when
  // `persist`.
  function setMask(img, source, persist) {
    const blob = asBlob(source)
    if (img.mask?.blob !== blob || !blob) {
      releasePreview(img.mask)
      img.mask = previewOf(blob)
      img.hasMaskRecord = !!img.mask
      img.maskHash = null
      // The new mask's content hash, for Keep valid depth maps (stores/reconstruction/
      // dense.js depthCamera): a mask edited to the same file size is still a new mask.
      if (img.mask) {
        const own = img.mask.blob
        own
          .arrayBuffer()
          .then((buf) => {
            if (img.mask?.blob !== own) return
            const bytes = new Uint8Array(buf)
            let h = 2166136261
            for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619) >>> 0
            img.maskHash = h.toString(16)
            if (persist && isPersisting()) save()
          })
          .catch(() => {
            // An unreadable blob keeps maskHash null: depth maps then count the mask as new.
          })
      }
    }
    if (persist) persistMask(img)
  }

  // The mask and its layer files to project storage, said once the writes have landed,
  // or why they did not (a full disk says so: opfs.js storageFullError; the failure also
  // stays on the unsaved-changes banner).
  function persistMask(img) {
    const set = !!img.mask
    if (!isPersisting()) {
      log(set ? `Mask set: ${img.name}` : `Mask cleared: ${img.name}`, 'info', 'Images')
      return
    }
    const pid = projects.currentProjectId
    const layers = img.maskLayers
    const writes = [
      set ? opfs.saveMask(pid, img.uuid, img.mask.blob) : opfs.deleteMask(pid, img.uuid, { layers: false }),
    ]
    if (layers || img.maskLayersSaved) {
      writes.push(opfs.saveMaskLayer(pid, img.uuid, 'base', layers?.base ?? null))
      writes.push(opfs.saveMaskLayer(pid, img.uuid, 'paint', layers?.paint ?? null))
      img.maskLayersSaved = !!layers
    }
    Promise.all(writes).then(
      () => log(set ? `Mask saved: ${img.name}` : `Mask cleared: ${img.name}`, 'info', 'Images'),
      (err) =>
        log(`${set ? 'Saving' : 'Clearing'} the mask of ${img.name} failed: ${err?.message ?? err}`, 'error', 'Images'),
    )
    save()
  }

  // Hand edits still in memory: their painted layer, before the base changes under them.
  async function settlePaint(img) {
    const layers = img.maskLayers
    if (!layers?.pending) return
    layers.paint = await maskPaintLayer(img.mask?.blob ?? null, layers.base)
    layers.pending = false
  }

  /**
   * The base of a photo's mask, from rules or a mask file (`source` a Blob, data URL or
   * null): the mask itself while the photo is unpainted, else the base under its
   * painting, which stays. `persist` false keeps it in memory only.
   */
  async function updateMask(imageId, source, persist = true) {
    const img = imageById(imageId)
    if (!img) return
    const layers = img.maskLayers
    if (!layers) {
      nextMaskSeq(img)
      setMask(img, source, persist)
      return
    }
    const n = nextMaskSeq(img)
    await settlePaint(img)
    if (!isMaskSeq(img, n) || img.maskLayers !== layers) return
    layers.base = asBlob(source)
    const mask = await maskCompose(layers.base, layers.paint)
    if (isMaskSeq(img, n)) setMask(img, mask, persist)
  }

  /**
   * A photo's mask as painted by hand in the image viewer (`source` the whole mask, a
   * Blob or null): its painted layer is what differs from the base. `persist` false
   * (while mask edit is open) keeps it in memory; the layer is worked out when saved.
   */
  async function paintMask(imageId, source, persist = true) {
    const img = imageById(imageId)
    if (!img) return
    if (!img.maskLayers) img.maskLayers = { base: img.mask?.blob ?? null, paint: null, pending: false }
    const layers = img.maskLayers
    layers.pending = true
    const n = nextMaskSeq(img)
    setMask(img, source, false)
    if (!persist) return
    let paint
    try {
      paint = await maskPaintLayer(img.mask?.blob ?? null, layers.base)
    } catch (err) {
      // The painting stays in memory, pending: the next save or rule works it out again.
      if (isMaskSeq(img, n)) log(`Saving the mask of ${img.name} failed: ${err?.message ?? err}`, 'error', 'Images')
      return
    }
    if (!isMaskSeq(img, n) || img.maskLayers !== layers) return
    layers.paint = paint
    layers.pending = false
    // Painted back to the base: no painting left.
    if (!paint) img.maskLayers = null
    persistMask(img)
  }

  /** A photo's whole mask gone: rules, files and painting. */
  function clearMask(imageId) {
    const img = imageById(imageId)
    if (!img) return
    nextMaskSeq(img)
    img.maskLayers = null
    setMask(img, null, true)
  }

  /**
   * Masks ▸ Clear on several photos at once, a hand edit (logged on Activity with the
   * console command that makes it). → how many photos had a mask.
   */
  function clearMasks(imageIds) {
    const imgs = imageIds.map(imageById).filter((img) => img && (img.mask || img.maskLayers))
    for (const img of imgs) clearMask(img.id)
    if (imgs.length)
      log(`Masks cleared: ${pluralize(imgs.length, 'photo')}`, 'info', 'Images', {
        channel: 'activity',
        command: editCommand('mask clear', [imgs.map((img) => img.name)]),
      })
    return imgs.length
  }

  // `{ quiet, persistSync }`: a depth run updates hundreds of images at once, so it
  // logs once and syncs project.json once itself instead of per image.
  function updateDepth(imageId, source, { quiet = false, persistSync = true } = {}) {
    const img = imageById(imageId)
    if (!img) return
    releasePreview(img.depth)
    img.depth = previewOf(source)
    if (!quiet) log(img.depth ? `Depth map saved: ${img.name}` : `Depth map cleared: ${img.name}`, 'debug', 'Images')
    if (isPersisting()) {
      const pid = projects.currentProjectId
      if (img.depth)
        opfs
          .saveDepth(pid, img.uuid, img.depth.blob)
          .catch((err) => log(`Saving the depth map of ${img.name} failed: ${err?.message ?? err}`, 'warn', 'Images'))
      else opfs.deleteDepth(pid, img.uuid).catch(() => {})
      if (persistSync) save()
    }
  }

  // Fiducial marks and detections (images/fiducials.js).
  const {
    addFiducialObservations,
    setFiducialDetection,
    removeFiducialDetection,
    acceptFiducialDraft,
    rejectFiducialDraft,
    acceptFiducialDraftsAbove,
    detectFiducialsForSensor,
    detectReseauForSensor,
    stitchReseauHalvesForSensor,
    splitPanoramicForSensor,
  } = createImageFiducials({
    imageById,
    images,
    isPersisting,
    log,
    save,
    updateMask,
    maskBaseOf,
    whenComputeReady,
    addImages,
    removeImage: (id) => removeImage(id),
  })

  // The text on the photos (images/photoText.js): Masks ▸ Text.
  const { readPhotoTexts, hasPhotoText } = createPhotoText({ images, log, save, whenComputeReady })

  // Masks ▸ Import folder (images/maskImport.js).
  const { planMaskImport, importMaskFiles } = createMaskImport({ imageById, images, log, updateMask, maskBaseOf })

  // Keypoint detection and feature import (images/detection.js).
  const { detectOne, detectAll, importFeatures, clearKeypoints, dropFeatureSaves } = createDetection({
    detectRun,
    holdKeypoints,
    imageById,
    images,
    isPersisting,
    keypointCache,
    log,
    projects,
    save,
    trackWrite,
    unsavedFeatures,
    whenComputeReady,
  })

  // Reset the in-memory image session. Pass { purge: true } to also persist the
  // emptied list (overwriting project.json) — do NOT purge on project switch/close:
  // currentProjectId already names the project being opened, whose project.json
  // restore is about to read.
  function clearAll(onCleared, { purge = false } = {}) {
    restoreGeneration++
    const n = images.value.length
    for (const img of images.value) releaseImageUrls(img)
    thumbnails.reset()
    resetKeypointCache()
    images.value = []
    imageGroups.value = []
    detectRun.value = null
    selectedId.value = null
    urlHeal.clear()
    if (n > 0) log(`Session cleared (${n} image${n !== 1 ? 's' : ''} removed)`, 'warn', 'Images')
    if (purge && isPersisting()) save()
    onCleared?.()
  }

  // Restore the cheap project.json records immediately, then hydrate pixels,
  // features and overlays with bounded concurrency. The returned promise does not
  // resolve until hydration finishes: project open uses that contract to keep its
  // loading overlay up, so command guards and viewers never observe a nominally
  // open project whose required image state is still empty.
  async function restoreImages(records, projectId, onProgress, { groups, detectRun: lastDetect } = {}) {
    for (const img of images.value) releaseImageUrls(img)
    thumbnails.reset()
    resetKeypointCache()
    images.value = []
    imageGroups.value = normalizeImageGroups(groups)
    detectRun.value = lastDetect?.wallMs > 0 ? { ...lastDetect } : null
    const groupIds = new Set(imageGroups.value.map((g) => g.id))
    selectedId.value = null
    // Fresh URLs from fresh handles — a previous session's heal attempts say
    // nothing about whether these can be re-read.
    urlHeal.clear()

    const generation = ++restoreGeneration
    // The list (ids, names, metadata) is published before the first await: the project
    // stores restore alongside it (useProjectLifecycle ▸ openProject) and resolve against
    // it. Read while it is still empty, the poses' EXIF sync took every photo for removed
    // and dropped its camera position, and saved that.
    const restored = records.map((record) => ({
      id: record.id,
      uuid: record.uuid,
      name: record.name,
      sourceName: record.sourceName ?? record.name,
      url: null,
      computeUrl: null,
      file: null,
      meta: record.meta,
      sensorId: record.sensorId ?? null,
      groupId: groupIds.has(record.groupId) ? record.groupId : null,
      enabled: record.enabled !== false,
      loading: true,
      previewPending: true,
      previewFailed: false,
      previewFailReason: null,
      kpStatus: restingStatus(record),
      kpCount: record.kpCount || 0,
      kpRev: 0,
      kpMs: record.kpMs || 0,
      detector: record.detector ?? 'sift',
      descDim: record.descDim ?? 128,
      descNorm: record.descNorm ?? null,
      detectScale: record.detectScale ?? null,
      detectSettings: record.detectSettings ?? null,
      quality: record.quality ?? null,
      note: typeof record.note === 'string' && record.note ? record.note : null,
      mask: null,
      // Known before the mask itself loads: what a depth run keys the mask by.
      hasMaskRecord: !!record.hasMask,
      maskHash: record.maskHash ?? null,
      maskLayers: null,
      maskLayersRecord: record.maskPaint ? { maskPaint: true, ...(record.maskBase ? { maskBase: true } : {}) } : null,
      maskLayersSaved: !!record.maskPaint,
      hasDepthRecord: !!record.hasDepth,
      depth: null,
      // Filled on demand (a row in view) from images-derived/{uuid}.thumb — never at open.
      thumb: null,
      fiducialDetections: Array.isArray(record.fiducialDetections)
        ? record.fiducialDetections.map((d) => ({ ...d }))
        : [],
      fiducialDrafts: Array.isArray(record.fiducialDrafts) ? record.fiducialDrafts.map((d) => ({ ...d })) : [],
      textLines: record.textLines ?? null,
      pyramidIndex: record.pyramidIndex ? markRaw(record.pyramidIndex) : null,
      computePyramid: null,
    }))
    images.value = restored

    // Keypoints are NOT read at open (ensureKeypoints / readKeypoints load them per
    // image when something needs them); one directory listing tells which images
    // still have a keypoint file, so a lost sidecar is flagged now, not later.
    const kpFiles = records.some((r) => restingStatus(r) === 'done')
      ? await opfs.listKeypointFiles(projectId)
      : new Set()
    if (generation !== restoreGeneration) return
    if (isPersisting()) writeImageIndex(projectId, records)
    const missingKp = []
    records.forEach((record, index) => {
      if (restingStatus(record) !== 'done' || kpFiles.has(record.uuid)) return
      missingKp.push(record.name)
      // The store's proxy, not the raw entry in `restored` (see the loader below).
      Object.assign(images.value[index], { kpStatus: 'error', kpCount: 0 })
    })
    for (const name of missingKp.slice(0, 20)) {
      log(`Keypoints missing for ${name} — run Detect Features again`, 'warn', 'Detection')
    }
    if (missingKp.length > 20)
      log(`Keypoints missing for ${pluralize(missingKp.length - 20, 'more image')}`, 'warn', 'Detection')

    const total = records.length
    if (total === 0) {
      log('Project loaded: 0 images', 'success', 'Project')
      return
    }
    let done = 0
    // One directory walk for the whole restore (opfs.projectSubDirs); a failure leaves
    // the loaders walking per file, as before.
    const dirNames = [
      'images',
      ...(records.some((r) => r.hasMask || r.maskPaint) ? ['masks'] : []),
      ...(records.some((r) => r.hasDepth) ? ['depthmaps'] : []),
    ]
    const dirs = await opfs.projectSubDirs(projectId, dirNames).catch(() => null)
    await mapConcurrent(records, 12, async (record, index) => {
      // `images` is a deep ref: assigning `restored` above makes its entries
      // reactive proxies, but the entries retained in the local `restored` array
      // remain raw. Mutating a raw entry updates its target without notifying Vue,
      // leaving computed guards such as `imagesLoading` cached at true forever.
      // Always mutate the proxy owned by the store.
      const img = images.value[index]
      try {
        // Load the original lazily — a TIFF cache hit needs neither the
        // original nor a (re-)decode, so we skip the OPFS read entirely there.
        let blob = null
        const loadOriginal = async () => (blob ??= await opfs.loadImageBlob(projectId, record.uuid, dirs))
        // OPFS keeps the original file, so TIFFs need the same transcode as on
        // ingest (the Blob has no name, so classify by the record's name).
        let url,
          computeUrl,
          computePyramid = null
        const pyr =
          isTiff(record.sourceName ?? record.name) &&
          (record.pyramidIndex || (record.meta?.width && needsPyramid(record.meta.width, record.meta.height)))
        if (pyr) {
          // Past the canvas limit: the reduced display JPEG + the tile container, or a
          // rebuild from the original when either is missing.
          const [displayBlob, pyramidBlob] = await Promise.all([
            opfs.loadImageDerivedBlob(projectId, record.uuid, 'display'),
            opfs.loadImageDerivedBlob(projectId, record.uuid, 'pyramid'),
          ])
          let index = record.pyramidIndex
          let display = displayBlob,
            container = pyramidBlob
          if (!(index && display && container && container.size === index.bytes)) {
            log(`Building tiled pyramid (no cache): ${record.name}`, 'info', 'Images')
            const t = await buildPyramid(await loadOriginal())
            index = t.index
            display = t.displayBlob
            container = t.blob
            if (isPersisting()) {
              opfs
                .saveImageDerived(projectId, record.uuid, 'display', display)
                .catch((err) =>
                  log(`Saving the display copy of ${record.name} failed: ${err?.message ?? err}`, 'error', 'Images'),
                )
              opfs
                .saveImageDerived(projectId, record.uuid, 'pyramid', container)
                .catch((err) =>
                  log(`Saving the image pyramid of ${record.name} failed: ${err?.message ?? err}`, 'error', 'Images'),
                )
            }
          } else {
            log(`Restored tiled pyramid from cache: ${record.name}`, 'info', 'Images')
          }
          url = URL.createObjectURL(display)
          computeUrl = null
          computePyramid = markRaw(pyramidSource(record.uuid, index, container))
          img.pyramidIndex = markRaw(index)
        } else if (isTiff(record.sourceName ?? record.name)) {
          // Native-decode probe is session-cached; only feed it the original on
          // the first TIFF, when the result isn't known yet.
          const known = nativeTiffDecodeResult()
          const engine = known !== null ? known : await canDecodeTiffNatively(await loadOriginal())
          if (engine && (await nativeTiffBitsOk(await loadOriginal()))) {
            url = URL.createObjectURL(await loadOriginal())
            computeUrl = url
          } else {
            // Prefer the OPFS transcode cache (both blobs required — a partial
            // cache must not leave computeUrl pointing at nothing). Fall back to
            // a fresh transcode and backfill so older projects heal on reopen.
            const [displayBlob, computeBlob] = await Promise.all([
              opfs.loadImageDerivedBlob(projectId, record.uuid, 'display'),
              opfs.loadImageDerivedBlob(projectId, record.uuid, 'compute'),
            ])
            if (displayBlob && computeBlob) {
              url = URL.createObjectURL(displayBlob)
              computeUrl = URL.createObjectURL(computeBlob)
              log(`Restored TIFF from cache: ${record.name}`, 'info', 'Images')
            } else {
              log(`Transcoding TIFF (no cache): ${record.name}`, 'info', 'Images')
              const t = await transcodeTiff(await loadOriginal())
              url = URL.createObjectURL(t.displayBlob)
              computeUrl = URL.createObjectURL(t.computeBlob)
              if (isPersisting()) {
                opfs
                  .saveImageDerived(projectId, record.uuid, 'display', t.displayBlob)
                  .catch((err) =>
                    log(`Saving the display copy of ${record.name} failed: ${err?.message ?? err}`, 'error', 'Images'),
                  )
                opfs
                  .saveImageDerived(projectId, record.uuid, 'compute', t.computeBlob)
                  .catch((err) =>
                    log(`Saving the working copy of ${record.name} failed: ${err?.message ?? err}`, 'error', 'Images'),
                  )
              }
            }
          }
        } else {
          url = URL.createObjectURL(await loadOriginal())
          computeUrl = url
        }
        if (
          generation !== restoreGeneration ||
          projectId !== projects.currentProjectId ||
          !images.value.includes(img)
        ) {
          URL.revokeObjectURL(url)
          if (computeUrl && computeUrl !== url) URL.revokeObjectURL(computeUrl)
          return
        }
        img.url = url
        img.computeUrl = computeUrl
        img.computePyramid = computePyramid
        img.previewPending = false
        // The OPFS Files themselves: nothing is read until a viewer or worker decodes.
        if (record.hasMask) img.mask = previewOf(await opfs.loadMaskFile(projectId, record.uuid, dirs))
        if (record.maskPaint) {
          const paint = await opfs.loadMaskLayerFile(projectId, record.uuid, 'paint', dirs)
          const base = record.maskBase ? await opfs.loadMaskLayerFile(projectId, record.uuid, 'base', dirs) : null
          // A painted layer that did not save leaves the mask as it is, all base.
          img.maskLayers = paint ? { base, paint, pending: false } : null
        }
        if (record.hasDepth) img.depth = previewOf(await opfs.loadDepthFile(projectId, record.uuid, dirs))
      } catch (err) {
        if (generation === restoreGeneration) {
          log(`Restoring ${record.name} failed: ${err?.message ?? err}`, 'error', 'Project')
          img.previewPending = false
          img.previewFailed = true
          img.previewFailReason = err?.message ?? String(err)
          // A source image that cannot be restored is not a usable matching input,
          // even if project.json says its old keypoint job completed.
          img.kpStatus = 'error'
          img.kpCount = 0
        }
      } finally {
        if (generation === restoreGeneration) img.loading = false
        done++
        if (generation === restoreGeneration && projectId === projects.currentProjectId) {
          onProgress?.(done, total, record.name)
        }
      }
    })
    if (generation === restoreGeneration && projectId === projects.currentProjectId) {
      // A project made before the index kept a location gets one when it opens.
      projects.setProjectLocation(photosLocation(images.value.map((img) => img.meta)))
      log(
        `Project assets ready: ${images.value.length} image${images.value.length !== 1 ? 's' : ''}`,
        'success',
        'Project',
      )
    }
  }

  // Tools ▸ Images ▾ ▸ Image quality: score each image's sharpness and exposure
  // (core/features/imageQuality.js, in the worker) and keep the raw numbers on the
  // image (`quality`, persisted). The batch-relative verdict is derived where it is
  // shown, never stored: it changes whenever images are added or removed.
  // `isCancelled`: polled before each image; the images already scored keep their scores.
  async function estimateImageQuality(ids = null, { onProgress, isCancelled = () => false } = {}) {
    const wanted = ids ? new Set(ids) : null
    const targets = images.value.filter((img) => !wanted || wanted.has(img.id))
    if (!targets.length) return 0
    // One image per worker: each decodes and scores its own (a 2,048-px read, a few MB).
    const workers = Math.max(1, Math.min(POOL_SIZE, targets.length))
    log(
      `Image quality: scoring ${pluralize(targets.length, 'image')} on ${pluralize(workers, 'worker')}`,
      'info',
      'Images',
    )
    let done = 0,
      failed = 0
    await mapConcurrent(targets, workers, async (img) => {
      if (isCancelled()) return
      try {
        await whenComputeReady(img)
        const q = await imageQualityWorker(computeSourceOf(img), { mask: img.mask?.blob ?? null })
        img.quality = {
          sharpness: q.sharpness,
          sharpnessP90: q.sharpnessP90,
          meanLuma: q.meanLuma,
          overexposed: q.overexposed,
          underexposed: q.underexposed,
          analysisWidth: q.analysisWidth,
          analysisHeight: q.analysisHeight,
          // The thumbnail near-duplicates are found on (core/features/imageQuality.js
          // nearDuplicates), as base64 text; absent in scores saved before it.
          signature: q.signature ? encodeSignature(q.signature) : null,
          signatureWidth: q.signatureWidth ?? null,
          signatureHeight: q.signatureHeight ?? null,
          masked: !!img.mask,
          at: new Date().toISOString(),
        }
      } catch (err) {
        // Cancel ends the workers' current images: not a failure of theirs.
        if (isCancelled()) return
        failed++
        log(`Image quality of ${img.name} failed: ${err?.message ?? err}`, 'error', 'Images')
      }
      onProgress?.(++done, targets.length)
    })
    if (isCancelled()) {
      log(
        `Image quality cancelled; the ${pluralize(done - failed, 'image')} scored so far keep their scores`,
        'info',
        'Images',
      )
      save()
      return done - failed
    }
    const dups = imageDuplicates()
    log(
      `Image quality: scored ${targets.length - failed} of ${pluralize(targets.length, 'image')}` +
        (dups.size ? `; ${pluralize(dups.size, 'near-duplicate')} of a photo taken just before or after` : ''),
      failed ? 'warn' : 'success',
      'Images',
    )
    save()
    return targets.length - failed
  }

  // Near-duplicates over every scored image (core/features/imageQuality.js
  // nearDuplicates): Map image id → { of: the id kept, similarity }. The Image Quality
  // dialog flags them the same way.
  function imageDuplicates() {
    return nearDuplicates(
      images.value
        .filter((img) => img.quality?.signature)
        .map((img) => ({
          id: img.id,
          t: captureSeconds(img.meta),
          signature: decodeSignature(img.quality.signature),
          signatureWidth: img.quality.signatureWidth,
          signatureHeight: img.quality.signatureHeight,
          sharpness: img.quality.sharpness,
        })),
    )
  }

  // A photo's original file, as imported: the File the import still holds, or after
  // the project was opened again (records restore with `file: null`) the copy in
  // project storage, under the photo's own name. Null when neither is there.
  async function readOriginal(img) {
    if (img?.file) return img.file
    if (!img?.uuid || projects.currentProjectId == null) return null
    const blob = await opfs.loadImageBlob(projects.currentProjectId, img.uuid).catch(() => null)
    return blob ? new File([blob], img.sourceName ?? img.name, { type: blob.type }) : null
  }

  return {
    onImageRemoved,
    readOriginal,
    images,
    selectedId,
    imageGroups,
    estimateImageQuality,
    imageDuplicates,
    readPhotoTexts,
    hasPhotoText,
    keypointReadyImages,
    // Keypoints on demand (the "Keypoints: on disk" section at the top).
    ensureKeypoints,
    readKeypoints,
    residentKeypoints,
    keypointCacheStats,
    pendingWorkCount,
    save,
    imageById,
    selectImage,
    addImages,
    removeImage,
    renameImage,
    setImageNote,
    setImagesEnabled,
    createImageGroup,
    renameImageGroup,
    removeImageGroup,
    setImagesGroup,
    setImageGroupCollapsed,
    moveImageGroup,
    reportImageLoadError,
    probeImageSources,
    // List thumbnails (stores/images/thumbnails.js).
    requestThumbnail: thumbnails.requestThumbnail,
    reportThumbnailError: thumbnails.reportThumbnailError,
    thumbsVersion: thumbnails.version,
    updateMask,
    paintMask,
    clearMask,
    clearMasks,
    maskBaseOf,
    hasMaskPaint,
    planMaskImport,
    importMaskFiles,
    updateDepth,
    addFiducialObservations,
    setFiducialDetection,
    removeFiducialDetection,
    acceptFiducialDraft,
    rejectFiducialDraft,
    acceptFiducialDraftsAbove,
    detectFiducialsForSensor,
    detectReseauForSensor,
    stitchReseauHalvesForSensor,
    splitPanoramicForSensor,
    detectOne,
    detectAll,
    importFeatures,
    hasUnsavedFeatures,
    whenComputeReady,
    flushPendingWork,
    clearKeypoints,
    clearAll,
    restoreImages,
    detectRun,
  }
})
