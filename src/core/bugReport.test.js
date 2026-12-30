// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { buildReport, keywords, parseIssues, rankIssues, reportFileName } from './bugReport.js'

describe('buildReport', () => {
  it('holds only the sections the user chose', () => {
    const { text } = buildReport({ description: '  Dense cloud stops at 40 %  ' })
    expect(text).toBe('### What happened\n\nDense cloud stops at 40 %')
    expect(buildReport({}).text).toBe('')
    const both = buildReport({ description: 'x', system: ['WebSfM 0.9.0', 'GPU: none'] }).text
    expect(both).toContain('### System\n\n```text\nWebSfM 0.9.0\nGPU: none\n```')
    expect(both).not.toContain('Log')
  })

  it('puts the log and the project summary in folded sections', () => {
    const { text, logKept, logTotal } = buildReport({ log: ['a', 'b', 'c'], summary: '# Summary\nok' })
    expect(text).toContain('<details><summary>Project summary</summary>\n\n# Summary\nok\n\n</details>')
    expect(text).toContain('<details><summary>Log (3 lines)</summary>')
    expect([logKept, logTotal]).toEqual([3, 3])
  })

  it('fences a log that holds backticks with a longer fence', () => {
    const { text } = buildReport({ log: ['```', 'Saving "a" failed: ````x'] })
    expect(text).toContain('`````text\n```\nSaving "a" failed: ````x\n`````')
  })

  it("keeps the log's newest lines when the whole would pass GitHub's limit", () => {
    const log = Array.from({ length: 5000 }, (_, i) => `line ${i}`.padEnd(40, '.'))
    const max = 20000
    const { text, logKept, logTotal } = buildReport({ description: 'crash', log, max })
    expect(text.length).toBeLessThanOrEqual(max)
    expect(logTotal).toBe(5000)
    expect(logKept).toBeGreaterThan(300)
    expect(logKept).toBeLessThan(5000)
    // The last line is in, and the kept lines are the last ones, in order.
    expect(text).toContain(log[4999])
    expect(text).toContain(log[5000 - logKept])
    expect(text).not.toContain(log[5000 - logKept - 1])
    expect(text).toContain(`Log (the last ${logKept.toLocaleString('en')} of 5,000 lines)`)
  })
})

describe('parseIssues', () => {
  it('keeps the issues, not the pull requests, and reads their labels', () => {
    const json = [
      { number: 7, title: 'Mesh fails', body: null, html_url: 'u7', comments: 2, labels: [{ name: 'bug' }] },
      { number: 8, title: 'Fix mesh', pull_request: {}, html_url: 'u8' },
      { title: 'no number' },
    ]
    expect(parseIssues(json)).toEqual([
      { number: 7, title: 'Mesh fails', body: '', url: 'u7', comments: 2, labels: ['bug'], updatedAt: '' },
    ])
    expect(parseIssues({ message: 'API rate limit exceeded' })).toEqual([])
  })
})

describe('keywords', () => {
  it('drops short words and filler, and keeps each word once', () => {
    expect(keywords('The DEM is empty, the DEM!')).toEqual(['dem', 'empty'])
    expect(keywords('Höhenmodell fehlt')).toEqual(['höhenmodell', 'fehlt'])
    expect(keywords(null)).toEqual([])
  })
})

describe('rankIssues', () => {
  const issues = [
    { number: 1, title: 'Viewer is slow on large clouds', body: '' },
    { number: 2, title: 'Orthophoto has seams', body: 'The mosaic shows lines where photos meet.' },
    { number: 3, title: 'Crash when building the mesh', body: 'Out of memory in Build Mesh.' },
  ]
  const order = (r) => r.map((i) => i.number)

  it("keeps GitHub's order when there is nothing to match", () => {
    expect(order(rankIssues(issues, ''))).toEqual([1, 2, 3])
    expect(order(rankIssues(issues, 'it does not work'))).toEqual([1, 2, 3])
  })

  it('puts title matches first, then text matches, then the rest', () => {
    const r = rankIssues(issues, 'The app crashes while meshing; it runs out of memory')
    expect(order(r)).toEqual([3, 1, 2])
    expect(r[0].hits).toEqual(['crashes', 'meshing', 'memory'])
    expect(r[0].score).toBe(3 + 3 + 1)
    expect(rankIssues(issues, 'mosaic lines')[0].number).toBe(2)
  })
})

describe('reportFileName', () => {
  it('names the file by the local date and time', () => {
    expect(reportFileName(new Date(2026, 0, 5, 9, 7))).toBe('websfm-report-2026-01-05-0907.md')
  })
})
