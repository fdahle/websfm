// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ref } from 'vue'

// UI preferences for the pipeline-stage modals. Persisted to localStorage (like
// useGlossarySettings/useTheme) so they survive reloads. A single shared ref so the
// Settings toggle and every AdvancedDisclosure read/write the same state.
//
// advancedSettingsExpanded: whether pipeline modals open with their "Advanced settings"
// disclosure already expanded (all knobs visible) vs collapsed to just the preset cards.
// Default off — most runs are "pick a preset and go".
const STORAGE_KEY = 'advancedSettingsExpanded'
const advancedExpanded = ref(prefGet(STORAGE_KEY) === 'true') // default off

const MOTION_KEY = 'websfm.ui.motion'
const MOTION_VALUES = ['system', 'reduce']
const storedMotion = prefGet(MOTION_KEY)
const motion = ref(MOTION_VALUES.includes(storedMotion) ? storedMotion : 'system')

// Whether movement should be cut short: Settings ▸ General ▸ Motion, or the system's
// reduced-motion setting. For motion made in script (the 3D view's glides); CSS reads
// the same through the data-reduce-motion attribute and the media query.
export function reducedMotion() {
  return motion.value === 'reduce' || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

// highContrast: stronger text, borders and focus rings over either theme (style.css
// [data-contrast]). colourSafe: the status and residual colours from a palette a
// red-green colour-blind eye tells apart (blue, orange, vermillion; style.css
// [data-palette], utils/statusColours.js for what is drawn in script). Both default off.
const CONTRAST_KEY = 'websfm.ui.highContrast'
const highContrast = ref(prefGet(CONTRAST_KEY) === 'true')
const COLOUR_SAFE_KEY = 'websfm.ui.colourSafe'
export const colourSafe = ref(prefGet(COLOUR_SAFE_KEY) === 'true')

function applyUiPreferences() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.toggleAttribute('data-reduce-motion', motion.value === 'reduce')
  if (highContrast.value) root.setAttribute('data-contrast', 'high')
  else root.removeAttribute('data-contrast')
  if (colourSafe.value) root.setAttribute('data-palette', 'colour-safe')
  else root.removeAttribute('data-palette')
}

// confirmRemoveMark: ask before removing one image mark of a control point/marker.
// The dialog's "Don't ask again" turns it off; the Settings toggle turns it back on.
const CONFIRM_REMOVE_MARK_KEY = 'websfm.ui.confirmRemoveMark'
const confirmRemoveMark = ref(prefGet(CONFIRM_REMOVE_MARK_KEY) !== 'false') // default on

// keepAwake: hold a screen wake lock while a stage or workflow runs, so the display
// (and with it, on most systems, the machine) does not go to sleep mid-run. Default on.
const KEEP_AWAKE_KEY = 'websfm.ui.keepAwake'
const keepAwake = ref(prefGet(KEEP_AWAKE_KEY) !== 'false')

// notifyWhenDone: a desktop notification when a long run ends while the tab is hidden.
// Default off: it needs the browser's permission, asked when the user turns it on.
const NOTIFY_KEY = 'websfm.ui.notifyWhenDone'
const notifySupported = typeof Notification !== 'undefined'
const notifyWhenDone = ref(notifySupported && prefGet(NOTIFY_KEY) === 'true' && Notification.permission === 'granted')

// chimeWhenDone: two soft notes when a long run ends while the tab is hidden. Default
// off: a sound nobody asked for is not a nicety.
const CHIME_KEY = 'websfm.ui.chimeWhenDone'
const chimeWhenDone = ref(prefGet(CHIME_KEY) === 'true')

// showBugButton: the floating "report a bug" button at the bottom right (App.vue).
// Default on; Other ▸ About links to GitHub's issues either way.
const BUG_BUTTON_KEY = 'websfm.ui.showBugButton'
const showBugButton = ref(prefGet(BUG_BUTTON_KEY) !== 'false')

// openLastProject: on start, open the project that was open last instead of showing the
// project list (useProjectLifecycle openOnStart, core/startupMemory.js). Default on.
const OPEN_LAST_KEY = 'websfm.ui.openLastProject'
const openLastProject = ref(prefGet(OPEN_LAST_KEY) !== 'false')

applyUiPreferences()

export function useUiSettings() {
  function setAdvancedExpanded(v) {
    advancedExpanded.value = !!v
    prefSet(STORAGE_KEY, String(!!v))
  }
  function setMotion(v) {
    if (!MOTION_VALUES.includes(v)) return
    motion.value = v
    prefSet(MOTION_KEY, v)
    applyUiPreferences()
  }
  function setHighContrast(v) {
    highContrast.value = !!v
    prefSet(CONTRAST_KEY, String(!!v))
    applyUiPreferences()
  }
  function setColourSafe(v) {
    colourSafe.value = !!v
    prefSet(COLOUR_SAFE_KEY, String(!!v))
    applyUiPreferences()
  }
  function setConfirmRemoveMark(v) {
    confirmRemoveMark.value = !!v
    prefSet(CONFIRM_REMOVE_MARK_KEY, String(!!v))
  }
  function setShowBugButton(v) {
    showBugButton.value = !!v
    prefSet(BUG_BUTTON_KEY, String(!!v))
  }
  function setOpenLastProject(v) {
    openLastProject.value = !!v
    prefSet(OPEN_LAST_KEY, String(!!v))
  }
  function setKeepAwake(v) {
    keepAwake.value = !!v
    prefSet(KEEP_AWAKE_KEY, String(!!v))
  }
  function setChimeWhenDone(v) {
    chimeWhenDone.value = !!v
    prefSet(CHIME_KEY, String(!!v))
  }
  // Turning it on asks for the permission; a refusal leaves it off. Returns the
  // permission state, so the caller can say why it stayed off.
  async function setNotifyWhenDone(v) {
    let permission = notifySupported ? Notification.permission : 'unsupported'
    if (v && permission === 'default') {
      try {
        permission = await Notification.requestPermission()
      } catch {
        permission = 'denied'
      }
    }
    notifyWhenDone.value = !!v && permission === 'granted'
    prefSet(NOTIFY_KEY, String(notifyWhenDone.value))
    return permission
  }
  return {
    keepAwake,
    setKeepAwake,
    notifySupported,
    notifyWhenDone,
    setNotifyWhenDone,
    chimeWhenDone,
    setChimeWhenDone,
    advancedSettingsExpanded: advancedExpanded,
    setAdvancedSettingsExpanded: setAdvancedExpanded,
    motion,
    setMotion,
    highContrast,
    setHighContrast,
    colourSafe,
    setColourSafe,
    confirmRemoveMark,
    setConfirmRemoveMark,
    showBugButton,
    setShowBugButton,
    openLastProject,
    setOpenLastProject,
  }
}
