// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { formatBytes } from './formatBytes.js'

describe('formatBytes', () => {
  it('writes binary units, one decimal below 10 and whole numbers above', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(50 * 1024 ** 2)).toBe('50 MB')
    expect(formatBytes(1.2 * 1024 ** 3)).toBe('1.2 GB')
    expect(formatBytes(3 * 1024 ** 5)).toBe('3072 TB')
  })

  it('reads a missing or non-numeric value as a dash', () => {
    expect(formatBytes(null)).toBe('—')
    expect(formatBytes(undefined)).toBe('—')
    expect(formatBytes('lots')).toBe('—')
  })

  // The logs stay English; text on screen takes the language's decimal sign.
  it("takes a language's decimal sign, and only that", () => {
    expect(formatBytes(1.2 * 1024 ** 3, 'de')).toBe('1,2 GB')
    expect(formatBytes(1.2 * 1024 ** 3, 'en')).toBe('1.2 GB')
    expect(formatBytes(50 * 1024 ** 2, 'de')).toBe('50 MB')
    expect(formatBytes(1500 * 1024 ** 2, 'de')).toBe('1,5 GB')
  })
})
