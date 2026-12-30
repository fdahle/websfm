// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Saved dialog settings (last used per project, named presets per browser) brought back
// into a dialog safely: only the keys the dialog still has, each only when its value is
// of the same kind as the default's and, for a choice, one of the options the dialog
// still offers. A setting renamed or removed since, a value of another type or an option
// gone since falls back to the default, so an old preset can never hand a dialog
// something it no longer understands. Pure.

const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)

// The options of a choice `k`: by its key, or (Detect Features' per-detector 'sift.maxDim')
// by its last part.
const optionsOf = (choices, k) => choices?.[k] ?? choices?.[k.split('.').pop()] ?? null

// Whether `v` is one of a choice's options (every item, for a list of them). A null (Auto)
// is left to the kind check.
function offered(options, v) {
  if (!options || v === null) return true
  return Array.isArray(v) ? v.every((x) => options.includes(x)) : options.includes(v)
}

// `saved` over `defaults`: { settings, dropped (keys left out) }. `choices`: { key:
// [option] } for the settings that pick from a list (dialogChoices.js).
export function normalizeSettings(saved, defaults, choices = null) {
  const settings = { ...defaults }
  const dropped = []
  for (const [k, v] of Object.entries(saved ?? {})) {
    if (!(k in defaults)) {
      dropped.push(k)
      continue
    }
    const d = defaults[k]
    // A null default is an "auto" a number or string may replace; otherwise the kinds match.
    const ok = d === null ? v === null || ['number', 'string'].includes(typeof v) : kind(v) === kind(d)
    if (ok && (typeof v !== 'number' || Number.isFinite(v)) && offered(optionsOf(choices, k), v))
      settings[k] = Array.isArray(v) ? [...v] : v
    else dropped.push(k)
  }
  return { settings, dropped }
}

/** The options of a workflow block's choice fields (select, multi): { key: [option] }. */
export function fieldChoices(fields = []) {
  return Object.fromEntries(
    fields.filter((f) => (f.type === 'select' || f.type === 'multi') && f.options).map((f) => [f.key, f.options]),
  )
}

// The keys of `settings` that differ from `defaults` (what a preset needs to keep).
export function changedSettings(settings, defaults) {
  const out = {}
  for (const [k, v] of Object.entries(settings ?? {})) {
    if (!(k in (defaults ?? {}))) continue
    const d = defaults[k]
    const same = Array.isArray(v) ? Array.isArray(d) && v.length === d.length && v.every((x, i) => x === d[i]) : v === d
    if (!same) out[k] = Array.isArray(v) ? [...v] : v
  }
  return out
}

// A preset name as it is kept: trimmed, at most 60 characters, never empty.
export function presetName(name) {
  const n = String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 60)
  return n || null
}

// ── Named presets (dialog-presets.json: { dialog: [{ name, settings }] }) ──
// Each dialog's list is kept sorted by name. Every function returns a new object.

const sorted = (list) => [...list].sort((a, b) => a.name.localeCompare(b.name))

/** `all` with `op`'s preset `name` set to `settings` (added, or replaced). */
export function withPreset(all, op, name, settings) {
  const list = (all?.[op] ?? []).filter((p) => p.name !== name)
  return { ...(all ?? {}), [op]: sorted([...list, { name, settings }]) }
}

/** `all` without `op`'s preset `name`; a dialog left with none is dropped. */
export function withoutPreset(all, op, name) {
  const list = (all?.[op] ?? []).filter((p) => p.name !== name)
  const { [op]: _gone, ...rest } = all ?? {}
  return list.length ? { ...rest, [op]: list } : rest
}

/**
 * `all` with `op`'s preset `from` named `to`: { all }, or { error } — 'empty' (no name
 * left after trimming), 'taken' (the dialog has a preset of that name), 'missing'.
 */
export function renamePreset(all, op, from, to) {
  const name = presetName(to)
  if (!name) return { error: 'empty' }
  const list = all?.[op] ?? []
  const preset = list.find((p) => p.name === from)
  if (!preset) return { error: 'missing' }
  if (name === from) return { all }
  if (list.some((p) => p.name === name)) return { error: 'taken' }
  return { all: { ...all, [op]: sorted(list.map((p) => (p === preset ? { ...p, name } : p))) } }
}
