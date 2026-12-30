// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Reduce Overlap does to this project (ReduceOverlapModal.vue): the
// one-line effects under its numbered steps, from core/sfm/reduceOverlap.js, which the
// dialog runs on the current settings (`kept`: null while it counts). Each line is a
// message (core/i18n); its words are in core/i18n/<lang>/reduceOverlap.js.
import { msg } from '../i18n/msg.js'

// project: { enabled (photos with a pose, not disabled), disabled (with a pose, already
//            disabled), points (sparse points sampled), kept (of `enabled`) }
export function reduceOverlapEffects(s, { enabled = 0, disabled = 0, points = 0, kept = null } = {}) {
  if (!enabled) {
    const none = msg('reduceOverlap.effect.noModel')
    return { visibility: none, coverage: none }
  }
  const visibility = msg('reduceOverlap.effect.visibility', { points, angle: s.maxAngle })
  const already = disabled ? msg('reduceOverlap.effect.already', { n: disabled }) : ''
  let coverage
  if (kept == null) coverage = msg('reduceOverlap.effect.counting')
  else if (kept >= enabled) coverage = msg('reduceOverlap.effect.allNeeded', { enabled, coverage: s.coverage, already })
  else
    coverage = msg('reduceOverlap.effect.keeps', { kept, enabled, coverage: s.coverage, off: enabled - kept, already })
  return { visibility, coverage }
}
