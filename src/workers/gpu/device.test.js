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
