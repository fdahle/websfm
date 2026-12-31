// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, ref, toRaw, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useVectors3dStore } from '../stores/useVectors3dStore.js'
import { useImageViewSettings } from './useImageViewSettings.js'
import { cloudUnits } from '../core/products/cloudUnits.js'
import {
  guessPosition,
  hasShape,
  linePositions,
  linesInPhoto,
  nextPhotos,
  pathLength3d,
} from '../core/sfm/digitize3d.js'
import { DIGITIZE3D_TUNING } from '../core/tuning.js'
import { msg } from '../core/i18n/msg.js'

// Digitize 3D (Tools ▸ Measure): drawing 3D lines and polygons by marking their vertices
// in two photos or more. The store owns the marks and the 3D positions they give; this owns
// the tool: which line and vertex a click marks, what the photo in front shows and the next
// photo to mark in (core/sfm/digitize3d.js).
//
// How a click is read, so an edge can be followed without leaving the picture:
//   no vertex chosen   the click starts the next vertex of the line
//   a vertex chosen    the click marks it here (or moves its mark), and the next vertex
//                      without a mark in this photo is chosen
// Opening another photo chooses the first vertex still marked in one photo only.
//
// Injected (tabs live in App.vue's useTabs): activeTab, openImageTab.
export function useDigitize3d({ activeTab, openImageTab }) {
  const store = useVectors3dStore()
  const { lines, solved, views } = storeToRefs(store)
  const { images } = storeToRefs(useImagesStore())
  const recon = useReconstructionStore()
  const { imageViewPrefs, patchImageView } = useImageViewSettings()

  const active = computed(() => imageViewPrefs.value.digitize3d)
  const lineId = ref(null)
  const vertexId = ref(null)
  const newKind = ref('line')
  // Whether the 3D view draws the lines.
  const showIn3d = ref(true)
  const line = computed(() => lines.value.find((l) => l.id === lineId.value) ?? null)

  // The store solves the lines while there are any, or the tool is on.
  watch(active, (on) => (store.drawing = on), { immediate: true })
  const solvedLine = computed(() => solved.value.find((s) => s.id === lineId.value) ?? null)

  // ── The photo in front ────────────────────────────────────────────────────────
  const frontId = computed(() => (activeTab.value?.type === 'image' ? activeTab.value.imageId : null))
  const frontAligned = computed(() => frontId.value != null && views.value.has(frontId.value))
  const inPhoto = computed(() =>
    active.value && frontAligned.value
      ? linesInPhoto(lines.value, solved.value, views.value, frontId.value, { aimFor: vertexId.value })
      : [],
  )

  // ── The tool ──────────────────────────────────────────────────────────────────
  // The first vertex to mark here: one seen in a single photo, that is not this one.
  function pendingVertex(imageId) {
    const states = new Map((solvedLine.value?.vertices ?? []).map((v) => [v.id, v]))
    return (
      line.value?.vertices.find(
        (v) => !v.marks.some((m) => m.imageId === imageId) && (states.get(v.id)?.seen ?? v.marks.length) < 2,
      )?.id ?? null
    )
  }
  function start() {
    // Now, not at the watcher's turn: the photos' cameras decide which photo opens below.
    store.drawing = true
    if (!active.value) patchImageView({ digitize3d: true, maskEdit: false, gcpEdit: false })
    if (!line.value) lineId.value = lines.value.at(-1)?.id ?? null
    vertexId.value = pendingVertex(frontId.value)
    if (!frontAligned.value) {
      const first = images.value.find((i) => views.value.has(i.id))
      if (first) openImageTab(first.id)
    }
  }
  function stop() {
    patchImageView({ digitize3d: false })
    vertexId.value = null
  }
  // From another view the command brings a photo forward, still drawing; on a photo it is a switch.
  function toggle() {
    if (active.value && frontAligned.value) stop()
    else start()
  }
  watch(frontId, (id) => {
    if (!active.value || id == null) return
    // Kept when the next photo was opened for this very vertex.
    const v = line.value?.vertices.find((x) => x.id === vertexId.value)
    if (!v || v.marks.some((m) => m.imageId === id)) vertexId.value = pendingVertex(id)
  })

  function selectLine(id) {
    lineId.value = id
    vertexId.value = pendingVertex(frontId.value)
  }
  function selectVertex(id) {
    vertexId.value = vertexId.value === id ? null : id
  }
  function newLine(kind) {
    newKind.value = kind
    lineId.value = null
    vertexId.value = null
  }

  // A click in the photo in front, at one of its pixels; `reach` is how near (in its
  // pixels) a click counts as on a mark.
  function clickPhoto({ px, py, reach = 0 }) {
    const imageId = frontId.value
    if (!active.value || !frontAligned.value) return
    if (vertexId.value == null && line.value) {
      const near = line.value.vertices.find((v) =>
        v.marks.some((m) => m.imageId === imageId && Math.hypot(m.px - px, m.py - py) <= reach),
      )
      if (near) {
        vertexId.value = near.id
        return
      }
    }
    if (!line.value) lineId.value = store.addLine({ kind: newKind.value })
    const chosen = vertexId.value
    store.setMark(lineId.value, chosen, { imageId, px, py })
    if (chosen == null) return
    const vs = line.value.vertices
    const open = (v) => !v.marks.some((m) => m.imageId === imageId)
    vertexId.value = vs.slice(vs.findIndex((v) => v.id === chosen) + 1).find(open)?.id ?? null
  }

  // ── The next photo ────────────────────────────────────────────────────────────
  // For the chosen vertex, else the first still in one photo, else the last.
  const nextVertex = computed(() => {
    const vs = line.value?.vertices ?? []
    return vs.find((v) => v.id === vertexId.value) ?? vs.find((v) => v.marks.length < 2) ?? vs.at(-1) ?? null
  })
  const nextPhoto = computed(() => {
    const v = nextVertex.value
    if (!active.value || !v) return null
    const xyz = solvedLine.value?.vertices.find((s) => s.id === v.id)?.xyz
    const points = toRaw(recon.mainSparseCloud?.points)?.pos ?? null
    const found = nextPhotos(v, views.value, xyz ?? guessPosition(v, views.value, points))
    // Not the photo in front: it is the one being left.
    const to = found.find((p) => p.imageId !== frontId.value)
    return to ? { ...to, vertex: line.value.vertices.indexOf(v) + 1 } : null
  })
  function openNextPhoto() {
    const v = nextVertex.value,
      to = nextPhoto.value
    if (!v || !to) return
    vertexId.value = v.id
    openImageTab(to.imageId)
  }

  // ── What the toolbox says ─────────────────────────────────────────────────────
  const units = computed(() => cloudUnits(null, recon.currentFrameSignature))
  const vertexRows = computed(() => {
    const states = new Map((solvedLine.value?.vertices ?? []).map((v) => [v.id, v]))
    return (line.value?.vertices ?? []).map((v, i) => {
      const s = states.get(v.id)
      return {
        id: v.id,
        n: i + 1,
        state: s?.state ?? 'none',
        photos: v.marks.length,
        here: v.marks.some((m) => m.imageId === frontId.value),
        rmsPx: s?.rmsPx ?? null,
        angleDeg: s?.angleDeg ?? null,
        text: vertexText(s, v.marks.length),
        why: vertexWhy(s),
      }
    })
  })
  // { length, unit } of the chosen line's vertices that have a position.
  const lineLength = computed(() => {
    const s = solvedLine.value
    if (!s || s.solved < 2) return null
    const { scale, unit } = units.value
    const closed = s.kind === 'polygon' && s.solved > 2
    return { length: pathLength3d(linePositions(s), closed) * scale, unit }
  })

  // For the 3D view, in the model's frame.
  const lines3dScene = computed(() =>
    showIn3d.value
      ? solved.value
          .filter((s) => s.solved > 0)
          .map((s) => ({
            id: s.id,
            closed: s.kind === 'polygon' && s.solved > 2,
            points: linePositions(s),
            chosen: active.value && s.id === lineId.value,
          }))
      : [],
  )
  const canExport = computed(() => solved.value.some(hasShape))

  return {
    active,
    lines,
    line,
    lineId,
    vertexId,
    newKind,
    showIn3d,
    frontAligned,
    inPhoto,
    start,
    stop,
    toggle,
    selectLine,
    selectVertex,
    newLine,
    clickPhoto,
    nextPhoto,
    openNextPhoto,
    vertexRows,
    lineLength,
    lines3dScene,
    canExport,
  }
}

function vertexText(s, marks) {
  if (!s?.xyz) return msg('digitize3d.vertex.photos', { n: marks })
  return msg('digitize3d.vertex.solved', { n: s.seen, rms: s.rmsPx })
}

// Why a vertex has no position, or an uncertain one; null when it is fine.
function vertexWhy(s) {
  if (!s || s.state === 'solved') return null
  if (s.state === 'none') return msg('digitize3d.why.none')
  if (s.state === 'one') return msg(s.marks > 1 ? 'digitize3d.why.oneAligned' : 'digitize3d.why.one')
  if (s.state === 'failed') return msg('digitize3d.why.failed')
  return s.angleDeg < DIGITIZE3D_TUNING.minAngleDeg
    ? msg('digitize3d.why.angle', { deg: s.angleDeg })
    : msg('digitize3d.why.rms', { px: s.rmsPx })
}
