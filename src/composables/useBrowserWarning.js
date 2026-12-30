// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ref, computed } from 'vue'
import { browserWarnings } from '../core/browserSupport.js'
import { browserCaps } from '../utils/browserCaps.js'

// Shared state for the browser warning (see BrowserWarning.vue). It lists what this
// browser lacks (core/browserSupport.js), in any engine: a Chrome without a WebGPU
// adapter is named too. It shows while something is missing that was not dismissed:
// "Don't show this again" dismisses the gaps it listed (a gap that appears later, a
// lost WebGPU adapter, shows again); the Settings ▸ Display toggle turns it off for all.
const STORAGE_KEY = 'browserWarningDismissed' // the Settings toggle: 'true' = never warn
const DISMISSED_FOR_KEY = 'browserWarningDismissedFor' // JSON: the gap ids dismissed
const readStored = (key) => {
  try {
    return prefGet(key)
  } catch {
    return null
  }
}
const writeStored = (key, value) => {
  try {
    prefSet(key, value)
  } catch {
    // private window or blocked storage: the choice lasts for this session
  }
}
const parseIds = (text) => {
  try {
    const v = JSON.parse(text ?? '[]')
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

// Chromium-based: Chrome, Edge, Opera, Brave, … all report the "Chromium" brand
// (or match the Chrome UA token without being Firefox/Safari). Everything else
// (Firefox, Safari) is treated as potentially unsupported.
function detectChromium() {
  const brands = navigator.userAgentData?.brands
  if (Array.isArray(brands)) {
    return brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand))
  }
  const ua = navigator.userAgent || ''
  return /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\//.test(ua)
}

const dismissed = ref(readStored(STORAGE_KEY) === 'true')
const dismissedFor = ref(new Set(parseIds(readStored(DISMISSED_FOR_KEY))))
const isChromium = detectChromium()
// What the warning lists, once the probe has answered.
const gaps = ref([])
browserCaps()
  .then((caps) => {
    gaps.value = browserWarnings(caps)
    // Before the per-gap record, one "Don't show this again" turned the warning off for
    // good: it now stands for the gaps this browser has, and a new one shows again.
    if (dismissed.value && readStored(DISMISSED_FOR_KEY) == null) {
      dismissed.value = false
      writeStored(STORAGE_KEY, 'false')
      dismissedFor.value = new Set(gaps.value.map((g) => g.id))
      writeStored(DISMISSED_FOR_KEY, JSON.stringify([...dismissedFor.value]))
    }
  })
  .catch(() => {})

export function useBrowserWarning() {
  const shouldWarn = computed(() => !dismissed.value && gaps.value.some((g) => !dismissedFor.value.has(g.id)))

  // "Don't show this again": the gaps listed now.
  function dismiss() {
    dismissedFor.value = new Set([...dismissedFor.value, ...gaps.value.map((g) => g.id)])
    writeStored(DISMISSED_FOR_KEY, JSON.stringify([...dismissedFor.value]))
  }
  // Settings toggle: "Warn on unsupported browsers" — on ⇒ warn again about every gap.
  function setEnabled(v) {
    dismissed.value = !v
    writeStored(STORAGE_KEY, String(!v))
    if (v) {
      dismissedFor.value = new Set()
      writeStored(DISMISSED_FOR_KEY, '[]')
    }
  }

  return {
    isChromium,
    gaps,
    warningEnabled: computed(() => !dismissed.value && gaps.value.every((g) => !dismissedFor.value.has(g.id))),
    shouldWarn,
    dismiss,
    setEnabled,
  }
}
