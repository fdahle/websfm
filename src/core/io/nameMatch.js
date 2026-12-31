// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Image-name → image-id matching. THE one home for the rule.
//
// Four import paths need to associate a name written by some other tool with an
// image loaded here: GCP observations, camera poses, footprint polygons, and a
// COLMAP model. Each used to carry its own copy of the rule and each copy's
// comment claimed it was "the same matching as" the others — a promise nothing
// enforced, and the copies had already diverged (three did a case-insensitive
// linear scan that ignored path components entirely; only COLMAP's handled
// `images/DSC_0001.JPG`).
//
// Pure: plain data in, plain data out.

/** Header of a column holding image file names, shared by every tabular importer
 *  (`image`, `filename`, `image_file_name`, `image_id`, …). */
export const IMAGE_COLUMN =
  /^(image|img|photo|picture|file|filename|file_?name|image_?(name|file|file_?name|id)|img_?(name|file))$/i

/** Last path segment, tolerant of both separators. */
export function basename(n) {
  return String(n).split(/[\\/]/).pop()
}

/** Basename without its final extension. */
export function stem(n) {
  return basename(n).replace(/\.[^.]+$/, '')
}

// The ways two names can mean one image, strictest first (see makeNameResolver).
const TIERS = [(n) => n, basename, (n) => basename(n).toLowerCase(), (n) => stem(n).toLowerCase()]

/**
 * Build a name→id resolver over `entries`.
 *
 * Foreign tools write whatever path they had at the time (often a bare filename,
 * sometimes a relative path, sometimes a different case or a transcoded
 * extension); websfm images key by `name`. Match progressively looser, and only
 * fall to a looser tier when every stricter one missed — so an exact hit always
 * beats a stem hit no matter where the two sit in the list:
 *
 *   1. exact name        2. basename        3. lowercase basename        4. lowercase stem
 *
 * Within a tier the first entry in list order wins. An unmatched name → null.
 *
 * Indexing up front makes a reconcile pass O(N+M) instead of O(N·M) — the store
 * callers resolve every observation against every image on each image-list change.
 *
 * @param {Array<object>} entries images to match against
 * @param {{ key?: string }} [opts] which property holds the id (`'id'` in the
 *   stores, `'uuid'` for COLMAP import)
 * @returns {(name: string|null|undefined) => any|null}
 */
export function makeNameResolver(entries, { key = 'id' } = {}) {
  const maps = TIERS.map(() => new Map())
  for (const e of entries ?? []) {
    const id = e?.[key]
    const name = e?.name
    if (name == null || id == null) continue
    TIERS.forEach((tier, i) => {
      const k = tier(name)
      if (!maps[i].has(k)) maps[i].set(k, id)
    })
  }
  return (name) => {
    if (name == null || name === '') return null
    for (let i = 0; i < TIERS.length; i++) {
      const id = maps[i].get(TIERS[i](name))
      if (id != null) return id
    }
    return null
  }
}

/**
 * Like makeNameResolver, for a caller that must not guess: every image of the strictest
 * tier that matches, so that two images under one name are both named.
 *
 * @param {Array<object>} entries images to match against
 * @param {{ key?: string, names?: (entry: any) => Array<string|null|undefined> }} [opts]
 *   `names`: every name an image goes by
 * @returns {(name: string|null|undefined) => any[]}
 */
export function makeCandidateFinder(entries, { key = 'id', names = (e) => [e.name] } = {}) {
  const maps = TIERS.map(() => new Map())
  for (const e of entries ?? []) {
    const id = e?.[key]
    if (id == null) continue
    for (const name of names(e)) {
      if (!name) continue
      TIERS.forEach((tier, i) => {
        const k = tier(name)
        if (!maps[i].has(k)) maps[i].set(k, new Set())
        maps[i].get(k).add(id)
      })
    }
  }
  return (name) => {
    if (name == null || name === '') return []
    for (let i = 0; i < TIERS.length; i++) {
      const ids = maps[i].get(TIERS[i](name))
      if (ids) return [...ids]
    }
    return []
  }
}

/**
 * Re-link one name-associated record (`{ imageId, imageName }` — a GCP
 * observation, a pose, a footprint) after the image list changed. Returns true
 * when the record was modified.
 *
 * A link whose image still exists is kept and its stored name follows the image:
 * a rename is label-only, and re-resolving by the OLD name would silently detach
 * the record (a GCP's marks would drop out of georeferencing and the anchored BA,
 * and the null would persist across reloads). Only a record with no live link —
 * imported before its image, or whose image was removed — falls back to name
 * resolution.
 *
 * @param {{ imageId: any, imageName: string|null }} rec mutated in place
 * @param {Map<any, { name: string }>} imageById live images by id
 * @param {(name: string|null|undefined) => any|null} resolve from makeNameResolver
 */
export function relinkImageRecord(rec, imageById, resolve) {
  const img = rec.imageId != null ? imageById.get(rec.imageId) : null
  if (img) {
    if (rec.imageName === img.name) return false
    rec.imageName = img.name
    return true
  }
  const id = resolve(rec.imageName)
  if (id === rec.imageId) return false
  rec.imageId = id
  return true
}
