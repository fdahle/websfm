// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { usePosesStore } from '../stores/usePosesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { resolveK } from '../core/sfm/reconstruction.js'
import { matchPairStats, usedKeysForPair, usedPairCounts } from '../core/eval/usedMatches.js'
import { suggestSensorSplits } from '../core/sensors/splitSuggestions.js'
import { filmScanGuess } from '../core/sensors/filmGuess.js'
import { pairCheckVerdicts } from '../core/sfm/pairAgreement.js'

// State derived from the project stores alone, lifted out of App.vue: what the
// workspace is ready for (the ribbon, console and workflow guards), the match
// summaries the match list and sidebar show, and the counts the dialogs gate on.
// No inputs: everything here is a function of store state.
export function useWorkspaceState() {
  const imagesStore = useImagesStore()
  const { images, selectedId, keypointReadyImages } = storeToRefs(imagesStore)
  const { matchStore } = storeToRefs(useMatchesStore())
  const { sets: vectorSets, footprintSet } = storeToRefs(useFootprintsStore())
  const { sensors } = storeToRefs(useSensorsStore())
  const { poses } = storeToRefs(usePosesStore())
  const { clouds, sparseCameras, mainSparseCloud, dem, ortho } = storeToRefs(useReconstructionStore())

  // Largest detected keypoint count over all images — lets the Match modal warn when
  // a LightGlue cap would discard most of them (P6 auto-hint).
  const detectedMaxKeypoints = computed(() => images.value.reduce((m, img) => Math.max(m, img.kpCount || 0), 0))
  // The images matching will pair up — same filter as useMatchesStore.matchAll's `ready`.
  const detectedImageCount = computed(
    () => images.value.filter((img) => img.kpStatus === 'done' && (img.kpCount || 0) > 0).length,
  )

  // The image footprints' polygon count — gates the ribbon's Footprints toggle and export.
  const footprintCount = computed(() => footprintSet.value?.footprints.length ?? 0)

  // Sensor ids whose intrinsics fall back to the default-FOV guess for at least one
  // assigned image (or, with no images, on their own) — i.e. no usable calibration.
  // Surfaced with a ⚠ in the sidebar so an uncalibrated/incomplete sensor is visible
  // before reconstruction (same test SensorTable uses for its warn badge).
  // It re-runs whenever any image's metadata arrives, so an import re-tested every image
  // each time (0.8 µs a resolveK: seconds of main thread over a 5,000-image import). An
  // image's metadata is replaced, never edited in place, so the verdict is kept per
  // metadata object and sensor values, and only new pairs are resolved.
  const fovGuess = new WeakMap() // meta → Map(sensor values as JSON → falls back to the FOV guess)
  const usesFovGuess = (meta, s, sensorKey) => {
    if (!meta) return resolveK(meta, s).source.startsWith('default FOV')
    let bySensor = fovGuess.get(meta)
    if (!bySensor) fovGuess.set(meta, (bySensor = new Map()))
    let v = bySensor.get(sensorKey)
    if (v === undefined) bySensor.set(sensorKey, (v = resolveK(meta, s).source.startsWith('default FOV')))
    return v
  }
  const incompleteSensorIds = computed(() => {
    const bad = new Set()
    const bySensor = new Map()
    for (const img of images.value) {
      if (!bySensor.has(img.sensorId)) bySensor.set(img.sensorId, [])
      bySensor.get(img.sensorId).push(img)
    }
    for (const s of sensors.value) {
      const key = JSON.stringify(s)
      const imgs = bySensor.get(s.id) ?? [{ meta: null }]
      if (imgs.some((img) => usesFovGuess(img.meta, s, key))) bad.add(s.id)
    }
    return bad
  })

  // Camera groups that may hold photos of more than one camera (sensorId → suggestion,
  // core/sensors/splitSuggestions.js): the sidebar hints at them, Sparse warns.
  const sensorSplits = computed(
    () => new Map(suggestSensorSplits({ sensors: sensors.value, images: images.value }).map((x) => [x.sensorId, x])),
  )

  // Camera groups whose photos look like scanned film the user has not classified
  // (core/sensors/filmGuess.js): Sensors and Sparse ask whether to treat them as film.
  const filmGuess = computed(() => filmScanGuess({ sensors: sensors.value, images: images.value }))

  // Distinct current images that carry each preselect evidence source — the Match
  // modal gates its "Preselect by" methods on these (poses link by image.id, as do
  // footprints; count only links that resolve to a loaded image).
  const posedImageCount = computed(() => {
    const ids = new Set(images.value.map((i) => i.id))
    const posed = new Set()
    for (const p of poses.value)
      if (p.enabled !== false && p.imageId && Number.isFinite(p.x) && Number.isFinite(p.y) && ids.has(p.imageId))
        posed.add(p.imageId)
    return posed.size
  })
  const footprintImageCount = computed(() => {
    const ids = new Set(images.value.map((i) => i.id))
    const withFp = new Set()
    for (const s of vectorSets.value)
      for (const fp of s.footprints) if (fp.imageId && ids.has(fp.imageId)) withFp.add(fp.imageId)
    return withFp.size
  })

  // Dense pipeline gating for the Ribbon.
  const sparseReady = computed(() => clouds.value.some((c) => c.kind === 'sparse' && c.cameras.size >= 2))
  // From the store: counts saved-but-not-yet-hydrated maps too, so Densify / Ortho
  // stay enabled after a project reopen (the planes load on demand).
  // Products gating: a DEM needs any cloud; an ortho needs a DEM (+ depth maps);
  // the preview needs a built product.
  // A mesh is not a cloud here (and has no `points`: a project whose only cloud is a
  // mesh, e.g. an imported PLY, used to throw in this check).
  const cloudReady = computed(() =>
    clouds.value.some((c) => (c.kind === 'dense' ? c.count > 0 : c.kind !== 'mesh' && (c.points?.length ?? 0) > 0)),
  )
  // Mesh needs a dense cloud (Poisson input); the modal further checks it has normals.
  const denseReady = computed(() => clouds.value.some((c) => c.kind === 'dense' && c.count > 0))
  const meshReady = computed(() => clouds.value.some((c) => c.kind === 'mesh' && c.count > 0))
  // What the crop/filter/merge tools can act on: every non-empty dense cloud, computed
  // or imported. Sparse clouds are excluded on purpose — their points carry the
  // view-tracks dense/ortho/COLMAP-export read (see core/products/cloudEdit.js).
  // Resident dense clouds only: a streamed one (core/lod/streamed.js) has no points in memory.
  const editableClouds = computed(() => clouds.value.filter((c) => c.kind === 'dense' && c.count > 0 && !!c.pos))
  // What the Mesh ▾ tools act on: every non-empty mesh (computed, imported or edited).
  const meshClouds = computed(() => clouds.value.filter((c) => c.kind === 'mesh' && c.count > 0))

  const demReady = computed(() => !!dem.value)
  const orthoReady = computed(() => !!ortho.value)
  const productReady = computed(() => !!dem.value || !!ortho.value)

  const selected = computed(() => images.value.find((img) => img.id === selectedId.value) || null)

  const kpImageCount = computed(() => keypointReadyImages.value.length)

  // True while any image is still decoding or transcoding (TIFF PNG encode /
  // preview pending). Pixel-reading compute ops (Detect, Auto-mask) gate on this so
  // they can't be launched mid-import against not-yet-ready images.
  const imagesLoading = computed(() => images.value.some((img) => img.loading || img.previewPending))

  const hasSparse = computed(() => clouds.value.some((c) => c.kind === 'sparse'))

  // UUIDs of images registered (aligned) in the sparse model. Empty until a sparse
  // cloud exists — so `hasSparse` gates whether "not in this set" means "unaligned"
  // versus "reconstruction hasn't run yet". Used to dim unregistered images.
  const alignedUuids = computed(() => new Set(sparseCameras.value.keys()))

  // Per-pair count of matches that became tie-points in the sparse model
  // (core/eval/usedMatches.js). The MAIN model — the one reconstruction consumed;
  // "first sparse cloud" was a COLMAP import's tracks whenever one sat ahead of the
  // computed model. Counts only: the per-keypoint keys are built for the one pair the
  // match preview shows (usedKeysOf), never for the whole model — that was a
  // many-second stall at project open.
  const usedCountsByPair = computed(() => usedPairCounts(mainSparseCloud.value?.points))
  const usedKeysOf = (pairId) => usedKeysForPair(mainSparseCloud.value?.points, pairId)

  // Each pair's verdict from the main model's pair check (core/sfm/pairAgreement.js),
  // null when the model has none (solved before the check, or imported).
  const pairVerdicts = computed(() => {
    const pc = mainSparseCloud.value?.pairCheck
    return pc ? pairCheckVerdicts(pc) : null
  })

  const matchSummaries = computed(() => {
    const result = []
    const byUuid = new Map(images.value.map((img) => [img.uuid, img]))
    const verdicts = pairVerdicts.value
    for (const [pid, entry] of matchStore.value) {
      if (entry.status !== 'done' || entry.inlierCount === 0) continue
      const imgA = byUuid.get(entry.idA)
      const imgB = byUuid.get(entry.idB)
      if (!imgA || !imgB) continue
      result.push({
        pairId: pid,
        idA: imgA.id,
        idB: imgB.id,
        idAUuid: imgA.uuid,
        idBUuid: imgB.uuid,
        nameA: imgA.name,
        nameB: imgB.name,
        inlierCount: entry.inlierCount,
        rawCount: entry.rawCount,
        usedCount: usedCountsByPair.value.get(pid) ?? 0,
        enabled: entry.enabled !== false,
        // H/F inlier ratio (core/features/pairGate.js), null when it was not fitted.
        hfRatio: entry.hfRatio ?? null,
        // { verdict, heldName, heldShare, epiAgreeFrac, … } or null (not checked)
        check: checkOf(verdicts?.get(pid), byUuid),
      })
    }
    return result
  })

  const checkOf = (v, byUuid) => (v ? { ...v, heldName: v.held ? (byUuid.get(v.held)?.name ?? null) : null } : null)

  // Imported camera positions keyed by image uuid, in the project working CRS — feeds
  // the match graph's optional geographic layout (place nodes where the photos were
  // actually taken). Only poses that resolved to an image and carry x/y are included.
  const matchNodePositions = computed(() => {
    const out = {}
    const poseByImageId = new Map()
    for (const p of poses.value) {
      if (p.enabled === false || p.imageId == null || p.x == null || p.y == null) continue
      poseByImageId.set(p.imageId, p)
    }
    for (const img of images.value) {
      const p = poseByImageId.get(img.id)
      if (p) out[img.uuid] = { x: p.x, y: p.y }
    }
    return out
  })

  // Sidebar summary of the pairwise match store (core/eval/usedMatches.js). The used
  // counts walk every track, so they are read only once a model exists.
  const matchStats = computed(() => matchPairStats(matchStore.value, hasSparse.value ? usedCountsByPair.value : null))

  return {
    detectedMaxKeypoints,
    detectedImageCount,
    footprintCount,
    posedImageCount,
    footprintImageCount,
    incompleteSensorIds,
    sensorSplits,
    filmGuess,
    sparseReady,
    cloudReady,
    denseReady,
    meshReady,
    demReady,
    orthoReady,
    productReady,
    editableClouds,
    meshClouds,
    selected,
    kpImageCount,
    imagesLoading,
    hasSparse,
    alignedUuids,
    usedKeysOf,
    matchSummaries,
    matchNodePositions,
    matchStats,
  }
}
