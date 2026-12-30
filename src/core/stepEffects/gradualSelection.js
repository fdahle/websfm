// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Sparse gradual selection does (GradualSelectionModal.vue): select
// tie points by a quality criterion, then delete them and re-adjust
// (core/sfm/gradualSelection.js). Each line is a message (core/i18n); its words are in
// core/i18n/<lang>/gradualSelection.js.
import { msg } from '../i18n/msg.js'

const METRICS = new Set(['error', 'track', 'angle'])

// project: { selected (null while the statistics are computed), total, error (a message or
// text from the statistics worker) }
export function gradualSelectionEffects(s, { selected = null, total = 0, error = '' } = {}) {
  const metric = METRICS.has(s.metric) ? s.metric : 'error'
  const select = error
    ? error
    : selected === null
      ? msg('gradualSelection.effect.computing')
      : msg(`gradualSelection.effect.selected.${metric}`, { n: selected, t: s.threshold, rest: total - selected })
  const refine =
    selected && total - selected < 6 ? msg('gradualSelection.effect.tooFew') : msg('gradualSelection.effect.refine')
  return { select, refine }
}
