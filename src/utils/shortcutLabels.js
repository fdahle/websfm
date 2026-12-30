// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The browser side of core/help/shortcuts.js: which platform's key names to show.
// Components write a tooltip as `Undo (${keyLabel('mask.undo')})`.
import { setMacKeys, shortcutLabel } from '../core/help/shortcuts.js'

// Chrome and Edge name the platform 'macOS' (userAgentData), Safari and Firefox 'MacIntel'
// (platform), so the case must not matter.
const nav = globalThis.navigator
export const IS_MAC = /mac|iphone|ipad/i.test(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || '')

setMacKeys(IS_MAC)

export const keyLabel = (id) => shortcutLabel(id, IS_MAC)
