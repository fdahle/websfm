// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, onUnmounted, ref, watch } from 'vue'
import { DIALOGS_PATH } from '../core/projectLayout.js'
import * as opfs from '../utils/opfs.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useLog } from './useLog.js'
import { normalizeSettings, changedSettings, presetName, withPreset, withoutPreset } from '../core/dialogSettings.js'
import { dialogPresets, loadDialogPresets, writeDialogPresets } from './dialogPresets.js'
import { registerOpenDialog } from './openDialogs.js'
import { dialogChoices } from '../core/dialogChoices.js'

// A processing dialog's settings, kept between runs (plan-after-0.7 ▸ PRE):
// - the last run's settings per project (`dialogs.json` in the project folder, so they
//   travel with it), which the dialog opens on;
// - named presets per browser (`dialog-presets.json` beside the project index), for a
//   kind of project one comes back to ("Film scans", "Fast preview");
// - Reset to the defaults.
// Only what differs from the defaults is kept, and it comes back through
// core/dialogSettings.js normalizeSettings, so a setting renamed since falls back to its
// default instead of reaching the run. `op` names the dialog (its guide article's id).
//
// useDialogSettings(op, defaults, { initial, exclude }) → { settings, presets, source,
//   remember, savePreset, applyPreset, deletePreset, reset }
//   initial   settings the dialog was opened with (a prefill, a Try again); they win
//             over the last run's
//   exclude   keys whose default depends on the project's state at the time (Match
//             only new pairs): never kept, never brought back
//   extra     { key: ref } choices the dialog holds outside `settings` (Match's pairing
//             strategy and matcher, Sparse Model's Existing cameras): kept with the
//             run and with a preset, always (their start value may depend on the
//             project), and brought back when the saved value is of the ref's kind
//             and passes `extraValid[key]` where the dialog gives one
//   source    'last' when the dialog opened on the last run's settings, a preset's name
//             after one was applied, null otherwise
//   op        the dialog's id, for the header's Presets ▾ and Suggest…
// While the dialog is open it is entered in openDialogs.js, so the assistant can read what
// it holds and fill in the settings it suggests (apply).

// internal/dialogs.json (core/projectLayout.js); at the folder's top before format version 3.
const LAST = DIALOGS_PATH

async function readLastFile(projectId) {
  const file = await opfs.getProjectFile(projectId, LAST).catch(() => null)
  if (!file) return {}
  try {
    return JSON.parse(await file.text()) ?? {}
  } catch {
    return {}
  }
}

// The open project's dialogs.json, read once when it opens (preloadDialogSettings, from
// useProjectLifecycle), so a dialog starts on its last run's settings before anything
// in it reacts to them.
let lastCache = { projectId: null, data: null }
async function readLast(projectId) {
  if (lastCache.projectId === projectId && lastCache.data) return lastCache.data
  const data = await readLastFile(projectId)
  lastCache = { projectId, data }
  return data
}
export function preloadDialogSettings(projectId) {
  if (projectId) readLast(projectId).catch(() => {})
}

