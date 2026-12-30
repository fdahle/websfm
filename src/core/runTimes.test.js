// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { RUN_TIME_PROJECTS, recordRunTime, roughDuration, runTimeHint, settingsSignature } from './runTimes.js'
import { render } from './i18n/index.js'

const say = (m) => render(m)

describe('settingsSignature', () => {
  it('is the same for equal settings in any key order, and differs when a value does', () => {
    const a = settingsSignature({ quality: 'high', filter: { mode: 'mild', on: true } })
    expect(settingsSignature({ filter: { on: true, mode: 'mild' }, quality: 'high' })).toBe(a)
    expect(settingsSignature({ quality: 'medium', filter: { mode: 'mild', on: true } })).not.toBe(a)
    expect(settingsSignature({ quality: 'high', filter: { mode: 'mild', on: true }, skip: undefined })).toBe(a)
  })
})

describe('roughDuration', () => {
  it('rounds as an estimate', () => {
    expect(say(roughDuration(2))).toBe('5 s')
    expect(say(roughDuration(43))).toBe('45 s')
    expect(say(roughDuration(250))).toBe('4 min')
    expect(say(roughDuration(3600 + 17 * 60))).toBe('1 h 15 min')
  })
})

describe('runTimeHint', () => {
  const last = { seconds: 240, n: 100, sig: 'x' }
  it('says nothing without a last run', () => {
    expect(runTimeHint(null, { n: 10, sig: 'x' })).toBeNull()
  })
  it('scales the time to the photos there are now, with the same settings', () => {
    expect(say(runTimeHint(last, { n: 100, sig: 'x' }))).toBe('About 4 min, as the last run')
    expect(say(runTimeHint(last, { n: 150, sig: 'x' }))).toBe('About 6 min, from the last run on 100 photos')
  })
  it('gives the last time as it was beyond twice or half the photos, or with other settings', () => {
    expect(say(runTimeHint(last, { n: 300, sig: 'x' }))).toBe('The last run took 4 min on 100 photos')
    expect(say(runTimeHint(last, { n: 100, sig: 'y' }))).toBe(
      'The last run, with other settings, took 4 min on 100 photos',
    )
  })
})

describe('recordRunTime', () => {
  it('keeps each project’s steps and only the most recently run projects', () => {
    let table = recordRunTime({}, 'p', 'dense', { seconds: 1, n: 1, sig: 'a' }, 1)
    table = recordRunTime(table, 'p', 'mesh', { seconds: 2, n: 1, sig: 'b' }, 2)
    expect(Object.keys(table.p.steps).sort()).toEqual(['dense', 'mesh'])
    for (let i = 0; i < RUN_TIME_PROJECTS; i++)
      table = recordRunTime(table, `q${i}`, 'dense', { seconds: 1, n: 1, sig: 'a' }, 10 + i)
    expect(Object.keys(table)).toHaveLength(RUN_TIME_PROJECTS)
    expect(table.p).toBeUndefined()
  })
})
