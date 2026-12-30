// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'

// A device lost mid-run: ensureDevice finds none when the next map asks.
vi.mock('./device.js', () => ({ ensureDevice: async () => null, lossDetail: () => '', lossDetailSoon: async () => '' }))

const { computeDepthMapGPU } = await import('./depthMapGpu.js')

describe('computeDepthMapGPU without a device', () => {
  it('throws, so the map falls back to the CPU instead of being skipped', async () => {
    const gray = new Uint8Array(16)
    const K = { fx: 4, fy: 4, cx: 2, cy: 2 }
    await expect(computeDepthMapGPU(gray, 4, 4, K, [{ gray, w: 4, h: 4, K }], {})).rejects.toThrow(/lost/)
  })
})
