// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Contour Lines does (ContoursModal.vue): pick the levels, trace
// and shape the lines, then place or download them (core/products/contours.js).
// Messages from core/i18n/<lang>/contours.js.
import { msg, scoped } from '../i18n/msg.js'

const E = scoped('contours.effect')
const S = scoped('contours.short')
const FORMAT = { geojson: 'GeoJSON', dxf: 'DXF' }

// project: { interval (resolved), levels (count, Infinity when too many), max,
//   zMin, zMax, unit (the height unit's word, or a message), onMap, gsd (the DEM's cell
//   size, for lengths in cells) }
export function contoursEffects(
  s,
  { interval = 0, levels = 0, max = Infinity, zMin = 0, zMax = 0, unit = null, onMap = false, gsd = 0 } = {},
) {
  const u = unit ?? msg('common.units')
  const levelsLine =
    levels > max
      ? E('tooMany', { max })
      : E('levels', { n: levels, interval, unit: u, zMin, zMax, index: Math.max(1, s.indexEvery) })
  const heights = s.generalize > 0 ? E('heightsSmoothed', { n: s.generalize }) : E('heightsRaw')
  const lines = s.smooth > 0 ? E('linesSmoothed', { n: s.smooth }) : E('linesExact')
  const drop =
    s.minCells > 0
      ? E('drop', {
          n: s.minCells,
          len: gsd > 0 ? E('dropLength', { d: msg('common.length', { v: s.minCells * gsd, unit: u }) }) : '',
        })
      : E('dropNone')
  const shape = E('shape', { heights, lines, drop })
  const result = onMap
    ? E('onMap', { fmt: FORMAT[s.format] ?? 'none' })
    : E('noCrs', { fmt: FORMAT[s.format] ?? 'GeoJSON' })
  return { levels: levelsLine, shape, result }
}

// The steps' short facts for Contour Lines' step chain (≤ SHORT_MAX characters).
export function contoursShorts(s, { interval = 0, levels = 0, max = Infinity, unit = null, onMap = false } = {}) {
  return {
    levels: levels > max ? S('tooMany') : S('levels', { n: levels, interval, unit: unit ?? msg('common.units') }),
    shape: s.generalize > 0 ? S('shapeSmoothed', { g: s.generalize, n: s.smooth }) : S('shapeRaw', { n: s.smooth }),
    result: onMap ? S('mapLayer', { fmt: FORMAT[s.format] ?? 'none' }) : (FORMAT[s.format] ?? 'GeoJSON'),
  }
}
