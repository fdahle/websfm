// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The log as the assistant reads it (its read_log tool): the console's lines, filtered
// and cut to fit a request. Pure: the lines come in as the console's entries
// ({ time, level, source, message, channel }).
import { logSourceId, LOG_LEVEL_IDS } from '../logRules.js'

// The levels a read shows unless the model asks for others: the record, without the
// per-item detail a 1,000-photo run writes thousands of lines of.
export const DEFAULT_LEVELS = ['info', 'success', 'warn', 'error']
export const DEFAULT_LAST = 200
// About 6,000 tokens: enough for a run's record, small enough to ask several times.
export const MAX_CHARS = 24000

function lineOf(e) {
  const src = logSourceId(e.source) ?? ''
  const head = e.channel === 'activity' ? `${e.level} (edit)` : e.level
  return `${e.time}  ${src}  ${head}  ${e.message}`
}

/**
 * The lines that match, newest last, as text. `levels`: the levels to keep (unknown
 * ones are ignored); `source`: one source, by its id or name, any case; `contains`: text
 * a line must hold, any case; `last`: at most this many of the newest matches. Lines
 * past `maxChars` are dropped from the oldest end, and the text says how many it shows.
 * → { text, shown, matched, total }
 */
export function logDigest(entries = [], { levels, source, contains, last = DEFAULT_LAST, maxChars = MAX_CHARS } = {}) {
  const asked = (levels ?? []).filter((l) => LOG_LEVEL_IDS.includes(l))
  const keep = new Set(asked.length ? asked : DEFAULT_LEVELS)
  const src = source ? String(source).toLowerCase() : null
  const needle = contains ? String(contains).toLowerCase() : null
  const matches = entries.filter(
    (e) =>
      keep.has(e.level) &&
      (!src ||
        String(e.source ?? '').toLowerCase() === src ||
        String(logSourceId(e.source) ?? '').toLowerCase() === src) &&
      (!needle ||
        String(e.message ?? '')
          .toLowerCase()
          .includes(needle)),
  )
  const n = Math.max(1, Math.min(Math.floor(last) || DEFAULT_LAST, 2000))
  const tail = matches.slice(-n).map(lineOf)
  // Newest first until the budget is spent, so a cut drops the oldest lines.
  const lines = []
  let size = 0
  for (let i = tail.length - 1; i >= 0; i--) {
    size += tail[i].length + 1
    if (size > maxChars && lines.length) break
    lines.push(tail[i])
  }
  lines.reverse()
  const head =
    matches.length === 0
      ? `No log lines match (of ${entries.length} in this session's window).`
      : `${lines.length} of ${matches.length} matching lines (of ${entries.length} in this session's window), oldest first:`
  return {
    text: lines.length ? `${head}\n${lines.join('\n')}` : head,
    shown: lines.length,
    matched: matches.length,
    total: entries.length,
  }
}
