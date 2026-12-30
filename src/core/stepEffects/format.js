// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Number formatting shared by the step effects (core/stepEffects/*): grouped
// thousands, the same in every locale, so a line reads the same everywhere.

export const fmtCount = (n) => Number(n).toLocaleString('en-US')

// "1 image", "2 images", "1,204 images".
export const plural = (n, word, many = `${word}s`) => `${fmtCount(n)} ${n === 1 ? word : many}`

// A length with its unit, rounded to what matters at that size.
export const fmtLength = (v, unit) => `${Number(v.toPrecision(3)).toLocaleString('en-US')} ${unit}`

// The longest a step's short fact may be: one chip of a dialog's step chain
// (dev/planning/plan-dialog-layout.md). The effects' tests hold each `short` to it.
export const SHORT_MAX = 40

// Pair a dialog's long effects with their short facts: { key: { short, long } } for every
// key `shorts` has; the other keys (a warning line) stay as they are.
export function withShorts(longs, shorts) {
  const out = { ...longs }
  for (const [k, short] of Object.entries(shorts)) if (k in longs) out[k] = { short, long: longs[k] }
  return out
}
