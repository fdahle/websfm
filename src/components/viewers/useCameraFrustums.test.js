// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { useCameraFrustums, LINE_VERTS, QUAD_VERTS, PAGE_PX, slotPxFor } from './useCameraFrustums.js'

// Nadir cameras on a line along x, 10 m apart at 100 m: t = −R·C.
const NADIR = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
]
function camera(i) {
  const C = [i * 10, 0, 100]
  const t = [0, 1, 2].map((r) => -(NADIR[r][0] * C[0] + NADIR[r][1] * C[1] + NADIR[r][2] * C[2]))
  return [`cam-${i}`, { R: NADIR, t, K: { fx: 1000, fy: 1000, cx: 500, cy: 500 } }]
}
const cameras = (n) => new Map(Array.from({ length: n }, (_, i) => camera(i)))

function frustums() {
  const requestRender = vi.fn()
  const f = useCameraFrustums({ view: { unmounted: false, scene: {} }, images: () => [], requestRender })
  return { f, requestRender }
}
// A ray straight down onto the ground point (x, y), from above the cameras.
function rayDown(x, y) {
  return new THREE.Raycaster(new THREE.Vector3(x, y, 1000), new THREE.Vector3(0, 0, -1))
}

describe('useCameraFrustums', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('draws every camera in one line object and one quad mesh per atlas page', () => {
    const { f } = frustums()
    f.setCameras(cameras(300))
    const lines = f.frustumGroup.children.filter((c) => c.isLineSegments)
    const quads = f.frustumGroup.children.filter((c) => c.isMesh)
    expect(lines).toHaveLength(1)
    expect(lines[0].geometry.attributes.position.count).toBe(300 * LINE_VERTS)
    // 128 px slots: 256 to a 2,048 px page, so 300 cameras take two pages.
    expect(slotPxFor(300)).toBe(128)
    expect((PAGE_PX / slotPxFor(300)) ** 2).toBe(256)
    expect(quads).toHaveLength(2)
    expect(quads.reduce((s, q) => s + q.geometry.attributes.position.count, 0)).toBe(300 * QUAD_VERTS)
    // Thousands of cameras get smaller slots, so a few pages still hold them.
    expect(slotPxFor(5000)).toBe(64)
  })

  it('picks the camera whose glyph is under the ray, on any page', () => {
    const { f } = frustums()
    f.setCameras(cameras(300))
    f.frustumGroup.updateMatrixWorld()
    expect(f.cameraUnder(rayDown(30, 0))?.uuid).toBe('cam-3')
    expect(f.cameraUnder(rayDown(2900, 0))?.uuid).toBe('cam-290') // the second page
    expect(f.cameraUnder(rayDown(35, 0))).toBeNull() // between two glyphs
  })

  it('never hits a hidden glyph, and shows it again', () => {
    const { f } = frustums()
    f.setCameras(cameras(10))
    f.hideCamera('cam-3')
    expect(f.cameraUnder(rayDown(30, 0))).toBeNull()
    f.hideCamera(null)
    expect(f.cameraUnder(rayDown(30, 0))?.uuid).toBe('cam-3')
    f.showOnlyCameras(new Set(['cam-1']))
    expect(f.cameraUnder(rayDown(30, 0))).toBeNull()
    expect(f.cameraUnder(rayDown(10, 0))?.uuid).toBe('cam-1')
  })

  it('colours each camera’s edges, and back to the plain colour', () => {
    const { f } = frustums()
    f.setCameras(cameras(3))
    const colour = () => f.frustumGroup.children.find((c) => c.isLineSegments).geometry.attributes.color
    const at = (cam) => new THREE.Color().fromArray(colour().array, cam * LINE_VERTS * 3).getHex()
    expect(at(1)).toBe(0xff8844)
    f.setCameraColours(new Map([['cam-1', 0x2266cc]]))
    expect(at(1)).toBe(0x2266cc)
    expect(at(0)).toBe(0xff8844)
    f.setCameraColours(null)
    expect(at(1)).toBe(0xff8844)
  })

  it('puts the frustum apex at the camera centre and the quad below it, a nadir camera looking down', () => {
    const { f } = frustums()
    f.setCameras(cameras(1))
    const lp = f.frustumGroup.children.find((c) => c.isLineSegments).geometry.attributes.position
    expect([lp.getX(0), lp.getY(0), lp.getZ(0)]).toEqual([0, 0, 100])
    const qp = f.frustumGroup.children.find((c) => c.isMesh).geometry.attributes.position
    for (let v = 0; v < QUAD_VERTS; v++) expect(qp.getZ(v)).toBeLessThan(100)
    expect(f.cameraCentre('cam-0').toArray()).toEqual([0, 0, 100])
  })
})
