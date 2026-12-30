// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Browser storage for per-browser preferences, every access guarded: in a private window,
// with site data blocked or the quota full, localStorage throws, and a preference must
// never stop the app from loading or a setting from changing (it then lasts the session).
// The keys are listed in core/preferences.js.

export function prefGet(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function prefSet(key, value) {
  try {
    globalThis.localStorage?.setItem(key, String(value))
    return true
  } catch {
    return false
  }
}

export function prefRemove(key) {
  try {
    globalThis.localStorage?.removeItem(key)
  } catch {
    // nothing kept, nothing to remove
  }
}
