// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { outputEffect as effect } from './output.js'
import { renderAll } from '../i18n/index.js'

// In English, as the dialog shows it.
const outputEffect = (...a) => renderAll(effect(...a))

describe('outputEffect', () => {
  it('is inactive for the first product of its kind', () => {
    expect(outputEffect(false, { main: null, replaceable: false, newName: 'DEM' }, 'dem')).toEqual({
      effect: 'The first DEM: "DEM"',
      inactive: true,
      short: 'first',
    })
  })

  it('adds beside the main one by default', () => {
    const plan = { main: 'DEM', replaceable: true, newName: 'DEM 2' }
    expect(outputEffect(false, plan, 'dem').effect).toBe('Adds "DEM 2" as the main DEM; "DEM" stays')
  })

  it('replaces the main one when asked and allowed', () => {
    const plan = { main: 'Dense cloud', replaceable: true, newName: 'Dense cloud 2' }
    expect(outputEffect(true, plan, 'dense').effect).toBe(
      'Replaces "Dense cloud"; products built on it are kept, marked outdated',
    )
  })

  it('never replaces an imported or derived main one', () => {
    const plan = { main: 'Survey', replaceable: false, newName: 'Dense cloud' }
    expect(outputEffect(true, plan, 'dense').effect).toBe(
      '"Survey" is not one the pipeline built, so it stays: adds "Dense cloud" as the main dense cloud',
    )
  })
})
