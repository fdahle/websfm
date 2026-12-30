// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Smooth Mesh does (SmoothMeshModal.vue): Taubin λ/μ passes
// (core/products/meshEdit.js `taubinSmooth`). Each line is a message (core/i18n); its
// words are in core/i18n/<lang>/smoothMesh.js.
import { msg } from '../i18n/msg.js'

// project: { triangles } of the source mesh.
export function smoothMeshEffects(s, { triangles = 0 } = {}) {
  const valid = s.lambda > 0 && s.mu < -s.lambda
  const smooth = !valid
    ? msg('smoothMesh.effect.invalid')
    : msg('smoothMesh.effect.smooth', {
        passes: s.iterations,
        n: triangles,
        lambda: s.lambda,
        mu: s.mu,
        boundary: s.fixBoundary ? msg('smoothMesh.effect.boundary') : '',
      })
  return { smooth }
}

// The step's short fact (a one-step dialog draws no chain; kept for the layout).
export function smoothMeshShorts(s) {
  return { smooth: msg('smoothMesh.short.smooth', { passes: s.iterations, lambda: s.lambda, mu: s.mu }) }
}
