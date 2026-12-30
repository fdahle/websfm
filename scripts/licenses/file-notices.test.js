// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasNotice, noticedFiles, noticeFor, withNotice } from './file-notices.mjs'

const root = new URL('../../', import.meta.url)

describe('the notice at the top of a source file', () => {
  it('is in every file of WebSfM’s own (npm run notices adds it)', () => {
    const files = noticedFiles()
    expect(files.length).toBeGreaterThan(1000)
    const missing = files.filter(({ path, notice }) => !hasNotice(readFileSync(new URL(path, root), 'utf8'), notice))
    expect(missing.map((f) => f.path)).toEqual([])
  })

  it('is not put on code and data taken from others, whose files THIRD_PARTY.md lists', () => {
    for (const path of [
      'crates/mesh/vendor/poisson_reconstruction/src/lib.rs',
      'src/core/sfm/tags/tag36h11.js',
      'src/core/sfm/tags/aruco.js',
      'src/core/radiometry/micasense.js',
      'src/core/ocr/dictEn.js',
      'src/wasm/matching/matching.js',
    ]) {
      expect(noticeFor(path)).toBeNull()
      expect(readFileSync(new URL(path, root), 'utf8')).not.toContain('Felix Dahle')
    }
  })

  it('goes in once, below a #! line, and leaves the rest as it was', () => {
    const notice = noticeFor('a.mjs')
    expect(withNotice('const a = 1\n', notice)).toBe(`${notice}\n\nconst a = 1\n`)
    const script = withNotice('#!/usr/bin/env node\n// What it does\n', notice)
    expect(script).toBe(`#!/usr/bin/env node\n${notice}\n\n// What it does\n`)
    expect(withNotice(script, notice)).toBe(script)
    expect(hasNotice(script.replace(/\n/g, '\r\n'), notice)).toBe(true)
  })

  it('names the project, its address and the license in each kind of file', () => {
    for (const path of ['a.js', 'a.ts', 'a.rs', 'a.wgsl', 'a.py', 'a.sh', 'a.css', 'a.vue'])
      for (const part of ['WebSfM', 'https://github.com/fdahle/websfm', 'Felix Dahle', 'MIT'])
        expect(noticeFor(path)).toContain(part)
    expect(noticeFor('a.md')).toBeNull()
  })
})
