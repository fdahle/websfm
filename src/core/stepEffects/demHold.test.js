// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { demHoldEffects as effects, offersDemHold } from './demHold.js'
import { renderAll } from '../i18n/index.js'

const demHoldEffects = (s, p) => renderAll(effects(s, p))

describe('demHoldEffects', () => {
  const project = { referenceName: 'Copernicus', referenceSigma: 2.4, gcps: 0, poses: 54, hasMatches: true }
  it('says what is held, how firmly, and in whose frame', () => {
    const e = demHoldEffects({ sigma: 2.4 }, project)
    expect(e.reference).toMatch(/held to the height of "Copernicus" there, ±\s2.4\sm, its declared vertical accuracy/)
    expect(e.reference).toMatch(
      /the 54 camera positions place the model on it, its height set between them and the DEM/,
    )
    expect(e.stable).toMatch(/anywhere on "Copernicus"/)
    expect(e.blocked).toBe('')
    expect(effects({ sigma: 2.4 }, project).blocked).toBeNull()
    const withGcps = demHoldEffects({ sigma: 1 }, { ...project, gcps: 6 }).reference
    expect(withGcps).toMatch(
      /±\s1\sm \(or the DEM’s own disagreement with the photos, where larger\), along.*the 6 GCPs place the model on it\.$/,
    )
    expect(demHoldEffects({ sigma: 2 }, { ...project, referenceSigma: null }).reference).toMatch(
      /declares no vertical accuracy/,
    )
    expect(demHoldEffects({ sigma: 2 }, { ...project, stableName: 'Rock' }).stable).toMatch(/inside "Rock"/)
  })
  it('says why it cannot run', () => {
    expect(demHoldEffects({ sigma: 2 }, { ...project, geographic: true }).blocked).toMatch(/degrees/)
    expect(demHoldEffects({ sigma: 2 }, { ...project, hasMatches: false }).blocked).toMatch(/Match features/)
    expect(demHoldEffects({ sigma: 2 }, { ...project, poses: 2 }).blocked).toMatch(/three or more/)
    expect(demHoldEffects({ sigma: 2 }, { ...project, referenceName: null }).blocked).toMatch(/Import a reference/)
    expect(demHoldEffects({ sigma: 0 }, project).blocked).toMatch(/above 0/)
  })
})

describe('offersDemHold', () => {
  const at = (sigma, n = 5) =>
    Array.from({ length: n }, () => ({ accuracyX: sigma, accuracyY: sigma, accuracyZ: sigma }))
  it('offers it to a model placed by loose camera positions alone', () => {
    expect(offersDemHold({ method: 'poses', poses: at(5) })).toBe(true)
    expect(offersDemHold({ method: 'poses', poses: at(undefined) })).toBe(true) // no accuracy given
    expect(offersDemHold({ method: 'poses', poses: at(0.03) })).toBe(false) // RTK
    expect(offersDemHold({ method: 'gcps', poses: at(5) })).toBe(false)
    expect(offersDemHold({ method: 'dem-hold', poses: at(5) })).toBe(false)
    expect(offersDemHold()).toBe(false)
  })
  it('reads the accuracies in the unit of the CRS', () => {
    // 0.2 ft is 6 cm: RTK; 0.2 m is not.
    expect(offersDemHold({ method: 'poses', poses: at(0.2), unitsPerMetre: 1 / 0.3048 })).toBe(false)
    expect(offersDemHold({ method: 'poses', poses: at(0.2) })).toBe(true)
  })
})
