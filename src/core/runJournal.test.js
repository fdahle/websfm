// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  canContinue,
  holdingWrites,
  journalKey,
  journalSettings,
  journalSummary,
  journalWriter,
  stableStringify,
  startJournal,
} from './runJournal.js'
import { render } from './i18n/index.js'

describe('journalKey', () => {
  it('ignores key order and undefined fields, and sees any changed value', () => {
    const a = { sparse: ['c1', 5], images: ['u1', 'u2'], settings: { quality: 'medium', maxDim: 0 } }
    const b = { settings: { maxDim: 0, quality: 'medium', gone: undefined }, images: ['u1', 'u2'], sparse: ['c1', 5] }
    expect(journalKey(a)).toBe(journalKey(b))
    expect(journalKey(a)).toMatch(/^[0-9a-f]{16}$/)
    expect(journalKey({ ...a, images: ['u2', 'u1'] })).not.toBe(journalKey(a))
    expect(journalKey({ ...a, settings: { quality: 'high', maxDim: 0 } })).not.toBe(journalKey(a))
  })

  it('writes plain data stably', () => {
    expect(stableStringify({ b: [1, { d: null, c: 'x' }], a: true })).toBe('{"a":true,"b":[1,{"c":"x","d":null}]}')
  })
})

describe('a journal', () => {
  const now = new Date('2026-10-30T10:00:00Z')

  it('starts empty, with its own copy of the settings', () => {
    const settings = { quality: 'high' }
    const j = startJournal({ stage: 'depth', key: 'k', settings, total: 347, phase: 'pass1', now })
    settings.quality = 'low'
    expect(j).toMatchObject({ stage: 'depth', key: 'k', total: 347, phase: 'pass1', done: [] })
    expect(j.settings.quality).toBe('high')
    expect(j.startedAt).toBe('2026-10-30T10:00:00.000Z')
  })

  it('continues only on the same inputs', () => {
    expect(canContinue({ key: 'k' }, 'k')).toEqual({ ok: true })
    expect(canContinue({ key: 'k' }, 'other').ok).toBe(false)
    expect(canContinue(null, 'k').ok).toBe(false)
  })

  it('says how far it got and when', () => {
    const j = { total: 347, done: new Array(212), updatedAt: '2026-10-30T07:50:00Z' }
    expect(render(journalSummary(j, 'depth', now))).toBe('Depth maps stopped at 212 of 347, 2 h 10 min ago.')
    expect(render(journalSummary({ ...j, updatedAt: '2026-10-30T09:59:40Z' }, 'match', now))).toBe(
      'Matching stopped at 212 of 347, less than a minute ago.',
    )
    expect(render(journalSummary(j, 'depth', now), 'de')).toBe(
      'Der Lauf „Tiefenkarten“ wurde bei 212 von 347 angehalten, vor 2 h 10 min.',
    )
    expect(render(journalSummary({ ...j, total: 0 }, 'detect', new Date(j.updatedAt)))).toBe(
      'Feature detection stopped.',
    )
  })

  it('says every unit was saved once the run is past its first phase', () => {
    const j = { ...startJournal({ total: 347, phase: 'pass1', now: new Date('2026-10-30T07:50:00Z') }) }
    expect(render(journalSummary({ ...j, phase: 'filter', done: [] }, 'depth', now))).toBe(
      'Depth maps stopped after all 347 were saved, in a later step, 2 h 10 min ago.',
    )
    expect(render(journalSummary({ total: 10, phase: 'post', done: [] }, 'match', now))).toMatch(
      /after all 10 were saved/,
    )
    expect(render(journalSummary({ ...j, phase: 'pass2', done: [1, 2] }, 'depth', now))).toMatch(
      /^Depth maps stopped at 2 of 347 in a later step/,
    )
  })
})

