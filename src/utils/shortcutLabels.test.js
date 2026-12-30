// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it, vi } from 'vitest'
import { setMacKeys } from '../core/help/shortcuts.js'

// What each browser reports about its platform.
const BROWSERS = [
  ['Chrome on a Mac', { userAgentData: { platform: 'macOS' }, platform: 'MacIntel' }, true],
  ['Safari or Firefox on a Mac', { platform: 'MacIntel' }, true],
  ['Safari on an iPhone', { platform: 'iPhone' }, true],
  ['Chrome on Windows', { userAgentData: { platform: 'Windows' }, platform: 'Win32' }, false],
  ['Firefox on Windows', { platform: 'Win32' }, false],
  ['Chrome on Linux', { userAgentData: { platform: 'Linux' }, platform: 'Linux x86_64' }, false],
  ['Chrome on ChromeOS', { userAgentData: { platform: 'Chrome OS' }, platform: 'Linux x86_64' }, false],
]

describe('the key names a tooltip shows', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
    setMacKeys(false)
  })

  it.each(BROWSERS)('%s', async (_name, navigator, mac) => {
    vi.stubGlobal('navigator', navigator)
    vi.resetModules()
    const { IS_MAC, keyLabel } = await import('./shortcutLabels.js')
    expect(IS_MAC).toBe(mac)
    expect(keyLabel('view3d.rays')).toBe(mac ? '⌥+Click' : 'Alt+Click')
    expect(keyLabel('view3d.undo')).toBe(mac ? '⌘Z' : 'Ctrl+Z')
  })
})
