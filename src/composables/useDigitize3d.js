// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, ref, shallowRef, toRaw, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useVectors3dStore } from '../stores/useVectors3dStore.js'
import { cloudUnits } from '../core/products/cloudUnits.js'
import {
  guessPosition,
  hasShape,
  linePositions,
  linesInPhoto,
  nextPhotos,
  pathLength3d,
  placeInPhoto,
  sizeRatio,
  turnToMatch,
} from '../core/sfm/digitize3d.js'
import { DIGITIZE3D_TUNING } from '../core/tuning.js'
import { msg } from '../core/i18n/msg.js'

// Digitize 3D (Tools ▸ Measure): 3D lines and polygons drawn in two photos side by side. The
// store owns the marks and the 3D positions they give; this owns the tool: the two photos,
// which line and point a click marks, and how the second photo is shown
// (core/sfm/digitize3d.js). components/viewers/Digitize3dView.vue shows it, in a tab.
//
// How a click is read:
//   on the left    a new point at the end of the line (a new line when none is chosen)
//   on the right   the point to find, `target`: the chosen one, else the line's first point
//                  still marked in one photo. The photo there is picked for that point.
// So a line can be drawn point by point, or all of it on the left first.
//
// Injected (tabs live in App.vue's useTabs): activeTab, openDigitizeTab, closeDigitizeTab.
export function useDigitize3d({ activeTab, openDigitizeTab, closeDigitizeTab }) {
  const store = useVectors3dStore()
  const { lines, solved, views } = storeToRefs(store)
  const { images, selectedId } = storeToRefs(useImagesStore())
  const recon = useReconstructionStore()

  const active = computed(() => activeTab.value?.type === 'digitize')
  const lineId = ref(null)
  const vertexId = ref(null)
  const newKind = ref('line')
  // Whether the 3D view draws the lines.
  const showIn3d = ref(true)
  const setShowIn3d = (on) => (showIn3d.value = on)
  const line = computed(() => lines.value.find((l) => l.id === lineId.value) ?? null)
  const kind = computed(() => line.value?.kind ?? newKind.value)

  // The store solves the lines while there are any, or the tool is on.
  watch(active, (on) => (store.drawing = on), { immediate: true })
  const solvedLine = computed(() => solved.value.find((s) => s.id === lineId.value) ?? null)

  const vertexOf = (id) => line.value?.vertices.find((v) => v.id === id) ?? null
  const markIn = (v, imageId) => v?.marks.find((m) => m.imageId === imageId) ?? null
  // Its marks in photos of the sparse model.
  const usable = (v) => v.marks.filter((m) => views.value.has(m.imageId))

  // ── The two photos ────────────────────────────────────────────────────────────
  const photos = computed(() => images.value.filter((i) => views.value.has(i.id)))
  const pickedLeft = ref(null)
  // The middle of the list when nothing says better: the first is often at the block's edge.
  const leftId = computed(() =>
    views.value.has(pickedLeft.value)
      ? pickedLeft.value
      : (photos.value[Math.floor(photos.value.length / 2)]?.id ?? null),
  )
  const pickedRight = ref(null)
  const rightId = computed(() =>
    pickedRight.value !== leftId.value && views.value.has(pickedRight.value) ? pickedRight.value : null,
  )
  // Clockwise degrees each photo is turned on screen: the left by hand, the right to match it.
  const leftTurn = ref(0)
  const matchTurn = ref(0)
  const rightTurn = computed(() => leftTurn.value + matchTurn.value)
  // Where each panel should look, when that changes: { at: [px, py], ratio } — `ratio` how
  // many times larger the right photo records the place than the left one.
  const leftFocus = shallowRef(null)
  const rightFocus = shallowRef(null)

  // The point the right photo is for.
  const target = computed(() => {
    const chosen = vertexOf(vertexId.value)
    if (chosen) return markIn(chosen, rightId.value) && usable(chosen).length > 1 ? null : chosen
    return line.value?.vertices.find((v) => usable(v).length === 1) ?? null
  })
  const step = computed(() => (target.value ? 'find' : 'draw'))

  // A point's place in the model: its 3D position, else a guess from the sparse points around
  // its mark, for choosing and aiming the second photo only.
  function placeOf(v) {
    const xyz = solvedLine.value?.vertices.find((s) => s.id === v.id)?.xyz
    if (xyz) return xyz
    const mark = markIn(v, leftId.value) ?? usable(v)[0]
    const points = toRaw(recon.mainSparseCloud?.points)?.pos ?? null
    return mark ? guessPosition({ marks: [mark] }, views.value, points) : null
  }
  // The photos to show beside the left one for the point in hand, best first.
  const shownVertex = computed(() => target.value ?? vertexOf(vertexId.value) ?? line.value?.vertices.at(-1) ?? null)
  const partners = computed(() => {
    const v = shownVertex.value
    if (!active.value || !v) return []
    const mark = markIn(v, leftId.value) ?? usable(v)[0]
    if (!mark) return []
    return nextPhotos({ marks: [mark] }, views.value, placeOf(v)).filter((p) => p.imageId !== leftId.value)
  })
  const partner = computed(() => partners.value.find((p) => p.imageId === rightId.value) ?? null)

  // Show `imageId` on the right, turned as the left photo is and looking at point `v`.
  function showRight(imageId, v) {
    pickedRight.value = imageId
    const from = views.value.get(leftId.value),
      to = views.value.get(imageId)
    const xyz = v ? placeOf(v) : null
    if (!to || !xyz) {
      rightFocus.value = null
      return
    }
    matchTurn.value = turnToMatch(xyz, from, to)
    const mark = markIn(v, imageId)
    const at = mark ? [mark.px, mark.py] : placeInPhoto(xyz, to)
    rightFocus.value = at ? { at, ratio: sizeRatio(xyz, from, to) } : null
  }
  // Another point to find: the photo there stays while it shows it well, else the best one.
  watch(
    () => active.value && target.value && `${lineId.value} ${target.value.id} ${leftId.value}`,
    (key) => {
      if (!key) return
      const v = target.value
      const open = partners.value.filter((p) => !markIn(v, p.imageId))
      const kept = open.find((p) => p.imageId === rightId.value && p.angleDeg >= DIGITIZE3D_TUNING.minAngleDeg)
      showRight((kept ?? open[0])?.imageId ?? null, v)
    },
  )
  // The next of the photos that show the point, round; it is marked there too when it is not yet.
  function otherPhoto() {
    const v = shownVertex.value,
      list = partners.value
    if (!v || !list.length) return
    const next = list[(list.findIndex((p) => p.imageId === rightId.value) + 1) % list.length]
    vertexId.value = v.id
    showRight(next.imageId, v)
  }

  function showLeft(imageId) {
    if (!views.value.has(imageId)) return
    pickedLeft.value = imageId
    leftFocus.value = null
    // Beside another photo it is turned differently.
    if (!target.value && rightId.value != null) showRight(rightId.value, shownVertex.value)
  }
  function stepLeft(by) {
    const list = photos.value
    const at = list.findIndex((i) => i.id === leftId.value)
    if (at >= 0) showLeft(list[(at + by + list.length) % list.length].id)
  }
  const turnLeft = () => (leftTurn.value = (leftTurn.value + 90) % 360)

  // What each photo shows of the lines.
  const shownIn = (imageId) =>
    active.value && imageId != null
      ? linesInPhoto(lines.value, solved.value, views.value, imageId, { aimFor: target.value?.id ?? null })
      : []
  const inLeft = computed(() => shownIn(leftId.value))
  const inRight = computed(() => shownIn(rightId.value))

  // ── The tool ──────────────────────────────────────────────────────────────────
  function start() {
    // Now, not at the watcher's turn: the photos' cameras decide which photo is shown.
    store.drawing = true
    const front = activeTab.value?.type === 'image' ? activeTab.value.imageId : null
    // A line being drawn keeps its photo; a new one starts in the photo selected.
    const kept = line.value ? [pickedLeft.value, selectedId.value] : [selectedId.value, pickedLeft.value]
    const wanted = [front, ...kept].find((id) => views.value.has(id))
    if (wanted != null && wanted !== pickedLeft.value) showLeft(wanted)
    openDigitizeTab()
  }
  function stop() {
    vertexId.value = null
    closeDigitizeTab()
  }

  // Escape: out of the point chosen, then out of the line, then out of the tool.
  function back() {
    if (vertexId.value != null) vertexId.value = null
    else if (line.value) finishLine()
    else stop()
  }
  // The next click on the left starts another line.
  function finishLine() {
    if (line.value) newKind.value = line.value.kind
    lineId.value = null
    vertexId.value = null
  }
  // Go on with a line, in a photo it is marked in; again on the same one: finish it.
  function selectLine(id) {
    if (id === lineId.value) return finishLine()
    lineId.value = id
    vertexId.value = null
    const last = line.value?.vertices.at(-1)
    if (last && !markIn(last, leftId.value) && usable(last).length) showLeft(usable(last)[0].imageId)
  }
  function setKind(to) {
    if (line.value) store.setKind(lineId.value, to)
    newKind.value = to
  }
  // Bring a point up in the photos it is marked in; `close` zooms the left one to it too, to
  // correct it.
  function selectVertex(id, { close = false } = {}) {
    const v = vertexOf(id)
    if (!v || id === vertexId.value) {
      vertexId.value = null
      return
    }
    vertexId.value = id
    const marks = usable(v)
    if (!marks.length) return
    const left = markIn(v, leftId.value) ?? marks.find((m) => m.imageId !== rightId.value) ?? marks[0]
    if (left.imageId !== leftId.value) showLeft(left.imageId)
    leftFocus.value = { at: [left.px, left.py], ...(close && { scale: 0 }) }
    const others = marks.filter((m) => m.imageId !== left.imageId)
    if (others.length) showRight((others.find((m) => m.imageId === rightId.value) ?? others[0]).imageId, v)
  }

  function clickLeft({ px, py }) {
    if (!active.value || leftId.value == null) return
    if (!line.value) lineId.value = store.addLine({ kind: newKind.value })
    store.setMark(lineId.value, null, { imageId: leftId.value, px, py })
    vertexId.value = null
  }
  function clickRight({ px, py }) {
    if (!active.value || rightId.value == null || !target.value) return
    store.setMark(lineId.value, target.value.id, { imageId: rightId.value, px, py })
    vertexId.value = null
  }
  // A mark dragged to another pixel of its photo.
  function moveMark({ id, imageId, px, py }) {
    if (markIn(vertexOf(id), imageId)) store.setMark(lineId.value, id, { imageId, px, py })
  }

  // ── What the view says ────────────────────────────────────────────────────────
  const units = computed(() => cloudUnits(null, recon.currentFrameSignature))
  const lengthOf = (s) => {
    if (!s || s.solved < 2) return null
    const { scale, unit } = units.value
    const closed = s.kind === 'polygon' && s.solved > 2
    return { length: pathLength3d(linePositions(s), closed) * scale, unit }
  }
  // Every line: { id, name, kind, points, in3d, length: { length, unit } | null }.
  const lineRows = computed(() => {
    const byId = new Map(solved.value.map((s) => [s.id, s]))
    return lines.value.map((l) => {
      const s = byId.get(l.id)
      return {
        id: l.id,
        name: l.name,
        kind: l.kind,
        points: l.vertices.length,
        in3d: s?.solved ?? 0,
        length: lengthOf(s),
      }
    })
  })
  const lineRow = computed(() => lineRows.value.find((l) => l.id === lineId.value) ?? null)
  const targetNumber = computed(() => (target.value ? line.value.vertices.indexOf(target.value) + 1 : null))
  // The point to say something about: the chosen one, else the line's first uncertain one.
  // { id, n, chosen, state, photos, rmsPx, why } or null.
  const noted = computed(() => {
    const states = solvedLine.value?.vertices ?? []
    const s =
      states.find((v) => v.id === vertexId.value) ??
      (target.value ? null : states.find((v) => v.state === 'weak' || v.state === 'failed'))
    const n = s ? (line.value?.vertices.findIndex((v) => v.id === s.id) ?? -1) + 1 : 0
    if (!n) return null
    const { id, state, seen, rmsPx } = s
    return { id, n, chosen: id === vertexId.value, state, photos: seen, rmsPx, why: vertexWhy(s) }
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
    lineRows,
    lineRow,
    vertexId,
    kind,
    showIn3d,
    setShowIn3d,
    photos,
    leftId,
    rightId,
    leftTurn,
    rightTurn,
    leftFocus,
    rightFocus,
    inLeft,
    inRight,
    target,
    targetNumber,
    step,
    partner,
    partners,
    noted,
    start,
    stop,
    back,
    showLeft,
    stepLeft,
    turnLeft,
    otherPhoto,
    finishLine,
    selectLine,
    setKind,
    selectVertex,
    clickLeft,
    clickRight,
    moveMark,
    lines3dScene,
    canExport,
  }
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
