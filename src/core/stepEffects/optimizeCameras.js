// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Optimize Cameras does (OptimizeCamerasModal.vue): a bundle adjustment of the
// finished model with the chosen intrinsics free (core/sfm/gradualSelection.js
// `optimizeCameras`). The line is a message (core/i18n): optimizeCameras.effect.*.
import { msg } from '../i18n/msg.js'

const REFINES = { 'f': 'f', 'f,cxcy': 'fcxcy', 'full': 'full', 'best': 'best' }

// project: { cameras, points, gcps }
export function optimizeCamerasEffects(s, { cameras = 0, points = 0, gcps = 0 } = {}) {
  const id = REFINES[s.refine] ?? 'f'
  const refine = msg(gcps ? 'optimizeCameras.effect.held' : 'optimizeCameras.effect.free', {
    cameras,
    points,
    gcps,
    what: msg(`optimizeCameras.effect.what.${id}`),
    tail: msg(
      id === 'full' || id === 'best' ? 'optimizeCameras.effect.replaceLens' : 'optimizeCameras.effect.keepLens',
    ),
  })
  return { refine }
}
