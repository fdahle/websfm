// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The rays of one tie point in the 3D view (Alt+click a point of a sparse model,
// view3d.rays; Viewer3D.vue): a line from the point to each camera that sees it,
// drawn over the model, and a toolbox with how many photos see it, which, and the
// widest angle between its rays (core/products/tieRays.js). Esc or the toolbox's ×
// hides them; a new model in the view does too.
import * as THREE from 'three'
import { onBeforeUnmount, ref } from 'vue'
import { pointCameras, widestRayAngle } from '../../core/products/tieRays.js'

const RAY_COLOUR = 0xffb020

// nearestPointAt(e, use): the viewer's pick (→ { layer, index } or null).
// cameraCentre(uuid): a camera's centre in the scene (THREE.Vector3) or null.
// imageName(uuid): the photo's name, or null.
export function useTieRays({ view, nearestPointAt, cameraCentre, imageName, requestRender }) {
  // { names: string[], cameras, angle } of the point shown, or null.
  const rays = ref(null)
  let object = null

  // A layer whose drawn points are the sparse model's points, one for one.
  const isSparse = (layer) =>
    layer.source?.kind === 'sparse' && layer.source.points?.vstart && layer.count === layer.source.points.length

  function clearObject() {
    if (!object) return
    view.scene?.remove(object)
    object.traverse((o) => {
      o.geometry?.dispose()
      o.material?.dispose()
    })
    object = null
  }

  // Alt+click at pointer event `e`: the rays of the tie point under it, or none.
  function showRaysAt(e) {
    const hit = nearestPointAt(e, (_id, layer) => isSparse(layer))
    if (!hit || !view.scene) {
      hideRays()
      return false
    }
    const { layer, index } = hit
    const attr = layer.object.geometry.getAttribute('position')
    const point = new THREE.Vector3().fromBufferAttribute(attr, index).applyMatrix4(layer.object.matrixWorld)
    const uuids = pointCameras(layer.source.points, index)
    const seen = uuids.map((uuid) => ({ uuid, centre: cameraCentre(uuid) })).filter((c) => c.centre)
    clearObject()
    // Relative to the point, so a survey-coordinate model keeps its precision in Float32.
    const pos = new Float32Array(seen.length * 6)
    seen.forEach(({ centre }, k) => {
      pos[k * 6 + 3] = centre.x - point.x
      pos[k * 6 + 4] = centre.y - point.y
      pos[k * 6 + 5] = centre.z - point.z
    })
    const lines = new THREE.BufferGeometry()
    lines.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const lineMat = new THREE.LineBasicMaterial({
      color: RAY_COLOUR,
      depthTest: false,
      transparent: true,
      opacity: 0.85,
    })
    const dot = new THREE.BufferGeometry()
    dot.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3))
    const dotMat = new THREE.PointsMaterial({
      color: RAY_COLOUR,
      size: 10,
      sizeAttenuation: false,
      depthTest: false,
      transparent: true,
    })
    object = new THREE.Group()
    object.position.copy(point)
    object.add(new THREE.LineSegments(lines, lineMat), new THREE.Points(dot, dotMat))
    object.traverse((o) => {
      o.renderOrder = 999
      o.frustumCulled = false
    })
    view.scene.add(object)
    const p = [point.x, point.y, point.z]
    rays.value = {
      names: uuids.map((uuid) => imageName(uuid) ?? uuid),
      cameras: uuids.length,
      angle: widestRayAngle(
        p,
        seen.map(({ centre }) => [centre.x, centre.y, centre.z]),
      ),
    }
    requestRender()
    return true
  }

  function hideRays() {
    const had = !!rays.value || !!object
    clearObject()
    rays.value = null
    if (had) requestRender()
    return had
  }

  onBeforeUnmount(clearObject)

  return { rays, showRaysAt, hideRays }
}
