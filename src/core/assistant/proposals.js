// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant's proposals: a console command it suggests, shown in the chat as a card
// the user runs with a click or dismisses. Nothing runs by the assistant's hand; a
// proposal is a line the user could have typed, and it runs as one, so the log records
// it as the console does. Pure: the line is checked against the console's commands
// (core/help/console.js checkConsoleLine) in the state `env` gives.

import { checkConsoleLine } from '../help/console.js'
import { editRemoves, editOverwrites } from '../help/consoleEdits.js'

// Console verbs that do nothing for the project: the assistant reads the help itself
// (console_help), and the language and a clear console are the user's own business.
const NOT_PROPOSED = new Set(['help', 'clear', 'lang'])

// An edit that takes something out of the project (consoleEdits.js editRemoves). Its card
// asks once more before it runs: a name or a log line the assistant read could have
// steered it there, and the user may not read the line before clicking.
export const proposalRemoves = (cmd) => cmd?.verb === 'edit' && editRemoves(cmd.edit?.action)

// A line that writes over something the user set, which no command brings back: an edit
// marked so (a GCP's coordinates, a calibration, the region), or a tuning value changed
// for the session (`set <group>.<key> <value>`, `set default`). Its card asks too.
export function proposalOverwrites(cmd, line) {
  if (cmd?.verb === 'edit') return editOverwrites(cmd.edit?.noun, cmd.edit?.action)
  if (cmd?.verb !== 'set') return false
  const args = String(line ?? '')
    .trim()
    .split(/\s+/)
    .slice(1)
  return args[0] === 'default' || args.length >= 2
}

/**
 * A proposed command checked: it must be a line the console would run now.
 * `env`: the console's environment (state, items, workflows), or null.
 * → { command, removes, overwrites } | { error: why not, for the model }
 */
export function checkProposal(command, env) {
  const line = String(command ?? '')
    .trim()
    .replace(/^[›>]\s*/, '')
  const r = checkConsoleLine(line, env ?? {})
  if (r.error) return { error: `It would not run: ${r.error}. Check the command with console_help.` }
  if (NOT_PROPOSED.has(r.cmd.verb))
    return { error: `"${r.name}" is not a command to propose; use console_help to read the help yourself.` }
  return { command: r.line, removes: proposalRemoves(r.cmd), overwrites: proposalOverwrites(r.cmd, r.line) }
}

// The model reads at most this many of a run's log lines: the closing line and the
// warnings are at the end, and a long run logs hundreds.
export const RESULT_LINES = 30

export const DISMISSED_TEXT = 'The user dismissed it; it did not run.'

/**
 * What a proposed step or edit did, for the model: core/operationRun.js's result →
 * text (how it ended, then the last of its log lines).
 */
export function proposalResultText(r) {
  const head = r.ok
    ? `The user ran it; it finished in ${r.seconds} s.${r.message ? ` The console replied: ${r.message}` : ''}`
    : r.cancelled
      ? `The user ran it, and it was stopped after ${r.seconds} s.`
      : `The user ran it; it did not finish: ${r.reason}`
  const log = r.log ?? []
  const shown = log.slice(-RESULT_LINES).map((l) => `${l.time}  ${l.source}  ${l.level}  ${l.message}`)
  if (!shown.length) return head
  const which = log.length > shown.length ? ` (the last ${shown.length} of ${log.length})` : ''
  return [head, `What it logged${which}:`, ...shown].join('\n')
}

/**
 * What a proposed line that is not a step or an edit did, typed into the console: a menu
 * command (it may open a dialog), a workflow or several stages (they run on), or a verb
 * whose reply the console printed. `cmd`: checkConsoleLine's; `lines`: what was logged.
 */
export function typedResultText(cmd, lines = []) {
  if (cmd?.dispatch)
    return "The user ran it as a menu command. If it opens a dialog, the user reviews the settings there and it runs only when they press the dialog's Run; you do not hear how that ends."
  if (cmd?.verb === 'run')
    return 'The user started it; it runs on as a workflow, and its result will be in the log (read_log).'
  const shown = lines.filter((l) => !/^› /.test(l.message)).map((l) => `${l.level}  ${l.message}`)
  return shown.length ? ['The user ran it. The console replied:', ...shown].join('\n') : 'The user ran it.'
}

/**
 * What the user did with proposals since the assistant last heard from them, as a note
 * that goes before their next question: [{ command, status: 'ran' | 'dismissed' }], and
 * `more`, lines of the same kind (suggestions.js suggestionOutcomes).
 * → text, or '' when there is nothing to say
 */
export function outcomeNote(outcomes = [], more = []) {
  const done = outcomes.filter((o) => o.status === 'ran' || o.status === 'dismissed')
  if (!done.length && !more.length) return ''
  const lines = done.map((o) =>
    o.status === 'ran'
      ? `- The user ran \`${o.command}\`; its result is in the log.`
      : `- The user dismissed \`${o.command}\`; it did not run.`,
  )
  return `[Since your last answer, about what you proposed:\n${[...lines, ...more].join('\n')}]`
}
