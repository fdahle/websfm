// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { dialogChoices } from './dialogChoices.js'
import { DIALOG_SETTINGS } from './assistant/settingsDigest.js'

describe('dialogChoices', () => {
  it("offers each dialog's default among its own options", () => {
    for (const [op, { defaults }] of Object.entries(DIALOG_SETTINGS)) {
      for (const [key, options] of Object.entries(dialogChoices(op))) {
        const keys = Object.keys(defaults).filter((k) => k === key || k.endsWith(`.${key}`))
        for (const k of keys) {
          const v = defaults[k]
          if (v === null) continue
          const ok = Array.isArray(v) ? v.every((x) => options.includes(x)) : options.includes(v)
          expect(ok, `${op} ${k} = ${JSON.stringify(v)}`).toBe(true)
        }
      }
    }
  })

  it('takes the options of a dialog with a workflow block from it, and lists the others', () => {
    expect(dialogChoices('depth-maps').quality).toEqual(['low', 'medium', 'high', 'ultra'])
    expect(dialogChoices('reflectance-map').calibration).toContain('panel+dls')
    expect(dialogChoices('film-fiducials').family).toContain('right-angle')
    expect(dialogChoices('no-such-dialog')).toEqual({})
  })
})
