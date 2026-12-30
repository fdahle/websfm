// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The options each processing dialog's choices offer, by setting: what a saved preset, a
// last run's settings or a suggestion from the assistant may hand the dialog
// (dialogSettings.js normalizeSettings, assistant/suggestions.js). A dialog with a
// workflow block takes them from the block's fields, which the console's `run` checks
// too; the few without one list them here, beside the dialog that offers them. Pure.
import { DIALOG_SETTINGS } from './assistant/settingsDigest.js'
import { RUN_STAGES } from './help/consoleRun.js'
import { WORKFLOW_BLOCK_BY_ID, settingFields } from './workflow.js'
import { fieldChoices } from './dialogSettings.js'
import { ARUCO_DICTIONARIES } from './sfm/tags/aruco.js'

// Film Fiducials' mark types, positions and polarity (FiducialDetectModal.vue draws its
// cards and switches from these).
export const FIDUCIAL_FAMILIES = ['generic', 'right-angle', 'cut-45', 'frame']
export const FIDUCIAL_POSITIONS = ['corners', 'sides', 'corners+sides']
export const FIDUCIAL_POLARITIES = ['auto', 'dark', 'light']

// Masks ▸ Rules: the edge methods and colour keys (AutoMaskModal.vue).
export const MASK_EDGES = ['off', 'strip', 'frame']
export const MASK_COLOURS = ['off', 'dark', 'bright', 'pick']
export const MASK_OBJECT = ['off', 'centre', 'model']

// The dialogs without a workflow block: { op: { key: [option] } }, as their selects offer them.
const OWN_CHOICES = {
  'contours': { format: ['none', 'geojson', 'dxf'] }, // ContoursModal.vue
  'coregister-dem': { tilt: ['off', 'plane', 'quadratic'], applyTo: ['dem', 'georeference'] }, // CoregisterDemModal.vue
  'detect-targets': { kind: ['checker', 'apriltag', 'aruco'], arucoDict: ARUCO_DICTIONARIES }, // DetectTargetsModal.vue
  'reflectance-map': { calibration: ['auto', 'panel+dls', 'panel', 'dls', 'radiance'] }, // ReflectanceMapModal.vue
  'film-fiducials': { family: FIDUCIAL_FAMILIES, positions: FIDUCIAL_POSITIONS, polarity: FIDUCIAL_POLARITIES },
  'masks': { edges: MASK_EDGES, colour: MASK_COLOURS, object: MASK_OBJECT, existing: ['merge', 'replace'] }, // AutoMaskModal.vue
}

/** The workflow block of a dialog's run stage, or null. */
export function dialogBlock(op) {
  return WORKFLOW_BLOCK_BY_ID.get(RUN_STAGES[DIALOG_SETTINGS[op]?.stage]) ?? null
}

/** A dialog's choices: { key: [option] } (empty for a dialog with none, or unknown). */
export function dialogChoices(op) {
  return { ...fieldChoices(settingFields(dialogBlock(op))), ...(OWN_CHOICES[op] ?? {}) }
}
