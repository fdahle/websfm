// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref } from 'vue'
import { RUN_SAFE_IDS } from '../core/help/ribbonTabs.js'
import { t, tx } from './useI18n.js'
import { showToast } from './useToasts.js'

// The run lock. The progress card is not modal, so while a run goes the window stays usable
// for looking and reading, and every edit that can still be reached asks here first: the
// sidebar's actions, the viewers' menus and keys, the Quality Report's buttons. (The ribbon
// and the console's command line grey out instead.) A new way to change the project
// outside a dialog needs the same check.

// A step is running, and its title. Written by usePipeline alone; off as soon as the step
// is done, a moment before its card goes.
export const runLocked = ref(false)
export const runLockTitle = ref('')

/** → true, and a word to the user, when an edit must wait for the running step. */
export function waitsForRun() {
  if (!runLocked.value) return false
  showToast(t('progress.waitEdit', { title: tx(runLockTitle.value) }), {
    detail: t('progress.waitEditDetail'),
    kind: 'info',
  })
  return true
}

/** `fn`, but during a run it says to wait instead. */
export const afterRun =
  (fn) =>
  (...args) =>
    waitsForRun() ? undefined : fn(...args)

/** waitsForRun for a ribbon command given elsewhere: those that only show or read pass. */
export const commandWaitsForRun = (id) => !RUN_SAFE_IDS.has(id) && waitsForRun()
