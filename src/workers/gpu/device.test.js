// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, vi } from 'vitest'

// A fake WebGPU: each device can be lost by hand, with the reason the browser gives.
function fakeGpu() {
  const devices = []
  const gpu = {
    requestAdapter: async () => ({
      limits: {},
      info: {},
      requestDevice: async () => {
        let lose
        const device = { limits: {}, lost: new Promise((r) => (lose = r)) }
        device.lose = (reason, message) => lose({ reason, message })
        devices.push(device)
        return device
      },
    }),
  }
  return { gpu, devices }
}

describe('lossDetail', () => {
  let device, fake
  beforeEach(async () => {
    vi.resetModules()
    fake = fakeGpu()
    vi.stubGlobal('navigator', { gpu: fake.gpu })
    device = await import('./device.js')
  })

  it('is empty while no device was lost', async () => {
    await device.ensureDevice()
    expect(device.lossDetail()).toBe('')
  })

  it("names the browser's reason once the device is lost", async () => {
    await device.ensureDevice()
    const soon = device.lossDetailSoon(1000)
    fake.devices[0].lose('unknown', 'GPU process crashed')
    expect(await soon).toBe('; device lost (unknown: GPU process crashed)')
  })

  it('keeps no reason for a device the app destroyed itself', async () => {
    await device.ensureDevice()
    fake.devices[0].lose('destroyed', '')
    await Promise.resolve()
    expect(await device.lossDetailSoon(10)).toBe('')
  })

  it('forgets the reason when a new device is acquired', async () => {
    await device.ensureDevice()
    fake.devices[0].lose('unknown', 'GPU process crashed')
    await device.lossDetailSoon(1000)
    await device.ensureDevice()
    expect(device.lossDetail()).toBe('')
  })
})

describe('a failed acquisition', () => {
  it('is tried again after a while, not on every call', async () => {
    vi.resetModules()
    const fake = fakeGpu()
    let adapters = 0
    const working = fake.gpu.requestAdapter
    let gone = true // the GPU process restarting: no adapter for now
    vi.stubGlobal('navigator', {
      gpu: { requestAdapter: async () => (adapters++, gone ? null : working()) },
    })
    const device = await import('./device.js')
    let t = 1_000_000
    const now = () => t
    expect(await device.ensureDevice({ now })).toBeNull()
    t += 5_000
    expect(await device.ensureDevice({ now })).toBeNull()
    expect(adapters).toBe(1) // within the pause: the failure stands
    gone = false
    t += 30_000
    expect(await device.ensureDevice({ now })).toMatchObject({ device: fake.devices[0] })
    expect(adapters).toBe(2)
    await device.ensureDevice({ now })
    expect(adapters).toBe(2) // a device in hand is kept
  })
})
