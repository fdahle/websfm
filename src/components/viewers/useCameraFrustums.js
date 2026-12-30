// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The camera glyphs of the 3D view (Viewer3D.vue): a frustum per registered camera,
// textured with the image's list thumbnail, sized by how tightly the cameras were
// shot. `view` reads the viewer's renderer state (scene, unmounted) live.
//
// All glyphs are drawn in a few draw calls: one LineSegments for every frustum's
// edges (a colour per vertex), and one Mesh per atlas page for the thumbnail quads,
// whose thumbnails share that page's texture. A glyph per camera (an Object3D with its
// own line, quad, material and texture) cost two draw calls, a texture bind and a
// shader switch per camera on every frame: with a few hundred cameras that was most
// of each frame, and on a Mac, where WebGL runs through Metal, it made every redraw
// of the view slow. Vertices are written in scene space; a size step, a hidden camera
// or a new colour rewrites the buffers (16 + 4 vertices a camera, cheap even for
// thousands).
import * as THREE from 'three'
import { watch } from 'vue'
import { useViewerSettings } from '../../composables/useViewerSettings.js'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { cameraFrustumDepth } from './viewerFraming.js'

// Atlas pages: PAGE_PX² each, the slot (one thumbnail) SLOT_PX² up to 1,024 cameras and
// half that beyond, so a 5,000-camera project holds 5 pages (16 MB each), not 5,000
// textures.
export const PAGE_PX = 2048
export const slotPxFor = (cameras) => (cameras <= 1024 ? 128 : 64)
const PLAIN_COLOUR = 0xff8844
const PLACEHOLDER = '#5a5a5a' // a slot whose thumbnail has not arrived yet
const THUMB_DECODES = 4 // concurrent thumbnail decodes (each ≤ SLOT_PX², cheap)
const UPLOAD_MS = 150 // landed thumbnails reach the GPU at most this often

// Unit frustum in camera space (x right, y down, +z forward), depth 1.
// corners = [BL-in-image, BR, TR, TL]; 4 centre→corner edges + the far face.
const H = 0.5
const CORNERS = [
  [-H, -H, 1],
  [H, -H, 1],
  [H, H, 1],
  [-H, H, 1],
]
const LINE_LOCAL = []
for (const p of CORNERS) LINE_LOCAL.push([0, 0, 0], p)
for (let i = 0; i < 4; i++) LINE_LOCAL.push(CORNERS[i], CORNERS[(i + 1) % 4])
export const LINE_VERTS = LINE_LOCAL.length // 16 a camera
export const QUAD_VERTS = 4

function makeCanvas(px) {
  if (globalThis.document?.createElement) {
    const c = document.createElement('canvas')
    c.width = c.height = px
    return c
  }
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(px, px) : null
}

