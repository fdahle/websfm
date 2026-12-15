// Where Masks ▸ Rules write (useAutoMaskRun.js and the rules it runs): the photos' masks,
// or a preview kept aside for the dialog. A rule reads the base it adds to with
// `baseOf(img)` and hands its result to `write(img, blob)` (a PNG Blob, or null for no
// mask), so the preview runs the same code as the run and changes nothing.

/** The photos' masks: a rule's result becomes the base of each mask (core/mask.js ▸ Layers). */
export function storeMaskTarget(imagesStore) {
  return {
    baseOf: (img) => imagesStore.maskBaseOf(img),
    write: (img, blob) => imagesStore.updateMask(img.id, blob),
  }
}

/**
 * A preview: the rules' results kept in memory. `result(img)` is the base the rules
 * would leave (the photo's own while no rule wrote one).
 */
export function previewMaskTarget(imagesStore) {
  const kept = new Map()
  const baseOf = (img) => (kept.has(img.id) ? kept.get(img.id) : imagesStore.maskBaseOf(img))
  return {
    baseOf,
    write: (img, blob) => void kept.set(img.id, blob),
    result: baseOf,
  }
}
