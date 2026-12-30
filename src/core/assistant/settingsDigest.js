// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A processing dialog's settings as the assistant reads them (its read_settings tool):
// each setting the dialog's guide article explains, in the article's order (the dialog's
// run order), with the default the app runs with, the value this project's last run of
// the dialog used where it differed, and the guide's text on when to change it. Pure:
// the guide articles and the project's saved dialog settings (internal/dialogs.json,
// composables/useDialogSettings.js) come in.
import {
  DETECT_SIFT_DEFAULTS,
  DETECT_DEFAULTS_BY_DETECTOR,
  MATCH_DEFAULTS,
  RECONSTRUCT_DEFAULTS,
  DEPTHMAP_DEFAULTS,
  DENSE_FUSE_DEFAULTS,
  DEM_DEFAULTS,
  ORTHO_DEFAULTS,
  MESH_DEFAULTS,
  TEXTURE_DEFAULTS,
  ICP_DEFAULTS,
  CONTOUR_DEFAULTS,
  COREG_DEFAULTS,
  TARGET_DEFAULTS,
  REFLECTANCE_DEFAULTS,
  FILTER_CLOUD_DEFAULTS,
  CLEAN_MESH_DEFAULTS,
  SMOOTH_MESH_DEFAULTS,
  DECIMATE_MESH_DEFAULTS,
  SAMPLE_MESH_DEFAULTS,
  MERGE_CLOUDS_DEFAULTS,
  GRADUAL_SELECTION_DEFAULTS,
  NORMALS_DEFAULTS,
  CLASSIFY_POINTS_DEFAULTS,
  FIDUCIAL_SPOT_DEFAULTS,
  AUTO_MASK_DEFAULTS,
} from '../defaults.user.js'

export const MAX_SETTINGS_CHARS = 16000

// Detect Features keeps each detector's settings apart ('sift.maxDim'), so switching the
// detector brings each back as it was (DetectFeaturesModal.vue).
const DETECT_FLAT = {
  detector: 'sift',
  ...Object.fromEntries(
    Object.entries({ sift: DETECT_SIFT_DEFAULTS, ...DETECT_DEFAULTS_BY_DETECTOR }).flatMap(([id, d]) =>
      Object.entries(d).map(([k, v]) => [`${id}.${k}`, v]),
    ),
  ),
}

// Dialog (its guide article's id, as useDialogSettings names it) → the defaults it opens
// on and the console's `run` stage that runs it (core/help/consoleRun.js), when one does.
// A dialog not listed still reads: its settings come from the guide alone.
// assistant.test.js checks this table against every useDialogSettings call.
export const DIALOG_SETTINGS = {
  'detect-features': { defaults: DETECT_FLAT, stage: 'detect' },
  'match-features': { defaults: MATCH_DEFAULTS, stage: 'match' },
  'sparse-reconstruction': { defaults: RECONSTRUCT_DEFAULTS, stage: 'sparse' },
  'depth-maps': { defaults: DEPTHMAP_DEFAULTS, stage: 'depth' },
  'dense-cloud': { defaults: DENSE_FUSE_DEFAULTS, stage: 'dense' },
  'dem': { defaults: DEM_DEFAULTS, stage: 'dem' },
  'orthophoto': { defaults: ORTHO_DEFAULTS, stage: 'ortho' },
  'mesh': { defaults: MESH_DEFAULTS, stage: 'mesh' },
  'texture-mesh': { defaults: TEXTURE_DEFAULTS, stage: 'texture' },
  'align-icp': { defaults: ICP_DEFAULTS, stage: 'icp' },
  'contours': { defaults: CONTOUR_DEFAULTS },
  'coregister-dem': { defaults: COREG_DEFAULTS },
  'detect-targets': { defaults: TARGET_DEFAULTS },
  'reflectance-map': { defaults: REFLECTANCE_DEFAULTS },
  'filter-cloud': { defaults: FILTER_CLOUD_DEFAULTS, stage: 'filter' },
  'clean-mesh': { defaults: CLEAN_MESH_DEFAULTS, stage: 'clean' },
  'smooth-mesh': { defaults: SMOOTH_MESH_DEFAULTS, stage: 'smooth' },
  'decimate-mesh': { defaults: DECIMATE_MESH_DEFAULTS, stage: 'decimate' },
  'sample-mesh': { defaults: SAMPLE_MESH_DEFAULTS },
  'merge-clouds': { defaults: MERGE_CLOUDS_DEFAULTS },
  'gradual-selection': { defaults: GRADUAL_SELECTION_DEFAULTS, stage: 'gradual' },
  'estimate-normals': { defaults: NORMALS_DEFAULTS, stage: 'normals' },
  'classify-ground': { defaults: CLASSIFY_POINTS_DEFAULTS, stage: 'classify' },
  'film-fiducials': { defaults: FIDUCIAL_SPOT_DEFAULTS },
  'masks': { defaults: AUTO_MASK_DEFAULTS, stage: 'masks' },
}

