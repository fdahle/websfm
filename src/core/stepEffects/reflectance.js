// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Products ▸ Reflectance map does to this project
// (ReflectanceMapModal.vue). Each line is a message (core/i18n); its words are in
// core/i18n/<lang>/reflectance.js.
import { msg } from '../i18n/msg.js'
import { resolveCalibration } from '../products/reflectanceMap.js'

const MODE = { 'panel+dls': 'panelDls', 'panel': 'panel', 'dls': 'dls', 'radiance': 'radiance' }

// project: { rig: { label, bands, captures, panelCaptures, dls (some photo has a sun-sensor
// reading), thermal (it has a thermal band) } | null, dem: { width, height, gsd, unit } | null }
export function reflectanceEffects(s, { rig = null, dem = null } = {}) {
  if (!rig) return { calibration: msg('reflectance.effect.noRig'), grid: '' }
  const mode = resolveCalibration(s.calibration, { havePanel: rig.panelCaptures > 0, haveDls: !!rig.dls })
  let calibration = msg(`reflectance.effect.mode.${MODE[mode]}`)
  if (mode.startsWith('panel') && rig.panelCaptures)
    calibration = msg('reflectance.effect.panels', { n: rig.panelCaptures, text: calibration })
  else if (s.calibration === 'auto') calibration = msg('reflectance.effect.auto', { text: calibration })
  if ((s.calibration === 'panel' || s.calibration === 'panel+dls') && !rig.panelCaptures)
    calibration = msg('reflectance.effect.noPanel', { text: calibration })
  else if ((s.calibration === 'dls' || s.calibration === 'panel+dls') && !rig.dls)
    calibration = msg('reflectance.effect.noDls', { text: calibration })
  if (rig.thermal) calibration = msg('reflectance.effect.thermal', { text: calibration })

  const bands = rig.bands
  let grid
  if (!dem) grid = msg('reflectance.effect.noDem')
  else if (!(s.gsd > 0)) grid = msg('reflectance.effect.autoGrid', { bands })
  else {
    const w = Math.max(1, Math.round((dem.width * dem.gsd) / s.gsd)),
      h = Math.max(1, Math.round((dem.height * dem.gsd) / s.gsd))
    const unit = dem.unit === 'model' ? msg('reflectance.unit.model') : dem.unit ? dem.unit : msg('common.units')
    grid = msg('reflectance.effect.grid', {
      w,
      h,
      cell: msg('common.length', { v: s.gsd, unit }),
      bands,
      mb: Math.round((w * h * bands * 4) / 2 ** 20),
    })
  }
  return { calibration, grid }
}
