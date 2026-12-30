// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The internal tuning values (Debug ▸ Flags, core/tuning.js) as the assistant reads them:
// each value with the help Debug ▸ Flags shows, the value in force and its default, so it
// can tell when a value someone changed explains a result. Pure: the entries, the parsed
// help and this session's overrides come in.
import { getPath } from '../help/consoleSettings.js'

export const MAX_TUNING_CHARS = 16000
const MAX_ROWS = 40

const show = (v) => (v === null ? 'Auto' : typeof v === 'string' ? v : JSON.stringify(v))

/**
 * `entries`: core/help/consoleSettings tuningEntries(); `help`: core/tuningHelp
 * parseTuningHelp(tuning.js); `groups`: TUNING_GROUPS (for each group's exportName);
 * `overrides`: { sfm: {…}, match: {…} }, the values changed this session. Without a
 * query it lists the changed values and how many there are in all; with one, the values
 * whose name or help hold every word. → text
 */
export function tuningDigest({ entries, help, groups, overrides = {}, query = '', changedOnly = false }) {
  const rows = entries.map((e) => {
    const doc = help?.[groups[e.group]?.exportName]?.keys?.[e.path.join('.')] ?? null
    const value = getPath(overrides[e.group], e.path)
    const changed = value !== undefined && JSON.stringify(value) !== JSON.stringify(e.def)
    return { ...e, help: doc?.help ?? '', section: doc?.section ?? null, value: changed ? value : e.def, changed }
  })
  const changed = rows.filter((r) => r.changed)
  const words = String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const hits = words.length
    ? rows.filter((r) => words.every((w) => `${r.key} ${r.section ?? ''} ${r.help}`.toLowerCase().includes(w)))
    : []

  const line = (r) =>
    `- ${r.key} = ${show(r.value)}${r.changed ? ` (CHANGED; default ${show(r.def)})` : ''}` +
    `${r.section ? ` [${r.section}]` : ''}${r.help ? `: ${r.help.replace(/\s+/g, ' ')}` : ''}`

  const parts = [
    changed.length
      ? `${changed.length} of ${rows.length} internal values are changed from their default in this session (Debug ▸ Flags):\n${changed.map(line).join('\n')}`
      : `All ${rows.length} internal values are at their defaults.`,
  ]
  if (words.length && !changedOnly) {
    parts.push(
      hits.length
        ? `${Math.min(hits.length, MAX_ROWS)} of ${hits.length} values matching "${query}":\n${hits.slice(0, MAX_ROWS).map(line).join('\n')}`
        : `No internal value matches "${query}".`,
    )
  } else if (!changedOnly) {
    const sections = [...new Set(rows.map((r) => `${r.group}: ${r.section ?? 'general'}`))]
    parts.push(`Search them with a query. Their sections: ${sections.join('; ')}.`)
  }
  const text = parts.join('\n\n')
  return text.length <= MAX_TUNING_CHARS ? text : `${text.slice(0, MAX_TUNING_CHARS)}\n[… cut: narrow the query]`
}
