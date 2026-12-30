<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from '../../composables/useI18n.js'
import { layoutMatchGraph, alignPositions } from '../../core/matchGraphLayout.js'

// Connected-Papers-style match graph: one node per image that appears in a verified
// pair, one edge per verified pair (thickness ∝ inlier count), drawn on a canvas in
// the ViewerMatch overlay style. Where each photo goes is core/matchGraphLayout.js:
// by matches alone (Force), at the camera positions (Geographic), or at the sparse
// model's cameras seen from above (Model).
//
// Node coordinates live in a fixed "world" space; a pan/zoom view transform maps
// world → screen so the graph can be panned (drag empty space) and zoomed (wheel /
// buttons).
//
// Nodes are draggable; clicking an edge selects the pair (drives the preview),
// double-clicking an edge toggles its exclusion from reconstruction. "Reset layout"
// recomputes the default arrangement, discarding any manual drags.
const props = defineProps({
  // From App.vue matchSummaries: { pairId, idAUuid, idBUuid, nameA, nameB,
  //   inlierCount, enabled, check: { verdict } | null } (the model check, pairAgreement.js).
  matchSummaries: { type: Array, default: () => [] },
  alignedUuids: { type: Object, default: () => new Set() },
  hasSparse: { type: Boolean, default: false },
  selectedPairId: { type: String, default: null },
  // Imported camera positions keyed by uuid ({ x, y } in project CRS). When present,
  // the geographic layout places those nodes at their real-world location.
  nodePositions: { type: Object, default: () => ({}) },
  // The sparse model's camera centres keyed by uuid ({ x, y } seen from above, in its
  // own frame): the Model layout, turned to nodePositions where photos have both.
  modelPositions: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['select', 'toggle-pair'])
const { t } = useI18n()

const canvasEl = ref(null)
const wrapEl = ref(null)
const hoverText = ref(null) // { text, x, y }

// Layout mode: 'model' (the sparse model's cameras), 'geo' (imported or EXIF positions)
// or 'force' (by matches alone). The graph opens in the first of them it can use.
const layoutMode = ref('force')
const hasGeo = computed(() => Object.keys(props.nodePositions || {}).length > 0)
const hasModel = computed(() => Object.keys(props.modelPositions || {}).length > 0)
const usable = (mode) => mode === 'force' || (mode === 'geo' ? hasGeo.value : hasModel.value)
const bestMode = () => (hasModel.value ? 'model' : hasGeo.value ? 'geo' : 'force')
// The model's frame has no north of its own: with camera positions it is turned to them,
// so Model and Geographic show the block the same way round.
const positionsOf = (mode) =>
  mode === 'geo'
    ? props.nodePositions
    : mode === 'model'
      ? alignPositions(props.modelPositions, props.nodePositions)
      : null
const modes = computed(() => [
  { id: 'force', label: t('matchList.graph.force'), reason: '' },
  { id: 'geo', label: t('matchList.graph.geographic'), reason: hasGeo.value ? '' : t('matchList.graph.geoNeeds') },
  { id: 'model', label: t('matchList.graph.model'), reason: hasModel.value ? '' : t('matchList.graph.modelNeeds') },
])

let ctx = null
let nodes = [] // { uuid, name, x, y, aligned }
let edges = [] // { a, b, pairId, inlierCount, enabled, verdict, w }
let nodeByUuid = new Map()
let topoKey = '' // signature of the pair set; a change forces a full re-layout
let raf = null
let dragNode = null
let dragMoved = false
let panning = false
let panMoved = false
let lastPan = { x: 0, y: 0 }
let W = 0,
  H = 0
// View transform: screen = world * scale + offset.
let scale = 1,
  ox = 0,
  oy = 0
const DPR = () => window.devicePixelRatio || 1

// ── World ⇄ screen ────────────────────────────────────────────────────────────
const sx = (wx) => wx * scale + ox
const sy = (wy) => wy * scale + oy
const wxFromScreen = (x) => (x - ox) / scale
const wyFromScreen = (y) => (y - oy) / scale

// ── Build graph from summaries ─────────────────────────────────────────────────
function build() {
  nodes = []
  edges = []
  nodeByUuid = new Map()

  const ensureNode = (uuid, name) => {
    let idx = nodeByUuid.get(uuid)
    if (idx == null) {
      idx = nodes.length
      nodes.push({ uuid, name, x: 0, y: 0, aligned: props.alignedUuids.has(uuid) })
      nodeByUuid.set(uuid, idx)
    }
    return idx
  }

  let maxInliers = 1
  for (const m of props.matchSummaries) maxInliers = Math.max(maxInliers, m.inlierCount)

  for (const m of props.matchSummaries) {
    const a = ensureNode(m.idAUuid, m.nameA)
    const b = ensureNode(m.idBUuid, m.nameB)
    edges.push({
      a,
      b,
      pairId: m.pairId,
      inlierCount: m.inlierCount,
      enabled: m.enabled !== false,
      verdict: m.check?.verdict ?? null,
      w: 0.8 + 3.2 * (m.inlierCount / maxInliers), // 0.8–4 px
    })
  }
  topoKey = pairSetKey()
  place()
}

// Place every node for the current layout mode (core/matchGraphLayout.js).
function place() {
  const source = usable(layoutMode.value) ? positionsOf(layoutMode.value) : null
  const layout = layoutMatchGraph({
    n: nodes.length,
    edges: edges.map((e) => ({ a: e.a, b: e.b, weight: e.inlierCount })),
    positions: source ? nodes.map((p) => source[p.uuid] ?? null) : null,
  })
  nodes.forEach((p, i) => {
    p.x = layout.x[i]
    p.y = layout.y[i]
  })
}

// Signature of the pair set — unchanged when only per-pair flags (enabled) toggle.
function pairSetKey() {
  return props.matchSummaries
    .map((m) => m.pairId)
    .sort()
    .join('|')
}

// Patch mutable per-pair/-node state (enabled, verdict, inliers, names, aligned) without
// disturbing the existing layout — a full rebuild would jarringly re-scatter every node.
function patch() {
  const byPair = new Map(props.matchSummaries.map((m) => [m.pairId, m]))
  let maxInliers = 1
  for (const m of props.matchSummaries) maxInliers = Math.max(maxInliers, m.inlierCount)
  for (const e of edges) {
    const m = byPair.get(e.pairId)
    if (m) {
      e.enabled = m.enabled !== false
      e.verdict = m.check?.verdict ?? null
      e.inlierCount = m.inlierCount
      e.w = 0.8 + 3.2 * (m.inlierCount / maxInliers)
      nodes[e.a].name = m.nameA
      nodes[e.b].name = m.nameB
    }
  }
  for (const p of nodes) p.aligned = props.alignedUuids.has(p.uuid)
}

// Rebuild + relayout when the topology changed; otherwise patch in place.
function sync() {
  if (pairSetKey() === topoKey) patch()
  else applyLayout()
}

// Full (re)layout: build the graph, place it, fit it to the viewport. Used on first
// mount, topology change, mode switch, and "Reset layout"; the layout is the same each
// time, so Reset only undoes the nodes the user dragged.
function applyLayout() {
  invalidate()
  build()
  fitView()
}

// ── View fitting ─────────────────────────────────────────────────────────────────
function nodeBounds() {
  let minx = Infinity,
    miny = Infinity,
    maxx = -Infinity,
    maxy = -Infinity
  for (const p of nodes) {
    minx = Math.min(minx, p.x)
    maxx = Math.max(maxx, p.x)
    miny = Math.min(miny, p.y)
    maxy = Math.max(maxy, p.y)
  }
  return { minx, miny, maxx, maxy }
}

// Zoom/pan so the whole graph fits the viewport with padding.
function fitView() {
  if (!nodes.length) {
    scale = 1
    ox = 0
    oy = 0
    return
  }
  const { minx, miny, maxx, maxy } = nodeBounds()
  const bw = maxx - minx || 1,
    bh = maxy - miny || 1
  const pad = 48
  scale = Math.max(0.05, Math.min((W - pad * 2) / bw, (H - pad * 2) / bh, 3))
  ox = (W - bw * scale) / 2 - minx * scale
  oy = (H - bh * scale) / 2 - miny * scale
}

// Zoom about a screen point, keeping that point fixed under the cursor.
function zoomAt(x, y, factor) {
  const ns = Math.max(0.05, Math.min(scale * factor, 6))
  const wx = wxFromScreen(x),
    wy = wyFromScreen(y)
  scale = ns
  ox = x - wx * scale
  oy = y - wy * scale
}

function onWheel(e) {
  const { x, y } = pos(e)
  zoomAt(x, y, Math.exp(-e.deltaY * 0.0015))
}

function zoomButton(factor) {
  zoomAt(W / 2, H / 2, factor)
}

// ── Rendering ───────────────────────────────────────────────────────────────────
// Redraw only when something changed: a new layout, any pointer/wheel/click on the
// graph (captured on the wrapper), a data or selection change, a resize. Drawing every
// frame cost ~0.3–1 s per frame at 200 k edges, for as long as the graph was open.
let dirty = true
// The loop runs only while there is something to draw; a change restarts it.
const invalidate = () => {
  dirty = true
  if (!raf && ctx) raf = requestAnimationFrame(loop)
}
function loop() {
  raf = null
  if (!dirty) return
  dirty = false
  draw()
  raf = requestAnimationFrame(loop)
}

function draw() {
  if (!ctx) return
  const dpr = DPR()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)

  // Edges
  for (const e of edges) {
    const a = nodes[e.a],
      b = nodes[e.b]
    const sel = e.pairId === props.selectedPairId
    ctx.beginPath()
    ctx.moveTo(sx(a.x), sy(a.y))
    ctx.lineTo(sx(b.x), sy(b.y))
    ctx.lineWidth = sel ? e.w + 1.5 : e.w
    if (!e.enabled) {
      ctx.strokeStyle = sel ? 'rgba(240,80,80,0.9)' : 'rgba(150,150,150,0.4)'
      ctx.setLineDash([4, 4])
    } else {
      // A pair that may be false (it holds a misplaced photo) in solid orange; the other
      // disagreeing ones in a muted red; the rest green.
      ctx.strokeStyle = sel
        ? '#f0a500'
        : e.verdict === 'holds'
          ? 'rgba(235,140,40,0.95)'
          : e.verdict === 'disagrees' || e.verdict === 'overruled'
            ? 'rgba(210,120,100,0.6)'
            : 'rgba(120,180,120,0.45)'
      ctx.setLineDash([])
    }
    ctx.stroke()
  }
  ctx.setLineDash([])

  // Nodes
  for (const p of nodes) {
    ctx.beginPath()
    ctx.arc(sx(p.x), sy(p.y), 7, 0, Math.PI * 2)
    if (props.hasSparse && !p.aligned) {
      ctx.fillStyle = 'rgba(120,130,140,0.55)' // unaligned: faded grey
    } else {
      ctx.fillStyle = '#0e639c'
    }
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#fff'
    ctx.stroke()
  }
}

