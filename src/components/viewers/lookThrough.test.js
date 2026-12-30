// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { lookThroughView } from './lookThrough.js'

// A camera at C, turned by a rotation; t = −R·C.
function camAt(C, R) {
  const t = [0, 1, 2].map((i) => -(R[i][0] * C[0] + R[i][1] * C[1] + R[i][2] * C[2]))
  return { R, t }
}
// Looking down −Z (a nadir photo): x east, y south, z down.
const NADIR = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
]

describe('lookThroughView', () => {
  const K = { fx: 1000, fy: 1000, cx: 600, cy: 400 }
  const cam = { ...camAt([10, 20, 100], NADIR), K }

  it('stands at the camera centre, looks along its axis, with the photo’s top up', () => {
    const v = lookThroughView(cam, 1200, 800, { width: 1200, height: 800 }, { depth: 50 })
    expect(v.position.map((x) => +x.toFixed(9))).toEqual([10, 20, 100])
    expect(v.target.map((x) => +x.toFixed(9))).toEqual([10, 20, 50])
    expect(v.up).toEqual([-0, 1, -0]) // the photo's top is north
  })

  it('keeps the field of view when the photo fits, and puts it where the view projects it', () => {
    const view = { width: 1600, height: 900 }
    const v = lookThroughView(cam, 1200, 800, view, { fov: 60 })
    expect(v.fov).toBeCloseTo(60, 9)
    // A ground point seen at photo pixel (u, v) lands, through a three.js camera placed
    // as the function says, at the box's matching spot.
    const camera = new THREE.PerspectiveCamera(v.fov, view.width / view.height, 0.1, 1000)
    camera.position.fromArray(v.position)
    camera.up.fromArray(v.up)
    camera.lookAt(new THREE.Vector3(...v.target))
    camera.updateMatrixWorld()
    for (const [u, vv] of [
      [0, 0],
      [1200, 800],
      [300, 650],
    ]) {
      // The ray of pixel (u, vv) hits the ground (z = 0) at:
      const dx = (u - K.cx) / K.fx,
        dy = (vv - K.cy) / K.fy
      const ground = new THREE.Vector3(10 + dx * 100, 20 - dy * 100, 0)
      const ndc = ground.project(camera)
      const sx = ((ndc.x + 1) / 2) * view.width
      const sy = ((1 - ndc.y) / 2) * view.height
      expect(sx).toBeCloseTo(v.box.left + (u / 1200) * v.box.width, 6)
      expect(sy).toBeCloseTo(v.box.top + (vv / 800) * v.box.height, 6)
    }
  })

  it('widens the field for a photo that would not fit, with room to spare', () => {
    const wide = { ...cam, K: { fx: 300, fy: 300, cx: 600, cy: 400 } }
    const view = { width: 800, height: 800 }
    const v = lookThroughView(wide, 1200, 800, view, { fov: 60 })
    expect(v.fov).toBeGreaterThan(60)
    expect(v.box.left).toBeGreaterThan(0)
    expect(v.box.left + v.box.width).toBeLessThan(view.width)
    expect(v.box.top).toBeGreaterThan(0)
  })
})
