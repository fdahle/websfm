// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ref } from 'vue'
import { TURNTABLE_DEFAULTS } from '../core/defaults.user.js'
import { TURNTABLE_TUNING } from '../core/tuning.js'
import { CAMERA_COLOUR_MODES } from '../core/eval/cameraColour.js'

// 3D-viewer display preferences. Persisted to localStorage (like useTheme /
// useGlossarySettings) so they survive reloads, held in a single shared ref so the
// Settings toggle and the viewer read/write the same state.

// Vertical placement of the ground grid relative to the loaded point cloud:
// 'min' = bottom of the cloud, 'avg' = middle, 'max' = top.
const GRID_Z_KEY = 'gridZ'
const GRID_Z_VALUES = ['min', 'avg', 'max']
const stored = prefGet(GRID_Z_KEY)
const gridZ = ref(GRID_Z_VALUES.includes(stored) ? stored : 'avg') // default middle

const BACKGROUND_KEY = 'viewer3dBackground'
const BACKGROUND_VALUES = ['theme', 'dark', 'light', 'black']
const storedBackground = prefGet(BACKGROUND_KEY)
const background = ref(BACKGROUND_VALUES.includes(storedBackground) ? storedBackground : 'theme')
const NEAR_KEY = 'viewer3dNearClip'
const storedNear = Number(prefGet(NEAR_KEY))
const nearClip = ref(Number.isFinite(storedNear) && storedNear >= 0 && storedNear <= 1000 ? storedNear : 0)

// What colours the camera frustums (View ▸ Scene ▸ Camera Colour): plain, the
// photo's reprojection error, or its observations (core/eval/cameraColour.js).
const CAMERA_COLOUR_KEY = 'viewer3dCameraColour'
const storedCameraColour = prefGet(CAMERA_COLOUR_KEY)
const cameraColour = ref(CAMERA_COLOUR_MODES.includes(storedCameraColour) ? storedCameraColour : 'plain')

// Point-cloud dot size (px, no size attenuation) and the multiplier on the auto
// camera-frustum size. Set from the ribbon's View ▸ Scene steppers.
const POINT_SIZE_KEY = 'viewer3dPointSize'
const CAMERA_SCALE_KEY = 'viewer3dCameraScale'
function readNumber(key, min, max, fallback) {
  try {
    const raw = prefGet(key)
    if (raw == null) return fallback
    const v = Number(raw)
    return Number.isFinite(v) && v >= min && v <= max ? v : fallback
  } catch {
    return fallback
  }
}
function writeValue(key, v) {
  try {
    prefSet(key, String(v))
  } catch {
    /* private mode: session only */
  }
}
const pointSize = ref(readNumber(POINT_SIZE_KEY, 1, 8, 3))
// Level-of-detail clouds (plan-lod): at most this many million points drawn at once.
const POINT_BUDGET_KEY = 'viewer3dPointBudget'
const pointBudget = ref(readNumber(POINT_BUDGET_KEY, 1, 30, 5))
const cameraScale = ref(readNumber(CAMERA_SCALE_KEY, 0.2, 3, 1))
// The turntable's speed (View ▸ Present ▸ Turntable), set in its toolbox.
const TURNTABLE_KEY = 'viewer3dTurntableSeconds'
const { minSecondsPerTurn: TURN_MIN, maxSecondsPerTurn: TURN_MAX } = TURNTABLE_TUNING
const turntableSeconds = ref(readNumber(TURNTABLE_KEY, TURN_MIN, TURN_MAX, TURNTABLE_DEFAULTS.secondsPerTurn))

export function useViewerSettings() {
  function setGridZ(v) {
    if (!GRID_Z_VALUES.includes(v)) return
    gridZ.value = v
    prefSet(GRID_Z_KEY, v)
  }
  function setBackground(v) {
    if (!BACKGROUND_VALUES.includes(v)) return
    background.value = v
    prefSet(BACKGROUND_KEY, v)
  }
  function setNearClip(value) {
    const number = Number(value)
    if (!Number.isFinite(number) || number < 0 || number > 1000) return
    nearClip.value = number === 0 ? 0 : Math.max(0.000001, number)
    prefSet(NEAR_KEY, String(nearClip.value))
  }
  function setPointSize(value) {
    const v = Number(value)
    if (!Number.isFinite(v) || v < 1 || v > 8) return
    pointSize.value = v
    writeValue(POINT_SIZE_KEY, v)
  }
  function setPointBudget(value) {
    const v = Number(value)
    if (!Number.isFinite(v) || v < 1 || v > 30) return
    pointBudget.value = v
    writeValue(POINT_BUDGET_KEY, v)
  }
  function setCameraScale(value) {
    const v = Number(value)
    if (!Number.isFinite(v) || v < 0.2 || v > 3) return
    cameraScale.value = v
    writeValue(CAMERA_SCALE_KEY, v)
  }
  function setCameraColour(mode) {
    if (!CAMERA_COLOUR_MODES.includes(mode)) return
    cameraColour.value = mode
    prefSet(CAMERA_COLOUR_KEY, mode)
  }
  function setTurntableSeconds(value) {
    const v = Number(value)
    if (!Number.isFinite(v) || v < TURN_MIN || v > TURN_MAX) return
    turntableSeconds.value = v
    writeValue(TURNTABLE_KEY, v)
  }
  return {
    gridZ,
    setGridZ,
    background,
    setBackground,
    nearClip,
    setNearClip,
    pointSize,
    setPointSize,
    cameraScale,
    setCameraScale,
    cameraColour,
    setCameraColour,
    pointBudget,
    setPointBudget,
    turntableSeconds,
    setTurntableSeconds,
  }
}
