// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { alignIcpEffects as effects, alignIcpShorts as shorts } from './alignIcp.js'
import { ICP_DEFAULTS } from '../defaults.user.js'
import { SHORT_MAX } from './format.js'
import { renderAll } from '../i18n/index.js'

const alignIcpEffects = (s, project) => renderAll(effects(s, project))
const alignIcpShorts = (s, project) => renderAll(shorts(s, project))

describe('alignIcpEffects', () => {
  it('words the pairing radius and the solver', () => {
    const e = alignIcpEffects(ICP_DEFAULTS, { sourceName: 'A', autoRadius: 0.42, unit: 'model units', planar: true })
    expect(e.pair).toMatch(/^50,000 points of “A” .* within 0\.42 model units \(auto\); farther pairs are ignored\.$/)
    expect(e.solve).toMatch(/^Rotation and translation are solved point-to-plane, up to 100 iterations/)
    const s = { ...ICP_DEFAULTS, maxDistance: 2, estimateScale: true }
    expect(alignIcpEffects(s, { unit: 'm' }).pair).toMatch(/within 2 m;/)
    expect(alignIcpEffects(s).solve).toMatch(
      /^Rotation, translation and scale are solved point-to-plane \(the reference’s normals estimated/,
    )
    expect(alignIcpEffects({ ...s, pointToPlane: false }).solve).toMatch(/and scale are solved point-to-point/)
    expect(alignIcpEffects(ICP_DEFAULTS).pair).toMatch(/within ten point spacings \(auto\)/)
  })

  it('says a streamed source is aligned on a sample and moved whole', () => {
    const e = alignIcpEffects(ICP_DEFAULTS, { sourceName: 'Survey', streamedPoints: 51_000_000 })
    expect(e.pair).toMatch(/from a sample of up to 2,000,000 of its points, and all 51,000,000 move/)
    expect(alignIcpEffects(ICP_DEFAULTS).pair).not.toMatch(/streamed/)
  })

  it('keeps the short facts short', () => {
    const s = { ...ICP_DEFAULTS, maxDistance: 0.125, estimateScale: true, sampleCount: 1_000_000 }
    const sh = alignIcpShorts(s, { unit: 'model units' })
    expect(sh.pair).toBe('1,000,000 pts · ≤ 0.125 model units')
    expect(sh.solve).toBe('point-to-plane + scale · ≤ 100 it')
    expect(alignIcpShorts(ICP_DEFAULTS).pair).toBe('50,000 pts')
    for (const v of Object.values(sh)) expect(v.length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
