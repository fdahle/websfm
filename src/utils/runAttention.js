// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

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

// ── The tab icon while a run goes ────────────────────────────────────────────
// The app's icon, shrunk inside a ring that fills with the run's percent, as an
// SVG the browser takes as the tab's icon (and the installed app's, where it
// shows one). `icon` is the text of /favicon.svg; it keeps its own light and dark
// colours. An indeterminate run shows a quarter of the ring, still.
export const RING_R = 28
export function progressFaviconSvg(icon, { percent = 0, indeterminate = false } = {}) {
  const c = 2 * Math.PI * RING_R
  const frac = indeterminate ? 0.25 : Math.max(0, Math.min(0.99, percent / 100))
  const inner = icon.replace(/<svg\b/, '<svg x="12" y="12" width="40" height="40"')
  const arc = (c * frac).toFixed(2)
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    `<circle cx="32" cy="32" r="${RING_R}" fill="none" stroke="#8b93a7" stroke-opacity=".35" stroke-width="6"/>` +
    `<circle cx="32" cy="32" r="${RING_R}" fill="none" stroke="#4f8cff" stroke-width="6" stroke-linecap="round"` +
    ` stroke-dasharray="${arc} ${c.toFixed(2)}" transform="rotate(-90 32 32)"/>` +
    inner +
    '</svg>'
  )
}

// ── The chime ────────────────────────────────────────────────────────────────
// Two soft notes when a run ends while nobody is looking (Settings ▸ General), as
// the notification would: rising when it finished, falling when it failed or was
// stopped. Frequencies in Hz, start and length in seconds. Null: no chime.
export function chimeNotes(notice, outcome) {
  if (!notice) return null
  return outcome === 'ok'
    ? [
        { hz: 659.25, at: 0, len: 0.35 },
        { hz: 987.77, at: 0.14, len: 0.6 },
      ]
    : [
        { hz: 523.25, at: 0, len: 0.35 },
        { hz: 392.0, at: 0.16, len: 0.6 },
      ]
}

// ── On battery ───────────────────────────────────────────────────────────────
// A long run drains a laptop's battery and slows down when the system saves power.
// Once a run has gone on this long on battery, say so, once a session.
export const BATTERY_AFTER_MS = 30_000
export function batteryNotice(battery, elapsedMs) {
  if (!battery || battery.charging || elapsedMs < BATTERY_AFTER_MS) return null
  return {
    title: msg('attention.battery'),
    detail: Number.isFinite(battery.level)
      ? msg('attention.batteryLevel', { pct: Math.round(battery.level * 100) })
      : '',
  }
}
