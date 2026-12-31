// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computeSourceOf } from '../../utils/image.js'
import { learnedDetector, detectorLabel } from '../../core/features/learnedDetectors.js'
import { useModelsStore } from '../useModelsStore.js'
import {
  resolveDetectMaxDim,
  resolveDetectKeypoints,
  detectSize,
  detectBand,
  effectiveDimMode,
} from '../../core/features/detectResolution.js'
import { DETECT_TUNING, SIFT_TUNING } from '../../core/tuning.js'
import { applyTuningOverrides, tuningOverrides } from '../tuningOverrides.js'
import { detectKeypoints, POOL_SIZE } from '../../workers/computeClient.js'
import { Keypoints, fillNormalized, asKeypoints } from '../../core/features/keypoints.js'
import * as opfs from '../../utils/opfs.js'
import { markRaw, toRaw } from 'vue'
import { canContinue, journalKey, journalSettings, journalWriter, startJournal } from '../../core/runJournal.js'
import { useMatchesStore } from '../useMatchesStore.js'
import { detectionConcurrency } from '../../core/features/detectConcurrency.js'
import { siftNeedsTiles } from '../../core/features/detectPlan.js'
import { pluralize } from '../../core/textFormat.js'
import { DEFAULT_BUDGET_BYTES } from '../../core/dense/memBudget.js'

