// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { shareCardFacts, shareCardFileName } from './shareCard.js'
import { msg } from '../i18n/msg.js'
import { render } from '../i18n/index.js'

const said = (facts) => facts.map((f) => `${render(f.label)}: ${render(f.value)}`)

describe('shareCardFacts', () => {
  it('gives the figures a project has, in order', () => {
    const facts = shareCardFacts({
      imageCount: 42,
      registeredCount: 41,
      tiePoints: 14786,
      reproj: { mean: 0.6213 },
      rows: [{ id: 'gcp', label: msg('shareCard.tiePoints'), value: 0.0345, unit: 'm' }],
    })
    expect(said(facts)).toEqual([
      'Photos aligned: 41 of 42',
      'Tie points: 14,786',
      'Mean reprojection error: 0.62 px',
      'Tie points: 0.035 m',
    ])
  })
  it('leaves out what the project does not have', () => {
    expect(shareCardFacts({ imageCount: 0, registeredCount: 0, tiePoints: 0, reproj: null })).toEqual([])
    const facts = shareCardFacts({ imageCount: 3, registeredCount: 0, tiePoints: 0, reproj: { mean: null } })
    expect(said(facts)).toEqual(['Photos aligned: 0 of 3'])
  })
})

describe('shareCardFileName', () => {
  it('makes the project name safe for a file', () => {
    expect(shareCardFileName('Aukerman Park')).toBe('Aukerman_Park_summary.png')
    expect(shareCardFileName('a/b:c')).toBe('abc_summary.png')
    expect(shareCardFileName('')).toBe('project_summary.png')
  })
})
