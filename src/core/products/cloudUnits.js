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

/** A length/area/volume with its unit, never a bare number: a message (to 2 or 3 decimals) for the screen. */
export function formatMeasure(value, units, power = 1, digits = 3) {
  if (!Number.isFinite(value)) return '—'
  const v = value * units.scale ** power
  return msg(digits === 2 ? 'viewer.measure.value2' : 'viewer.measure.value3', {
    v,
    unit: measureUnitMessage(units, power),
  })
}
