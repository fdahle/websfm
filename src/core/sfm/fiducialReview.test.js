// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cleanDraft, canAcceptDraft, reviewedDetection, draftsAtOrAbove, runDrafts } from './fiducialReview.js'

const draft = (slot, confidence, reason = 'weak-peak') => ({
  slot,
  px: 10,
  py: 20,
  confidence,
  reason,
  source: 'shape',
})

describe('fiducial review drafts', () => {
  it('stores a draft with only its own fields', () => {
    expect(cleanDraft({ ...draft('corner-tl', 0.4), imageId: 'a', imageName: 'x.tif', extra: 1 })).toEqual({
      slot: 'corner-tl',
      px: 10,
      py: 20,
      family: 'generic',
      source: 'shape',
      confidence: 0.4,
      reason: 'weak-peak',
    })
  })

  it('never accepts a slot where nothing was measured', () => {
    expect(canAcceptDraft(draft('corner-tl', 0.9))).toBe(true)
    expect(canAcceptDraft(draft('corner-tl', 0.9, 'missing-slot'))).toBe(false)
    expect(canAcceptDraft({ slot: 'corner-tl', px: NaN, py: 1 })).toBe(false)
  })

  it('turns an accepted draft into a reviewed mark of a review source', () => {
    const m = reviewedDetection({ ...draft('side-top', 0.55), source: 'template' })
    expect(m).toEqual({
      slot: 'side-top',
      px: 10,
      py: 20,
      family: 'generic',
      source: 'template-review',
      confidence: 0.55,
      reviewed: true,
    })
    expect(m).not.toHaveProperty('reason')
  })

  it('picks the acceptable drafts at or above the threshold, the threshold included', () => {
    const list = [draft('a', 0.8), draft('b', 0.79), draft('c', 0.95, 'missing-slot'), draft('d', 0.81)]
    expect(draftsAtOrAbove(list, 0.8).map((d) => d.slot)).toEqual(['a', 'd'])
    expect(draftsAtOrAbove(list, 0).map((d) => d.slot)).toEqual(['a', 'b', 'd'])
    expect(draftsAtOrAbove(list, NaN)).toEqual([])
  })

  it('drops a draft whose slot keeps an earlier mark unless the run overwrites', () => {
    const drafts = [draft('corner-tl', 0.5), draft('corner-tr', 0.5)]
    const existing = [{ slot: 'corner-tl' }]
    expect(runDrafts(drafts, existing, false).map((d) => d.slot)).toEqual(['corner-tr'])
    expect(runDrafts(drafts, existing, true).map((d) => d.slot)).toEqual(['corner-tl', 'corner-tr'])
  })
})
