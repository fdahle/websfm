// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Decimate Mesh does (DecimateMeshModal.vue): quadric edge collapse
// (core/products/meshDecimate.js), flat areas first. Each line is a message (core/i18n);
// its words are in core/i18n/<lang>/decimateMesh.js.
import { msg } from '../i18n/msg.js'

// project: { triangles (of the source), target (the triangle count the run aims at) }
export function decimateMeshEffects(s, { triangles = 0, target = 0 } = {}) {
  const collapse =
    target < 4 || target >= triangles
      ? msg('decimateMesh.effect.tooHigh', { n: triangles })
      : msg('decimateMesh.effect.collapse', {
          n: triangles,
          target,
          pct: Math.round((100 * target) / triangles),
          boundary: s.preserveBoundary ? msg('decimateMesh.effect.boundary') : '',
        })
  return { collapse }
}
