// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The colour of each camera frustum in the 3D view (View ▸ Scene ▸ Camera Colour):
// plain, by its reprojection error or by its number of observations, on a ramp a
// colour-blind eye reads too (viridis). Rows from imageStats.js perImageResiduals in,
// a colour per camera and the legend out. Pure: the viewer draws, this decides.

import { RAMPS } from '../products/colormap.js'
import { msg } from '../i18n/msg.js'

export const CAMERA_COLOUR_MODES = ['plain', 'error', 'observations']
// A camera with no value (registered, but no observation survived) is drawn grey.
export const NO_VALUE_COLOUR = 0x9a9a9a
// The frustums share one line material per step of the ramp, so a block of thousands
// of cameras draws with a handful of materials.
export const CAMERA_COLOUR_STEPS = 16
const RAMP = 'viridis'

const valueOf = (row, mode) => {
  if (mode === 'error') return row.rmsPx ?? null
  if (mode === 'observations') return row.nObs > 0 ? row.nObs : null
  return null
}

// Nearest-rank percentile of a sorted array.
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]

/**
 * Colours for the cameras of `rows` ([{ uuid, nObs, rmsPx }]) in `mode`.
 * The range runs over the 2nd to 98th percentile, so one wild camera does not wash
 * the rest into one colour; values beyond it take the end colours. A reprojection
 * error's range starts at 0 px.
 * @returns {null | { colours: Map<string, number>, legend: { field, label, ramp, min, max } }}
 *   null for 'plain', or when no camera has a value.
 */
export function cameraColours(rows, mode) {
  if (mode !== 'error' && mode !== 'observations') return null
  const values = []
  for (const row of rows) {
    const v = valueOf(row, mode)
    if (Number.isFinite(v)) values.push(v)
  }
  if (!values.length) return null
  values.sort((a, b) => a - b)
  let min = mode === 'error' ? 0 : percentile(values, 0.02)
  let max = percentile(values, 0.98)
  if (!(max > min)) max = min + (mode === 'error' ? 0.1 : 1)
  const ramp = RAMPS[RAMP]
  const colours = new Map()
  for (const row of rows) {
    const v = valueOf(row, mode)
    colours.set(row.uuid, Number.isFinite(v) ? stepColour(ramp, (v - min) / (max - min)) : NO_VALUE_COLOUR)
  }
  return {
    colours,
    legend: { field: `camera:${mode}`, label: msg(`view3d.cameraColour.legend.${mode}`), ramp: RAMP, min, max },
  }
}

// The ramp's colour at t ∈ [0, 1], snapped to one of CAMERA_COLOUR_STEPS, as 0xRRGGBB.
function stepColour(ramp, t) {
  const k = Math.round(Math.max(0, Math.min(1, t)) * (CAMERA_COLOUR_STEPS - 1))
  const [r, g, b] = ramp(k / (CAMERA_COLOUR_STEPS - 1))
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)
}