/**
 * A setting's key as the dialog keeps it: Detect Features' per-detector settings under
 * the detector it has (`settings`, else its default). Others as they are.
 */
export function dialogKey(defaults, settings, k) {
  const detector = settings?.detector ?? defaults.detector
  return k in defaults || !detector || !(`${detector}.${k}` in defaults) ? k : `${detector}.${k}`
}

const show = (v) =>
  v === null ? 'Auto' : Array.isArray(v) ? `[${v.map(show).join(', ')}]` : typeof v === 'string' ? v : JSON.stringify(v)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ')

/**
 * `guide`: core/help/guide getAllGuideDocs(); `last`: the project's saved dialog
 * settings ({ op: { key: value } }, only what differed from the defaults), or null
 * without a project. No `op`: the dialogs that have settings, those with a saved last
 * run marked. With one: its settings. → { text, title } | { error }
 */
export function settingsDigest({ op = '', guide = [], last = null, open = null } = {}) {
  const settingKeys = (d) => (d.order ?? []).filter((k) => d.params.get(k)?.bound)
  const withParams = guide.filter((d) => settingKeys(d).length)
  if (!op) {
    const lines = withParams.map((d) => {
      const saved = last?.[d.id] && Object.keys(last[d.id]).length
      const n = settingKeys(d).length
      return `- ${d.id}: ${d.title} (${n} ${n === 1 ? 'setting' : 'settings'}${saved ? '; this project has its last run' : ''})`
    })
    return {
      title: null,
      text: `The operations with settings; read one with its id:\n${lines.join('\n')}`,
    }
  }
  const doc = withParams.find((d) => d.id === op)
  if (!doc)
    return { error: `No operation with settings has the id "${op}"; call read_settings without one for the list.` }

  const table = DIALOG_SETTINGS[op] ?? null
  const defaults = table?.defaults ?? {}
  const saved = last?.[op] ?? {}
  // A key as the dialog keeps it: Detect Features' per-detector settings by its detector.
  const keyOf = (k) => dialogKey(defaults, open?.settings ?? saved, k)
  const now = open?.settings ?? null

  const lines = []
  const notes = []
  const shown = new Set()
  for (const k of doc.order) {
    const p = doc.params.get(k)
    // A section on a topic (cleaning the cloud, memory), not a setting.
    if (!p.bound) {
      notes.push(`- ${p.label}: ${flat(p.body)}`)
      continue
    }
    const key = keyOf(k)
    shown.add(key)
    const def =
      key in defaults
        ? `default ${show(defaults[key])}`
        : p.defaultText
          ? `default ${p.defaultText}`
          : 'no fixed default'
    const was = key in saved && !same(saved[key], defaults[key]) ? `; last run ${show(saved[key])}` : ''
    const held = now && key in now && !same(now[key], defaults[key]) ? `; the open dialog holds ${show(now[key])}` : ''
    lines.push(`- ${p.label} [${k}]: ${def}${was}${held}. ${flat(p.body)}`)
  }
  // What the last run changed that no guide section explains (the pairing strategy,
  // a detector's own setting …).
  const other = Object.entries(saved)
    .filter(([k, v]) => !shown.has(k) && !same(v, defaults[k]))
    .map(([k, v]) => `${k} = ${show(v)}${k in defaults ? ` (default ${show(defaults[k])})` : ''}`)

  const parts = [
    `${doc.title} (${doc.id}): ${flat(doc.summary)}`,
    `Its settings in the dialog's order, each with the default the app runs with${last ? ', the value this project’s last run of it used where it differed,' : ''} and the guide's advice:`,
    lines.join('\n'),
  ]
  if (open) {
    const effects = (open.effects ?? []).filter((e) => e.long)
    parts.push(
      `The dialog is open now.${effects.length ? ` What its steps say they will do with what it holds, in the words and language the user sees:\n${effects.map((e) => `- ${e.title}: ${flat(e.long)}`).join('\n')}` : ''}`,
    )
  }
  if (notes.length) parts.push(`The guide's notes on it:\n${notes.join('\n')}`)
  if (other.length) parts.push(`Other values this project's last run used:\n${other.map((o) => `- ${o}`).join('\n')}`)
  if (!last) parts.push('No project is open, so there is no last run.')
  else if (!Object.keys(saved).length)
    parts.push('This project has no saved run of this dialog, or it ran on the defaults.')
  if (table?.stage)
    parts.push(
      `It runs from the console as \`run ${table.stage} key=value …\`; console_help "run ${table.stage}" lists its keys.`,
    )
  const text = parts.join('\n\n')
  return {
    title: doc.title,
    text: text.length <= MAX_SETTINGS_CHARS ? text : `${text.slice(0, MAX_SETTINGS_CHARS)}\n[… cut]`,
  }
}
