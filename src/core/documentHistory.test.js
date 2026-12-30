// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  HISTORY_DOCUMENTS,
  parseVersionName,
  shouldKeepVersion,
  versionName,
  versionsToDrop,
  changesSince,
  changesText,
  versionSummary,
} from './documentHistory.js'
import { render } from './i18n/index.js'

const MIN = 60_000

describe('version names', () => {
  it('read back the document and the time they were made from', () => {
    for (const doc of HISTORY_DOCUMENTS) {
      const name = versionName(doc, 1_766_300_000_123)
      expect(parseVersionName(name)).toEqual({ doc, time: 1_766_300_000_123 })
    }
  })

  it('refuse other files and documents that keep no history', () => {
    expect(parseVersionName('gcps.json')).toBe(null)
    expect(parseVersionName('project.1766300000000.json')).toBe(null)
    expect(parseVersionName('gcps.12.json')).toBe(null)
    expect(parseVersionName('gcps.1766300000000.json.tmp')).toBe(null)
  })
})

describe('shouldKeepVersion', () => {
  it('keeps the first version of a document', () => {
    expect(shouldKeepVersion(1000, null)).toBe(true)
  })

  it('keeps a version only once the newest kept is old enough', () => {
    const newest = 100 * MIN
    expect(shouldKeepVersion(newest + 4 * MIN, newest, { minGapMs: 5 * MIN })).toBe(false)
    expect(shouldKeepVersion(newest + 5 * MIN, newest, { minGapMs: 5 * MIN })).toBe(true)
  })

  it('never keeps a version without a time', () => {
    expect(shouldKeepVersion(NaN, null)).toBe(false)
  })
})

describe('versionsToDrop', () => {
  it('drops the oldest past the number kept, whatever the order given', () => {
    expect(versionsToDrop([3, 1, 5, 2, 4], { keep: 3 }).sort()).toEqual([1, 2])
  })

  it('drops nothing while there are no more than the number kept', () => {
    expect(versionsToDrop([1, 2], { keep: 3 })).toEqual([])
  })
})

describe('versionSummary', () => {
  it('counts what each document holds', () => {
    const say = (doc, data) => render(versionSummary(doc, data))
    expect(say('gcps.json', { gcps: [{}, {}, {}] })).toBe('3 GCPs')
    expect(say('scalebars.json', { bars: [{}] })).toBe('1 scale bar')
    expect(say('measurements.json', { version: 1, records: [] })).toBe('0 measurements')
    expect(say('footprints.json', { sets: [{}, {}] })).toBe('2 layers')
  })

  it('says nothing for a document it cannot read', () => {
    expect(versionSummary('gcps.json', null)).toBe(null)
    expect(versionSummary('other.json', {})).toBe(null)
  })
})

describe('changesSince', () => {
  const v = {
    gcps: [
      { id: 1, z: 5 },
      { id: 2, z: 6 },
      { id: 3, z: 7 },
    ],
  }
  const say = (c) => render(changesText(c))

  it('counts what was added, changed and removed between the version and now', () => {
    const now = {
      gcps: [
        { id: 1, z: 5 },
        { id: 3, z: 9 },
        { id: 4, z: 1 },
        { id: 5, z: 1 },
      ],
    }
    const c = changesSince('gcps.json', v, now)
    expect(c).toEqual({ added: 2, removed: 1, changed: 1 })
    expect(say(c)).toBe('Restoring brings back 1, removes 2 added since, and undoes changes to 1')
  })

  it('takes a document that is gone as everything removed, and an equal one as the same', () => {
    expect(changesSince('gcps.json', v, null)).toEqual({ added: 0, removed: 3, changed: 0 })
    expect(say(changesSince('gcps.json', v, structuredClone(v)))).toBe('Same as now')
  })

  it('knows camera positions by their photo', () => {
    const poses = (...p) => ({ poses: p.map(([imageId, x]) => ({ imageId, x })) })
    expect(changesSince('poses.json', poses(['a', 1], ['b', 2]), poses(['b', 2], ['a', 3]))).toEqual({
      added: 0,
      removed: 0,
      changed: 1,
    })
  })

  it('says nothing for a version it cannot read', () => {
    expect(changesSince('gcps.json', null, v)).toBe(null)
    expect(changesText(null)).toBe(null)
  })
})
