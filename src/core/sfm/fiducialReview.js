// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Fiducial marks waiting for review: the drafts a detection run could not accept by
// itself (a weak or doubled peak, an uncertain frame, a batch outlier, a slot with
// nothing found). They stay on the image record until accepted, rejected or replaced
// by the next run on that image, so closing Detect Fiducials loses none of them.
//
// Pure: plain drafts in, plain drafts and detections out.

/** The stored form of a draft: its position, what found it and why it waits. */
export function cleanDraft(d) {
  return {
    slot: String(d.slot),
    px: d.px,
    py: d.py,
    family: d.family ?? 'generic',
    source: d.source ?? 'shape',
    confidence: Number.isFinite(d.confidence) ? d.confidence : 0,
    reason: d.reason ?? null,
  }
}

/**
 * Whether a draft can become a mark. A missing-slot draft's position is only where the
 * slot was expected: nothing was measured there, so accepting it would hand calibration
 * and SfM a guess dressed as a mark. It is placed by hand instead.
 */
export function canAcceptDraft(d) {
  return !!d && d.reason !== 'missing-slot' && Number.isFinite(d.px) && Number.isFinite(d.py)
}

/** The mark an accepted draft becomes: reviewed, its source marked as a review. */
export function reviewedDetection(d) {
  return {
    slot: String(d.slot),
    px: d.px,
    py: d.py,
    family: d.family ?? 'generic',
    source: `${d.source || 'shape'}-review`,
    confidence: Number.isFinite(d.confidence) ? d.confidence : 0,
    reviewed: true,
  }
}

/** The drafts that Accept all ≥ `min` accepts (confidence 0–1): acceptable, at or above it. */
export function draftsAtOrAbove(drafts, min) {
  const m = Number.isFinite(min) ? min : 1
  return (drafts || []).filter((d) => canAcceptDraft(d) && (d.confidence ?? 0) >= m)
}

/**
 * The drafts a new run leaves on one image: this run's own, less a slot that keeps an
 * earlier mark the run was told not to overwrite (accepting it would replace that mark).
 */
export function runDrafts(drafts, existing, overwrite) {
  const kept = new Set(overwrite ? [] : (existing || []).map((d) => d.slot))
  return (drafts || []).filter((d) => !kept.has(d.slot)).map(cleanDraft)
}
