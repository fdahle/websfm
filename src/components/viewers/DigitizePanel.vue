<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { t } from '../../composables/useI18n.js'
import { colourSafe } from '../../composables/useUiSettings.js'
import { MAX_SCALE } from '../../composables/useImageViewport.js'
import { DIGITIZE3D_TUNING } from '../../core/tuning.js'
import { needsPyramid } from '../../core/io/rasterPyramid.js'
import { beginOverlayFrame } from '../../utils/imageOverlay.js'
import { imageFrame } from '../../utils/imageViewport.js'
import { fitTurned, toPanel, toPhoto, turnedTransform, zoomTurned } from '../../utils/turnedView.js'
import { AIM_COLOUR, LINE_COLOUR, paintLines3d, paintTurnedLoupe } from '../../utils/digitizeOverlay.js'

// One of Digitize 3D's two photos (Digitize3dView.vue): shown turned by any angle, with the
// lines drawn over it. Dragging moves the photo and the wheel zooms; a click places a point,
// a click on a point of the line chooses it, and dragging one moves its mark.
const props = defineProps({
  image: { type: Object, required: true },
  lines: { type: Array, default: () => [] }, // core/sfm/digitize3d.js linesInPhoto
  lineId: { type: String, default: null },
  vertexId: { type: String, default: null }, // the point being placed or looked at
  turn: { type: Number, default: 0 },
  // Where to look: { at: [px, py], scale? }, a new object to look again.
  focus: { type: Object, default: null },
  aimLabel: { type: String, default: '' },
  // A click places a point here (else it does nothing).
  placing: { type: Boolean, default: true },
  // Magnify the photo around the pointer while it is shown small.
  loupe: { type: Boolean, default: true },
})
const emit = defineEmits([
  'place', // { px, py }
  'select', // a point's id
  'move', // { id, px, py }
  'view', // { view, size } (utils/turnedView.js), on every change
])

const imagesStore = useImagesStore()
const box = ref(null)
const imgEl = ref(null)
const canvas = ref(null)
const size = ref({ w: 0, h: 0 })
const frame = shallowRef(null)
const view = ref(null)

const CLICK_PX = 4 // a press that moves less is a click
const HIT_PX = 11 // how near a point's mark a press takes it
const LOUPE_BELOW = 3 // screen px per photo px from which the photo itself is large enough

const editable = computed(() => !!frame.value && !frame.value.preview)
// A very large scan never gets past its reduced copy.
const reduced = computed(
  () => !!frame.value?.exact && (!!props.image.pyramidIndex || needsPyramid(frame.value.width, frame.value.height)),
)
const transform = computed(() =>
  view.value && frame.value ? turnedTransform(view.value, size.value, frame.value.bitmapScale) : null,
)

function onLoad() {
  const img = imgEl.value
  frame.value = img?.naturalWidth
    ? imageFrame({
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        metaWidth: props.image.meta?.width,
        metaHeight: props.image.meta?.height,
        lowRes: !!props.image.lowResUrl && props.image.lowResUrl === props.image.url,
      })
    : null
  // A sharper copy of the same photo keeps the view.
  if (!view.value) look()
  draw()
}
watch(
  () => props.image.id,
  () => {
    frame.value = null
    view.value = null
  },
)

function fit() {
  const f = frame.value
  view.value = f ? fitTurned(size.value, f.width, f.height, props.turn) : null
}
// The whole photo, or the place asked for. A photo already showing that place well stays as
// it is, so following an edge does not make it jump at every point.
function look() {
  if (!frame.value || !size.value.w) return
  const had = view.value
  if (!had) fit()
  const f = props.focus
  if (!f || !view.value) return
  const [cx, cy] = f.at
  const { w, h } = size.value
  const at = toPanel(view.value, size.value, cx, cy)
  const central = Math.abs(at.x / w - 0.5) < 0.32 && Math.abs(at.y / h - 0.5) < 0.32
  if (f.scale == null) {
    if (!central) view.value = { ...view.value, cx, cy }
    return
  }
  const near = Math.min(w, h) / (DIGITIZE3D_TUNING.focusShare * Math.min(frame.value.width, frame.value.height))
  const scale = Math.min(MAX_SCALE, Math.max(f.scale, near))
  if (had && central && had.scale >= scale / 2) return
  view.value = { cx, cy, scale, turn: props.turn }
}
watch(() => props.focus, look)
watch(
  () => props.turn,
  (turn) => {
    if (view.value) view.value = { ...view.value, turn }
  },
)
watch([view, size], () => emit('view', view.value ? { view: view.value, size: size.value } : null))