// ── Hit testing (screen space) ────────────────────────────────────────────────────
function pos(e) {
  const r = canvasEl.value.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function nodeAt(x, y) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const p = nodes[i]
    if ((x - sx(p.x)) ** 2 + (y - sy(p.y)) ** 2 <= 100) return p
  }
  return null
}

// Distance from point to a segment, for edge hit-testing.
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax,
    dy = by - ay
  const len2 = dx * dx + dy * dy || 1e-6
  let t = ((px - ax) * dx + (py - ay) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const cx = ax + t * dx,
    cy = ay + t * dy
  return Math.hypot(px - cx, py - cy)
}

function edgeAt(x, y) {
  let best = null,
    bestD = 6
  for (const e of edges) {
    const a = nodes[e.a],
      b = nodes[e.b]
    const d = distToSeg(x, y, sx(a.x), sy(a.y), sx(b.x), sy(b.y))
    if (d < bestD) {
      bestD = d
      best = e
    }
  }
  return best
}

// ── Interaction ─────────────────────────────────────────────────────────────────
function onDown(e) {
  // Only the main button drags or pans: a right-click's mouseup goes to the context menu.
  if (e.button !== 0) return
  const { x, y } = pos(e)
  const node = nodeAt(x, y)
  if (node) {
    dragNode = node
    dragMoved = false
    return
  }
  // Empty space → pan.
  panning = true
  panMoved = false
  lastPan = { x, y }
}

