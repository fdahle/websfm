// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { forecastRunBytes, storageShortfall } from './storageForecast.js'
import { planeBytes } from './dense/depthMapCodec.js'

const GiB = 1024 ** 3

describe('forecastRunBytes', () => {
  it('counts a depth map at its working size, at least its saved planes', () => {
    const bytes = forecastRunBytes('depth', { sizes: [{ width: 6000, height: 4000 }], maxDim: 1500 })
    const p = planeBytes(1500, 1000)
    expect(bytes).toBeGreaterThanOrEqual(p.depth + p.cost + p.nrm + p.rgb)
    expect(bytes).toBeLessThan(2 * (p.depth + p.cost + p.nrm + p.rgb))
  })

  it('never scales a photo smaller than the working size up', () => {
    const small = forecastRunBytes('depth', { sizes: [{ width: 800, height: 600 }], maxDim: 1500 })
    expect(small).toBe(forecastRunBytes('depth', { sizes: [{ width: 800, height: 600 }], maxDim: 0 }))
  })

  it('grows with the photos, keypoints, maps and grid cells', () => {
    expect(forecastRunBytes('detect', { images: 200, maxKeypoints: 10000 })).toBe(
      2 * forecastRunBytes('detect', { images: 100, maxKeypoints: 10000 }),
    )
    const maps = [{ width: 1500, height: 1000, validPx: 1e6 }]
    expect(forecastRunBytes('dense', { maps, views: 2 })).toBe(2 * forecastRunBytes('dense', { maps, views: 4 }))
    expect(forecastRunBytes('dem', { width: 2000, height: 2000 })).toBeGreaterThan(
      forecastRunBytes('ortho', { width: 2000, height: 2000 }),
    )
  })

  it('says nothing for a step it does not know or an empty input', () => {
    expect(forecastRunBytes('mesh', {})).toBe(0)
    expect(forecastRunBytes('depth', {})).toBe(0)
  })
})

describe('storageShortfall', () => {
  it('is short when the forecast with its margin passes the free space', () => {
    const r = storageShortfall(4 * GiB, { usage: 6 * GiB, quota: 10 * GiB }, { margin: 1.25 })
    expect(r).toEqual({ short: true, needBytes: 5 * GiB, freeBytes: 4 * GiB })
    expect(storageShortfall(3 * GiB, { usage: 6 * GiB, quota: 10 * GiB }, { margin: 1.25 }).short).toBe(false)
  })

  it('never takes free space at the browser’s reporting cap for a limit', () => {
    const atCap = { usage: 1 * GiB, quota: 11 * GiB }
    expect(storageShortfall(50 * GiB, atCap, { capBytes: 9.5 * GiB }).short).toBe(false)
  })

  it('takes Firefox’s and Safari’s quota as the limit, at any size', () => {
    const tenFree = { usage: 1 * GiB, quota: 11 * GiB }
    expect(storageShortfall(50 * GiB, tenFree, { chromium: false }).short).toBe(true)
    expect(storageShortfall(50 * GiB, tenFree).short).toBe(false)
  })

  it('is never short without an estimate', () => {
    expect(storageShortfall(1e12, null).short).toBe(false)
    expect(storageShortfall(1e12, { usage: 1 }).short).toBe(false)
  })
})
