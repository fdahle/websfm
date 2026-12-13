// The assistant's proposals: a console command it suggests, shown in the chat as a card
// the user runs with a click or dismisses. Nothing runs by the assistant's hand; a
// proposal is a line the user could have typed, and it runs as one, so the log records
// it as the console does. Pure: the line is checked against the console's commands
// (core/help/console.js checkConsoleLine) in the state `env` gives.

import { checkConsoleLine } from '../help/console.js'

// Console verbs that do nothing for the project: the assistant reads the help itself
// (console_help), and the language and a clear console are the user's own business.
const NOT_PROPOSED = new Set(['help', 'clear', 'lang'])

// An edit that takes something out of the project (a product, GCPs, every match, the
// region). Its card asks once more before it runs: a name or a log line the assistant read
// could have steered it there, and the user may not read the line before clicking.
const REMOVING_ACTIONS = new Set(['remove', 'clear', 'delete'])
export const proposalRemoves = (cmd) => cmd?.verb === 'edit' && REMOVING_ACTIONS.has(cmd.edit?.action)

/**
 * A proposed command checked: it must be a line the console would run now.
 * `env`: the console's environment (state, items, workflows), or null.
 * → { command, removes } | { error: why not, for the model }
 */
export function checkProposal(command, env) {
  const line = String(command ?? '')
    .trim()
    .replace(/^[›>]\s*/, '')
  const r = checkConsoleLine(line, env ?? {})
  if (r.error) return { error: `It would not run: ${r.error}. Check the command with console_help.` }
  if (NOT_PROPOSED.has(r.cmd.verb))
    return { error: `"${r.name}" is not a command to propose; use console_help to read the help yourself.` }
  return { command: r.line, removes: proposalRemoves(r.cmd) }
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