export function useDialogSettings(op, defaults, { initial = null, exclude = [], extra = {}, extraValid = {} } = {}) {
  const kept = Object.fromEntries(Object.entries(defaults).filter(([k]) => !exclude.includes(k)))
  const extraStart = Object.fromEntries(Object.entries(extra).map(([k, r]) => [k, r.value]))
  const extraValues = () => Object.fromEntries(Object.entries(extra).map(([k, r]) => [k, r.value]))
  const applyExtra = (saved) => {
    for (const [k, r] of Object.entries(extra)) {
      if (!(k in (saved ?? {}))) continue
      const v = normalizeSettings({ [k]: saved[k] }, { [k]: r.value }).settings[k]
      if (v === saved[k] && (!extraValid[k] || extraValid[k](v))) r.value = v
    }
  }
  const projects = useProjectsStore()
  const { log } = useLog()
  // A saved value is brought back only while the dialog still offers it.
  const choices = dialogChoices(op)
  const settings = ref({ ...defaults, ...(initial ?? {}) })
  // This dialog's presets, from the shared list (dialogPresets.js).
  const presets = computed(() => dialogPresets.value?.[op] ?? [])
  const source = ref(null)
  // Anything the user changes before the saved settings arrive stays.
  let touched = false
  const stop = watch(
    settings,
    () => {
      touched = true
    },
    { deep: true },
  )
  const projectId = projects.currentProjectId
  const applyLast = (data) => {
    const last = data?.[op]
    if (!last || touched || projects.currentProjectId !== projectId) return
    settings.value = { ...settings.value, ...normalizeSettings(last, kept, choices).settings }
    applyExtra(last)
    source.value = 'last'
  }
  // Preloaded: in place before the dialog's own watchers run.
  if (!initial && projectId && lastCache.projectId === projectId && lastCache.data) applyLast(lastCache.data)
  ;(async () => {
    await loadDialogPresets()
    if (initial || !projectId || source.value === 'last') return
    applyLast(await readLast(projectId))
  })()

  // The run's settings, kept as this project's last for the dialog.
  async function remember() {
    stop()
    if (!projectId) return
    try {
      const all = { ...(await readLast(projectId)) }
      all[op] = { ...changedSettings(settings.value, kept), ...extraValues() }
      lastCache = { projectId, data: all }
      await opfs.writeProjectFile(projectId, LAST, JSON.stringify(all))
    } catch (err) {
      log(`Could not keep the dialog's settings (${err?.message ?? err})`, 'debug', 'Project')
    }
  }

  async function savePreset(name) {
    const n = presetName(name)
    if (!n) return false
    const all = await loadDialogPresets()
    source.value = n
    await writeDialogPresets(withPreset(all, op, n, { ...changedSettings(settings.value, kept), ...extraValues() }))
    return true
  }

  function applyPreset(name) {
    const p = presets.value.find((x) => x.name === name)
    if (!p) return
    settings.value = { ...settings.value, ...normalizeSettings(p.settings, kept, choices).settings }
    applyExtra(p.settings)
    source.value = name
  }

  async function deletePreset(name) {
    if (source.value === name) source.value = null
    await writeDialogPresets(withoutPreset(await loadDialogPresets(), op, name))
  }

  function reset() {
    settings.value = { ...settings.value, ...kept }
    for (const [k, r] of Object.entries(extra)) r.value = extraStart[k]
    source.value = null
  }

  // Settings the assistant suggested and the user applied: only keys the dialog keeps,
  // each of its kind (the same rule as a preset's), into the fields. Nothing runs.
  function apply(patch) {
    const { settings: checked, dropped } = normalizeSettings(patch, kept, choices)
    const keys = Object.keys(patch ?? {}).filter((k) => !dropped.includes(k))
    settings.value = { ...settings.value, ...Object.fromEntries(keys.map((k) => [k, checked[k]])) }
    return keys
  }
  const { remove } = registerOpenDialog({ op, settings, defaults: kept, apply })
  onUnmounted(remove)

  return { op, settings, presets, source, remember, savePreset, applyPreset, deletePreset, reset }
}

// A dialog's last-run settings in the open project, over `defaults`, for a run started
// without opening the dialog (Rebuild Outdated, composables/useRebuildOutdated.js).
export async function lastDialogSettings(op, defaults) {
  const projectId = useProjectsStore().currentProjectId
  if (!projectId) return { ...defaults }
  const data = await readLast(projectId).catch(() => ({}))
  return normalizeSettings(data?.[op] ?? {}, defaults, dialogChoices(op)).settings
}

// The open project's saved dialog settings, { op: { key: value } } (only what differed
// from the defaults), for the assistant's read_settings; {} when there are none.
export async function savedDialogSettings() {
  const projectId = useProjectsStore().currentProjectId
  if (!projectId) return {}
  return { ...(await readLast(projectId).catch(() => ({}))) }
}
