import { describe, expect, it } from 'vitest'
import { controlNote } from './bundleSession.js'

// The control a solve weighed less: a DEM-held solve lists its held tie points first
// among the anchors and its GCPs after them, and the line must not call a held tie point
// a GCP (nor send the user to the GCP table for it).
describe('controlNote', () => {
  const name = (ci) => `IMG_${ci}`

  it('names held tie points as such, at info, when they alone were weighed less', () => {
    const { line, level } = controlNote(
      'DEM-held bundle adjustment',
      { delta: 3, anchors: [0, 4, 7], priors: [] },
      10,
      name,
    )
    expect(level).toBe('info')
    expect(line).toContain('3 tie points held to the DEM weighed less')
    expect(line).not.toContain('GCP')
    expect(line).toContain('reference DEM')
  })

  it('counts the anchors past the held tie points as GCPs, with a warning', () => {
    const { line, level } = controlNote(
      'DEM-held bundle adjustment',
      { delta: 3, anchors: [2, 10, 11], priors: [] },
      10,
      name,
    )
    expect(level).toBe('warn')
    expect(line).toContain('2 GCPs and 1 tie point held to the DEM weighed less')
    expect(line).toContain('Check them for a wrong value')
  })

  it('names the camera positions, and calls every anchor a GCP outside a DEM hold', () => {
    const { line, level } = controlNote(
      'GCP-anchored bundle adjustment',
      { delta: 4.25, anchors: [0], priors: [3, 5] },
      0,
      name,
    )
    expect(level).toBe('warn')
    expect(line).toBe(
      "GCP-anchored bundle adjustment: 2 camera positions (IMG_3, IMG_5) and 1 GCP weighed less: their residual is past 4.3 σ, far beyond the others'. Check them for a wrong value (Quality Report ▸ GCP and pose tables)",
    )
  })

  it('is a record at info when the control check tests them after the solve', () => {
    const { line, level } = controlNote(
      'camera-prior bundle adjustment',
      { delta: 5.7, anchors: [], priors: [9] },
      0,
      name,
      { checked: true },
    )
    expect(level).toBe('info')
    expect(line).toContain('1 camera position (IMG_9) weighed less')
    expect(line).toContain('The control check after the solve tests them')
  })
})
