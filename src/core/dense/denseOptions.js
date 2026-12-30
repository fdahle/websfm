// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Engine-boundary option sanitizers shared by every dense stage (depthMap.js,
// geomFilter.js, fusionPlan.js): numOpt / boolOpt and why they exist.

// ── User-facing options (engine boundary) ───────────────────────────────────
// The dialogs bind their numeric fields with v-model.number, which hands back '' for a
// cleared field (and NaN for some partial input). Destructuring defaults replace only
// `undefined`, so '' used to reach the loops: `v += ''` turns a row index into the
// string "0" and fusion never finished; a blank pyramid target built levels forever.
// Every user-facing number is read through `numOpt`: anything that is not a number in
// [min, max] (after an integer floor when `int`) falls back to the documented default.
// A non-blank numeric string is read as its number. The dialogs validate too; this is
// the backstop.
export function numOpt(v, def, { min = -Infinity, max = Infinity, int = false, positive = false } = {}) {
  if (typeof v === 'string' && v.trim() !== '') v = Number(v)
  if (typeof v !== 'number' || !Number.isFinite(v)) return def
  if (int) v = Math.floor(v)
  if (v < min || v > max || (positive && !(v > 0))) return def
  return v
}
export const boolOpt = (v, def) => (typeof v === 'boolean' ? v : def)

// The range each internal knob of the depth maps and fusion takes, as numOpt reads it:
// the runs read them from here, and the console's `set depth.…` / `set fuse.…` and Debug ▸
// Flags refuse a value outside them (core/help/consoleSettings.js), rather than accept one
// the run would quietly replace with its default.
export const DENSE_KNOB_RANGES = {
  // Depth Maps (depthMap.js)
  coarseLong: { int: true, min: 1 },
  bilateralSigmaColor: { min: 0 },
  windowStep: { int: true, min: 1, max: 2 },
  minAngleDeg: { min: 0, max: 90 },
  priorMaxCost: { positive: true },
  priorIterations: { int: true, min: 1 },
  // Dense Cloud (fusionPlan.js)
  consistencyPx: { min: 0, max: 64 },
  fuseMaxViews: { int: true, min: 0 },
  isolatedRadius: { int: true, min: 1, max: 8 },
  isolatedMinNeighbors: { int: true, min: 0, max: 1000 },
  isolatedMaxSupport: { int: true, min: 0 },
  fuseAutoCellMax: { min: 1, max: 16 },
  fuseAutoStepMax: { int: true, min: 1, max: 64 },
}
