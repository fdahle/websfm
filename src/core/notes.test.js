// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cleanNote, noteGist, NOTE_MAX } from './notes.js'

describe('notes', () => {
  it('keeps a note trimmed with its line breaks, and a blank one as empty', () => {
    expect(cleanNote('  GCP moved\r\nby 2 m  ')).toBe('GCP moved\nby 2 m')
    expect(cleanNote('   ')).toBe('')
    expect(cleanNote(null)).toBe('')
  })
  it('cuts a note past the limit', () => {
    expect(cleanNote('x'.repeat(NOTE_MAX + 50))).toHaveLength(NOTE_MAX)
  })
  it('gives the first line, shortened', () => {
    expect(noteGist('first\nsecond')).toBe('first')
    expect(noteGist('a'.repeat(80), 10)).toBe(`${'a'.repeat(9)}…`)
  })
})
