// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  runTabTitle,
  stageNotice,
  workflowNotice,
  stageErrorToast,
  progressFaviconSvg,
  chimeNotes,
  batteryNotice,
  RING_R,
  BATTERY_AFTER_MS,
} from './runAttention.js'
import { msg, render, renderAll } from '../core/i18n/index.js'

// The texts are messages; the tests read them as the English UI shows them.
const text = (notice) => notice && renderAll(notice)
const tab = (...args) => render(runTabTitle(...args))

const base = 'websfm — photogrammetry in your browser'

describe('runTabTitle', () => {
  it('shows the stage and its percent, capped at 99', () => {
    expect(tab(base, { run: { title: 'Building Depth Maps', percent: 43 } })).toBe(
      `43% · Building Depth Maps · ${base}`,
    )
    expect(tab(base, { run: { title: 'Building DEM', percent: 100 } })).toMatch(/^99% · /)
  })
  it('leaves out the percent of an indeterminate stage', () => {
    expect(tab(base, { run: { title: 'Building DEM', percent: 0, indeterminate: true } })).toBe(
      `Building DEM · ${base}`,
    )
  })
  it('says a paused workflow is waiting, and restores the base when idle', () => {
    expect(tab(base, { waiting: true })).toBe(`Waiting for you · ${base}`)
    expect(tab(base)).toBe(base)
  })
  it('renders a title that is a message, in the language asked for', () => {
    const run = { title: msg('progress.title.dem'), percent: 43 }
    expect(tab(base, { run })).toBe(`43% · Building DEM · ${base}`)
    expect(render(runTabTitle(base, { run }), 'de')).toBe(`43 % · DEM wird erzeugt · ${base}`)
  })
})

describe('stageNotice', () => {
  const run = (over = {}) => ({
    title: 'Building Mesh',
    ok: true,
    cancelled: false,
    startedAt: 0,
    endedAt: 95_000,
    ...over,
  })
  it('stays quiet for a short run', () => {
    expect(stageNotice(run({ endedAt: 20_000 }))).toBeNull()
  })
  it('reports finished, cancelled and failed runs', () => {
    expect(text(stageNotice(run()))).toEqual({ title: 'Building Mesh finished', body: 'after 1:35' })
    expect(text(stageNotice(run({ cancelled: true }))).title).toBe('Building Mesh cancelled')
    expect(text(stageNotice(run(), ['Mesh error: out of memory']))).toEqual({
      title: 'Building Mesh failed',
      body: 'Mesh error: out of memory',
    })
    expect(text(stageNotice(run({ ok: false })))).toEqual({
      title: 'Building Mesh failed',
      body: 'It did not complete, after 1:35. See the console.',
    })
  })
})

describe('workflowNotice', () => {
  const at = (s) => new Date(Date.UTC(2026, 9, 19, 12, 0, s)).toISOString()
  it('names the workflow and its outcome', () => {
    expect(
      text(workflowNotice({ name: 'Aerial', outcome: 'completed', startedAt: at(0), finishedAt: at(45) })),
    ).toEqual({
      title: 'Workflow “Aerial” finished',
      body: 'after 0:45',
    })
    expect(
      text(
        workflowNotice({
          name: 'Aerial',
          outcome: 'failed',
          error: 'Sparse failed',
          startedAt: at(0),
          finishedAt: at(45),
        }),
      ).body,
    ).toBe('Sparse failed')
    expect(workflowNotice({ name: 'Aerial', outcome: 'completed', startedAt: at(0), finishedAt: at(5) })).toBeNull()
  })
})

describe('stageErrorToast', () => {
  const run = { title: 'Detecting Features', ok: true, cancelled: false, startedAt: 0, endedAt: 1 }
  it('counts the errors and shows the first', () => {
    expect(text(stageErrorToast(run, ['a', 'b', 'c']))).toEqual({ title: 'Detecting Features: 3 errors', detail: 'a' })
    expect(text(stageErrorToast(run, ['a'])).title).toBe('Detecting Features: an error')
  })
  it('stays quiet without errors or after a cancel', () => {
    expect(stageErrorToast(run, [])).toBeNull()
    expect(stageErrorToast({ ...run, cancelled: true }, ['reconstruction cancelled'])).toBeNull()
  })
})

describe('progressFaviconSvg', () => {
  const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle r="6"/></svg>'
  const C = 2 * Math.PI * RING_R
  const arcOf = (svg) => Number(svg.match(/stroke-dasharray="([\d.]+) /)[1])
  it('fills the ring by the percent, never quite full while running', () => {
    expect(arcOf(progressFaviconSvg(icon, { percent: 50 }))).toBeCloseTo(C / 2, 1)
    expect(arcOf(progressFaviconSvg(icon, { percent: 0 }))).toBe(0)
    expect(arcOf(progressFaviconSvg(icon, { percent: 100 }))).toBeCloseTo(C * 0.99, 1)
    expect(arcOf(progressFaviconSvg(icon, { percent: -5 }))).toBe(0)
  })
  it('shows a quarter for an indeterminate run', () => {
    expect(arcOf(progressFaviconSvg(icon, { percent: 80, indeterminate: true }))).toBeCloseTo(C / 4, 1)
  })
  it('keeps the icon whole, placed inside the ring', () => {
    const svg = progressFaviconSvg(icon, { percent: 10 })
    expect(svg).toContain('<svg x="12" y="12" width="40" height="40" xmlns=')
    expect(svg).toContain('<circle r="6"/>')
    // One outer <svg>, one nested: both closed.
    expect(svg.match(/<svg\b/g)).toHaveLength(2)
    expect(svg.match(/<\/svg>/g)).toHaveLength(2)
  })
})

describe('chimeNotes', () => {
  it('rises for a finished run and falls for one that was not', () => {
    const up = chimeNotes({ title: 'x' }, 'ok')
    const down = chimeNotes({ title: 'x' }, 'not')
    expect(up[1].hz).toBeGreaterThan(up[0].hz)
    expect(down[1].hz).toBeLessThan(down[0].hz)
    // The second note starts after the first.
    for (const n of [up, down]) expect(n[1].at).toBeGreaterThan(n[0].at)
  })
  it('is silent where there would be no notification (a short run)', () => {
    expect(chimeNotes(null, 'ok')).toBeNull()
  })
})

describe('batteryNotice', () => {
  it('speaks only on battery, once the run has gone on a while', () => {
    expect(batteryNotice({ charging: false, level: 0.42 }, BATTERY_AFTER_MS - 1)).toBeNull()
    expect(batteryNotice({ charging: true, level: 0.42 }, BATTERY_AFTER_MS)).toBeNull()
    expect(batteryNotice(null, BATTERY_AFTER_MS)).toBeNull()
    const n = renderAll(batteryNotice({ charging: false, level: 0.42 }, BATTERY_AFTER_MS))
    expect(n.title).toBe('Running on battery')
    expect(n.detail).toMatch(/^42% left\./)
  })
  it('leaves out the level when the battery does not report one', () => {
    expect(batteryNotice({ charging: false, level: NaN }, BATTERY_AFTER_MS).detail).toBe('')
  })
})
