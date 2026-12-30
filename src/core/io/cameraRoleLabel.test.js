// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cameraRoleLabel } from './cameraRoleLabel.js'
import { POSE_ROLES } from './pose.js'
import { SENSOR_ROLES } from './sensor.js'
import { render } from '../i18n/index.js'
import en from '../i18n/en/importCameras.js'
import de from '../i18n/de/importCameras.js'

// A pose's x, y and z are named by the source CRS's axes in the dialog itself.
const ROLES = [...new Set([...POSE_ROLES.filter((r) => !['x', 'y', 'z'].includes(r)), ...SENSOR_ROLES])]

describe('cameraRoleLabel', () => {
  it('words every pose and sensor role in English and German, with no key showing', () => {
    for (const id of ROLES) {
      for (const lang of ['en', 'de']) {
        const text = render(cameraRoleLabel(id), lang)
        expect(text, `${id} in ${lang}`).not.toMatch(/importCameras\.|fiducialDetect\.|\{/)
        expect(text.length, `${id} in ${lang}`).toBeGreaterThan(0)
      }
    }
  })

  it('has German for every kind of column the English names', () => {
    expect(Object.keys(de.role).sort()).toEqual(Object.keys(en.role).sort())
  })

  it('names the axis, the coefficient and the fiducial position', () => {
    expect(render(cameraRoleLabel('accuracyOmega'))).toBe('Omega accuracy (σ)')
    expect(render(cameraRoleLabel('k3'))).toBe('Distortion k3')
    expect(render(cameraRoleLabel('fid:corner-tl:y'))).toBe('Fiducial Y (mm): Top-left corner')
    expect(render(cameraRoleLabel('fid:side-left:x'), 'de')).toBe('Fiducial X (mm): Linker Rand')
  })
})