// Feature detection on the image records, split out of useImagesStore: one image
// or the batch (SIFT or a learned detector, in the workers), an external feature
// index attached in one batch, and clearing an image's keypoints. Keypoints land in
// the keypoint cache and on disk; the record keeps only counts and status.
//
// Deps are the store's own refs and helpers; the store keeps the state.
export function createDetection({
  detectRun = null,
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
}) {
  // The project's scene type rides along: auto resolution picks its band by it
  // (core/features/detectResolution.js detectBand). A caller's own value wins.
  // The SIFT knobs a run reads, with this session's Debug ▸ Flags over tuning.js.
  const siftTuning = () => ({ ...SIFT_TUNING, ...tuningOverrides('detect') })
  const withScene = (settings) =>
    settings.sceneType !== undefined ? settings : { ...settings, sceneType: projects.currentSceneType ?? null }

  // Write a photo's new features so that no moment leaves files of two detections, or matches
  // of the one beside keypoints of the other, as a project that has them. First the matches
  // that number its old keypoints go off the disk (`matchesGone`, useMatchesStore
  // removeMatchesForImage) and its record says that it has none (`unsavedFeatures`, which
  // useImagesStore's document reads); then the files; then the record names the new ones. A tab
  // that dies on the way leaves a photo to detect again. The same after a failed write, until a
  // Retry has written it.
  // → { keypoints, files, settled }: when the keypoints (with their colours), and all, are
  // written (either rejects when a write fails), and when each write has ended either way.
  // `onSaved` is called once all are written, by a Retry too.
  function writeFeatures(pid, img, { kps, descriptors, matchesGone = null, replaces = true, onSaved = null }) {
    const { uuid } = img
    const mine = Symbol(uuid)
    const superseded = () => unsavedFeatures.get(uuid) !== mine
    unsavedFeatures.set(uuid, mine)
    opfs.discardFeatureFailures(pid, uuid)
    const left = new Set(['keypoints', 'colors', 'descriptors'])
    let recorded = null
    const written = (part) => () => {
      left.delete(part)
      // Tracked, as a Retry does not wait for it; the record's own failed save is listed itself.
      if (!left.size) recorded = trackWrite(record().catch(() => {}))
    }
    async function record() {
      // Matches that could not be saved without the old pairs get another try.
      if (!(await (matchesGone ?? true)) && !(await useMatchesStore().saveMatches())) return
      if (superseded()) return
      unsavedFeatures.delete(uuid)
      // A persistent project's matching reads descriptors from OPFS, so the in-memory copy is
      // dead weight once saved — 1.4 GB at 128 × 25k SIFT descriptors, enough to fail the
      // sparse memory preflight hours later. Kept if the save fails: matching reads it first.
      if (img.descriptors === descriptors) img.descriptors = null
      onSaved?.()
      await save(pid)
    }
    const ready = Promise.all([matchesGone, replaces ? save(pid) : null]).catch(() => {})
    // Not once the photo has others or none: they would land beside those.
    const write = (fn) => ready.then(() => (superseded() ? null : fn()))
    const keypoints = write(() =>
      Promise.all([
        opfs.saveKeypoints(pid, uuid, kps, written('keypoints')),
        // Keypoints without colours must not inherit a previous detection's file.
        opfs.saveColors(pid, uuid, kps, written('colors')),
      ]),
    )
    const described = write(() =>
      descriptors
        ? opfs.saveDescriptors(pid, uuid, descriptors, written('descriptors'))
        : opfs.deleteDescriptors(pid, uuid, written('descriptors')),
    )
    const files = Promise.all([keypoints, described])
    // Leaving the project waits for all of it, the record too.
    const settled = trackWrite(Promise.allSettled([keypoints, described]).then(() => recorded))
    return { keypoints, files, settled }
  }

  // The photo gets no features, or is gone: nothing of a save under way or failed is written.
  function dropFeatureSaves(uuid) {
    unsavedFeatures.delete(uuid)
    if (isPersisting()) opfs.discardFeatureFailures(projects.currentProjectId, uuid)
  }

  // `onSaved(uuid)`: called once the photo's new features are on disk, by a Retry too.
  // → { settled } once it has them: when their first writes have ended, either way.
  async function detectOne(id, settings = {}, onDetected, shouldCancel, onSaved = null) {
    settings = withScene(settings)
    const img = images.value.find((i) => i.id === id)
    if (!img || img.kpStatus === 'running') return
    // A learned detector needs its weights — fetch them (with consent) first.
    const learned = learnedDetector(settings.detector)
    if (learned && !(await useModelsStore().ensureReady([learned.modelId]))) {
      log(`Detection cancelled — the ${learned.label} model is not available.`, 'warn', 'Detection')
      return
    }
    // Re-detecting renumbers keypoints, so any existing matches for this image
    // become stale — invalidate them once detection succeeds (below).
    const hadKeypoints = img.kpStatus === 'done'
    // Message-text label for the chosen detector (SIFT default, SuperPoint, DISK, ALIKED);
    // the console *source* is the pipeline stage 'Detection', not the detector.
    const tag = detectorLabel(settings.detector)
    img.kpStatus = 'running'
    log(`${tag} start: ${img.name}`, 'debug', 'Detection')
    try {
      // A TIFF's lossless compute PNG may still be encoding (ingest sets the
      // display JPEG first) — wait for it, or reject if its transcode failed,
      // rather than detecting on the lossy display blob (computeUrl invariant).
      await whenComputeReady(img)
      // Working resolution. In 'auto' mode this is a fraction of THIS image's
      // native size (core/features/detectResolution.js) rather than one absolute
      // cap for a set that may span 2000–10000 px; 'absolute' passes the configured
      // value straight through, and 'scene' (the SIFT default) is one or the other by
      // the project type. Resolved here, per image, because
      // this is where the native size is known — and logged, because a silently
      // derived working resolution is not auditable.
      const nativeMax = Math.max(img.meta?.width || 0, img.meta?.height || 0)
      const res0 = resolveDetectMaxDim(nativeMax, settings)
      // Auto mode also scales the SIFT keypoint cap with the detected area (same module).
      const kp0 = resolveDetectKeypoints(
        img.meta?.width > 0 && img.meta?.height > 0 ? detectSize(img.meta.width, img.meta.height, res0.maxDim) : null,
        settings,
      )
      if (res0.mode === 'auto') {
        log(`${tag} ${img.name} — detect at ${res0.reason}; keypoint cap ${kp0.reason}`, 'debug', 'Detection')
      }
      // SIFT keypoints per extremum (dominant + secondary orientations, tuning.js
      // SIFT_TUNING, or its Debug ▸ Flags override). Null for a learned detector: no
      // orientation histogram.
      const tun = siftTuning()
      const maxOrientations = learned ? null : (settings.maxOrientations ?? tun.siftMaxOrientations)
      // Which keypoints the SIFT cap keeps (keypointCap.js). Learned ones rank by score.
      const capRule = learned ? null : (settings.capRule ?? tun.siftCapRule)
      // Descriptors at the sub-pixel position (crates/sift window_anchor); off only to compare.
      // Recorded when on, so a project's features say which detector made them.
      const subpixel = learned ? null : (settings.subpixel ?? tun.siftSubpixel)
      // Pass the per-image mask (if any) so keypoints inside masked regions are
      // dropped at detection — this propagates to matching and reconstruction.
      // Past one SIFT pass's memory with tiling off (a console or workflow run; the
      // dialog asks for Tiling): detect this image in tiles rather than fail.
      const tiles = siftNeedsTiles(img.meta?.width, img.meta?.height, settings)
      if (tiles) log(`${tag} ${img.name}: detected in tiles (too large for one pass)`, 'debug', 'Detection')
      const res = await detectKeypoints(
        computeSourceOf(img),
        {
          ...settings,
          ...(tiles ? { tiling: 'auto' } : {}),
          maxDim: res0.maxDim,
          maxKeypoints: kp0.maxKeypoints,
          mask: img.mask?.blob ?? null,
          ...(maxOrientations != null ? { maxOrientations } : {}),
          ...(capRule != null ? { capRule } : {}),
          ...(subpixel != null ? { subpixel } : {}),
        },
        { onLog: (msg, l = 'info') => log(msg, l, 'Detection') },
      )
      // The worker can't be interrupted mid-image, so a cancel pressed while this
      // one was in flight lands here with a finished result — drop it rather than
      // attach it, reverting to the image's prior state.
      if (shouldCancel?.()) {
        const found = images.value.find((i) => i.id === id)
        if (found) found.kpStatus = hadKeypoints ? 'done' : null
        log(`${tag} discarded (cancelled): ${img.name}`, 'debug', 'Detection')
        return
      }
      const found = images.value.find((i) => i.id === id)
      if (found) {
        // markRaw: these are large and never need reactivity; leaving them as
        // Vue proxies also breaks the worker boundary (a Proxy can't be
        // structured-cloned, so postMessage throws "could not be cloned").
        // Typed (core/features/keypoints.js): the worker's transferred buffers, wrapped,
        // resident and pinned until both sidecars are saved (then evictable like any
        // other image's — they are read back on demand).
        const pid = projects.currentProjectId
        const persisting = isPersisting()
        const kpsNew = new Keypoints(res.keypoints.data, res.keypoints.rgb)
        const replaces = found.kpCount > 0 || hadKeypoints // the record on disk can name features
        const descriptors = markRaw(res.descriptors)
        // Its keypoints are renumbered, whatever became of the detection before.
        // `_matchAgain`: the caller matches this image's pairs again (matchAll's Detect gaps again).
        const matchesGone = useMatchesStore().removeMatchesForImage(found.uuid, { quiet: !!settings._matchAgain })
        found.descriptors = descriptors // in memory until saved, or as long as the project is not
        found.kpCount = kpsNew.length
        found.kpMs = Math.round(res.ms)
        found.kpStatus = 'done'
        // Detector + descriptor width travel with the image so matching can pick
        // the right matcher and read the descriptor stride off the buffer (SIFT
        // 128-d, SuperPoint 256-d, DISK 128-d) rather than assume a constant.
        found.detector = res.detector ?? 'sift'
        found.descDim = res.descDim ?? 128
        // Which normalisation the stored SIFT descriptors are in (RootSIFT since
        // 2026-10). Absent ⇒ legacy L2; matching converts on load, so it is never
        // back-filled (core/features/siftDescriptors.js).
        found.descNorm = res.descNorm ?? null
        // Detection scale travels with the image for the same reason descDim does:
        // keypoints come back in NATIVE pixels (detect.js maps them back), so every
        // downstream pixel threshold is denominated in native px while the
        // measurement quantum is 1/scale native px. core/scaleContext.js resolves
        // the gates against it. Absent ⇒ 1 ⇒ no correction (back-compat).
        found.detectScale = res.diag?.scale ?? 1
        // The detection settings this image's keypoints were produced WITH. Persisted
        // because a measured result without its settings is not a baseline: `detector`
        // and `detectScale` alone cannot distinguish a Balanced run from a Detailed one
        // (same scale, 2.5× the keypoint budget). Absent ⇒ null ⇒ "unknown, pre-dates
        // this field"; deliberately not back-filled from the current modal values.
        found.detectSettings = {
          maxDim: settings.maxDim ?? null,
          // The rule this image was detected with: By project type ('scene') is stored
          // as what it resolved to here, 'auto' or 'absolute'.
          maxDimMode: settings.maxDimMode != null ? res0.mode : null,
          maxKeypoints: settings.maxKeypoints ?? null,
          // The cap this image ran with: auto mode scales it with the detected area.
          maxKeypointsEffective: kp0.maxKeypoints ?? null,
          contrastThreshold: settings.contrastThreshold ?? null,
          // The lower threshold a faint image was detected again at (core/features/
          // faintRetry.js), or null: detected once at contrastThreshold.
          faintRetryContrast: res.diag?.faintRetry?.contrast ?? null,
          tiling: settings.tiling ?? null,
          // Absent on images detected before 2026-10 ⇒ unknown (they ran with 1).
          maxOrientations,
          // Absent before 2026-10 ⇒ unknown (they ran with 'response').
          capRule,
          // Absent ⇒ off (described on the whole pixel).
          ...(subpixel ? { subpixel } : {}),
          // Clockwise quarter turns the raster was detected at (core/features/turn.js):
          // LightGlue reads this photo's keypoints turned. Absent ⇒ 0.
          turn: settings.turn || 0,
        }
        const writes = persisting
          ? writeFeatures(pid, found, {
              kps: kpsNew,
              descriptors,
              matchesGone,
              replaces,
              onSaved: () => onSaved?.(found.uuid),
            })
          : null
        writes?.files.catch(() => {}) // a failed save is in the Unsaved changes card
        holdKeypoints(found, kpsNew, writes?.keypoints ?? null)
        log(`${tag} done: ${found.name} — ${found.kpCount} keypoints in ${found.kpMs} ms`, 'debug', 'Detection')
        // Detailed diagnostics (debug level): the working resolution actually
        // used, how many features the cap discarded, mask drops, and the response
        // spread (the signal for tuning maxKeypoints / contrastThreshold).
        const d = res.diag
        if (d) {
          log(
            `${tag} ${found.name} — detect @ ${d.detectWidth}×${d.detectHeight} ` +
              `(${d.scale.toFixed(3)}× of ${d.natW}×${d.natH})`,
            'debug',
            'Detection',
          )
          if (learnedDetector(res.detector)) {
            // Learned detector: no near-duplicate suppression / response, so report
            // the cap + mask drops and the keypoint-score spread instead.
            log(
              `${tag} ${found.name} — ${d.capped} keypoints` +
                `${d.capHit ? ' (top-K cap hit)' : ''}` +
                `${d.maskedPreCap > 0 ? `, −${d.maskedPreCap} masked before cap` : ''}` +
                `${d.maskedDropped > 0 ? `, −${d.maskedDropped} in mask → ${d.kept}` : ''}` +
                `; score p50 ${d.scoreP50.toFixed(3)} / p95 ${d.scoreP95.toFixed(3)}`,
              'debug',
              'Detection',
            )
          } else {
            log(
              `${tag} ${found.name} — ` +
                `${d.faintRetry ? `faint (${d.faintRetry.before} keypoints, under ${d.faintRetry.floor}): detected again at contrast ${d.faintRetry.contrast}, ` : ''}` +
                `${d.rawFound} found → ${d.capped}` +
                `${
                  !d.capHit
                    ? ' (under cap)'
                    : d.capRule === 'coarse-first'
                      ? ` capped coarse-first (smallest kept σ ${d.minScale.toFixed(2)} detect px)`
                      : ` capped (min response ${d.minResponse.toFixed(3)})`
                }` +
                `${d.suppressed > 0 ? `, −${d.suppressed} duplicate-position keypoints suppressed` : ''}` +
                `${d.maskedPreCap > 0 ? `, −${d.maskedPreCap} masked before cap` : ''}` +
                `${d.maskedDropped > 0 ? `, −${d.maskedDropped} in mask → ${d.kept}` : ''}` +
                `; response p50 ${d.respP50.toFixed(3)} / p95 ${d.respP95.toFixed(3)}`,
              'debug',
              'Detection',
            )
          }
        }
        onDetected?.(id)
        return { settled: writes?.settled ?? null }
      }
    } catch (err) {
      const found = images.value.find((i) => i.id === id)
      // A cancel hard-terminates the worker pool, which rejects the in-flight
      // call — that's the user stopping the run, not a detector failure, so
      // revert the image to its prior state instead of flagging an error.
      if (shouldCancel?.()) {
        if (found) found.kpStatus = hadKeypoints ? 'done' : null
        log(`${tag} aborted (cancelled): ${img.name}`, 'debug', 'Detection')
        return
      }
      log(`${tag} failed: ${img.name} — ${err?.message ?? err}`, 'error', 'Detection')
      if (found) found.kpStatus = 'error'
    }
  }

  let journalRun = null // the last run, whose journal is the one on disk
  // `resume`: the journal a dead tab's run left (core/runJournal.js, the Continue prompt on
  // open). The images it lists keep their features; only the rest are detected.
  async function detectAll(settings = {}, onDetected, onProgress, shouldCancel, { resume = null } = {}) {
    settings = withScene(settings)
    // Debug ▸ Flags in effect for this run, logged once (each image reads them, siftTuning).
    applyTuningOverrides('detect', {}, (msg) => log(msg, 'warn', 'Detection'))
    const requested = journalSettings(structuredClone(toRaw(settings)))
    const key = journalKey({ images: images.value.map((im) => im.uuid), settings: requested })
    let journal = null
    if (resume && isPersisting()) {
      const verdict = canContinue(resume, key)
      if (verdict.ok) journal = structuredClone(resume)
      else log(`The stopped run cannot continue (${verdict.why}); starting again`, 'warn', 'Detection')
    }
    // An image the journal lists keeps its features, unless they did not survive (its
    // status is no longer 'done', e.g. a keypoint file that was never written).
    const kept = new Set(
      (journal?.done ?? []).filter((u) => images.value.some((im) => im.uuid === u && im.kpStatus === 'done')),
    )
    // `onlyIds` (the sidebar's Detect features… on a selection): those images, again.
    const only = settings.onlyIds?.length ? new Set(settings.onlyIds) : null
    const pending = (
      only
        ? images.value.filter((img) => only.has(img.id))
        : settings.overwrite
          ? images.value
          : images.value.filter((img) => img.kpStatus !== 'done')
    )
      .filter((img) => img.kpStatus !== 'running')
      .filter((img) => !kept.has(img.uuid))
    const total = pending.length
    let writer = null
    const journalProject = projects.currentProjectId
    if (isPersisting()) {
      const pid = journalProject
      journal ??= startJournal({ stage: 'detect', key, settings: requested, total: total + kept.size, phase: 'images' })
      journal.done = [...kept]
      writer = journalWriter((j) => opfs.saveRunJournal(pid, j), {
        intervalMs: settings._journalMs ?? DETECT_TUNING.journalIntervalMs,
        holdAt: settings._holdAt,
      })
      await writer.flush(journal)
      if (kept.size) {
        log(
          `Continuing the stopped run — ${pluralize(kept.size, 'image')} of ${total + kept.size} already detected`,
          'info',
          'Detection',
        )
      }
    }
    // Echo the settings actually in effect so the console records what was run.
    const {
      detector = 'sift',
      maxDim = 1200,
      contrastThreshold = 0.01,
      maxKeypoints = 5000,
      preset = 'medium',
    } = settings
    // Message-text label only; the console source is the stage 'Detection'.
    const batchTag = detectorLabel(detector)
    // A learned detector needs its weights — fetch them (with consent) once for the
    // whole batch before dispatching any image.
    const learnedSpec = learnedDetector(detector)
    if (learnedSpec && !(await useModelsStore().ensureReady([learnedSpec.modelId]))) {
      log(`Detection cancelled — the ${learnedSpec.label} model is not available.`, 'warn', 'Detection')
      return
    }
    // Resolution: one figure in absolute mode; in auto mode it varies per image, so
    // report the band being applied rather than a number that would only be right
    // for some of the batch.
    const band = effectiveDimMode(settings) === 'auto' ? detectBand(settings) : null
    const resLabel = band
      ? `auto resolution (${preset}${band.closeRange ? ' close-range' : ''} band, ≥${maxDim}px)`
      : `≤${maxDim}px`
    const concurrency = detectionConcurrency(pending, settings, POOL_SIZE, navigator.deviceMemory)
    const started = performance.now()
    const budgetNote =
      settings.memBudgetBytes > 0 ? ` (memory budget ${(settings.memBudgetBytes / 1024 ** 3).toFixed(1)} GB)` : ''
    log(
      `${batchTag} batch: ${pluralize(total, 'image')} queued — ${resLabel}, ${concurrency} concurrent${budgetNote}` +
        `${learnedSpec ? '' : `, contrast ${contrastThreshold}`}, ≤${maxKeypoints} keypoints` +
        `${band && !learnedSpec && band.scaleKeypoints !== false ? ' (auto: scaled with the detected area, up to 4×)' : ''}` +
        `${
          learnedSpec
            ? ''
            : `, ≤${pluralize(settings.maxOrientations ?? siftTuning().siftMaxOrientations, 'orientation')} per extremum` +
              `, cap rule ${settings.capRule ?? siftTuning().siftCapRule}` +
              `${(settings.subpixel ?? siftTuning().siftSubpixel) ? ', descriptors at the sub-pixel position' : ', descriptors at the whole pixel (older detector)'}` +
              `, RootSIFT descriptors stored as bytes (128 B a keypoint)`
        }`,
      'info',
      'Detection',
    )
    // Firefox and Safari report no memory size, so the limit is the safe starting value,
    // and on large photos that alone can leave most workers idle: say how to raise it.
    const memoryUnknown =
      !(Number(globalThis.navigator?.deviceMemory) > 0) && !globalThis.performance?.memory?.jsHeapSizeLimit
    if (memoryUnknown && settings.memBudgetBytes === DEFAULT_BUDGET_BYTES && concurrency < Math.min(POOL_SIZE, total)) {
      log(
        `${pluralize(concurrency, 'photo')} at a time, though ${POOL_SIZE.toLocaleString('en')} workers are free: this ` +
          `browser does not report the computer's memory, so the memory safety limit is its starting value of ` +
          `${(DEFAULT_BUDGET_BYTES / 1024 ** 3).toFixed(1)} GB. Raise it in Settings ▸ Compute if this computer has more ` +
          'memory free, and detection runs more photos at once',
        'warn',
        'Detection',
      )
    }
    const tiled = pending.filter((img) => siftNeedsTiles(img.meta?.width, img.meta?.height, settings)).length
    if (tiled) {
      log(
        `${pluralize(tiled, 'image')} detected in tiles: at ≤${maxDim}px ` +
          `${tiled === 1 ? 'it is' : 'they are'} past what one SIFT pass holds in the browser's memory ` +
          '(Detect Features ▸ Tiling turns this on for the whole run)',
        'warn',
        'Detection',
      )
    }
    let done = 0 // images tried
    let failed = 0 // of them, those left without features
    let cursor = 0
    let cancelled = false
    const stop = () => cancelled || (cancelled = !!shouldCancel?.())
    // The journal lists a photo once its features are on disk. Listed before, a tab that dies
    // would leave it with its old ones, or none, and Continue would pass it over.
    const run = (journalRun = Symbol('detect'))
    const unsaved = new Set()
    const saves = []
    let complete = null // once the run has ended: no photo was left out by a cancel
    // Of the photos whose save has not succeeded, those that still have their features (not
    // removed or cleared since).
    const lost = () => images.value.filter((i) => unsaved.has(i.uuid) && i.kpStatus === 'done').length
    const endJournal = () => opfs.deleteRunJournal(journalProject, 'detect').catch(() => {})
    const onSaved = (uuid) => {
      if (!writer) return
      unsaved.delete(uuid)
      journal.done.push(uuid)
      // The last failed save of a finished run, done again: nothing is left to continue.
      if (complete === null) writer.touch(journal)
      else if (complete && !lost() && journalRun === run) endJournal()
    }
    const drain = async () => {
      while (!stop()) {
        const img = pending[cursor++]
        if (!img) return
        unsaved.add(img.uuid)
        const detected = await detectOne(img.id, settings, onDetected, stop, onSaved)
        if (detected) saves.push(detected.settled)
        else unsaved.delete(img.uuid)
        if (stop()) return
        if (img.kpStatus !== 'done') failed++ // its own error line says why
        done++
        onProgress?.(done, total, img.name)
      }
    }
    await Promise.all(Array.from({ length: concurrency }, drain))
    // A finished run leaves no journal; one that was cancelled, or could not save the features
    // of a photo, keeps it, to continue later.
    if (writer) {
      const whole = !stop()
      await Promise.all(saves)
      await writer.settled()
      complete = whole
      const left = lost()
      if (!complete || left) await writer.flush(journal)
      else await endJournal()
      if (left)
        log(
          `The features of ${pluralize(left, 'image')} could not be saved: Retry under Unsaved changes, ` +
            'or Continue at the next open detects them again',
          'warn',
          'Detection',
        )
    }
    const seconds = (performance.now() - started) / 1000
    // The Quality Report's Runs show the last finished run's wall time.
    const withFeatures = done - failed
    if (!stop() && withFeatures && detectRun) {
      detectRun.value = { wallMs: Math.round(seconds * 1000), images: withFeatures, workers: concurrency }
      if (isPersisting()) save().catch(() => {}) // listed as unsaved
    }
    if (!stop() && failed && !withFeatures) {
      log(
        `${batchTag} failed: none of ${pluralize(total, 'image')} got features (the errors above say why)`,
        'error',
        'Detection',
      )
      return
    }
    log(
      stop()
        ? `${batchTag} cancelled: ${withFeatures.toLocaleString('en')} of ${total.toLocaleString('en')} images done, kept to continue`
        : `${batchTag}: features on ${withFeatures.toLocaleString('en')} of ${total.toLocaleString('en')} images in ` +
            `${seconds.toFixed(1)} s (${concurrency} workers)` +
            (failed ? `; ${failed.toLocaleString('en')} failed (the errors above say why)` : ''),
      stop() ? 'info' : 'success',
      'Detection',
    )
  }

  // Attach an external feature index to existing images in one batch. The caller
  // has already resolved external names to uuids and coordinated replacement of
  // dependent matches. Keeping this as a store action preserves markRaw + OPFS
  // invariants and avoids a modal mutating reactive records directly. An entry's
  // `record` (Import ▸ Project into this project: the photo's record in the other
  // project) carries the detection's own fields, which the reprojection gates read.
  async function importFeatures(entries, { invalidateMatches = true } = {}) {
    const pid = projects.currentProjectId
    let imported = 0
    const writes = []
    for (const entry of entries || []) {
      const img = images.value.find((i) => i.uuid === entry.uuid)
      if (!img || !entry.keypoints || typeof entry.keypoints.length !== 'number') continue
      const matchesGone = invalidateMatches ? useMatchesStore().removeMatchesForImage(img.uuid) : null
      // An import hands objects ({ x, y, … }) or typed keypoints; the store keeps typed.
      const kps = fillNormalized(asKeypoints(entry.keypoints), img.meta?.width, img.meta?.height)
      const replaces = img.kpCount > 0 || img.kpStatus === 'done'
      img.descriptors = entry.descriptors ? markRaw(entry.descriptors) : null
      img.kpStatus = 'done'
      img.kpCount = kps.length
      const r = entry.record ?? null
      img.kpMs = r?.kpMs ?? 0
      img.detector = r?.detector ?? entry.detector ?? 'sift'
      img.descDim = r?.descDim ?? entry.descDim ?? 128
      img.descNorm = r ? (r.descNorm ?? null) : (entry.descNorm ?? null)
      img.detectScale = r?.detectScale ?? 1
      img.detectSettings = r?.detectSettings ?? { source: entry.source ?? 'external' }
      if (r?.quality !== undefined) img.quality = r.quality
      if (r?.fiducialDetections?.length) img.fiducialDetections = structuredClone(r.fiducialDetections)
      imported++
      const persist = isPersisting()
        ? writeFeatures(pid, img, { kps, descriptors: img.descriptors, matchesGone, replaces })
        : null
      if (persist) writes.push(persist.files)
      holdKeypoints(img, kps, persist?.keypoints ?? null)
    }
    if (writes.length) await Promise.all(writes)
    if (imported && isPersisting()) await save(pid)
    log(`Features imported: ${pluralize(imported, 'image')}`, imported ? 'success' : 'warn', 'Import')
    return imported
  }

  function clearKeypoints(id) {
    const img = imageById(id)
    if (!img) return
    dropFeatureSaves(img.uuid)
    keypointCache.delete(img.uuid)
    img.kpRev = (img.kpRev ?? 0) + 1
    img.kpCount = 0
    img.kpMs = 0
    img.kpStatus = null
    // The scale described keypoints that no longer exist. Inert either way (a
    // null kpStatus excludes the image from matching and SfM), but a stale value
    // must not survive into the next detection run at different settings.
    img.detectScale = null
    img.detectSettings = null
    img.descNorm = null
    log(`Keypoints cleared: ${img.name}`, 'info', 'Detection')
    useMatchesStore().removeMatchesForImage(img.uuid)
    if (isPersisting()) {
      const pid = projects.currentProjectId
      opfs.deleteKeypoints(pid, img.uuid).catch(() => {})
      opfs.deleteDescriptors(pid, img.uuid).catch(() => {})
      save()
    }
  }

  return {
    detectOne,
    detectAll,
    importFeatures,
    clearKeypoints,
    dropFeatureSaves,
  }
}