let observer = null
onMounted(() => {
  observer = new ResizeObserver(() => {
    const el = box.value
    // A hidden tab measures 0 × 0: it keeps the size it had.
    if (!el?.clientWidth || !el.clientHeight) return
    const { w, h } = size.value
    size.value = { w: el.clientWidth, h: el.clientHeight }
    if (!view.value) look()
    else if (w) view.value = { ...view.value, scale: view.value.scale * Math.min(size.value.w / w, size.value.h / h) }
  })
  observer.observe(box.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(pending)
})

// ── Drawing ───────────────────────────────────────────────────────────────────
let pending = 0
function draw() {
  if (!pending) pending = requestAnimationFrame(paint)
}
const mouse = shallowRef(null)
const press = shallowRef(null) // { x, y, id, moved, view, px, py }
function paint() {
  pending = 0
  if (!canvas.value || !size.value.w) return
  const { w, h } = size.value
  const ctx = beginOverlayFrame(canvas.value, w, h, window.devicePixelRatio || 1)
  if (!view.value || !frame.value?.exact) return
  const moving = press.value?.id && press.value.moved ? press.value : null
  paintLines3d(ctx, (px, py) => toPanel(view.value, size.value, px, py), props.lines, {
    lineId: props.lineId,
    vertexId: props.vertexId,
    aimLabel: props.aimLabel,
    moving,
    size: size.value,
  })
  const at = mouse.value
  if (!props.loupe || !at || !editable.value || view.value.scale >= LOUPE_BELOW || (press.value?.moved && !moving))
    return
  const photo = toPhoto(view.value, size.value, at.x, at.y)
  if (inPhoto(photo))
    paintTurnedLoupe(ctx, {
      img: imgEl.value,
      frame: frame.value,
      photo,
      turn: view.value.turn,
      mouse: at,
      size: size.value,
      colour: props.placing ? LINE_COLOUR : AIM_COLOUR,
    })
}
watch(
  [
    view,
    size,
    mouse,
    press,
    colourSafe,
    () => props.lines,
    () => props.lineId,
    () => props.vertexId,
    () => props.aimLabel,
  ],
  draw,
)

// ── The pointer ───────────────────────────────────────────────────────────────
const inPhoto = ({ px, py }) => px >= 0 && py >= 0 && px <= frame.value.width && py <= frame.value.height
const coords = (e) => {
  const r = box.value.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
// The point of the line marked here that a press at `at` takes.
function pointAt(at) {
  let best = null,
    reach = HIT_PX
  for (const v of props.lines.find((l) => l.id === props.lineId)?.vertices ?? []) {
    if (!v.mark) continue
    const p = toPanel(view.value, size.value, v.mark[0], v.mark[1])
    const d = Math.hypot(p.x - at.x, p.y - at.y)
    if (d <= reach) {
      best = v
      reach = d
    }
  }
  return best
}
const onPoint = computed(() => !!mouse.value && !!view.value && !press.value && !!pointAt(mouse.value))

function onDown(e) {
  if (e.button !== 0 || !view.value) return
  e.currentTarget.setPointerCapture(e.pointerId)
  const at = coords(e)
  const point = editable.value ? pointAt(at) : null
  press.value = { ...at, id: point?.id ?? null, mark: point?.mark, moved: false, view: view.value }
}
function onMove(e) {
  const at = coords(e)
  mouse.value = at
  const p = press.value
  if (!p) return
  const moved = p.moved || Math.hypot(at.x - p.x, at.y - p.y) > CLICK_PX
  if (!moved) return
  const from = toPhoto(p.view, size.value, p.x, p.y),
    to = toPhoto(p.view, size.value, at.x, at.y)
  if (p.id) {
    const px = Math.min(frame.value.width, Math.max(0, p.mark[0] + to.px - from.px))
    const py = Math.min(frame.value.height, Math.max(0, p.mark[1] + to.py - from.py))
    press.value = { ...p, moved, px, py }
  } else {
    press.value = { ...p, moved }
    view.value = { ...view.value, cx: p.view.cx + from.px - to.px, cy: p.view.cy + from.py - to.py }
  }
}
function onUp() {
  const p = press.value
  press.value = null
  if (!p || !view.value) return
  if (p.id) {
    if (p.moved) emit('move', { id: p.id, px: p.px, py: p.py })
    else emit('select', p.id)
    return
  }
  if (p.moved || !editable.value || !props.placing) return
  const photo = toPhoto(view.value, size.value, p.x, p.y)
  if (inPhoto(photo)) emit('place', photo)
}
function onWheel(e) {
  if (!view.value) return
  const { x, y } = coords(e)
  const whole = fitTurned(size.value, frame.value.width, frame.value.height, view.value.turn).scale
  view.value = zoomTurned(view.value, size.value, e.deltaY < 0 ? 1.2 : 1 / 1.2, x, y, whole / 2, MAX_SCALE)
}

defineExpose({ fit })
</script>

<template>
  <div
    ref="box"
    class="dp"
    :class="{ placing: placing && editable, grab: onPoint, dragging: press?.moved }"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="press = null"
    @pointerleave="mouse = null"
    @wheel.prevent="onWheel"
  >
    <img
      v-if="!image.previewPending && !image.previewFailed"
      ref="imgEl"
      class="dp-img"
      :class="{ pending: !transform }"
      :src="image.url"
      :alt="image.name"
      :style="{ transform }"
      draggable="false"
      @load="onLoad"
      @error="imagesStore.reportImageLoadError(image.id)"
    />
    <div v-else class="dp-wait">
      {{ image.previewFailed ? t('viewer.image.unavailable') : t('digitize3d.loading') }}
    </div>
    <canvas ref="canvas" class="dp-canvas"></canvas>
    <div v-if="transform && !editable" class="dp-locked">
      {{ reduced ? t('viewer.image.largeMark') : t('viewer.image.loadingFull') }}
    </div>
  </div>
</template>

<style scoped>
.dp {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--bg);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.dp.placing {
  cursor: crosshair;
}
.dp.grab {
  cursor: pointer;
}
.dp.dragging {
  cursor: grabbing;
}
.dp-img {
  position: absolute;
  top: 0;
  left: 0;
  max-width: none;
  transform-origin: 0 0;
}
.dp-img.pending {
  visibility: hidden;
}
.dp-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.dp-wait {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 13px;
  color: #aaa;
}
.dp-locked {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  padding: 4px 10px;
  border-radius: 5px;
  background: rgba(0, 0, 0, 0.7);
  color: #eee;
  font-size: 12px;
  pointer-events: none;
}
</style>
