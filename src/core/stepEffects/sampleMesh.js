// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Sample Mesh to Points does (SampleMeshModal.vue): area-uniform random samples
// of the surface (core/products/meshEdit.js `sampleMesh`).
// The line is a message (core/i18n); its words are dialog.sampleMesh.effect.
import { msg } from '../i18n/msg.js'

// project: { triangles } of the source mesh.
export function sampleMeshEffects(s, { triangles = 0 } = {}) {
  return { sample: msg('dialog.sampleMesh.effect', { n: Math.round(s.count || 0), triangles }) }
}
