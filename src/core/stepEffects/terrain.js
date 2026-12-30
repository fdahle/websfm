// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Slope, Aspect, Hillshade does (TerrainModal.vue): one GeoTIFF
// per product from Horn's 3 × 3 gradient on the DEM's grid (core/products/terrain.js).
// Messages from core/i18n/<lang>/terrain.js.
import { msg, scoped } from '../i18n/msg.js'

const E = scoped('terrain.effect')
const S = scoped('terrain.short')
const COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
const from = (az) => msg('terrain.compass', { dir: COMPASS[Math.round((((az % 360) + 360) % 360) / 45) % 8] })
const percent = (s) => String(s.slopeUnits === 'percent')
const compressed = (s) => String(s.compression !== 'none')

export function terrainEffects(s) {
  const on = (id) => s.products.includes(id)
  const slope = on('slope') ? E('slope', { percent: percent(s) }) : E('off')
  const aspect = on('aspect') ? E('aspect') : E('off')
  const hillshade = !on('hillshade')
    ? E('off')
    : s.multidirectional
      ? E('hillshadeMulti', { alt: s.altitude })
      : E('hillshade', { az: s.azimuth, dir: from(s.azimuth), alt: s.altitude })
  const n = s.products.length
  const save = n ? E('save', { n, compressed: compressed(s) }) : E('none')
  return { slope, aspect, hillshade, save }
}

// The steps' short facts (≤ SHORT_MAX characters).
export function terrainShorts(s) {
  const on = (id) => s.products.includes(id)
  const n = s.products.length
  return {
    slope: on('slope') ? S('slope', { percent: percent(s) }) : S('off'),
    aspect: on('aspect') ? S('aspect') : S('off'),
    hillshade: !on('hillshade')
      ? S('off')
      : s.multidirectional
        ? S('hillshadeMulti', { alt: s.altitude })
        : S('hillshade', { az: s.azimuth, alt: s.altitude }),
    save: n ? S('save', { n, compressed: compressed(s) }) : S('none'),
  }
}
