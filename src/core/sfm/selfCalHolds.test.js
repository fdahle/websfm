// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { selfCalHolds, fixedHoldBits, holdTermNames } from './selfCalHolds.js'
import { HOLD_BIT, HOLD_LENS } from './reconstruction.js'

// Cameras a0…a(n−1) on sensor A, b0… on sensor B; `obs` observations per camera.
function solve({ a = 30, b = 30, obs = 2000, fixedA = [], fixedB = [] } = {}) {
  const uuidList = [...Array.from({ length: a }, (_, i) => `a${i}`), ...Array.from({ length: b }, (_, i) => `b${i}`)]
  const sensors = {
    a: { id: 'A', label: 'Camera A', fixed: fixedA },
    b: { id: 'B', label: 'Camera B', fixed: fixedB },
  }
  return {
    uuidList,
    groupOf: (u) => (u[0] === 'a' ? 0 : 1),
    sensorOf: (u) => sensors[u[0]],
    obsCamIdx: uuidList.flatMap((_, ci) => Array(obs).fill(ci)),
  }
}

describe('selfCalHolds', () => {
  it('holds nothing when nothing is fixed and one camera solves alone', () => {
    const s = solve({ b: 0 })
    expect(selfCalHolds({ ...s, mode: 'f,cxcy,k1,k2,k3', staged: true }).holdOfCam).toBeNull()
  })

  it("holds a sensor's Fixed terms for its cameras only", () => {
    const s = solve({ fixedB: ['focal', 'k1'] })
    const { holdOfCam, groups } = selfCalHolds({ ...s, mode: 'f,k1' })
    expect(holdOfCam[0]).toBe(0)
    expect(holdOfCam.at(-1)).toBe(HOLD_BIT.f | HOLD_BIT.k1)
    expect(groups).toHaveLength(1)
    expect(holdTermNames(groups[0].held)).toBe('focal, k1')
  })

  it('holds only terms the solve frees', () => {
    const s = solve({ fixedB: ['k3', 'cx'] })
    const { holdOfCam } = selfCalHolds({ ...s, mode: 'f,k1' })
    expect(holdOfCam).toBeNull()
  })

  it('keeps a calibrated sensor while the other self-calibrates', () => {
    const s = solve()
    const { holdOfCam } = selfCalHolds({ ...s, mode: 'f,cxcy,p,k1,k2,k3', keptSensorIds: new Set(['A']) })
    expect(holdOfCam[0] & HOLD_LENS).toBe(HOLD_LENS & ~(HOLD_BIT.k4 | HOLD_BIT.b1 | HOLD_BIT.b2))
    expect(holdOfCam.at(-1)).toBe(0)
  })

  it('holds the frame terms b1, b2 of a calibrated sensor when the solve frees them', () => {
    const s = solve()
    const { holdOfCam } = selfCalHolds({ ...s, mode: 'f,cxcy,k1,k2,k3,p,b1,b2', keptSensorIds: new Set(['A']) })
    expect(holdOfCam[0] & HOLD_BIT.b1).toBe(HOLD_BIT.b1)
    expect(holdOfCam[0] & HOLD_BIT.b2).toBe(HOLD_BIT.b2)
    expect(holdOfCam.at(-1)).toBe(0)
  })

  it('holds b1 or b2 alone when ticked Fixed', () => {
    const s = solve({ fixedB: ['b2'] })
    const { holdOfCam, groups } = selfCalHolds({ ...s, mode: 'f,cxcy,k1,k2,k3,p,b1,b2' })
    expect(holdOfCam.at(-1)).toBe(HOLD_BIT.b2)
    expect(holdTermNames(groups.find((g) => g.held).held)).toBe('b2')
  })

  it("gates a small second camera on its own photos, not the main camera's", () => {
    // 200 photos of A free k3; 5 photos of B do not earn even k2.
    const s = solve({ a: 200, b: 5, obs: 500 })
    const { holdOfCam } = selfCalHolds({ ...s, mode: 'f,cxcy,p,k1,k2,k3', staged: true })
    expect(holdOfCam[0]).toBe(0)
    const b = holdOfCam.at(-1)
    expect(b & HOLD_BIT.f).toBe(0)
    expect(b & HOLD_BIT.k1).toBe(0)
    expect(b & (HOLD_BIT.k2 | HOLD_BIT.k3 | HOLD_BIT.cx | HOLD_BIT.cy | HOLD_BIT.p1 | HOLD_BIT.p2)).toBe(
      HOLD_BIT.k2 | HOLD_BIT.k3 | HOLD_BIT.cx | HOLD_BIT.cy | HOLD_BIT.p1 | HOLD_BIT.p2,
    )
  })

  it("holds a one-photo camera's lens but not its focal", () => {
    const s = solve({ b: 1 })
    const { holdOfCam } = selfCalHolds({ ...s, mode: 'f,k1' })
    expect(holdOfCam.at(-1)).toBe(HOLD_BIT.k1)
  })

  it('maps the Sensors table fields to hold bits', () => {
    expect(fixedHoldBits(['focal', 'cy', 'p2', 'k6'])).toBe(HOLD_BIT.f | HOLD_BIT.cy | HOLD_BIT.p2)
  })
})
