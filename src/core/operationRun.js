// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Running an operation of the registry (core/operations.js): checked as the console
// checks the same line, carried out by the console's own path, and answered with a
// result a caller can read, not only a line in the log. The composable that binds it
// to the app is composables/useOperations.js; a script reaches it through
// `window.websfm`, the assistant through its proposals.
//
// Pure: everything it touches arrives in `env`, the console's environment
// (composables/useConsoleEnv.js, core/help/console.js) with three more entries:
//   workflowOutcome()  how the last workflow ended (useWorkflowRunner's lastOutcome)
//   tapLog()           start collecting the log's lines; returns stop() → the entries
//   readSources        the sources the reads take (composables/readSources.js)
// and, optional: busy() → true while a run started elsewhere (a dialog) holds the app;
// workflowState() → what the project has, as the workflow runner's preflight reads it.

import { OPERATIONS, getOperation, validateInput, consoleLine, editArgNames } from './operations.js'
import { checkConsoleLine, splitArgs, stagesWorkflow, applyEdit } from './help/console.js'
import { parseRunArgs } from './help/consoleRun.js'
import { EDITS, parseEditArgs } from './help/consoleEdits.js'
import { workflowPreflight } from './workflow.js'
import { runTool } from './assistant/tools.js'
import { render } from './i18n/index.js'

// Who asked, as the log names them before the line ("Script › run dense").
const VIA = { assistant: 'Assistant', script: 'Script' }

const BUSY_WORKFLOW = 'A workflow is already running or paused — "stop" it first'
const BUSY_RUN = 'Another run is in progress — wait for it, or cancel it'

/**
 * Whether an operation can run now with this input: valid, its console line would run
 * (the project's state, the names in it), and for a run, nothing else running and what
 * the step needs there (the workflow runner's preflight, which `run` meets only once
 * it starts). → { op, value, line } | { error }
 */
export function checkOperation(id, input, env) {
  const op = getOperation(id)
  if (!op) return { error: `Unknown operation "${id}"` }
  const v = validateInput(id, input)
  if (v.error) return { error: v.error }
  if (op.kind === 'read') return { op, value: v.value, line: null }
  const line = consoleLine(id, v.value)
  const c = checkConsoleLine(line, env)
  if (c.error) return { error: c.error === 'usage' ? `Usage: ${line}` : c.error }
  if (op.kind === 'run') {
    const status = env.workflowStatus?.() ?? {}
    if (status.running || status.pause) return { error: BUSY_WORKFLOW }
    if (env.busy?.()) return { error: BUSY_RUN }
    if (env.workflowState) {
      const errors = workflowPreflight(runWorkflow(op, v.value, line), env.workflowState()).filter(
        (x) => x.level === 'error',
      )
      if (errors.length) return { error: render(errors[0].message) }
    }
  }
  return { op, value: v.value, line }
}

/**
 * The operation a console line is, with its input, or null when it is none (a menu
 * command, `run workflow`, several stages, another verb, a line that would not run).
 * A name in an edit is read as the console reads it, against `env.items`, and comes
 * back whole. For the assistant's proposals, which are console lines.
 * → { id, input } | null
 */
export function operationForLine(line, env) {
  const c = checkConsoleLine(line, env)
  if (c.error) return null
  const tokens = splitArgs(c.line).slice(c.name.split(' ').length)
  if (c.cmd.verb === 'run') {
    if (!tokens.length || tokens[0].toLowerCase() === 'workflow') return null
    const parsed = parseRunArgs(tokens)
    if (parsed.error || parsed.stages.length !== 1) return null
    const op = OPERATIONS.find((o) => o.kind === 'run' && o.console.block === parsed.stages[0].id)
    return op ? { id: op.id, input: parsed.stages[0].settings } : null
  }
  if (c.cmd.verb !== 'edit') return null
  const { noun, action } = c.cmd.edit
  const edit = EDITS.find((e) => e.noun === noun)
  const parsed = parseEditArgs(edit, action, tokens, (list) => env.items(list))
  if (parsed.error) return null
  const names = editArgNames(edit, action)
  const input = {}
  edit.actions[action].args.forEach((arg, i) => {
    const kind = arg.replace(/\?$/, '')
    const a = parsed.args[i]
    if (a == null || (Array.isArray(a) && !a.length && (kind === 'items' || kind === 'images'))) return
    input[names[i]] =
      kind === 'item' || kind === 'gcp' || kind === 'image'
        ? a.name
        : kind === 'items' || kind === 'images'
          ? a.map((x) => x.name)
          : a
  })
  const op = OPERATIONS.find((o) => o.kind === 'edit' && o.console.noun === noun && o.console.action === action)
  return op ? { id: op.id, input } : null
}

