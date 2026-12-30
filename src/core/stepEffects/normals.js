// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Estimate Normals does (NormalsModal.vue): fit a plane to each
// point's neighbours, then turn every normal to one side (core/products/cloudNormals.js).
// Each line is a message (core/i18n); its words are in core/i18n/<lang>/normals.js.
import { msg } from '../i18n/msg.js'

const ORIENTS = new Set(['cameras', 'up', 'existing'])

// project: { count (points of the source), orient (the resolved 'auto') }
export function normalsEffects(s, { count = 0, orient = 'up' } = {}) {
  const fit = msg('normals.effect.fit', { n: count, k: s.k })
  const text = msg(`normals.effect.orient.${ORIENTS.has(orient) ? orient : 'up'}`)
  return { fit, orient: s.orient === 'auto' ? msg('normals.effect.auto', { text }) : text }
}
