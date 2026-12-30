// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Clean Mesh does (CleanMeshModal.vue): the chain of
// core/products/meshEdit.js `cleanMesh`, in its fixed order, each step on the
// previous one's result. Messages from core/i18n/<lang>/cleanMesh.js.
import { msg, scoped } from '../i18n/msg.js'

const E = scoped('cleanMesh.effect')
const S = scoped('cleanMesh.short')

export function cleanMeshEffects(s, { textured = false } = {}) {
  const on = (id) => s.methods.includes(id)
  const weld = E(on('weld') ? 'weld' : 'weldOff')
  const pieces = on('components') ? E('pieces', { fraction: s.minFraction, n: s.minTriangles }) : E('piecesOff')
  const bridges = on('longEdges') ? E('bridges', { factor: s.maxEdgeFactor }) : E('bridgesOff')
  const holes = !on('holes')
    ? E('holesOff')
    : s.maxHoleEdges > 0
      ? E('holes', { n: s.maxHoleEdges, textured: String(!!textured) })
      : E('holesAll', { textured: String(!!textured) })
  const compact = E(on('compact') ? 'compact' : 'compactOff')
  return { weld, pieces, bridges, holes, compact }
}

// The steps' short facts for Clean Mesh's step chain (≤ SHORT_MAX characters).
export function cleanMeshShorts(s) {
  const on = (id) => s.methods.includes(id)
  const off = msg('common.off')
  return {
    weld: on('weld') ? S('weld') : off,
    pieces: on('components') ? S('pieces', { fraction: s.minFraction }) : off,
    bridges: on('longEdges') ? S('bridges', { factor: s.maxEdgeFactor }) : off,
    holes: !on('holes') ? off : s.maxHoleEdges > 0 ? S('holes', { n: s.maxHoleEdges }) : S('holesAll'),
    compact: on('compact') ? S('compact') : off,
  }
}
