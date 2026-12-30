// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What a length means on a given cloud or mesh — the one rule every Point Cloud ▾
// / Mesh ▾ tool uses to label its distance fields and its results. Pure.
//
// A computed cloud lives in the SfM frame: its numbers are model units until the
// project's resolved frame supplies metres (georeference > scale bars > none — the
// store's `currentFrameSignature`, see stores/reconstruction/frames.js). An
// IMPORTED cloud landed verbatim, in whatever units its file used (CLAUDE.md:
// "coordinates land verbatim in the current frame"), so no project scale applies
// to it and nothing may relabel its numbers as metres. "Never fabricate a metre."
import { msg } from '../i18n/msg.js'

/**
 * @param {object} cloud   the cloud/mesh record (only `imported` is read)
 * @param {{ source: string|null, scale: number }} signature  currentFrameSignature
 * @returns {{ scale: number, unit: 'm'|'model'|'source', label: string }}
 *   `scale` converts a length in the cloud's coordinates to the labelled unit:
 *   labelled = coordinate length × scale (areas × scale², volumes × scale³).
 */
export function cloudUnits(cloud, signature) {
  if (cloud?.imported) return { scale: 1, unit: 'source', label: 'file units' }
  if (signature?.source && signature.scale > 0) return { scale: signature.scale, unit: 'm', label: 'm' }
  return { scale: 1, unit: 'model', label: 'model units' }
}

/** The unit of a length (power 1), area (2) or volume (3): `m²`, `model units³`. */
export function measureUnitLabel(units, power = 1) {
  const exp = power === 1 ? '' : power === 2 ? '²' : '³'
  return units.unit === 'm' ? `m${exp}` : `${units.label}${exp}`
}

/** The same unit as a message, for the screen: `m²`, or "model units³" in the user's language. */
export function measureUnitMessage(units, power = 1) {
  const exp = power === 1 ? '' : power === 2 ? '²' : '³'
  if (units.unit === 'm') return `m${exp}`
  return units.unit === 'source' ? msg('viewer.measure.unit.file', { exp }) : msg('viewer.measure.unit.model', { exp })
}

/**
 * A value in metres (power 1), square metres (2) or cubic metres (3) in the unit that
 * reads best on screen: 4.2 cm rather than 0.042 m, 3.1 km rather than 3,100 m, 2.4 ha
 * rather than 24,000 m². Volumes stay in m³. → { v, unit }.
 */
export function readableMetric(v, power = 1) {
  const a = Math.abs(v)
  if (power === 1) {
    if (a > 0 && a < 0.01) return { v: v * 1000, unit: 'mm' }
    if (a > 0 && a < 1) return { v: v * 100, unit: 'cm' }
    if (a >= 1000) return { v: v / 1000, unit: 'km' }
    return { v, unit: 'm' }
  }
  if (power === 2) {
    if (a >= 1e6) return { v: v / 1e6, unit: 'km²' }
    if (a >= 1e4) return { v: v / 1e4, unit: 'ha' }
    return { v, unit: 'm²' }
  }
  return { v, unit: 'm³' }
}

/**
 * A length/area/volume with its unit, never a bare number: a message (to 2 or 3
 * decimals) for the screen. Metres take the unit that reads best (readableMetric);
 * files keep metres.
 */
export function formatMeasure(value, units, power = 1, digits = 3) {
  if (!Number.isFinite(value)) return '—'
  const raw = value * units.scale ** power
  const { v, unit } =
    units.unit === 'm' ? readableMetric(raw, power) : { v: raw, unit: measureUnitMessage(units, power) }
  return msg(digits === 2 ? 'viewer.measure.value2' : 'viewer.measure.value3', { v, unit })
}
