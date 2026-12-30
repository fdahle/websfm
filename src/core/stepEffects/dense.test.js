// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { denseEffects as effects, denseShorts as shorts } from './dense.js'
import { renderAll } from '../i18n/index.js'
import { DENSE_FUSE_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const denseEffects = (s, project) => renderAll(effects(s, project))
const denseShorts = (s, project) => renderAll(shorts(s, project))

describe('denseEffects', () => {
  it("states Auto's thresholds as fusion picks them", () => {
    const e = denseEffects(DENSE_FUSE_DEFAULTS, { maps: 42 })
    expect(e.sample).toMatch(/^Every pixel of the 42 depth maps/)
    expect(e.agree).toMatch(/at least 2 other depth maps .* cost of 0\.8 or less \(Auto\)/)
    expect(denseEffects(DENSE_FUSE_DEFAULTS, { maps: 2 }).agree).toMatch(/at least 1 other depth map put/)
    expect(denseEffects({ ...DENSE_FUSE_DEFAULTS, step: 2 }, { maps: 42 }).sample).toMatch(/about 1 in 4/)
  })

  it('says what is off', () => {
    const off = denseEffects(
      { ...DENSE_FUSE_DEFAULTS, minTriAngleDeg: 0, maxIncidenceDeg: 90, removeIsolated: false },
      { maps: 42 },
    )
    expect(off.gates).toMatch(/^Off/)
    expect(off.isolated).toMatch(/^Off/)
    expect(denseEffects(DENSE_FUSE_DEFAULTS).sample).toMatch(/^Compute depth maps first/)
    expect(denseEffects(DENSE_FUSE_DEFAULTS).agree).toMatch(/at least 2 other depth maps \(1 when there are only two\)/)
  })

  it('says where a point sits, and what Auto chose by scene type', () => {
    const d = DENSE_FUSE_DEFAULTS
    expect(denseEffects(d, { maps: 42, sceneType: 'aerial' }).agree).toMatch(
      /mean depth of its own map and the agreeing ones.*\(Auto, an aerial \/ mapping project\)\.$/,
    )
    expect(denseEffects(d, { maps: 42, sceneType: 'object' }).agree).toMatch(
      /keeps its own depth map's depth \(Auto, an object capture project\)\.$/,
    )
    expect(denseEffects({ ...d, position: 'mean' }, { maps: 42, sceneType: 'object' }).agree).toMatch(/noise\.$/)
    expect(denseShorts(d, { maps: 42, sceneType: 'aerial' }).agree).toBe('≥ 2 views · 1 % · mean')
    expect(denseShorts(d, { maps: 42, sceneType: 'object' }).agree).toBe('≥ 2 views · 1 % · own depth')
  })

  it('words the sample step, the gates and their shorts in both languages', () => {
    const d = DENSE_FUSE_DEFAULTS
    expect(denseEffects({ ...d, step: 3 }, { maps: 1 }).sample).toBe(
      'Every 3rd pixel of the 1 depth map, across and down, is a candidate point (about 1 in 9).',
    )
    expect(denseShorts({ ...d, step: 2 }, { maps: 5 }).sample).toBe('every 2nd pixel')
    const both = { ...d, minTriAngleDeg: 2, maxIncidenceDeg: 80 }
    expect(denseEffects(both, { maps: 5 }).gates).toBe(
      "Points whose agreeing views are less than 2° apart are dropped, and so are points seen more than 80° off their surface's normal.",
    )
    expect(denseShorts(both, { maps: 5 }).gates).toBe('≥ 2° apart · ≤ 80° incidence')
    expect(denseShorts({ ...d, minTriAngleDeg: 0, maxIncidenceDeg: 90 }, { maps: 5 }).gates).toBe('off')
    const de = renderAll(effects({ ...d, step: 2 }, { maps: 42, sceneType: 'object' }), 'de')
    expect(de.sample).toBe(
      'Jedes 2. Pixel der 42 Tiefenkarten, quer und längs, ist ein Kandidatenpunkt (etwa 1 von 4).',
    )
    expect(de.agree).toMatch(/^Ein Punkt bleibt, wo mindestens 2 andere Tiefenkarten/)
    expect(renderAll(shorts(d, { maps: 42, sceneType: 'aerial' }), 'de').agree).toBe('≥ 2 Ansichten · 1 % · Mittel')
  })
})