describe('journalWriter', () => {
  it('saves at most once per interval, at once when flushed, never overlapping', async () => {
    let t = 0
    const writes = []
    let open = 0,
      maxOpen = 0
    const writer = journalWriter(
      async (j) => {
        open++
        maxOpen = Math.max(maxOpen, open)
        await new Promise((r) => setTimeout(r, 1))
        writes.push(j.done.length)
        open--
      },
      { intervalMs: 1000, now: () => t },
    )
    const j = { done: [] }
    t = 5000
    j.done.push(1)
    writer.touch(j) // first: saved
    j.done.push(2)
    writer.touch(j) // within the interval: remembered
    t = 5500
    j.done.push(3)
    writer.touch(j)
    t = 6100
    j.done.push(4)
    writer.touch(j) // the interval passed: saved
    j.done.push(5)
    writer.touch(j) // within the interval again: remembered
    await writer.flush() // the remembered one
    await writer.settled()
    expect(writes).toEqual([1, 4, 5])
    expect(maxOpen).toBe(1)
  })

  it('saves a snapshot, so later units do not change what was written', async () => {
    let saved = null
    const writer = journalWriter(async (j) => (saved = j), { now: () => 0 })
    const j = { done: [1] }
    await writer.flush(j)
    j.done.push(2)
    expect(saved.done).toEqual([1])
  })
})

describe('holding a run for a test (_holdAt)', () => {
  const settle = (p) => Promise.race([p.then(() => 'settled'), new Promise((r) => setTimeout(() => r('pending'), 20))])

  it('writes up to the hold point, then nothing more, and never settles', async () => {
    const written = []
    const write = holdingWrites(async (j) => written.push(`${j.phase}:${j.done.length}`), { phase: 'pass2', done: 2 })
    expect(await settle(write({ phase: 'pass1', done: [1, 2, 3] }))).toBe('settled') // another phase
    expect(await settle(write({ phase: 'pass2', done: [1] }))).toBe('settled')
    expect(await settle(write({ phase: 'pass2', done: [1, 2] }))).toBe('pending') // the hold point
    expect(await settle(write({ phase: 'pass2', done: [1, 2, 3] }))).toBe('pending')
    expect(await settle(write({ phase: 'filter', done: [] }))).toBe('pending')
    expect(written).toEqual(['pass1:3', 'pass2:1', 'pass2:2'])
  })

  it('is the plain write without a hold', () => {
    const write = async () => {}
    expect(holdingWrites(write, undefined)).toBe(write)
  })

  it('stops a journal writer: the journal stays at the hold, the run waits at its next save', async () => {
    const saved = []
    const writer = journalWriter(async (j) => saved.push(j.done.length), {
      intervalMs: 0,
      holdAt: { phase: 'pass1', done: 2 },
    })
    const j = { phase: 'pass1', done: [] }
    for (const u of [1, 2, 3, 4]) {
      j.done.push(u)
      writer.touch(j)
    }
    j.phase = 'filter'
    j.done = []
    expect(await settle(writer.flush(j))).toBe('pending')
    expect(saved).toEqual([1, 2])
  })

  it('is left out of what the journal keeps, so a continued run is the same run and does not hold', () => {
    const s = { quality: 'high', _journalMs: 0, _holdAt: { phase: 'pass1', done: 1 } }
    expect(journalSettings(s)).toEqual({ quality: 'high', _journalMs: 0 })
    expect(s._holdAt).toBeDefined() // the caller's settings untouched
    expect(journalKey({ settings: journalSettings(s) })).toBe(
      journalKey({ settings: { quality: 'high', _journalMs: 0 } }),
    )
  })
})

describe('journalSettings and the machine', () => {
  it('leaves the memory budget and the GPU choice out, so a continued run takes today’s', async () => {
    const { journalSettings, journalKey } = await import('./runJournal.js')
    const a = journalSettings({ quality: 'high', useGpu: true, memBudgetBytes: 8e9, _holdAt: { phase: 'x' } })
    expect(a).toEqual({ quality: 'high' })
    const b = journalSettings({ quality: 'high', useGpu: false, memBudgetBytes: 2e9 })
    expect(journalKey({ settings: a })).toBe(journalKey({ settings: b }))
  })
})
