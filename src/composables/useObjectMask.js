// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, toRaw } from 'vue'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { storeMaskTarget } from './maskTarget.js'
import { cancelRun, segmentDecode, segmentEncode, segmentForget } from '../workers/computeClient.js'
import { maskFromSource } from '../utils/maskCanvas.js'
import { computeSourceOf } from '../utils/image.js'
import { coarseMaskRgba } from '../core/maskContent.js'
import { logitsToBinaryMask } from '../core/segment/sam2.js'
import { backgroundMask, convergencePoint, promptIn } from '../core/objectMask.js'
import { makeCanonicalToScan, makeFrameModelResolver } from '../core/sfm/displayFrame.js'
import { pluralize } from '../core/textFormat.js'
import { OBJECT_MASK_TUNING } from '../core/tuning.js'

/** The segmentation model Masks ▸ Object runs (the one Smart Select runs). */
export const OBJECT_MODEL_IDS = ['sam2_encoder', 'sam2_decoder']

const pct = (x) => `${(x * 100).toFixed(1)} %`
const fmt = (v) => v.toLocaleString('en', { maximumFractionDigits: 2 })

// Masks ▸ Object (useAutoMaskRun.js): on each photo the segmentation model is prompted
// with one point on the object (core/objectMask.js), and everything outside the segment
// it returns, grown by the margin, is masked. Of the model's three candidates for the
// point (a part of a part, a part, the whole) it takes the largest that can still be an
// object: the most confident is often a part (one wing of a statue). One photo at a time, on one worker: the
// model's session is loaded on worker 0 alone (computeClient segmentEncode), as for
// Smart Select, and a second copy per worker would cost its memory again on each.
// A photo whose segment is too small or too large to be the object is left as it was.
export function useObjectMask() {
  const imagesStore = useImagesStore()
  const reconstructionStore = useReconstructionStore()
  const sensorsStore = useSensorsStore()
  const busy = ref(false)
  let cancelled = false

  /**
   * The point the sparse model's cameras look at, [x, y, z], or null (no model, or its
   * cameras look at no one point). The dialog shows it, the run prompts with it.
   */
  function modelPoint() {
    return convergencePoint([...reconstructionStore.sparseCameras.values()])
  }

  // Photo pixel of the prompt for each photo: the centre, or the model's point seen by
  // its camera. → { x, y } or { reason: 'unposed' | 'behind' | 'outside' }.
  function promptFor(mode, point) {
    if (mode === 'centre') return (img) => ({ x: img.meta.width / 2, y: img.meta.height / 2 })
    const own = reconstructionStore.mainSparseCloud?.calibration
    const resolve = makeFrameModelResolver({
      calibration: own ? toRaw(own) : null,
      summary: toRaw(reconstructionStore.summary),
      sensors: sensorsStore.sensors,
    })
    return (img) => {
      const cam = reconstructionStore.sparseCameras.get(img.uuid)
      if (!cam) return { reason: 'unposed' }
      const { dist, selfCal, fiducial, refraction } = resolve(img)
      const toScan = makeCanonicalToScan({ K: cam.K, dist, selfCal, fiducial, refraction })
      return promptIn(cam, point, toScan, img.meta.width, img.meta.height)
    }
  }

  /**
   * Mask all but the object on `images` (image records of known size). `mode`: 'centre'
   * | 'model'. `margin`: px of the photo kept around the object. `existing`: 'merge' |
   * 'replace'. `onProgress(done, total)`: after each photo.
   * → `{ masked, skipped, unplaced, unposed, failed }`, `{ cancelled }`, or `{ noPoint }` when
   * the model's cameras look at no one point.
   */
  async function maskObject(
    images,
    { mode, margin, existing, onProgress = null, target = storeMaskTarget(imagesStore) },
  ) {
    if (busy.value || !images.length || (mode !== 'centre' && mode !== 'model')) return null
    const { log } = target
    const point = mode === 'model' ? modelPoint() : null
    if (mode === 'model' && !point) {
      log('Masks ▸ Object: the cameras of the sparse model look at no one point; nothing was masked', 'warn', 'Images')
      return { noPoint: true }
    }
    busy.value = true
    cancelled = false
    const merge = existing === 'merge'
    const prompt = promptFor(mode, point)
    let done = 0,
      masked = 0,
      skipped = 0,
      unplaced = 0,
      unposed = 0,
      failed = 0
    try {
      log(
        `Masks ▸ Object: ${pluralize(images.length, 'photo')}, prompted at ` +
          (point
            ? `the point the cameras of the sparse model look at (${point.map(fmt).join(', ')})`
            : 'the centre of each photo') +
          `, ${margin} px kept around the object, on 1 worker (the segmentation model is loaded on one)`,
        'info',
        'Images',
      )
      for (const img of images) {
        if (cancelled) break
        try {
          const at = prompt(img)
          if (at.reason) {
            if (at.reason === 'unposed') unposed++
            else unplaced++
            const why = {
              unposed: 'it has no camera in the sparse model',
              behind: 'the object is behind its camera',
              outside: 'the object is outside the photo',
            }[at.reason]
            log(`${img.name}: not masked, ${why}`, 'debug', 'Images')
          } else {
            await imagesStore.whenComputeReady(img)
            const enc = await segmentEncode(img.uuid, computeSourceOf(img))
            if (cancelled) break
            const sx = enc.width / img.meta.width
            const res = await segmentDecode(
              img.uuid,
              [{ x: at.x * sx, y: (at.y * enc.height) / img.meta.height, positive: true }],
              { pick: 'largest', maxShare: OBJECT_MASK_TUNING.maxShare },
            )
            segmentForget(img.uuid)
            if (cancelled) break
            const seg = logitsToBinaryMask(res.logits, res.mw, res.mh, enc.width, enc.height)
            const r = backgroundMask(seg, enc.width, enc.height, margin * sx)
            if (!r.mask) {
              skipped++
              log(
                `${img.name}: the object found covers ${pct(r.share)} of the photo, ` +
                  `${r.reason === 'small' ? 'too little' : 'nearly all of it'}; not masked`,
                'warn',
                'Images',
              )
            } else {
              const base = merge ? target.baseOf(img) : null
              const source = {
                width: enc.width,
                height: enc.height,
                rgba: coarseMaskRgba(r.mask, enc.width, enc.height),
              }
              await target.write(img, await maskFromSource(source, img.meta.width, img.meta.height, { base }))
              masked++
              log(`${img.name}: object ${pct(r.share)} of the photo, the rest masked`, 'debug', 'Images')
            }
          }
        } catch (err) {
          if (cancelled) break
          failed++
          log(`${img.name}: masking all but the object failed: ${err?.message ?? err}`, 'error', 'Images')
        }
        onProgress?.(++done, images.length)
      }
      if (cancelled) {
        log('Masks ▸ Object cancelled; the photos masked so far keep their masks', 'info', 'Images')
        return { cancelled: true }
      }
      log(
        `Masks ▸ Object: ${pluralize(masked, 'photo')} masked` +
          (skipped ? `, ${skipped} skipped (no object found)` : '') +
          (unplaced ? `, ${unplaced} without the object in view` : '') +
          (unposed ? `, ${unposed} not in the sparse model` : '') +
          (failed ? `, ${failed} failed` : ''),
        skipped || failed || unplaced || unposed ? 'warn' : 'info',
        'Images',
      )
      return { masked, skipped, unplaced, unposed, failed }
    } finally {
      busy.value = false
    }
  }

  function cancel() {
    if (!busy.value) return
    cancelled = true
    cancelRun('Masks cancelled')
  }

  return { maskObject, modelPoint, cancel, busy }
}
