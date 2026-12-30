// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { depthMapEffects as effects, keepMapsEffect as keep } from './depthMaps.js'
import { DEPTHMAP_DEFAULTS } from '../defaults.user.js'
import { SHORT_MAX } from './format.js'
import { render, renderAll } from '../i18n/index.js'

// The English the dialog shows (each line is a message).
const depthMapEffects = (s, project) => renderAll(effects(s, project))
const keepMapsEffect = (s, project) => render(keep(s, project))

const project = { registered: 42, nativeLong: 6000 }

describe('depthMapEffects', () => {
  it('states the working resolution Quality gives, as the run resolves it', () => {
    const e = depthMapEffects(DEPTHMAP_DEFAULTS, project)
    expect(e.resolution.long).toMatch(/^42 depth maps, one per registered image, at up to 1,500 px/)
    expect(e.resolution.long).toMatch(/Medium: ¼ of the largest original, 6,000 px/)
    expect(e.resolution.long).toMatch(/up to 10 neighbours/)
    expect(depthMapEffects({ ...DEPTHMAP_DEFAULTS, maxDim: 2400 }, project).resolution.long).toMatch(
      /up to 2,400 px on the long side \(fixed here\)/,
    )
    expect(depthMapEffects(DEPTHMAP_DEFAULTS, { registered: 0 }).resolution.long).toMatch(
      /Build the sparse model first/,
    )
  })

  it('describes the window, the filters, and what turning a filter off means', () => {
    const e = depthMapEffects(DEPTHMAP_DEFAULTS, project)
    expect(e.patchMatch.long).toMatch(/^A 7×7 px correlation window; 5 propagation sweeps/)
    expect(e.speckle.long).toMatch(/more than 10 %/)
    expect(e.crossView.long).toMatch(/at least 2 other views \(auto for an aerial \/ mapping project\) agree on/)
    const obj = depthMapEffects(DEPTHMAP_DEFAULTS, { ...project, sceneType: 'object' })
    expect(obj.crossView.long).toMatch(/at least 1 other view \(auto for an object capture project\) agrees on/)
    expect(depthMapEffects({ ...DEPTHMAP_DEFAULTS, minConsistent: 3 }, project).crossView.long).toMatch(
      /at least 3 other views agree on/,
    )
    const off = depthMapEffects({ ...DEPTHMAP_DEFAULTS, speckleFilter: false, geomConsistency: false }, project)
    expect(off.speckle.long).toMatch(/^Off/)
    expect(off.crossView.long).toMatch(/^Off/)
  })

  it('names the view selection, auto resolved by the backend', () => {
    expect(depthMapEffects(DEPTHMAP_DEFAULTS, { ...project, gpu: true }).patchMatch.long).toMatch(
      /Full method \(auto, on the GPU\)/,
    )
    expect(depthMapEffects(DEPTHMAP_DEFAULTS, { ...project, gpu: false }).patchMatch.long).toMatch(
      /Fast method \(auto, without a GPU\)/,
    )
    expect(depthMapEffects({ ...DEPTHMAP_DEFAULTS, method: 'full' }, project).patchMatch.long).toMatch(
      /Full method: ACMH view selection/,
    )
  })
})

describe('the step chain', () => {
  it('gives each step a short fact for the chain', () => {
    const e = depthMapEffects(DEPTHMAP_DEFAULTS, { ...project, gpu: false })
    expect(Object.values(e).map((x) => x.short)).toEqual([
      '1,500 px · 10 views',
      '7×7 · 5 sweeps · Fast',
      'median 10 %',
      '≥ 2 views agree',
    ])
    const off = depthMapEffects({ ...DEPTHMAP_DEFAULTS, speckleFilter: false, geomConsistency: false }, project)
    expect([off.speckle.short, off.crossView.short]).toEqual(['off', 'off'])
    expect(depthMapEffects(DEPTHMAP_DEFAULTS, { registered: 0 }).resolution.short).toBe('no sparse model')
    for (const x of Object.values(e)) expect(x.short.length).toBeLessThanOrEqual(SHORT_MAX)
  })
})

describe('keepMapsEffect', () => {
  const on = { keepMaps: true }
  it('says how many maps are kept and computed', () => {
    expect(keepMapsEffect(on, { registered: 42, kept: 32 })).toBe(
      '32 of 42 depth maps are kept (camera and settings unchanged); 10 maps are computed, and the check across ' +
        'views runs over all of them.',
    )
    expect(keepMapsEffect(on, { registered: 42, kept: 42 })).toMatch(/^All 42 saved depth maps are kept/)
    expect(keepMapsEffect(on, { registered: 42, kept: 0 })).toMatch(/all 42 are computed\.$/)
    expect(keepMapsEffect({ keepMaps: false }, { registered: 42, kept: 32 })).toMatch(/^Off/)
  })
})

describe('in German', () => {
  it('words the effects and the short facts from the German catalogue', () => {
    const de = renderAll(effects(DEPTHMAP_DEFAULTS, { ...project, gpu: false }), 'de')
    expect(de.resolution.long).toMatch(/^42 Tiefenkarten, eine je orientiertem Bild, mit bis zu 1\.500 px/)
    expect(de.resolution.long).toMatch(/Mittel: ¼ des größten Originals, 6\.000 px/)
    expect(de.crossView.long).toMatch(/mindestens 2 andere Ansichten \(auto für ein Luftbild/)
    expect(Object.values(de).map((x) => x.short)).toEqual([
      '1.500 px · 10 Ansichten',
      '7×7 · 5 Durchläufe · Fast',
      'Median 10 %',
      '≥ 2 Ansichten stimmen zu',
    ])
    expect(render(keep({ keepMaps: true }, { registered: 42, kept: 32 }), 'de')).toMatch(
      /^32 von 42 Tiefenkarten werden behalten .*; 10 Karten werden gerechnet/,
    )
  })
})
