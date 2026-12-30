// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The closing line of a matching run (stores/matching/matchAll.js): what the pairs came
// to. A pair that could not be matched at all (keypoints or descriptors missing, a
// worker error) has status 'error' and its own error line; the run counts them, and a
// run in which every pair failed closes as an error, not as a success with nothing in it.
import { pluralize } from '../textFormat.js'

const en = (n) => n.toLocaleString('en')

/**
 * @param {number} pairs  the run's pair count
 * @param {{ matched: number, weak: number, rejected: number, skipped: number, gated: number,
 *   inliers: number, ratios: number[], degenerate: number, stationary: number }} stats
 * @param {{ failed?: number, keptEarlier?: number, seconds: number, filterStationary?: boolean }} run
 *   keptEarlier: of the failed pairs, those that keep an earlier run's matches
 * @returns {{ level: 'success' | 'error', message: string }}
 */
export function matchRunClosing(pairs, stats, { failed = 0, keptEarlier = 0, seconds, filterStationary = false }) {
  if (pairs > 0 && failed >= pairs) {
    return {
      level: 'error',
      message:
        `Matching failed: none of the ${pluralize(pairs, 'pair')} could be matched (the errors above say why)` +
        ' — run Detect Features again' +
        (keptEarlier ? `; the earlier matches of ${pluralize(keptEarlier, 'pair')} are kept` : ''),
    }
  }
  const meanRatio = stats.ratios.length ? stats.ratios.reduce((s, r) => s + r, 0) / stats.ratios.length : 0
  return {
    level: 'success',
    message:
      `${en(pairs)} pairs matched in ${seconds.toFixed(1)} s: ` +
      `${en(stats.matched)} accepted` +
      `${stats.weak ? `, ${en(stats.weak)} weak (PnP bridges)` : ''}` +
      `, ${en(stats.rejected)} rejected, ${en(stats.skipped)} skipped` +
      `${stats.gated ? `, ${en(stats.gated)} gated (subset pre-test)` : ''}` +
      `${failed ? `, ${en(failed)} failed` : ''}` +
      `${keptEarlier ? ` (earlier matches kept for ${en(keptEarlier)})` : ''}` +
      `${filterStationary ? `; ${en(stats.stationary)} stationary putatives dropped` : ''}` +
      `; ${en(stats.inliers)} inliers in all, mean inlier ratio ${meanRatio.toFixed(2)}` +
      `${
        stats.matched
          ? `, ${stats.degenerate}/${pluralize(stats.matched, 'accepted pair')} H/F-degenerate ` +
            `(${((100 * stats.degenerate) / stats.matched).toFixed(0)}% planar / pure-rotation)`
          : ''
      }`,
  }
}
