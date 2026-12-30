// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Co-register DEM does (CoregisterDemModal.vue): the stable ground it
// compares, the horizontal shift, the scale, the vertical shift, the tilt, and what it is applied
// to (core/products/demCoregistration.js). Messages from core/i18n/<lang>/coregister.js.
import { COREG_TUNING } from '../tuning.js'
import { msg, scoped } from '../i18n/msg.js'
import { DEM_PLANE_MAX } from '../products/rasterSize.js'

const E = scoped('coregister.effect')
const B = scoped('coregister.blocked')
const S = scoped('coregister.short')
const signed = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`

// The co-registration a georeference carries (the store's `coregistration`: its mean
// `move` [east, north, up], whether a tilt or a scale is in it), in one line, for the log.
export function describeCoregistration(c) {
  if (!c) return ''
  const [e, n, u] = c.move
  return `"${c.reference}" (moved E ${signed(e)}, N ${signed(n)}, Z ${signed(u)} m${c.scaled ? ', scaled' : ''}${c.tilt ? ', and tilted' : ''})`
}

// The same, as the dialog's message.
function currentMessage(c) {
  const [e, n, u] = c.move
  const sign = (v) => (v >= 0 ? 'pos' : 'neg')
  return E('current', {
    ref: c.reference,
    e: Math.abs(e),
    n: Math.abs(n),
    u: Math.abs(u),
    es: sign(e),
    ns: sign(n),
    us: sign(u),
    tilt: String(!!c.tilt),
    scaled: String(!!c.scaled),
  })
}

// project: { demName, demInCrs (the DEM is in a CRS), demTiled (kept as tiles: past
//   one plane), demCrs, referenceName, stableName (null = every cell), georefCrs (the
//   georeference's CRS, null when there is none), current (the store's coregistration),
//   builtIn (where the DEM is against the georeference, useDemCoregistration: 'moved' =
//   built in the co-registered georeference, a new move adds to it; 'fit' = built in the
//   fit itself; null = built in an earlier georeference) }
// → { stable, horizontal, scale, vertical, tilt, apply, current, blocked } — `blocked` is why
//   Run cannot go ahead, or null.
export function coregisterEffects(
  s,
  {
    demName = 'DEM',
    demInCrs = false,
    demTiled = false,
    demCrs = null,
    referenceName = null,
    stableName = null,
    georefCrs = null,
    current = null,
    builtIn = 'fit',
  } = {},
) {
  const dem = demName
  const ref = referenceName ? msg('coregister.quoted', { name: referenceName }) : msg('coregister.theReference')
  const stable = stableName ? E('stableLayer', { dem, stable: stableName, ref }) : E('stableAll', { dem, ref })
  const horizontal = s.horizontal
    ? E('horizontal', { min: COREG_TUNING.minSlopeDeg, max: COREG_TUNING.maxSlopeDeg })
    : E('horizontalOff')
  const scale = s.scale ? E('scale') : E('scaleOff')
  const vertical = s.vertical
    ? E('vertical', { after: String(!!s.horizontal) })
    : s.tilt === 'off'
      ? E('verticalOff')
      : E('verticalTilt')
  const georef = s.applyTo === 'georeference'
  const tilt =
    s.tilt === 'off'
      ? E('tiltOff')
      : s.tilt === 'plane'
        ? E('tiltPlane')
        : georef
          ? E('tiltQuadraticGeoref')
          : E('tiltQuadratic')

  let blocked = null
  if (!demInCrs) blocked = B('local', { dem })
  else if (!referenceName) blocked = B('noReference')
  else if (georef && s.tilt === 'quadratic') blocked = B('quadratic')
  else if (georef && !georefCrs) blocked = B('noGeoref')
  else if (georef && builtIn == null) blocked = B('outdated', { dem })
  else if (georef && demCrs !== georefCrs) blocked = B('otherCrs', { dem, demCrs, georefCrs })
  else if (!georef && demTiled) blocked = B('tiled', { dem, cells: DEM_PLANE_MAX })
  else if (!s.horizontal && !s.scale && !s.vertical && s.tilt === 'off') blocked = B('none')

  const apply = georef
    ? E('applyGeoref', { ref, current: current ? (builtIn === 'moved' ? 'moved' : 'fit') : 'none' })
    : E('applyDem', { dem })
  return {
    stable,
    horizontal,
    scale,
    vertical,
    tilt,
    apply,
    current: current ? currentMessage(current) : null,
    blocked,
  }
}

// The steps' short facts (≤ SHORT_MAX characters).
export function coregisterShorts(s, { stableName = null } = {}) {
  return {
    stable: stableName ? S('stableLayer', { stable: stableName }) : S('stableAll'),
    horizontal: s.horizontal ? S('on') : S('off'),
    scale: s.scale ? S('on') : S('off'),
    vertical: s.vertical ? S('on') : S('off'),
    tilt: s.tilt === 'off' ? S('off') : s.tilt === 'plane' ? S('tiltPlane') : S('tiltQuadratic'),
    apply: s.applyTo === 'georeference' ? S('applyGeoref') : S('applyDem'),
  }
}