function onMove(e) {
  const { x, y } = pos(e)
  if (dragNode) {
    dragNode.x = wxFromScreen(x)
    dragNode.y = wyFromScreen(y)
    dragMoved = true
    return
  }
  if (panning) {
    ox += x - lastPan.x
    oy += y - lastPan.y
    lastPan = { x, y }
    panMoved = true
    hoverText.value = null
    canvasEl.value.style.cursor = 'grabbing'
    return
  }
  // Hover label for nodes and edges.
  const node = nodeAt(x, y)
  if (node) {
    hoverText.value = {
      text: props.hasSparse && !node.aligned ? t('matchList.graph.notAligned', { name: node.name }) : node.name,
      x,
      y,
    }
    canvasEl.value.style.cursor = 'grab'
    return
  }
  const edge = edgeAt(x, y)
  if (edge) {
    const a = nodes[edge.a],
      b = nodes[edge.b]
    hoverText.value = {
      text: [
        t('matchList.graph.hover', { a: a.name, b: b.name, n: edge.inlierCount }),
        ...(edge.enabled ? [] : [t('matchList.graph.hoverExcluded')]),
        ...(edge.verdict ? [t(`matchList.verdict.${edge.verdict}`)] : []),
      ].join(' · '),
      x,
      y,
    }
    canvasEl.value.style.cursor = 'pointer'
  } else {
    hoverText.value = null
    canvasEl.value.style.cursor = 'default'
  }
}

