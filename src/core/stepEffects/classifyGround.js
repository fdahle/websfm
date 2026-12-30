// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Classify Points does (ClassifyGroundModal.vue): drop a cloth onto
// the upside-down cloud, label the points by their distance to it
// (core/products/groundFilter.js), then find buildings and vegetation among the points
// above it (core/products/pointClasses.js). Messages: core/i18n/<lang>/classifyGround.js.
import { msg, scoped } from '../i18n/msg.js'
import { GROUND_FILTER_LIMITS } from '../products/groundFilter.js'
import { CLASSIFY_DEFAULTS } from '../defaults.user.js'

const C = scoped('classifyGround')
// A length to three figures; the catalogue formats the number.
const len = (v) => +Number(v).toPrecision(3)
const yes = (b) => (b ? 'yes' : 'no')
const terrain = (r) => ([1, 2, 3].includes(r) ? r : 2)

// The cloth's size over the cloud: a cloud in memory gets one cloth, coarsened past the
// particle cap as groundFilter.js classifyGround does; a streamed one is cut into tiles
// (core/lod/transform.js planTiledEdit), each coarsening its own cloth past the cap.
function clothSize(res, [w, h], streamed) {
  const cells = (w / res + 1) * (h / res + 1)
  const cap = GROUND_FILTER_LIMITS.maxParticles
  const size = { w: len(w), h: len(h), cells: Math.round(cells), cap }
  if (streamed || cells <= cap) return C('effect.sizeFits', { ...size, tiles: yes(streamed && cells > cap) })
  let used = Math.sqrt(((w + res) * (h + res)) / cap) * 1.01
  while ((w / used + 1) * (h / used + 1) > cap) used *= 1.05
  return C('effect.sizeCoarse', { ...size, used: len(used) })
}

// project: { noScale, extent: [w, h] the cloud's horizontal extent in metres (null when
//   unknown), streamed, colour (the cloud has colours) }
export function classifyGroundEffects(s, { noScale = false, extent = null, streamed = false, colour = true } = {}) {
  s = { ...CLASSIFY_DEFAULTS, ...s }
  if (noScale) {
    const why = C('effect.noScale')
    return { cloth: why, label: why, buildings: why, vegetation: why }
  }
  const cloth = C('effect.cloth', {
    res: len(s.clothResolution),
    terrain: terrain(s.rigidness),
    smooth: yes(s.slopeSmoothing),
    size: extent && s.clothResolution > 0 ? clothSize(s.clothResolution, extent, streamed) : '',
  })
  const label = C('effect.label', { t: len(s.classThreshold), core: yes(s.extent === 'core') })
  const buildings =
    s.buildings === false
      ? C('effect.buildingsOff')
      : C('effect.buildings', { h: len(s.minBuildingHeight), a: len(s.minBuildingArea), colour: yes(colour) })
  const vegetation =
    s.vegetation === false
      ? C('effect.vegetationOff')
      : C('effect.vegetation', {
          colour: yes(colour),
          low: len(s.lowVegetationMax),
          medium: len(s.mediumVegetationMax),
        })
  return { cloth, label, buildings, vegetation }
}

// The steps' short facts for Classify Points' step chain (≤ SHORT_MAX characters).
export function classifyGroundShorts(s, { noScale = false } = {}) {
  s = { ...CLASSIFY_DEFAULTS, ...s }
  if (noScale) {
    const why = C('short.needsScale')
    return { cloth: why, label: why, buildings: why, vegetation: why }
  }
  return {
    cloth: C('short.cloth', { res: len(s.clothResolution), terrain: terrain(s.rigidness) }),
    label: C('short.label', { t: len(s.classThreshold) }),
    buildings:
      s.buildings === false
        ? msg('common.off')
        : C('short.buildings', { h: len(s.minBuildingHeight), a: len(s.minBuildingArea) }),
    vegetation:
      s.vegetation === false
        ? msg('common.off')
        : C('short.vegetation', { low: len(s.lowVegetationMax), medium: len(s.mediumVegetationMax) }),
  }
}
