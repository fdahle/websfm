// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  hiddenNoticeVersions,
  isNewerVersion,
  otherVersions,
  pinnedNotice,
  pinnedUrl,
  pinnedVersionOf,
  pinnedVersionOfPath,
} from './appVersion.js'

describe('appVersion', () => {
  it('reads the pinned version from the base URL, and only from /v/<version>/', () => {
    expect(pinnedVersionOf('/v/0.9.0/')).toBe('0.9.0')
    expect(pinnedVersionOf('/v/1.0.0-beta.2/')).toBe('1.0.0-beta.2')
    expect(pinnedVersionOf('/')).toBeNull()
    expect(pinnedVersionOf('/websfm/')).toBeNull()
    expect(pinnedVersionOf('/v/latest/')).toBeNull()
    expect(pinnedVersionOf(undefined)).toBeNull()
    expect(pinnedVersionOf(pinnedUrl('0.9.0'))).toBe('0.9.0')
  })

  it('compares versions by number, and never throws on junk', () => {
    expect(isNewerVersion('0.10.0', '0.9.0')).toBe(true)
    expect(isNewerVersion('0.9.0', '0.10.0')).toBe(false)
    expect(isNewerVersion('0.9.0', '0.9.0')).toBe(false)
    expect(isNewerVersion('junk', '0.9.0')).toBe(false)
  })

  it('offers the other pinned versions, or nothing where the site has none', () => {
    expect(otherVersions({ versions: ['0.10.0', '0.9.0', 'x/y', 3] }, '0.9.0')).toEqual(['0.10.0'])
    expect(otherVersions({ versions: [] }, '0.9.0')).toEqual([])
    expect(otherVersions(null, '0.9.0')).toBeNull()
    expect(otherVersions({ error: 'nope' }, '0.9.0')).toBeNull()
  })

  it('shows the pinned notice only when the site has a later version and it is not hidden', () => {
    expect(pinnedVersionOfPath('/v/1.0.0/')).toBe('1.0.0')
    expect(pinnedVersionOfPath('/v/1.0.0/index.html')).toBe('1.0.0')
    expect(pinnedVersionOfPath('/')).toBeNull()
    expect(pinnedVersionOfPath('/v/1.0.0')).toBeNull()
    expect(pinnedNotice({ pinned: '1.0.0', latestJson: { version: '1.1.1' } })).toEqual({ show: true, latest: '1.1.1' })
    // By number, not by text: 1.10.0 is later than 1.9.0.
    expect(pinnedNotice({ pinned: '1.9.0', latestJson: { version: '1.10.0' } }).show).toBe(true)
    expect(pinnedNotice({ pinned: '1.1.1', latestJson: { version: '1.1.1' } }).show).toBe(false)
    expect(pinnedNotice({ pinned: '1.2.0', latestJson: { version: '1.1.1' } }).show).toBe(false)
    expect(pinnedNotice({ pinned: '1.0.0', latestJson: { version: '1.1.1' }, hidden: ['1.0.0'] }).show).toBe(false)
    // Hidden for another pinned version only: still shown here.
    expect(pinnedNotice({ pinned: '1.0.0', latestJson: { version: '1.1.1' }, hidden: ['0.9.0'] }).show).toBe(true)
    expect(pinnedNotice({ pinned: '1.0.0', latestJson: null }).show).toBe(false)
    expect(pinnedNotice({ pinned: '1.0.0', latestJson: { version: 3 } }).show).toBe(false)
    expect(pinnedNotice({ pinned: null, latestJson: { version: '1.1.1' } }).show).toBe(false)
    expect(hiddenNoticeVersions('["1.0.0",2]')).toEqual(['1.0.0'])
    expect(hiddenNoticeVersions('{')).toEqual([])
    expect(hiddenNoticeVersions(null)).toEqual([])
  })
})
