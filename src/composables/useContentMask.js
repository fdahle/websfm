// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref } from 'vue'
import { useImagesStore } from '../stores/useImagesStore.js'
import { storeMaskTarget } from './maskTarget.js'
import { cancelRun, contentMaskPhoto, POOL_SIZE } from '../workers/computeClient.js'
import { maskFromSource } from '../utils/maskCanvas.js'
import { computeSourceOf } from '../utils/image.js'
import { mapConcurrent } from '../utils/concurrency.js'
import { coarseMaskRgba } from '../core/maskContent.js'
import { CONTENT_MASK_TUNING } from '../core/tuning.js'
import { pluralize } from '../core/textFormat.js'

const pct = (x) => `${(x * 100).toFixed(1)} %`

// Masks ▸ Colour and Flat areas (useAutoMaskRun.js): each photo is judged in the
// workers (core/maskContent.js, one photo per worker), and the reduced mask that comes
// back is scaled up to the photo and merged with or replaces its mask. A photo the rules
// would mask almost whole is left as it was: the rule misfired on it.
export function useContentMask() {
  const imagesStore = useImagesStore()
  const busy = ref(false)
  let cancelled = false

  /**
   * Mask by colour and flat areas on `images` (image records of known size).
   * `colour`, `flat`: the rules as core/maskContent.js contentMask takes them (null for
   * off). `existing`: 'merge' | 'replace' ('replace' clears a mask where nothing is
   * found). `onProgress(done, total)`: after each photo.
   * → `{ masked, cleared, skipped, failed }` or `{ cancelled }`.
   */
  async function maskContent(
    images,
    { colour, flat, existing, onProgress = null, target = storeMaskTarget(imagesStore) },
  ) {
    if (busy.value || !images.length || (!colour && !flat)) return null
    // The target's log: a preview's lines are no record of a run (maskTarget.js).
    const { log } = target
    busy.value = true
    cancelled = false
    const merge = existing === 'merge'
    let done = 0,
      masked = 0,
      cleared = 0,
      skipped = 0,
      failed = 0
    try {
      const workers = Math.max(1, Math.min(POOL_SIZE, images.length))
      const rules = [
        colour &&
          `colour key ${colour.mode === 'pick' ? colour.colour : colour.mode}, tolerance ${colour.tolerance} %, ` +
            `grown ${colour.grow} px${colour.edgeOnly ? ', areas touching the edge' : ''}`,
        flat &&
          `flat areas below ${flat.threshold} grey levels, grown ${flat.grow} px` +
            (flat.edgeOnly ? ', areas touching the edge' : ''),
      ].filter(Boolean)
      log(
        `Masks ▸ Colour and flat areas: ${pluralize(images.length, 'photo')} on ` +
          `${pluralize(workers, 'worker')}, ${rules.join('; ')}, judged at ` +
          `${CONTENT_MASK_TUNING.maxDim.toLocaleString('en')} px on the long side`,
        'info',
        'Images',
      )
      await mapConcurrent(images, workers, async (img) => {
        if (cancelled) return
        try {
          await imagesStore.whenComputeReady(img)
          const r = await contentMaskPhoto(computeSourceOf(img), { colour, flat })
          if (cancelled) return
          const parts = [colour && `colour ${pct(r.colourShare)}`, flat && `flat ${pct(r.flatShare)}`]
          if (r.share > CONTENT_MASK_TUNING.maxShare) {
            skipped++
            log(
              `${img.name}: the rules would mask ${pct(r.share)} of the photo ` +
                `(more than ${Math.round(CONTENT_MASK_TUNING.maxShare * 100)} %); not masked`,
              'warn',
              'Images',
            )
          } else if (!r.share) {
            if (!merge && target.baseOf(img)) {
              await target.write(img, null)
              cleared++
            }
            log(`${img.name}: nothing to mask`, 'debug', 'Images')
          } else {
            const base = merge ? target.baseOf(img) : null
            const source = { width: r.width, height: r.height, rgba: coarseMaskRgba(r.mask, r.width, r.height) }
            await target.write(img, await maskFromSource(source, img.meta.width, img.meta.height, { base }))
            masked++
            log(`${img.name}: ${parts.filter(Boolean).join(', ')} masked`, 'debug', 'Images')
          }
        } catch (err) {
          if (cancelled) return
          failed++
          log(`${img.name}: masking by colour and flat areas failed: ${err?.message ?? err}`, 'error', 'Images')
        }
        onProgress?.(++done, images.length)
      })
      if (cancelled) {
        log('Masks ▸ Colour and flat areas cancelled; the photos masked so far keep their masks', 'info', 'Images')
        return { cancelled: true }
      }
      log(
        `Masks ▸ Colour and flat areas: ${pluralize(masked, 'photo')} masked` +
          (cleared ? `, ${cleared} masks cleared (nothing found)` : '') +
          (skipped ? `, ${skipped} skipped` : '') +
          (failed ? `, ${failed} failed` : ''),
        skipped || failed ? 'warn' : 'info',
        'Images',
      )
      return { masked, cleared, skipped, failed }
    } finally {
      busy.value = false
    }
  }

  function cancel() {
    if (!busy.value) return
    cancelled = true
    cancelRun('Masks cancelled')
  }

  return { maskContent, cancel, busy }
}
