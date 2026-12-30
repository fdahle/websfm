// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { formatLogLines, stripSourcePrefix } from './logFormat.js'

describe('stripSourcePrefix', () => {
  it('drops an exact leading "<source>: " head', () => {
    expect(stripSourcePrefix('Reconstruction', 'Reconstruction: starting with 42 images')).toBe(
      'starting with 42 images',
    )
  })

  it('is case-insensitive on the prefix', () => {
    expect(stripSourcePrefix('Dense', 'dense: coarse-to-fine 3 levels')).toBe('coarse-to-fine 3 levels')
  })

  it('never strips a mid-sentence occurrence', () => {
    const msg = 'K[img]: Reconstruction: value'
    expect(stripSourcePrefix('Reconstruction', msg)).toBe(msg)
  })

  it('leaves an informative sub-stage label under a different source', () => {
    // "Mesh:" logged under the "Products" source is a sub-stage label, not a dup.
    expect(stripSourcePrefix('Products', 'Mesh: Poisson over 1M points')).toBe('Mesh: Poisson over 1M points')
  })

  it('is a no-op without a source or a non-string message', () => {
    expect(stripSourcePrefix(null, 'Reconstruction: x')).toBe('Reconstruction: x')
    expect(stripSourcePrefix('Reconstruction', undefined)).toBe(undefined)
  })
})

describe('formatLogLines', () => {
  const entries = [
    { time: '10:00:01', source: 'Dense', level: 'info', message: 'Dense: 42 depth maps', channel: 'pipeline' },
    { time: '10:00:02', source: 'Dense', level: 'debug', message: 'tile 3 of 9', channel: 'pipeline' },
    { time: '10:00:03', source: 'Images', level: 'info', message: 'Renamed "a"', channel: 'activity' },
  ]

  it('writes time, source, level and the message without its source prefix', () => {
    expect(formatLogLines(entries)).toEqual(['10:00:01  Dense           info     42 depth maps'])
  })

  it('keeps debug and activity lines only when asked', () => {
    expect(formatLogLines(entries, { debug: true })).toHaveLength(2)
    expect(formatLogLines(entries, { activity: true })).toHaveLength(2)
    expect(formatLogLines(entries, { activity: true, debug: true })).toHaveLength(3)
  })
})
