// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Vertical datum check: heights compared against each other (camera positions, checkpoints,
// the DEM at the GCPs) that differ by one near-constant amount the size of the geoid
// undulation N there are the classic mix-up of ellipsoidal and orthometric (geoid) heights:
// h = H + N, so one source in each gives an offset of ±N on every point, tens of metres in
// most of the world, with little scatter about it. A plain bias of another size is left to
// the accuracy figures; this names only the one with a known cause. Pure.
import { msg } from '../i18n/msg.js'

// The offset must stand out from the scatter (it is systematic) …
export const DATUM_MIX_MIN_POINTS = 3
const SYSTEMATIC = 3
// … and match |N| to within this share of it, twice the scatter or half a metre.
const MATCH_SHARE = 0.15
const MATCH_MIN_M = 0.5
// Where the geoid is this close to the ellipsoid, the two cannot be told apart.
export const DATUM_MIX_MIN_N_M = 3

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * groups: [{ kind, dz: number[] }] — each a set of height differences (model or product
 * minus reference) in the CRS's linear unit; N: the geoid undulation at the project in
 * metres (EGM2008); metresPerUnit: the CRS unit in metres.
 * → [{ kind, n, mean, sd, n: count, geoid (N in the CRS unit), sense }] for every group
 * whose offset is systematic and matches ±N. `sense` 'ellipsoidal' when the model's
 * heights sit N above the reference (the model's ellipsoidal, the reference's geoid
 * heights), 'geoid' when below (the reverse).
 */
export function datumMixFindings({ groups = [], N, metresPerUnit = 1 }) {
  if (!finite(N) || !(metresPerUnit > 0) || Math.abs(N) < DATUM_MIX_MIN_N_M) return []
  const geoid = N / metresPerUnit
  const out = []
  for (const { kind, dz } of groups) {
    const v = (dz ?? []).filter(finite)
    const n = v.length
    if (n < DATUM_MIX_MIN_POINTS) continue
    const mean = v.reduce((a, b) => a + b, 0) / n
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1))
    if (Math.abs(mean) <= SYSTEMATIC * sd) continue
    const tol = Math.max(MATCH_SHARE * Math.abs(geoid), 2 * sd, MATCH_MIN_M / metresPerUnit)
    if (Math.abs(Math.abs(mean) - Math.abs(geoid)) > tol) continue
    out.push({ kind, n, mean, sd, geoid, sense: Math.sign(mean) === Math.sign(geoid) ? 'ellipsoidal' : 'geoid' })
  }
  return out
}

/**
 * A finding as a message for the Quality Report: what differs, by how much, and the
 * likely cause. `len(v)` formats a length in the CRS unit.
 */
export function datumMixMessage(f, len) {
  return msg('evalAccuracy.datumMix.finding', {
    kind: f.kind,
    n: f.n,
    mean: len(f.mean),
    geoid: len(Math.abs(f.geoid)),
    sense: f.sense,
  })
}