export function useCameraFrustums({ view, images, requestRender }) {
  const { cameraScale } = useViewerSettings()
  const imagesStore = useImagesStore()

  const frustumGroup = new THREE.Group()
  // uuid → { url, bitmap (SLOT_PX², or null until decoded), queued, px }: kept across
  // rebuilds, so a size step or a layer toggle never decodes a thumbnail again. An entry
  // is dropped only when its image is removed.
  const thumbCache = new Map()
  const thumbQueue = []
  let thumbActive = 0
  let thumbSyncRaf = 0

  // The drawn state: the cameras in slot order, the line object and the atlas pages
  // ({ canvas, ctx, tex, mesh, first, count }).
  let cams = []
  let slotPx = 128
  let perPage = 0
  let lines = null
  let pages = []
  let depth = 0.15
  const indexOf = new Map() // uuid → index in cams
  const lineMat = new THREE.LineBasicMaterial({ vertexColors: true })
  const quadMats = [] // one MeshBasicMaterial per page

  // View ▸ Scene ▸ Camera Colour: uuid → 0xRRGGBB (core/eval/cameraColour.js), or
  // null for the plain colour.
  let cameraColourOf = null
  // Hide one camera's glyph (the one looked through: it sits right in front of the
  // view and would show through the photo), or none. Kept across rebuilds.
  let hiddenUuid = null
  // Only these cameras' glyphs (a replay shows the photos added so far), or all.
  let shownSet = null
  const glyphVisible = (uuid) => uuid !== hiddenUuid && (!shownSet || shownSet.has(uuid))

  function clearGlyphs() {
    frustumGroup.clear()
    lines?.geometry.dispose()
    lines = null
    for (const p of pages) {
      p.mesh.geometry.dispose()
      p.tex?.dispose()
    }
    pages = []
  }

  // ── Thumbnails ──────────────────────────────────────────────────────────────
  // The texture source is the image's LIST THUMBNAIL (img.thumb, ≤256 px,
  // useImagesStore), never the full-resolution photo, which for 5,000 cameras meant
  // 5,000 full decodes per session. A missing thumbnail is requested in the background;
  // `thumbsVersion` says when one lands.
  function pumpThumbQueue() {
    while (thumbActive < THUMB_DECODES && thumbQueue.length) {
      const entry = thumbQueue.shift()
      entry.queued = false
      if (entry.disposed || !entry.url) continue
      const url = entry.url,
        px = slotPx
      thumbActive++
      // createImageBitmap decodes off the main thread and resizes in one step.
      fetch(url)
        .then((r) => r.blob())
        .then((blob) => createImageBitmap(blob, { resizeWidth: px, resizeHeight: px, resizeQuality: 'medium' }))
        .then((bitmap) => {
          if (entry.disposed || entry.url !== url) {
            bitmap.close()
            return
          }
          entry.bitmap?.close?.()
          entry.bitmap = bitmap
          entry.px = px
          drawSlot(entry.uuid)
        })
        .catch(() => {}) // a dead blob: url just leaves the placeholder
        .finally(() => {
          thumbActive--
          pumpThumbQueue()
        })
    }
  }

  function thumbEntry(uuid) {
    let entry = thumbCache.get(uuid)
    if (!entry) thumbCache.set(uuid, (entry = { uuid, url: null, bitmap: null, px: 0, queued: false, disposed: false }))
    return entry
  }
  function disposeThumb(entry) {
    entry.disposed = true
    entry.bitmap?.close?.()
    entry.bitmap = null
  }

  // Load the image's list thumbnail when it changed, or when the slot size did.
  function syncThumb(entry, img) {
    const url = img.thumb?.url ?? null
    if (!url || (entry.url === url && (entry.px === slotPx || entry.queued))) return
    entry.url = url
    if (!entry.queued) {
      entry.queued = true
      thumbQueue.push(entry)
    }
    pumpThumbQueue()
  }

  // A thumbnail landed somewhere (thumbsVersion moved): re-point the glyphs, one pass
  // per frame however many arrived.
  function scheduleThumbSync() {
    if (!thumbSyncRaf) thumbSyncRaf = requestAnimationFrame(syncAllThumbs)
  }
  function syncAllThumbs() {
    thumbSyncRaf = 0
    if (!thumbCache.size) return
    const imgByUuid = new Map(images().map((im) => [im.uuid, im]))
    for (const [uuid, entry] of thumbCache) {
      const img = imgByUuid.get(uuid)
      if (img) syncThumb(entry, img)
    }
  }

  // Missing thumbnails are asked for only once the glyphs are actually drawn (the view
  // in front, cameras shown): a hidden 3D tab must not make a freshly opened
  // 5,000-image project generate a thumbnail for every camera. Background priority.
  let thumbRequestsPending = false
  function requestMissingThumbs() {
    thumbRequestsPending = false
    const imgByUuid = new Map(images().map((im) => [im.uuid, im]))
    for (const [uuid, entry] of thumbCache) {
      const img = imgByUuid.get(uuid)
      if (img && !entry.url && !img.thumb && !img.previewFailed) imagesStore.requestThumbnail(img)
    }
  }

  // ── Atlas ───────────────────────────────────────────────────────────────────
  const slotOrigin = (i) => {
    const k = i % perPage,
      side = PAGE_PX / slotPx
    return [(k % side) * slotPx, Math.floor(k / side) * slotPx]
  }
  // Draw a camera's thumbnail (or the placeholder) into its slot; the page reaches the
  // GPU with the next upload.
  function drawSlot(uuid) {
    const i = indexOf.get(uuid)
    const page = i == null ? null : pages[Math.floor(i / perPage)]
    if (!page?.ctx) return
    const [x, y] = slotOrigin(i)
    const bitmap = thumbCache.get(uuid)?.bitmap
    if (bitmap) page.ctx.drawImage(bitmap, x, y, slotPx, slotPx)
    else {
      page.ctx.fillStyle = PLACEHOLDER
      page.ctx.fillRect(x, y, slotPx, slotPx)
    }
    page.dirty = true
    scheduleUpload()
  }
  let uploadTimer = 0
  function scheduleUpload() {
    if (uploadTimer) return
    uploadTimer = setTimeout(() => {
      uploadTimer = 0
      for (const p of pages)
        if (p.dirty && p.tex) {
          p.tex.needsUpdate = true
          p.dirty = false
        }
      requestRender()
    }, UPLOAD_MS)
  }

  // ── Geometry ────────────────────────────────────────────────────────────────
  // world = Rᵀ·(depth·local) + C; a hidden camera's vertices all sit at its centre
  // (nothing drawn, nothing hit).
  function place(out, o, cam, local, show) {
    const { R, centre: C } = cam
    const [x, y, z] = local
    const s = show ? depth : 0
    out[o] = (R[0][0] * x + R[1][0] * y + R[2][0] * z) * s + C.x
    out[o + 1] = (R[0][1] * x + R[1][1] * y + R[2][1] * z) * s + C.y
    out[o + 2] = (R[0][2] * x + R[1][2] * y + R[2][2] * z) * s + C.z
  }
  function writePositions() {
    if (!lines) return
    const lp = lines.geometry.attributes.position.array
    cams.forEach((cam, i) => {
      const show = glyphVisible(cam.uuid)
      for (let v = 0; v < LINE_VERTS; v++) place(lp, (i * LINE_VERTS + v) * 3, cam, LINE_LOCAL[v], show)
    })
    lines.geometry.attributes.position.needsUpdate = true
    lines.geometry.computeBoundingSphere()
    for (const p of pages) {
      const qp = p.mesh.geometry.attributes.position.array
      for (let k = 0; k < p.count; k++) {
        const cam = cams[p.first + k],
          show = glyphVisible(cam.uuid)
        for (let v = 0; v < QUAD_VERTS; v++) place(qp, (k * QUAD_VERTS + v) * 3, cam, CORNERS[v], show)
      }
      p.mesh.geometry.attributes.position.needsUpdate = true
      p.mesh.geometry.computeBoundingSphere()
    }
  }
  const colour = new THREE.Color()
  function writeColours() {
    if (!lines) return
    const c = lines.geometry.attributes.color.array
    cams.forEach((cam, i) => {
      colour.setHex(cameraColourOf?.get(cam.uuid) ?? PLAIN_COLOUR)
      for (let v = 0; v < LINE_VERTS; v++) colour.toArray(c, (i * LINE_VERTS + v) * 3)
    })
    lines.geometry.attributes.color.needsUpdate = true
  }

  // (Re)build the glyphs of `list` ({ uuid, R, centre }) at the given depth.
  function buildFrustums(list, frustumDepth) {
    clearGlyphs()
    depth = frustumDepth
    const imgByUuid = new Map(images().map((im) => [im.uuid, im]))
    for (const [uuid, entry] of thumbCache)
      if (!imgByUuid.has(uuid)) {
        disposeThumb(entry)
        thumbCache.delete(uuid)
      }
    cams = list
    indexOf.clear()
    cams.forEach((c, i) => indexOf.set(c.uuid, i))
    if (!cams.length) return
    slotPx = slotPxFor(cams.length)
    perPage = (PAGE_PX / slotPx) ** 2

    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cams.length * LINE_VERTS * 3), 3))
    lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cams.length * LINE_VERTS * 3), 3))
    lines = new THREE.LineSegments(lg, lineMat)
    frustumGroup.add(lines)

    for (let first = 0, n = 0; first < cams.length; first += perPage, n++) {
      const count = Math.min(perPage, cams.length - first)
      const canvas = makeCanvas(PAGE_PX)
      const ctx = canvas?.getContext('2d') ?? null
      const tex = ctx ? new THREE.CanvasTexture(canvas) : null
      if (tex) tex.colorSpace = THREE.SRGBColorSpace
      const mat = (quadMats[n] ??= new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
      mat.map = tex
      mat.color.set(tex ? 0xffffff : PLACEHOLDER)
      mat.needsUpdate = true
      const qg = new THREE.BufferGeometry()
      qg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * QUAD_VERTS * 3), 3))
      const uv = new Float32Array(count * QUAD_VERTS * 2)
      const index = []
      // Half a texel inside the slot, so a neighbour never bleeds in. The canvas's top
      // row is at v = 1 (flipY), and the image's top row maps to the y = −h corners.
      const e = 0.5 / PAGE_PX
      for (let k = 0; k < count; k++) {
        const [x, y] = slotOrigin(first + k)
        const u0 = x / PAGE_PX + e,
          u1 = (x + slotPx) / PAGE_PX - e
        const vt = 1 - y / PAGE_PX - e,
          vb = 1 - (y + slotPx) / PAGE_PX + e
        uv.set([u0, vt, u1, vt, u1, vb, u0, vb], k * 8)
        const b = k * QUAD_VERTS
        index.push(b, b + 1, b + 2, b, b + 2, b + 3)
      }
      qg.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      qg.setIndex(index)
      const mesh = new THREE.Mesh(qg, mat)
      mesh.userData.page = n
      frustumGroup.add(mesh)
      pages.push({ canvas, ctx, tex, mesh, first, count, dirty: false })
    }
    writePositions()
    writeColours()
    for (const cam of cams) {
      const img = imgByUuid.get(cam.uuid)
      const entry = thumbEntry(cam.uuid)
      if (entry.px && entry.px !== slotPx) {
        entry.bitmap?.close?.()
        entry.bitmap = null
        entry.px = 0
      }
      drawSlot(cam.uuid)
      if (img) {
        syncThumb(entry, img)
        if (!entry.url) thumbRequestsPending = true
      }
    }
    for (const p of pages) if (p.tex) p.tex.needsUpdate = true
  }

  // Cached inputs so a cameraScale change can resize the glyphs without the cloud.
  let lastCams = []
  let lastBaseDepth = 0.15

  // Ribbon steppers — cheap live updates, no cloud recompute.
  watch(cameraScale, () => {
    depth = lastBaseDepth * cameraScale.value
    writePositions()
    requestRender()
  })
  // A list thumbnail can land after the glyphs were built (generated in the background,
  // or regenerated). One counter instead of a watch over every image.
  watch(() => imagesStore.thumbsVersion, scheduleThumbSync)
  // An image joining or leaving re-points glyphs too (a camera whose image arrives
  // late). Debounced: a multi-thousand-image drop changes the length once per file,
  // and each rebuild touches every camera.
  let frustumRebuildTimer = 0
  watch(
    () => images().length,
    () => {
      clearTimeout(frustumRebuildTimer)
      frustumRebuildTimer = setTimeout(() => {
        if (view.unmounted || !view.scene || !lastCams.length) return
        buildFrustums(lastCams, lastBaseDepth * cameraScale.value)
        requestRender()
      }, 300)
    },
  )

  // The cameras of the drawn layers changed: place a glyph per camera, sized by
  // their spacing (cameraFrustumDepth) and the ribbon's camera size.
  function setCameras(cameras) {
    lastCams = [...cameras].map(([uuid, { R, t, K }]) => ({
      uuid,
      R,
      t,
      K,
      centre: new THREE.Vector3(
        -(R[0][0] * t[0] + R[1][0] * t[1] + R[2][0] * t[2]),
        -(R[0][1] * t[0] + R[1][1] * t[1] + R[2][1] * t[2]),
        -(R[0][2] * t[0] + R[1][2] * t[1] + R[2][2] * t[2]),
      ),
    }))
    lastBaseDepth = cameraFrustumDepth(
      lastCams.map((c) => c.centre),
      [],
    )
    buildFrustums(lastCams, lastBaseDepth * cameraScale.value)
  }

  // Colour the glyphs (uuid → 0xRRGGBB), or back to the plain colour (null).
  function setCameraColours(colours) {
    cameraColourOf = colours ?? null
    writeColours()
  }

  // Called after each frame: thumbnails are asked for only once the glyphs are drawn.
  function afterFrame() {
    if (thumbRequestsPending && frustumGroup.visible) requestMissingThumbs()
  }

  function hideCamera(uuid) {
    hiddenUuid = uuid ?? null
    writePositions()
  }
  function showOnlyCameras(set) {
    shownSet = set ?? null
    writePositions()
  }

  // The camera whose glyph is under the ray (a THREE.Raycaster set from the pointer),
  // nearest first: { uuid, R, t, K } or null. Hidden glyphs are never hit (their quads
  // have no area).
  function cameraUnder(raycaster) {
    if (!frustumGroup.visible || !pages.length) return null
    frustumGroup.updateMatrixWorld()
    const hit = raycaster.intersectObjects(
      pages.map((p) => p.mesh),
      false,
    )[0]
    if (!hit) return null
    const page = pages[hit.object.userData.page]
    return cams[page.first + Math.floor(hit.faceIndex / 2)] ?? null
  }

  // A camera's centre in the scene (a copy), or null when it is not drawn.
  function cameraCentre(uuid) {
    const cam = lastCams.find((c) => c.uuid === uuid)
    return cam ? cam.centre.clone().applyMatrix4(frustumGroup.matrixWorld) : null
  }

  function dispose() {
    if (thumbSyncRaf) cancelAnimationFrame(thumbSyncRaf)
    clearTimeout(frustumRebuildTimer)
    clearTimeout(uploadTimer)
    clearGlyphs()
    for (const entry of thumbCache.values()) disposeThumb(entry)
    thumbCache.clear()
    thumbQueue.length = 0
    lineMat.dispose()
    for (const m of quadMats) m.dispose()
  }

  return {
    frustumGroup,
    setCameras,
    setCameraColours,
    afterFrame,
    cameraUnder,
    cameraCentre,
    hideCamera,
    showOnlyCameras,
    dispose,
  }
}
