// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import * as G from './georeference.js'
import { render, renderAll } from '../i18n/index.js'

// The messages as English, as the dialog shows them (null stays empty).
const georeferenceReasons = (p) => renderAll(G.georeferenceReasons(p))
const georeferenceMethods = (p) =>
  G.georeferenceMethods(p).map((c) => ({ ...c, ...renderAll({ label: c.label, blurb: c.blurb, reason: c.reason }) }))
const georeferenceSource = (p) => renderAll(G.georeferenceSource(p))
const georeferenceFitEffect = (mode, p) => render(G.georeferenceFitEffect(mode, p))

const ready = { hasMatches: true, gcps: 5, poses: 40, adjustReady: true, transformReady: true }

describe('georeferenceReasons', () => {
  it('lets every method run with enough control', () => {
    expect(georeferenceReasons(ready)).toEqual({ adjust: '', dem: '', transform: '' })
    expect(G.georeferenceReasons(ready)).toEqual({ adjust: null, dem: null, transform: null })
  })
  it('says why each method cannot run', () => {
    const deg = georeferenceReasons({ ...ready, geographic: true })
    expect(deg.adjust).toMatch(/degrees/)
    expect(deg.dem).toMatch(/degrees/)
    expect(deg.transform).toMatch(/degrees/)
    const unmatched = georeferenceReasons({ ...ready, hasMatches: false })
    expect(unmatched.adjust).toMatch(/Match features/)
    expect(unmatched.dem).toMatch(/Match features/)
    expect(unmatched.transform).toBe('')
    expect(georeferenceReasons({ ...ready, adjustReady: false }).adjust).toMatch(/two aligned photos\.$/)
    // It names what the first point that cannot be used lacks.
    const notReady = [
      { name: 'GCP 1', needs: ['z', 'accuracy'], marks: 2 },
      { name: 'GCP 2', needs: ['marks'], marks: 1 },
    ]
    expect(georeferenceReasons({ ...ready, adjustReady: false, notReady }).adjust).toMatch(
      /two aligned photos\. “GCP 1”: no Z and no accuracy \(σ\) \(1 more not ready\)\.$/,
    )
    expect(georeferenceReasons({ ...ready, gcps: 2, poses: 2 }).dem).toMatch(/three or more/)
    expect(georeferenceReasons({ ...ready, transformReady: false }).transform).toMatch(/sparse model/)
  })
})

describe('georeferenceMethods', () => {
  it('disables a card with its reason as the tooltip', () => {
    const cards = georeferenceMethods({ ...ready, adjustReady: false })
    expect(cards.map((c) => c.id)).toEqual(['adjust', 'dem', 'transform'])
    expect(cards[0]).toMatchObject({ disabled: true, reason: expect.stringMatching(/GCPs/) })
    expect(cards[2]).toMatchObject({ disabled: false, reason: '' })
    expect(cards[0].label).toBe('Adjust with GCPs')
  })
})

describe('georeferenceSource', () => {
  it('reads out the CRS and the control', () => {
    expect(georeferenceSource({ crs: 'EPSG:32632', crsName: 'UTM zone 32N (WGS 84)', gcps: 1, poses: 42 })).toEqual({
      crs: 'EPSG:32632 · UTM zone 32N (WGS 84)',
      control: '1 GCP ready · 42 camera positions',
    })
    expect(georeferenceSource({ crs: 'EPSG:9999', crsName: 'EPSG:9999' }).crs).toBe('EPSG:9999')
    expect(georeferenceSource().crs).toBe('Not set')
  })
})

describe('georeferenceFitEffect', () => {
  it('says what moves and what is fitted', () => {
    expect(georeferenceFitEffect('adjust', { crs: 'EPSG:32632', gcps: 5 })).toMatch(
      /rebuilds the model with 5 GCPs held .* fitted into EPSG:32632/,
    )
    expect(georeferenceFitEffect('transform', { crs: 'EPSG:32632', adjustReady: true })).toMatch(
      /fitted to the GCPs\. Cameras and points keep their shape/,
    )
    expect(georeferenceFitEffect('transform', { adjustReady: false })).toMatch(/the project CRS, fitted to the aligned/)
  })
})
