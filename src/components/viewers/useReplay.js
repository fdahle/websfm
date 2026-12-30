// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The replay of a sparse model in the 3D view (View ▸ Present ▸ Replay; Viewer3D.vue):
// its photos join one after another in the order the reconstruction added them, each
// tie point appearing once two of its photos are in (core/products/replay.js). The
// model's own layer is hidden meanwhile and drawn again by a copy whose points are in
// the order they appear, so each step is one draw range; the camera glyphs follow.
// The view can be turned while it plays.
import * as THREE from 'three'
import { onBeforeUnmount, ref } from 'vue'
import { replayOrder, replaySeconds, replayStep } from '../../core/products/replay.js'

// layers(): the viewer's cloud layers (id → layer). showCameras(set | null): show only
// these cameras' glyphs, or all again.
export function useReplay({ view, layers, showCameras, requestRender, emit }) {
  const replayOn = ref(false)
  const replayShown = ref(0) // photos in so far
  const replayTotal = ref(0)

  let run = null // { layer, object, uuids, counts, seconds, t0, k }

  // The sparse layer a replay plays: the first one shown that has cameras and tracks.
  function sparseLayer() {
    for (const layer of layers().values()) {
      const src = layer.source
      if (!layer.lod && layer.object.visible && src?.kind === 'sparse' && src.cameras?.size && src.points?.vstart)
        return layer
    }
    return null
  }
  const canReplay = () => !!sparseLayer()

  function startReplay() {
    stopReplay()
    const layer = sparseLayer()
    if (!layer || !view.scene) return false
    const uuids = [...layer.source.cameras.keys()]
    const { order, counts } = replayOrder(uuids, layer.source.points)
    // Every per-point attribute of the layer (position, colour, a styled field), in
    // the order the points appear.
    const src = layer.object.geometry
    const geometry = new THREE.BufferGeometry()
    const n = order.length
    for (const [name, attr] of Object.entries(src.attributes)) {
      if (attr.count !== n) continue
      const size = attr.itemSize
      const out = new attr.array.constructor(n * size)
      for (let i = 0; i < n; i++) {
        const from = order[i] * size
        for (let c = 0; c < size; c++) out[i * size + c] = attr.array[from + c]
      }
      geometry.setAttribute(name, new THREE.BufferAttribute(out, size, attr.normalized))
    }
    geometry.boundingSphere = src.boundingSphere?.clone() ?? null
    geometry.setDrawRange(0, 0)
    const object = new THREE.Points(geometry, layer.object.material)
    object.position.copy(layer.object.position)
    object.frustumCulled = false
    view.scene.add(object)
    layer.object.visible = false
    run = { layer, object, uuids, counts, seconds: replaySeconds(uuids.length), t0: null, k: -1 }
    replayTotal.value = uuids.length
    replayShown.value = 0
    replayOn.value = true
    emit('replay', true)
    requestRender()
    return true
  }

  // One frame; → whether more frames are wanted.
  function stepReplay(now) {
    if (!run) return false
    run.t0 ??= now
    const t = (now - run.t0) / 1000
    const k = replayStep(t, run.uuids.length, run.seconds)
    if (k !== run.k) {
      run.k = k
      run.object.geometry.setDrawRange(0, k > 0 ? run.counts[k - 1] : 0)
      showCameras(new Set(run.uuids.slice(0, k)))
      replayShown.value = k
    }
    // Held on the whole model for a moment, then the model's own layer comes back.
    if (t >= run.seconds + 1) {
      stopReplay()
      return false
    }
    return true
  }

  function stopReplay() {
    if (!run) return
    const { layer, object } = run
    run = null
    view.scene?.remove(object)
    object.geometry.dispose()
    layer.object.visible = true
    showCameras(null)
    replayOn.value = false
    emit('replay', false)
    requestRender()
  }
  const toggleReplay = () => (replayOn.value ? stopReplay() : startReplay())

  onBeforeUnmount(stopReplay)

  return { replayOn, replayShown, replayTotal, canReplay, startReplay, stepReplay, stopReplay, toggleReplay }
}
