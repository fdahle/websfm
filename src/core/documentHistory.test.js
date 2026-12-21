import { describe, expect, it } from 'vitest'
import {
  HISTORY_DOCUMENTS,
  parseVersionName,
  shouldKeepVersion,
  versionName,
  versionsToDrop,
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