// A log entry as a result carries it: plain data, no ids.
const plain = (e) => ({ time: e.time, level: e.level, source: e.source, message: e.message })

/**
 * Run an operation and wait for it. `via`: 'script' or 'assistant', named in the log
 * line that says what runs. `onStart()`: called once a run or an edit has passed its
 * check and starts (never for a refusal or a read), so a caller marks what it started,
 * not what another caller holds. A warning does not pause the run: it goes on, and the
 * warning is in the result's log (the workflow runner logs it).
 * → { ok, cancelled, reason?, message?, text?, seconds, console, log }
 *   reason   why it did not run or failed;  message  an edit's reply
 *   text     a read's answer;  console  the line that does the same (null for a read)
 *   log      the lines written meanwhile, debug left out: [{ time, level, source, message }]
 */
export async function runOperation(id, input, env, { via = 'script', onStart = null } = {}) {
  const t0 = Date.now()
  const seconds = () => Math.round((Date.now() - t0) / 100) / 10
  const checked = checkOperation(id, input, env)
  if (checked.error) return { ok: false, cancelled: false, reason: checked.error, seconds: 0, console: null, log: [] }
  const { op, value, line } = checked

  if (op.kind === 'read') {
    const r = await runTool(id, value, env.readSources)
    return {
      ok: !r.isError,
      cancelled: false,
      ...(r.isError ? { reason: r.content } : { text: r.content }),
      seconds: seconds(),
      console: null,
      log: [],
    }
  }

  onStart?.()
  env.log(`${VIA[via] ?? VIA.script} › ${line}`)
  const stop = env.tapLog()
  let result
  try {
    result = op.kind === 'run' ? await runStep(op, value, line, env) : runEdit(op, line, env)
  } catch (err) {
    result = { ok: false, cancelled: false, reason: `${op.title} failed: ${err?.message ?? err}` }
  }
  const lines = stop()
    .filter((e) => e.level !== 'debug')
    .map(plain)
  return { ...result, seconds: seconds(), console: line, log: lines }
}

// The one-block workflow `run` builds; a warning does not pause it.
function runWorkflow(op, value, line) {
  const workflow = stagesWorkflow([{ id: op.console.block, settings: value }], line.replace(/^run /, ''))
  workflow.defaults.warningPolicy = 'continue'
  return workflow
}

async function runStep(op, value, line, env) {
  const workflow = runWorkflow(op, value, line)
  const ok = await env.startWorkflow(workflow)
  const pause = env.workflowStatus?.().pause
  if (!ok && pause?.kind === 'blocked') {
    // Refused before it started (the preflight): say why, and clear the runner's notice.
    const reason = render(pause.message)
    env.log(`Workflow blocked: ${reason}`, 'error')
    env.respond('dismiss')
    return { ok: false, cancelled: false, reason }
  }
  const outcome = env.workflowOutcome?.() ?? null
  if (ok) return { ok: true, cancelled: false }
  if (outcome?.outcome === 'stopped') return { ok: false, cancelled: true, reason: 'Stopped' }
  return { ok: false, cancelled: false, reason: outcome?.error ?? `${op.title} did not complete` }
}

function runEdit(op, line, env) {
  const r = applyEdit(op.console.noun, op.console.action, splitArgs(line).slice(2), env)
  if (r.error) return { ok: false, cancelled: false, reason: r.error === 'usage' ? `Usage: ${line}` : r.error }
  const reply = r.reply
  const text = reply ? (reply.text ?? reply) : null
  if (reply?.level === 'error') {
    env.log(text, 'error')
    return { ok: false, cancelled: false, reason: text }
  }
  if (text) env.log(text, reply.level ?? 'info')
  return { ok: true, cancelled: false, ...(text ? { message: text } : {}) }
}
