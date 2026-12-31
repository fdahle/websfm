// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Which photo a GCP mark belongs to. A mark is made by a photo name, and a name that fits
// more than one photo must not pick one: such a mark waits in the point's `pendingMarks`
// for the user's choice, where nothing counts it as a mark.
//
// A mark read from a file keeps that name as `sourceName` (it may be the file name of
// a photo renamed here). `pinned` says the name alone cannot find
// the mark's photo again, and `awaited` that the link was made by name after the mark was.
//
// Pure: plain data in, plain data out; the functions that take a GCP change it in place.

import { makeCandidateFinder } from './nameMatch.js'

/**
 * The lookups over the project's photos; build once per image list.
 * @param {{ id: *, name: string, sourceName?: string }[]} images
 */
export function markFinder(images) {
  const byId = new Map(images.map((img) => [img.id, img]))
  const byName = makeCandidateFinder(images)
  const byFileName = makeCandidateFinder(images, { names: (i) => [i.name, i.sourceName] })
  return {
    byId,
    // The photos the mark's name fits.
    candidates: (mark) => (mark.sourceName != null ? byFileName(mark.sourceName) : byName(mark.imageName)),
    // What the user may choose from for a waiting mark: every name a photo goes by.
    choices: (mark) => byFileName(mark.sourceName ?? mark.imageName),
  }
}

/** A mark set on a given photo: remember when the photo's name would not find it again. */
export function pinIfShared(mark, finder) {
  if (finder.candidates(mark).length > 1) mark.pinned = true
}

/**
 * A new mark, linked to its photo, or waiting.
 * @param {{ imageId?: *, imageName: string, px: number, py: number }} raw  a live `imageId`
 *   is taken as it is
 * @param {object} finder  markFinder
 * @param {{ fromFile?: boolean, accuracyX: number, accuracyY: number }} opts  `fromFile`: the
 *   name is one a file gives, so the photos' file names count too
 * @returns {{ mark: object, waiting: boolean }}
 */
export function newMark(raw, finder, { fromFile = false, accuracyX, accuracyY }) {
  const mark = { imageId: null, imageName: raw.imageName, px: raw.px, py: raw.py, accuracyX, accuracyY }
  if (fromFile) mark.sourceName = raw.imageName
  if (raw.imageId != null && finder.byId.has(raw.imageId)) {
    mark.imageId = raw.imageId
    pinIfShared(mark, finder)
    return { mark, waiting: false }
  }
  const ids = finder.candidates(mark)
  if (ids.length > 1) return { mark, waiting: true }
  mark.imageId = ids[0] ?? null
  return { mark, waiting: false }
}

// Two marks of a point that are one mark: the same pixel of the same photo or name.
const PIXEL_TOLERANCE = 0.01
const samePixel = (a, b) => Math.abs(a.px - b.px) <= PIXEL_TOLERANCE && Math.abs(a.py - b.py) <= PIXEL_TOLERANCE
const sameName = (a, b) => (a.sourceName ?? a.imageName) === (b.sourceName ?? b.imageName)

function wait(gcp, mark) {
  const { imageName, sourceName, px, py, accuracyX, accuracyY } = mark
  const entry = {
    id: crypto.randomUUID(),
    imageName: sourceName ?? imageName,
    ...(sourceName != null && { sourceName }),
    px,
    py,
    accuracyX,
    accuracyY,
  }
  gcp.pendingMarks ??= []
  if (!gcp.pendingMarks.some((m) => sameName(m, entry) && samePixel(m, entry))) gcp.pendingMarks.push(entry)
}

function unwait(gcp, markId) {
  gcp.pendingMarks = (gcp.pendingMarks ?? []).filter((m) => m.id !== markId)
  if (!gcp.pendingMarks.length) delete gcp.pendingMarks
}

/**
 * Add the marks of newMark to a point, leaving out those it already has.
 * @returns {number} how many of them wait for a photo
 */
export function addMarks(gcp, marks, finder) {
  gcp.observations ??= []
  let waits = 0
  for (const { mark, waiting } of marks) {
    const has = gcp.observations.some(
      (o) =>
        samePixel(o, mark) &&
        (sameName(o, mark) ||
          (o.imageId != null && (o.imageId === mark.imageId || finder.candidates(mark).includes(o.imageId)))),
    )
    if (has) continue
    if (waiting) {
      wait(gcp, mark)
      waits++
    } else gcp.observations.push(mark)
  }
  return waits
}

/**
 * Re-link a point's marks after the image list changed. A link to a photo that is there
 * stays and its name follows the photo. Without one the name is looked up again, unless
 * it cannot say which photo: then the mark waits. A mark that waits stays waiting.
 * @returns {boolean} whether the point changed
 */
export function relinkMarks(gcp, finder) {
  let changed = false
  const kept = []
  for (const o of gcp.observations ?? []) {
    const img = o.imageId != null ? finder.byId.get(o.imageId) : null
    if (img) {
      if (o.imageName !== img.name) {
        o.imageName = img.name
        changed = true
      }
      if (!o.pinned && finder.candidates(o).length > 1) {
        changed = true
        // Linked as the photos arrived: the first of two namesakes is a guess.
        if (o.awaited) {
          wait(gcp, o)
          continue
        }
        o.pinned = true
      }
      kept.push(o)
      continue
    }
    const ids = o.pinned ? [] : finder.candidates(o)
    if (o.pinned || ids.length > 1) {
      wait(gcp, o)
      changed = true
      continue
    }
    const id = ids[0] ?? null
    if (id !== o.imageId) {
      o.imageId = id
      if (id != null) o.awaited = true
      changed = true
    }
    kept.push(o)
  }
  if (changed) gcp.observations = kept
  return changed
}

/**
 * The marks that wait for a photo, with the photos each may be on. `taken`: the point
 * already has another mark on that photo.
 */
export function listPendingMarks(gcps, finder) {
  return (gcps ?? []).flatMap((gcp) =>
    (gcp.pendingMarks ?? []).map((mark) => ({
      gcpId: gcp.id,
      gcpName: gcp.name,
      id: mark.id,
      imageName: mark.imageName,
      px: mark.px,
      py: mark.py,
      candidates: finder.choices(mark).map((imageId) => ({
        image: finder.byId.get(imageId),
        taken: (gcp.observations ?? []).some((o) => o.imageId === imageId && !samePixel(o, mark)),
      })),
    })),
  )
}

/** Put a waiting mark on the photo the user chose. False when that cannot be done. */
export function assignPendingMark(gcp, markId, imageId, finder) {
  const mark = (gcp.pendingMarks ?? []).find((m) => m.id === markId)
  const img = finder.byId.get(imageId)
  if (!mark || !img) return false
  gcp.observations ??= []
  const there = gcp.observations.find((o) => o.imageId === imageId)
  if (there && !samePixel(there, mark)) return false
  if (!there) {
    const { id: _, ...rest } = mark
    gcp.observations.push({ ...rest, imageId, imageName: img.name, pinned: true })
  }
  unwait(gcp, markId)
  return true
}

/** Drop a waiting mark. */
export function discardPendingMark(gcp, markId) {
  const before = gcp.pendingMarks?.length ?? 0
  unwait(gcp, markId)
  return (gcp.pendingMarks?.length ?? 0) < before
}
