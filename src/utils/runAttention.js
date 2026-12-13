import { formatClock } from './timeFormat.js'
import { msg } from '../core/i18n/msg.js'

// What a long run says to someone who is not looking at it: the tab title while it
// runs, the desktop notification when it ends. Pure, so the wording is tested; the
// browser side is composables/useRunAttention.js. Every text is a message (core/i18n),
// rendered there in the UI language; a run's title may itself be one.

// A run shorter than this ends before anyone has switched away; notifying about it
// is noise.
export const NOTIFY_MIN_MS = 30_000

// The tab title. `run` is the open progress modal ({ title, percent, indeterminate })
// or null; `waiting` is a paused workflow. With neither, the page's own title.
export function runTabTitle(base, { run = null, waiting = false } = {}) {
  if (waiting) return msg('attention.waiting', { base })
  if (!run) return base
  // The modal caps a running bar at 99%; so does the title.
  return msg('attention.tab', {
    indeterminate: run.indeterminate ? 'yes' : 'no',
    pct: Math.min(99, run.percent),
    title: run.title,
    base,
  })
}

// The notification for a stage that ended, or null when there should be none.
// `run` is usePipeline's lastRun, `errors` the error lines it logged.
export function stageNotice(run, errors = []) {
  if (!run || run.endedAt - run.startedAt < NOTIFY_MIN_MS) return null
  const took = msg('attention.after', { time: formatClock((run.endedAt - run.startedAt) / 1000) })
  if (run.cancelled) return { title: msg('attention.cancelled', { title: run.title }), body: took }
  if (errors.length || !run.ok) {
    return {
      title: msg('attention.failed', { title: run.title }),
      body: errors[0] ?? msg('attention.incomplete', { took }),
    }
  }
  return { title: msg('attention.finished', { title: run.title }), body: took }
}

// The notification for a workflow that ended (useWorkflowRunner's lastOutcome).
export function workflowNotice(outcome) {
  if (!outcome) return null
  const ms = Date.parse(outcome.finishedAt) - Date.parse(outcome.startedAt)
  if (!(ms >= NOTIFY_MIN_MS)) return null
  const took = msg('attention.after', { time: formatClock(ms / 1000) })
  const name = outcome.name
  if (outcome.outcome === 'completed') return { title: msg('attention.workflowFinished', { name }), body: took }
  if (outcome.outcome === 'stopped') return { title: msg('attention.workflowStopped', { name }), body: took }
  return { title: msg('attention.workflowFailed', { name }), body: outcome.error || took }
}

// The toast for a stage that logged errors, or null. Not for a cancelled run: its
// "cancelled" rejections are logged as errors, and the user asked for them.
export function stageErrorToast(run, errors = []) {
  if (!run || run.cancelled || !errors.length) return null
  return {
    title: msg('attention.errors', { title: run.title, n: errors.length }),
    detail: errors[0],
  }
}
