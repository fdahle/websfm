// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { matchRunClosing } from './matchSummary.js'

const stats = (over = {}) => ({
  matched: 0,
  weak: 0,
  rejected: 0,
  skipped: 0,
  gated: 0,
  inliers: 0,
  ratios: [],
  degenerate: 0,
  stationary: 0,
  ...over,
})

describe('matchRunClosing', () => {
  it('closes a run in which every pair failed as an error, saying what to do', () => {
    const c = matchRunClosing(10, stats(), { failed: 10, seconds: 0.2 })
    expect(c.level).toBe('error')
    expect(c.message).toBe(
      'Matching failed: none of the 10 pairs could be matched (the errors above say why) — run Detect Features again',
    )
  })

  it('counts the failed pairs of a run that otherwise went through', () => {
    const c = matchRunClosing(1234, stats({ matched: 800, rejected: 400, inliers: 120000, ratios: [0.5, 0.7] }), {
      failed: 34,
      seconds: 12.34,
    })
    expect(c.level).toBe('success')
    expect(c.message).toBe(
      '1,234 pairs matched in 12.3 s: 800 accepted, 400 rejected, 0 skipped, 34 failed; ' +
        '120,000 inliers in all, mean inlier ratio 0.60, 0/800 accepted pairs H/F-degenerate (0% planar / pure-rotation)',
    )
  })

  it('reads as before when no pair failed', () => {
    const c = matchRunClosing(3, stats({ matched: 2, rejected: 1, inliers: 90, ratios: [0.4] }), { seconds: 1 })
    expect(c).toEqual({
      level: 'success',
      message:
        '3 pairs matched in 1.0 s: 2 accepted, 1 rejected, 0 skipped; 90 inliers in all, mean inlier ratio 0.40, ' +
        '0/2 accepted pairs H/F-degenerate (0% planar / pure-rotation)',
    })
  })

  it('does not call an empty run a failure', () => {
    expect(matchRunClosing(0, stats(), { seconds: 0 }).level).toBe('success')
  })
})