function onUp(e) {
  if (e.button !== 0) return
  if (dragNode) {
    dragNode = null
    if (dragMoved) return
  }
  if (panning) {
    panning = false
    canvasEl.value.style.cursor = 'default'
    if (panMoved) return // a pan gesture, not a click
  }
  const { x, y } = pos(e)
  if (nodeAt(x, y)) return
  const edge = edgeAt(x, y)
  if (edge) emit('select', edge.pairId)
}

function onDblClick(e) {
  const { x, y } = pos(e)
  const edge = edgeAt(x, y)
  if (edge) emit('toggle-pair', edge.pairId)
}

function onLeave() {
  dragNode = null
  panning = false
  hoverText.value = null
  if (canvasEl.value) canvasEl.value.style.cursor = 'default'
}

// ── Toolbar actions ───────────────────────────────────────────────────────────────
// Whether the user picked the layout: a Force layout they chose (and the nodes they
// dragged in it) stays when positions arrive; one the graph fell back to moves to them.
let chosen = false
function setMode(mode) {
  if (layoutMode.value === mode || !usable(mode)) return
  layoutMode.value = mode
  chosen = true
  applyLayout()
}

function resetLayout() {
  applyLayout()
}

// ── Sizing / lifecycle ──────────────────────────────────────────────────────────
function resize() {
  const el = wrapEl.value
  if (!el || !canvasEl.value) return
  const prevW = W,
    prevH = H
  W = el.clientWidth
  H = el.clientHeight
  const dpr = DPR()
  canvasEl.value.width = Math.round(W * dpr)
  canvasEl.value.height = Math.round(H * dpr)
  canvasEl.value.style.width = `${W}px`
  canvasEl.value.style.height = `${H}px`
  // Keep the graph framed after the first real size is known.
  if (!prevW && !prevH && nodes.length) fitView()
}

let ro = null
onMounted(() => {
  ctx = canvasEl.value.getContext('2d')
  resize()
  layoutMode.value = bestMode()
  applyLayout()
  ro = new ResizeObserver(() => {
    resize()
    invalidate()
  })
  ro.observe(wrapEl.value)
  invalidate()
})

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf)
  ro?.disconnect()
})

// Re-sync when summaries change: full re-layout on topology change, in-place patch
// when only flags (enabled/aligned) toggled. Not deep: the summaries are a computed
// (App.vue) that rebuilds the whole array on any change, so its identity moves on
// every flag toggle too, and a deep watch traversed every field of every pair (10⁵
// objects) on each trigger.
watch(
  () => props.matchSummaries,
  () => {
    sync()
    invalidate()
  },
)
watch(
  () => props.alignedUuids,
  () => {
    patch()
    invalidate()
  },
)
watch([() => props.selectedPairId, () => props.hasSparse], invalidate)
// New positions (an import, a restore, a new model) move a layout built on them.
// The objects are rebuilt on any photo change, so only a moved position counts: a
// drag made meanwhile stays.
const samePositions = (a = {}, b = {}) => {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => b[k] && a[k].x === b[k].x && a[k].y === b[k].y)
}
watch(
  () => props.nodePositions,
  (now, before) => {
    if (layoutMode.value === 'geo' && usable('geo') && !samePositions(now, before)) applyLayout()
  },
)
// The Model layout is turned to the camera positions, so it moves with either.
watch([() => props.modelPositions, () => props.nodePositions], ([model, geo], [model0, geo0]) => {
  if (layoutMode.value === 'model' && usable('model') && !(samePositions(model, model0) && samePositions(geo, geo0)))
    applyLayout()
})
// Positions may arrive after the dialog opens (a camera import, a finished Sparse
// Model): a graph laid out by matches alone moves to them. A mode whose positions went
// away (the model was deleted) falls back to the best one left.
watch([hasGeo, hasModel], () => {
  const best = bestMode()
  if ((layoutMode.value === 'force' && best !== 'force' && !chosen) || !usable(layoutMode.value)) {
    layoutMode.value = best
    applyLayout()
    invalidate()
  }
})
</script>

