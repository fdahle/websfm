// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Build Dense Cloud does to this project (DenseModal.vue): the
// one-line effects under its numbered steps, with Auto's thresholds as fusion picks
// them (core/dense/fusionPlan.js: minViews = min(2, maps − 1), the default cost gate),
// and an Auto Point position as the project's scene type resolves it. Each line is a
// message (core/i18n); its words are in core/i18n/<lang>/dense.js.
import { DENSE_FUSE_DEFAULTS } from '../defaults.user.js'
import { resolveFusePosition } from '../dense/fusionPlan.js'
import { msg, scoped } from '../i18n/msg.js'

const D = scoped('dense')

// The resolved Point position and whether Auto chose it.
function positionOf(s, sceneType) {
  const auto = s.position == null || s.position === 'auto'
  return { mean: resolveFusePosition(s.position, sceneType) === 'mean', auto }
}
const minViewsOf = (s, maps) => (s.auto ? Math.max(1, Math.min(2, maps - 1)) : s.minViews)
const triOn = (s) => s.minTriAngleDeg > 0
const incOn = (s) => s.maxIncidenceDeg > 0 && s.maxIncidenceDeg < 90

function positionLine({ mean, auto }, sceneType) {
  const why = auto ? D('effect.position.why', { scene: sceneType === 'object' ? 'object' : 'aerial' }) : ''
  return D(mean ? 'effect.position.mean' : 'effect.position.own', { why })
}

export function denseEffects(s, { maps = 0, sceneType = null } = {}) {
  const sample = !maps
    ? D('effect.sample.noMaps')
    : s.step > 1
      ? D('effect.sample.step', { step: s.step, maps, area: s.step * s.step })
      : D('effect.sample.every', { maps })

  const maxCost = s.auto ? DENSE_FUSE_DEFAULTS.maxCost : s.maxCost
  const views = s.auto && !maps ? D('effect.viewsAutoNoMaps') : D('effect.views', { n: minViewsOf(s, maps) })
  const agree = D('effect.agree', {
    views,
    tol: s.depthTolPct,
    cost: maxCost,
    auto: s.auto ? 'yes' : 'no',
    position: positionLine(positionOf(s, sceneType), sceneType),
  })

  const tri = triOn(s) ? D('effect.tri', { deg: s.minTriAngleDeg }) : null
  const inc = incOn(s) ? D('effect.inc', { deg: s.maxIncidenceDeg }) : null
  const gates =
    tri && inc
      ? D('effect.gates.both', { tri, inc })
      : tri
        ? D('effect.gates.tri', { tri })
        : inc
          ? D('effect.gates.inc', { inc })
          : D('effect.gates.off')

  const isolated = D(s.removeIsolated ? 'effect.isolated.on' : 'effect.isolated.off')
  return { sample, agree, gates, isolated }
}

// The steps' short facts, for the dialog's step chain (≤ SHORT_MAX characters).
export function denseShorts(s, { maps = 0, sceneType = null } = {}) {
  const gates = [
    triOn(s) && D('short.tri', { deg: s.minTriAngleDeg }),
    incOn(s) && D('short.inc', { deg: s.maxIncidenceDeg }),
  ].filter(Boolean)
  return {
    sample: !maps ? D('short.noMaps') : s.step > 1 ? D('short.step', { step: s.step }) : D('short.every'),
    agree: D('short.agree', {
      n: minViewsOf(s, maps),
      tol: s.depthTolPct,
      mean: positionOf(s, sceneType).mean ? 'yes' : 'no',
    }),
    gates: gates.length === 2 ? msg('common.pair', { a: gates[0], b: gates[1] }) : (gates[0] ?? msg('common.off')),
    isolated: s.removeIsolated ? D('short.isolated') : msg('common.off'),
  }
}
