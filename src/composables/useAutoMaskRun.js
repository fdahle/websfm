// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { useImagesStore } from '../stores/useImagesStore.js'
import { useModelsStore } from '../stores/useModelsStore.js'
import { buildBorderMask } from '../utils/maskCanvas.js'
import { maskGroups } from '../utils/maskGroups.js'
import { cancelRun, maskCompose } from '../workers/computeClient.js'
import { autoMaskSteps, sharedSteps } from '../core/runSteps.js'
import { contentRules } from '../core/stepEffects/autoMask.js'
import { pluralize } from '../core/textFormat.js'
import { useContentMask } from './useContentMask.js'
import { useFrameMask } from './useFrameMask.js'
import { OCR_MODEL_IDS, useTextMask } from './useTextMask.js'
import { OBJECT_MODEL_IDS, useObjectMask } from './useObjectMask.js'
import { useLog } from './useLog.js'
import { previewMaskTarget, storeMaskTarget } from './maskTarget.js'
import { t, txError } from './useI18n.js'
import { showToast } from './useToasts.js'

const SIDES = ['top', 'right', 'bottom', 'left']

// Masks ▸ Rules (AutoMaskModal.vue emits the request, useDialogRuns hands it here): the
// edges first (a fixed strip, or the film frame found on each scan), then the text, then
// the colour key and the flat areas, then all but the object, each in the shared
// progress window. The rules make
// one result, the base of each photo's mask (core/mask.js ▸ Layers): the first rule that
// runs is merged with or replaces the base as the dialog says, each later one adds to
// what the rules before it left, and painting by hand stays on top. One toast says what
// was done; the log has each photo. The dialog's preview runs the same rules on one
// photo into a target kept aside (maskTarget.js).
//
// `progress`: usePipeline's progress contract ({ open, report, close, aborted }).
export function useAutoMaskRun(progress) {
  const imagesStore = useImagesStore()
  const modelsStore = useModelsStore()
  const frameMask = useFrameMask()
  const textMask = useTextMask()
  const contentMask = useContentMask()
  const objectMask = useObjectMask()
  const { log } = useLog()

  // A fixed strip along the edges of every photo (in its own pixels).
  async function maskStrip(images, sides, merge, isCancelled, target, report) {
    const { log } = target
    let done = 0
    for (const img of images) {
      if (isCancelled()) return { cancelled: true }
      const base = merge ? target.baseOf(img) : null
      await target.write(img, await buildBorderMask(img.meta.width, img.meta.height, { ...sides }, base))
      report(++done, images.length, t('autoMask.progress.strip'), null, 'edges')
    }
    log(`Masks ▸ Strip: ${pluralize(done, 'photo')}, ${SIDES.map((k) => sides[k]).join('/')} px`, 'info', 'Images')
    return { masked: done }
  }

  // The rules a request turns on, after dropping a strip of zero width.
  function rulesOf(req) {
    const edges = req.edges === 'strip' && SIDES.every((k) => !req.sides[k]) ? 'off' : req.edges
    const { colour, flat } = contentRules(req)
    const object = req.object === 'centre' || req.object === 'model' ? req.object : 'off'
    return { edges, colour, flat, content: !!(colour || flat), object }
  }

  // The OCR models' consent, before anything else opens (usePipeline ensureModels).
  // Photos read before need no models. → false when they were declined.
  async function textModelsReady(req, sized) {
    if (!req.text || !sized.some((img) => !imagesStore.hasPhotoText(img))) return true
    return modelsStore.ensureReady(OCR_MODEL_IDS)
  }

  // The segmentation model's consent, as the text models'. → false when declined.
  async function objectModelReady(req) {
    if (rulesOf(req).object === 'off') return true
    return modelsStore.ensureReady(OBJECT_MODEL_IDS)
  }

  // The rules in run order on `sized` (photos of known size), into `target`
  // (maskTarget.js): the first rule merges with or replaces the base of each mask as
  // `req.existing` says, each later one adds to what the rules before it left.
  // → the toast's parts, or null when cancelled or declined.
  async function applyRules(sized, req, target, isCancelled, report) {
    if (isCancelled()) return null
    const { edges, colour, flat, content, object } = rulesOf(req)
    const parts = []
    const merge = req.existing === 'merge'
    if (edges === 'strip') {
      const r = await maskStrip(sized, req.sides, merge, isCancelled, target, report)
      if (r.cancelled) return null
      parts.push(t('autoMask.done.strip', r))
    } else if (edges === 'frame') {
      const r = await frameMask.maskFrame(maskGroups(sized).sizedGroups, {
        insetPct: req.frameInset,
        existing: req.existing,
        target,
        onProgress: (done, total) => report(done, total, t('autoMask.progress.frame'), null, 'edges'),
      })
      if (!r || r.cancelled) return null
      parts.push(t('autoMask.done.frame', r))
    }
    if (req.text && !isCancelled()) {
      const r = await textMask.maskText(sized, {
        padPx: req.textPad,
        recurring: req.textRecurring,
        // After the edges, the text adds to the mask they made.
        existing: edges === 'off' ? req.existing : 'merge',
        target,
        onProgress: ({ phase, done, total }) =>
          report(done, total, t(phase === 'read' ? 'autoMask.progress.read' : 'autoMask.progress.text'), null, phase),
      })
      if (!r || r.cancelled || r.declined) return null
      parts.push(t('autoMask.done.text', r))
    }
    if (content && !isCancelled()) {
      const r = await contentMask.maskContent(sized, {
        colour,
        flat,
        // After the edges or the text, the colours and flat areas add to their mask.
        existing: edges === 'off' && !req.text ? req.existing : 'merge',
        target,
        onProgress: (done, total) => report(done, total, t('autoMask.progress.content'), null, 'content'),
      })
      if (!r || r.cancelled) return null
      parts.push(t('autoMask.done.content', r))
    }
    if (object !== 'off' && !isCancelled()) {
      const r = await objectMask.maskObject(sized, {
        mode: object,
        margin: req.objectMargin,
        // After any rule before it, the object's surroundings add to its mask.
        existing: edges === 'off' && !req.text && !content ? req.existing : 'merge',
        target,
        onProgress: (done, total) => report(done, total, t('autoMask.progress.object'), null, 'object'),
      })
      if (!r || r.cancelled) return null
      if (r.noPoint) parts.push(t('autoMask.done.objectNoPoint'))
      else parts.push(t('autoMask.done.object', r))
    }
    return isCancelled() ? null : parts
  }

  // Each step of a run counts its photos from 0 again, and the bar never goes back: each
  // fills its share instead, weighed by roughly how long it takes a photo (a guess; the
  // dialog measures each step's rate afresh). A strip is a moment, the segmentation
  // model the slowest; reading the text is skipped where the photos were read before.
  const STEP_WEIGHT = { strips: 0.1, frames: 1, read: 2, mask: 0.5, content: 1, object: 3 }
  const stepWeight = (edges) => (s) =>
    STEP_WEIGHT[s.id === 'edges' ? (edges === 'strip' ? 'strips' : 'frames') : s.id] ?? 1

  /**
   * req: { imageIds, edges: 'off' | 'strip' | 'frame', sides, frameInset, text, textPad,
   *        textRecurring, colour: 'off' | 'dark' | 'bright' | 'pick', colourPick,
   *        colourTolerance, colourEdge, colourGrow, flat, flatThreshold, flatEdge,
   *        flatGrow, object: 'off' | 'centre' | 'model', objectMargin,
   *        existing: 'merge' | 'replace' }
   * → { ok, cancelled, reason?, detail? } (a workflow block's result; the dialog ignores it)
   */
  async function runAutoMask(req) {
    const ids = new Set(req.imageIds)
    const images = imagesStore.images.filter((img) => ids.has(img.id))
    const sized = images.filter((img) => img.meta?.width > 0 && img.meta?.height > 0)
    const unsized = images.length - sized.length
    const { edges, content, object } = rulesOf(req)
    if (!sized.length) return { ok: false, cancelled: false, reason: 'Masks: no photo of known size' }
    if (edges === 'off' && !req.text && !content && object === 'off')
      return { ok: false, cancelled: false, reason: 'Masks: every rule is off' }
    if (unsized) log(`Masks: ${pluralize(unsized, 'photo')} of unknown size skipped`, 'warn', 'Images')
    if (!(await textModelsReady(req, sized))) {
      log('Masks: the text models were not downloaded; nothing was masked', 'warn', 'Images')
      return { ok: false, cancelled: false, reason: 'Masks: the text models were not downloaded' }
    }
    if (!(await objectModelReady(req))) {
      log('Masks: the segmentation model was not downloaded; nothing was masked', 'warn', 'Images')
      return { ok: false, cancelled: false, reason: 'Masks: the segmentation model was not downloaded' }
    }

    // A preview still in the rules holds them (each rule runs one call at a time).
    await stopPreview()

    let cancelled = false
    const isCancelled = () => cancelled || progress.aborted.value
    const t0 = performance.now()
    const steps = autoMaskSteps({ edges, text: req.text, content, object: object !== 'off' })
    const opened = progress.open(
      t('autoMask.title'),
      sized.length,
      () => {
        cancelled = true
        frameMask.cancel()
        textMask.cancel()
        contentMask.cancel()
        objectMask.cancel()
        cancelRun('Masks cancelled')
      },
      { unit: 'photos', steps, source: 'Images' },
    )
    if (!opened) return { ok: false, cancelled: false, reason: 'Another run is in progress' }
    let parts = null
    let ok = true,
      failure = ''
    try {
      parts = await applyRules(
        sized,
        req,
        storeMaskTarget(imagesStore),
        isCancelled,
        sharedSteps(progress.report, steps, stepWeight(edges)),
      )
    } catch (err) {
      ok = false
      const why = err?.message ?? String(err)
      failure = why
      log(`Masks failed: ${why}`, 'error', 'Images')
      showToast(t('autoMask.failed'), { detail: txError(err), kind: 'error', ms: 6000 })
    } finally {
      await progress.close(ok)
    }
    if (!ok) return { ok: false, cancelled: false, reason: `Masks failed: ${failure}` }
    if (!parts) {
      log('Masks cancelled; the photos masked so far keep their masks', 'info', 'Images')
      return { ok: false, cancelled: true, reason: 'Cancelled' }
    }
    log(
      `Masks: rules run on ${pluralize(sized.length, 'photo')} in ${((performance.now() - t0) / 1000).toFixed(1)} s` +
        ` (${req.existing === 'merge' ? 'added to' : 'replaced'} the earlier rules and files; painting kept)`,
      'success',
      'Images',
    )
    if (parts.length)
      showToast(t('autoMask.title'), {
        detail: [...parts, ...(unsized ? [t('autoMask.done.unsized', { n: unsized })] : [])].join(' · '),
        ms: 6000,
      })
    return { ok: true, cancelled: false, detail: `Rules run on ${pluralize(sized.length, 'photo')}` }
  }

  // A preview in the dialog: one at a time, cancelled by the next, by closing the dialog
  // or by a run. `previewJob` is its rules while they work, so a cancel stops them, and
  // only them: a rule's cancel stops the compute pool's calls, which a run's would be.
  let previewToken = 0
  let previewJob = null

  function cancelPreview() {
    previewToken++
    if (!previewJob) return
    frameMask.cancel()
    textMask.cancel()
    contentMask.cancel()
    objectMask.cancel()
  }
  // Cancel a preview and wait until its rules have let go.
  async function stopPreview() {
    const job = previewJob
    if (!job) return
    cancelPreview()
    await job.catch(() => {})
  }

  /**
   * The rules of `req` on one photo, kept aside: the mask the photo would get, its
   * painting included, as a PNG Blob (null for none), or undefined when cancelled,
   * declined or superseded. Nothing is written, and the log has the preview's lines
   * only under Detail. Throws when a rule failed on the photo, with its reason.
   */
  async function previewAutoMask(req, imageId) {
    await stopPreview()
    const token = ++previewToken
    const img = imagesStore.images.find((x) => x.id === imageId)
    if (!img?.meta?.width || !img.meta.height) return undefined
    if (!(await textModelsReady(req, [img]))) return undefined
    if (!(await objectModelReady(req))) return undefined
    const target = previewMaskTarget(imagesStore)
    const stale = () => token !== previewToken
    if (stale()) return undefined
    const job = applyRules([img], req, target, stale, () => {})
    previewJob = job
    let parts
    try {
      parts = await job
    } finally {
      if (previewJob === job) previewJob = null
    }
    if (!parts || stale()) return undefined
    if (target.error()) throw new Error(target.error())
    const mask = await maskCompose(target.result(img), img.maskLayers?.paint ?? null)
    return stale() ? undefined : mask
  }

  return { runAutoMask, previewAutoMask, cancelPreview }
}
