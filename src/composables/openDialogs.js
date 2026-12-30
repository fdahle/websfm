// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The processing dialogs open now, as the assistant sees them: each dialog that keeps its
// settings (useDialogSettings.js) is entered here while it is open, with what it holds,
// what its steps say they will do (SettingsStep's effects) and how to fill its fields.
// The assistant reads it (read_settings) and checks a suggestion against it
// (core/assistant/suggestions.js); Apply fills the fields through it. Nothing here runs a
// dialog: the user still presses Run.
import { inject, provide, shallowReactive } from 'vue'

const open = shallowReactive(new Map()) // op → entry
const KEY = Symbol('openDialog')

/**
 * Enter a dialog: { op, settings (ref), defaults, apply(patch) }. Adds `effects`, a map
 * step → { title, long }, which its SettingsSteps fill. → the entry, and a function
 * that removes it.
 */
export function registerOpenDialog(entry) {
  const e = { ...entry, effects: shallowReactive(new Map()) }
  open.set(e.op, e)
  provide(KEY, e)
  return { entry: e, remove: () => open.get(e.op) === e && open.delete(e.op) }
}

/** The open dialog with this id, or null. */
export const openDialog = (op) => open.get(op) ?? null

/** The dialog a SettingsStep sits in, when it keeps its settings; else null. */
export const useOpenDialog = () => inject(KEY, null)
