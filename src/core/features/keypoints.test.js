// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { Keypoints, KP_STRIDE, asKeypoints, keypointsFromObjects, fillNormalized } from './keypoints.js'

const list = [
  { x: 10.5, y: 20.25, nx: 0.1, ny: 0.2, scale: 3, response: 0.04, color: [255, 128, 0] },
  { x: 99, y: 1, scale: 1.5 },
]

describe('Keypoints', () => {
  it('packs objects into one typed array per field, in the on-disk layout', () => {
    const k = keypointsFromObjects(list)
    expect(k.length).toBe(2)
    expect(k.data).toBeInstanceOf(Float32Array)
    expect(k.data.length).toBe(2 * KP_STRIDE)
    expect([k.x(0), k.y(0), k.nx(0), k.ny(0), k.scale(0), k.response(0)]).toEqual([
      10.5,
      20.25,
      ...Float32Array.of(0.1, 0.2),
      3,
      Math.fround(0.04),
    ])
    // What a keypoint lacks is 0, and a colour once any has one (black for the others).
    expect([k.nx(1), k.ny(1), k.response(1)]).toEqual([0, 0, 0])
    expect(k.color(0)).toEqual([255, 128, 0])
    expect(k.color(1)).toEqual([0, 0, 0])
    expect(keypointsFromObjects([{ x: 1, y: 2 }]).color(0)).toBeNull()
  })

  it('reads an empty or missing list as no keypoints', () => {
    expect(keypointsFromObjects([]).length).toBe(0)
    expect(keypointsFromObjects(null).length).toBe(0)
    expect(new Keypoints().length).toBe(0)
  })

  it('rewraps a structured-cloned copy without copying, and passes a set through', () => {
    const k = keypointsFromObjects(list)
    expect(asKeypoints(k)).toBe(k)
    const cloned = structuredClone(k) // what a worker receives: a plain object
    expect(cloned).not.toBeInstanceOf(Keypoints)
    const back = asKeypoints(cloned)
    expect(back).toBeInstanceOf(Keypoints)
    expect(back.data).toBe(cloned.data)
    expect(back.x(1)).toBe(99)
    expect(back.color(0)).toEqual([255, 128, 0])
    expect(asKeypoints(list).y(0)).toBe(20.25)
  })
})

describe('fillNormalized', () => {
  it('fills the 0..1 position of keypoints that lack it, and keeps those that have it', () => {
    const k = fillNormalized(keypointsFromObjects(list), 200, 100)
    expect(k.nx(1)).toBeCloseTo(99 / 200, 6)
    expect(k.ny(1)).toBeCloseTo(1 / 100, 6)
    expect(k.nx(0)).toBeCloseTo(0.1, 6)
    expect(k.ny(0)).toBeCloseTo(0.2, 6)
  })

  it('does nothing without the image size', () => {
    const k = fillNormalized(keypointsFromObjects(list), 0, 100)
    expect([k.nx(1), k.ny(1)]).toEqual([0, 0])
  })
})
