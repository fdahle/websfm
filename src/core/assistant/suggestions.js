// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant's suggested settings for an open processing dialog (its suggest_settings
// tool, the dialogs' Suggest…): each change checked against the dialog before the user
// sees it, then shown with its reason, for the user to apply to the dialog or discard.
// Nothing runs: applied settings only fill the dialog's fields, and the user still
// presses Run. Pure: the open dialog comes in as plain data.
import { dialogKey } from './settingsDigest.js'
import { readFieldValue } from '../help/consoleRun.js'
import { normalizeSettings } from '../dialogSettings.js'
import { dialogBlock, dialogChoices } from '../dialogChoices.js'
import { settingFields } from '../workflow.js'

const BOOLEAN = { true: true, on: true, yes: true, false: false, off: false, no: false }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A value as the model typed it (a string, as in the console) → the kind the dialog's
// default has. → { value } | { error }
function typedValue(raw, def) {
  const r = String(raw ?? '').trim()
  if (def === null) {
    if (/^(auto|null|)$/i.test(r)) return { value: null }
    const n = Number(r)
    return { value: Number.isFinite(n) ? n : r }
  }
  if (typeof def === 'boolean') {
    const v = BOOLEAN[r.toLowerCase()]
    return v === undefined ? { error: 'is true or false' } : { value: v }
  }
  if (typeof def === 'number') {
    const v = Number(r)
    return r === '' || !Number.isFinite(v) ? { error: 'is a number' } : { value: v }
  }
  if (Array.isArray(def))
    return {
      value: r
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    }
  return { value: r }
}

/**
 * The changes checked against the open dialog. `dialog`: { op, settings: what it holds
 * now, defaults: what it opens on, labels: { key: label } }; `changes`: [{ key, value
 * (as typed), reason }]. A change to what the dialog already holds is left out.
 * → { rows: [{ key, label, from, to, reason }], unchanged: [key] } | { error }
 */
export function checkSuggestion(changes, dialog) {
  const { op, settings = {}, defaults = {}, labels = {} } = dialog
  // The run stage's fields know a select's options and a number's range; a dialog without
  // one lists its options in dialogChoices.js.
  const block = dialogBlock(op)
  const choices = dialogChoices(op)
  const problems = []
  const rows = []
  const unchanged = []
  for (const c of changes ?? []) {
    const key = dialogKey(defaults, settings, c.key)
    if (!(key in defaults)) {
      problems.push(`"${c.key}" is not a setting of this dialog`)
      continue
    }
    const base = key.split('.').pop()
    const field = settingFields(block).find((f) => f.key === base)
    const raw = Array.isArray(c.value) ? c.value.join(',') : c.value
    let v = field && field.type !== 'text' ? readFieldValue(field, String(raw)) : typedValue(raw, defaults[key])
    if (!v.error) {
      const kept = normalizeSettings({ [key]: v.value }, { [key]: defaults[key] }, choices)
      const options = choices[key] ?? choices[base]
      if (kept.dropped.length)
        v = {
          error: options ? `is one of ${options.join(', ')}` : `takes a value like ${JSON.stringify(defaults[key])}`,
        }
    }
    if (v.error) {
      problems.push(`${c.key}: ${v.error.replace(new RegExp(`^${base} `), '')}`)
      continue
    }
    if (same(v.value, settings[key] ?? defaults[key])) {
      unchanged.push(c.key)
      continue
    }
    rows.push({
      key,
      label: labels[base] ?? base,
      from: settings[key] ?? defaults[key],
      to: v.value,
      reason: String(c.reason ?? '').trim(),
    })
  }
  if (problems.length) return { error: `Nothing was shown: ${problems.join('; ')}. Check with read_settings.` }
  if (!rows.length)
    return {
      error: `The dialog already holds every value suggested (${unchanged.join(', ')}); say in your answer that its settings suit the project.`,
    }
  return { rows, unchanged }
}

/** The rows the user ticked, as the settings they set: { key: value }. */
export const suggestionPatch = (rows) => Object.fromEntries(rows.map((r) => [r.key, r.to]))

/**
 * What the user did with suggestions since the assistant last heard: [{ title, status:
 * 'applied' | 'discarded', rows, applied: keys }]. Lines for proposals.js outcomeNote.
 */
export function suggestionOutcomes(list = []) {
  return list
    .filter((s) => s.status === 'applied' || s.status === 'discarded')
    .map((s) =>
      s.status === 'applied'
        ? `- The user applied ${s.applied.length} of the ${s.rows.length} settings you suggested to ${s.title} (${s.applied.join(', ') || 'none'}); they have not run it yet unless the log says so.`
        : `- The user discarded the settings you suggested for ${s.title}.`,
    )
}
