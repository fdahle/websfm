// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// How long a processing step took the last time in a project, to say before Run how
// long it will take now (the footer of Sparse Model, Depth Maps, Dense Cloud, DEM,
// Orthophoto and Mesh; components/modals/ui/RunTimeHint.vue). Timed on this computer,
// so kept in this browser, per project and step. With the same settings the time is
// scaled to the photos there are now, as far as twice or half as many; otherwise the
// last time is said as it was, and that its settings differed. Pure.
import { msg } from './i18n/msg.js'

// The steps that keep their time.
export const RUN_TIME_STEPS = ['sparse', 'depth', 'dense', 'dem', 'ortho', 'mesh']
// Projects remembered, the most recently run first.
export const RUN_TIME_PROJECTS = 30
// Within this factor of the last run's photo count, its time is scaled to the new count.
export const RUN_TIME_SCALE = 2

// A short fingerprint of a dialog's settings: the same for equal settings, whatever
// the order of their keys. Functions and undefined are left out.
export function settingsSignature(settings) {
  const canon = (v) => {
    if (v === null || typeof v !== 'object') return typeof v === 'function' || v === undefined ? undefined : v
    if (Array.isArray(v)) return v.map((x) => canon(x) ?? null)
    const out = {}
    for (const k of Object.keys(v).sort()) {
      const c = canon(v[k])
      if (c !== undefined) out[k] = c
    }
    return out
  }
  const text = JSON.stringify(canon(settings ?? {}))
  let h = 0x811c9dc5 // FNV-1a
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

// A time in seconds, rounded as an estimate is: to 5 s under a minute, to the minute
// under an hour, then to 5 minutes.
export function roughDuration(seconds) {
  const s = Math.max(0, seconds)
  if (s < 57.5) return msg('runTime.seconds', { n: Math.max(5, Math.round(s / 5) * 5) })
  const m = Math.round(s / 60)
  if (m < 60) return msg('runTime.minutes', { n: m })
  const total = Math.round(s / 300) * 5
  return msg('runTime.hours', { h: Math.floor(total / 60), m: total % 60 })
}

/**
 * What to say before Run, from the step's last time in this project.
 * @param {{ seconds: number, n: number, sig: string } | null} entry the last run
 * @param {{ n: number, sig: string }} now the photos and settings of this run
 * @returns a message, or null with no last run
 */
export function runTimeHint(entry, { n, sig }) {
  if (!entry || !(entry.seconds > 0)) return null
  const last = roughDuration(entry.seconds)
  if (entry.sig !== sig) return msg('runTime.lastOther', { time: last, n: entry.n })
  if (!(entry.n > 0) || !(n > 0) || n === entry.n) return msg('runTime.same', { time: last })
  const ratio = n / entry.n
  if (ratio > RUN_TIME_SCALE || ratio < 1 / RUN_TIME_SCALE) return msg('runTime.lastOn', { time: last, n: entry.n })
  return msg('runTime.scaled', { time: roughDuration(entry.seconds * ratio), n: entry.n })
}

/**
 * The table with a step's new time: { [projectId]: { at, steps: { [step]: entry } } },
 * keeping the RUN_TIME_PROJECTS most recently run projects. A new object.
 */
export function recordRunTime(table, projectId, step, entry, now = Date.now()) {
  const out = { ...(table ?? {}) }
  const prev = out[projectId]?.steps ?? {}
  out[projectId] = { at: now, steps: { ...prev, [step]: entry } }
  const ids = Object.keys(out).sort((a, b) => (out[b].at ?? 0) - (out[a].at ?? 0))
  for (const id of ids.slice(RUN_TIME_PROJECTS)) delete out[id]
  return out
}
