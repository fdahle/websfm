// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Texture Mesh does to this project (TextureMeshModal.vue): the
// one-line effects under its numbered steps, in the order core/products/texture/
// texture.js runs them — visibility, view selection, charts and packing, then the
// bake with its colour levelling. Messages from core/i18n/<lang>/textureMesh.js.
import { scoped } from '../i18n/msg.js'

const E = scoped('textureMesh.effect')
const S = scoped('textureMesh.short')
const SCALE = { 1: 'native', 0.5: 'half', 0.25: 'quarter' }
const scale = (s) => ({ scale: SCALE[s.maxScale] ?? 'other', factor: s.maxScale })

// project: { triangles (of the mesh textured), cameras (registered) }
export function textureEffects(s, { triangles = 0, cameras = 0 } = {}) {
  const visibility = !cameras
    ? E('noCameras')
    : E('visibility', {
        triangles,
        cameras,
        masks: String(!!s.useMasks),
        consistency: String(!!s.photoConsistency),
      })
  const selection = E('selection', {
    penalty: s.smoothness,
    alone: String(s.smoothness === 0),
    remove: String(s.unseen === 'remove'),
  })
  const atlas = E('atlas', { ...scale(s), page: s.pageSize, pages: s.maxPages })
  const colour = s.levelColours ? E('colour') : E('colourOff')
  return { visibility, selection, atlas, colour }
}

// The steps' short facts for Texture Mesh's step chain (≤ SHORT_MAX characters).
export function textureShorts(s, { cameras = 0 } = {}) {
  return {
    visibility: !cameras ? S('noCameras') : S('visibility', { cameras, masks: String(!!s.useMasks) }),
    selection: S('selection', { penalty: s.smoothness }),
    atlas: S('atlas', { ...scale(s), pages: s.maxPages }),
    colour: s.levelColours ? S('levelled') : S('off'),
  }
}
