// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ref } from 'vue'

// Whether inline glossary terms are highlighted + hoverable in the UI. Persisted
// to localStorage (like useTheme) so it survives reloads. A single shared ref so
// every GlossaryTerm and the Settings toggle read/write the same state.
const STORAGE_KEY = 'glossaryTermsEnabled'
const enabled = ref(prefGet(STORAGE_KEY) !== 'false') // default on

export function useGlossarySettings() {
  function setEnabled(v) {
    enabled.value = !!v
    prefSet(STORAGE_KEY, String(!!v))
  }
  return { glossaryTermsEnabled: enabled, setGlossaryTermsEnabled: setEnabled }
}