<template>
  <div
    ref="wrapEl"
    class="graph-wrap"
    @mousedown.capture="invalidate"
    @mousemove.capture="invalidate"
    @mouseup.capture="invalidate"
    @mouseleave.capture="invalidate"
    @dblclick.capture="invalidate"
    @wheel.capture="invalidate"
    @click.capture="invalidate"
  >
    <canvas
      ref="canvasEl"
      class="graph-canvas"
      @mousedown="onDown"
      @mousemove="onMove"
      @mouseup="onUp"
      @mouseleave="onLeave"
      @dblclick="onDblClick"
      @wheel.prevent="onWheel"
    />

    <!-- Toolbar: layout mode, reset, zoom -->
    <div class="graph-toolbar">
      <div class="mode-toggle">
        <button
          v-for="m in modes"
          :key="m.id"
          class="mode-btn"
          :class="{ active: layoutMode === m.id }"
          :disabled="!!m.reason"
          :title="m.reason || t(`matchList.graph.${m.id}Tip`)"
          @click="setMode(m.id)"
        >
          {{ m.label }}
        </button>
      </div>
      <button class="tool-btn" :title="t('matchList.graph.resetTip')" @click="resetLayout">
        {{ t('matchList.graph.reset') }}
      </button>
      <div class="zoom-group">
        <button
          class="tool-btn icon"
          :title="t('matchList.graph.zoomIn')"
          :aria-label="t('matchList.graph.zoomIn')"
          @click="zoomButton(1.25)"
        >
          +
        </button>
        <button
          class="tool-btn icon"
          :title="t('matchList.graph.zoomOut')"
          :aria-label="t('matchList.graph.zoomOut')"
          @click="zoomButton(0.8)"
        >
          −
        </button>
        <button
          class="tool-btn icon"
          :title="t('matchList.graph.fit')"
          :aria-label="t('matchList.graph.fit')"
          @click="fitView"
        >
          ⤢
        </button>
      </div>
    </div>

    <div v-if="!matchSummaries.length" class="graph-empty">{{ t('matchList.graph.empty') }}</div>
    <div v-if="hoverText" class="graph-hover" :style="{ left: hoverText.x + 12 + 'px', top: hoverText.y + 12 + 'px' }">
      {{ hoverText.text }}
    </div>
    <div class="graph-hint">
      {{ t('matchList.graph.hint') }}
    </div>
  </div>
</template>

<style scoped>
.graph-wrap {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--bg);
}

.graph-canvas {
  display: block;
}

.graph-empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--text-dim);
  font-style: italic;
}

/* Top-left controls */
.graph-toolbar {
  position: absolute;
  top: 8px;
  left: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  z-index: 3;
}

.mode-toggle {
  display: flex;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  overflow: hidden;
}

.mode-btn {
  background: var(--panel);
  border: none;
  color: var(--text-dim);
  font: inherit;
  font-size: 11px;
  padding: 3px 9px;
  cursor: pointer;
}
.mode-btn:hover:not(:disabled) {
  background: var(--hover-bg);
  color: var(--text);
}
.mode-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.mode-btn.active {
  background: var(--accent);
  color: #fff;
}

.tool-btn {
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text-dim);
  font: inherit;
  font-size: 11px;
  padding: 3px 9px;
  cursor: pointer;
}
.tool-btn:hover {
  background: var(--hover-bg);
  color: var(--text);
}

.zoom-group {
  display: flex;
  gap: 4px;
}

.tool-btn.icon {
  width: 24px;
  padding: 3px 0;
  text-align: center;
  font-size: 13px;
  line-height: 1;
}

.graph-hover {
  position: absolute;
  padding: 3px 7px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  font-size: 11px;
  color: var(--text);
  pointer-events: none;
  white-space: nowrap;
  z-index: 2;
}

.graph-hint {
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 10px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  font-size: 11px;
  color: var(--text-dim);
  pointer-events: none;
  white-space: nowrap;
}
</style>
