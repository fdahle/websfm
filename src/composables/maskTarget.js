// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Where Masks ▸ Rules write (useAutoMaskRun.js and the rules it runs): the photos' masks,
// or a preview kept aside for the dialog. A rule reads the base it adds to with
// `baseOf(img)` and hands its result to `write(img, blob)` (a PNG Blob, or null for no
// mask), and awaits it: on a photo painted by hand the store composes the mask in a
// worker, and a failure there is the rule's. A rule logs through the target's `log`, so
// the preview runs the same code as the run and changes nothing, the log included.
import { useLog } from './useLog.js'

/** The photos' masks: a rule's result becomes the base of each mask (core/mask.js ▸ Layers). */
export function storeMaskTarget(imagesStore) {
  return {
    baseOf: (img) => imagesStore.maskBaseOf(img),
    write: (img, blob) => imagesStore.updateMask(img.id, blob),
    log: useLog().log,
  }
}

/**
 * A preview: the rules' results kept in memory. `result(img)` is the base the rules
 * would leave (the photo's own while no rule wrote one). Its lines are no record of a
 * run, so they go to the log's Detail (debug); `error()` is the last failure a rule
 * reported, for the dialog to show, or null.
 */
export function previewMaskTarget(imagesStore) {
  const { log: record } = useLog()
  const kept = new Map()
  let error = null
  const baseOf = (img) => (kept.has(img.id) ? kept.get(img.id) : imagesStore.maskBaseOf(img))
  return {
    baseOf,
    write: (img, blob) => void kept.set(img.id, blob),
    log(message, level, source, opts) {
      if (level === 'error') error = message
      record(message, 'debug', source, opts)
    },
    result: baseOf,
    error: () => error,
  }
}
