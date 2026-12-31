<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, ref, shallowRef } from 'vue'
import DigitizePanel from './DigitizePanel.vue'
import { t, tx } from '../../composables/useI18n.js'
import { readableMetric } from '../../core/products/cloudUnits.js'
import { toPanel } from '../../utils/turnedView.js'

// Digitize 3D (Tools ▸ Measure): two photos side by side, the line drawn in the left one and
// each of its points found again in the right one, which gives them their place in 3D. `tool`
// is composables/useDigitize3d.js, which holds the state and reads the clicks; the edits go
// through the host, which holds them back during a run.
const props = defineProps({
  tool: { type: Object, required: true },
  images: { type: Array, default: () => [] },
})
const emit = defineEmits([
  'draw', // a click on the left { px, py }
  'find', // a click on the right { px, py }
  'move-mark', // { id, imageId, px, py }
  'set-kind',
  'remove-line',
  'remove-vertex',
  'export',
])

const imageOf = (id) => props.images.find((i) => i.id === id) ?? null
const left = computed(() => imageOf(props.tool.leftId))
const right = computed(() => imageOf(props.tool.rightId))
const kinds = computed(() =>
  ['line', 'polygon'].map((id) => ({ id, label: t(`digitize3d.kind.${id}`), tip: t(`digitize3d.kindTip.${id}`) })),
)

// What the next click does.
const instruction = computed(() => {
  const { line, step, targetNumber: n, kind } = props.tool
  if (!left.value) return t(props.images.some((i) => i.loading) ? 'digitize3d.loading' : 'digitize3d.noPhotos')
  if (step === 'find') return t(right.value ? 'digitize3d.do.find' : 'digitize3d.do.nowhere', { n })
  return line ? t('digitize3d.do.next', { name: line.name }) : t('digitize3d.do.first', { kind })
})
const lengthText = (length) => {
  if (!length) return null
  if (length.unit !== 'm') return t('digitize3d.lengthValue', { v: length.length, unit: t('digitize3d.modelUnits') })
  const r = readableMetric(length.length)
  return t('digitize3d.lengthValue', { v: r.v, unit: r.unit })
}
const progress = computed(() => {
  const row = props.tool.lineRow
  if (!row?.points) return null
  return { text: t('digitize3d.progress', { n: row.in3d, all: row.points }), length: lengthText(row.length) }
})

// The right photo at the left one's size on the ground, or closer.
const leftView = shallowRef(null) // { view, size } of each panel
const rightView = shallowRef(null)
const leftPanel = ref(null)
const rightPanel = ref(null)
const rightFocus = computed(() => {
  const f = props.tool.rightFocus
  return f ? { at: f.at, scale: (leftView.value?.view.scale ?? 0) / f.ratio } : null
})
// Read once per place to look at: zooming the left photo does not move the right one.
const heldFocus = computed((was) =>
  was?.of === props.tool.rightFocus ? was : { of: props.tool.rightFocus, focus: rightFocus.value },
)
// The point being found, close up in a corner of the left photo: as large as the right one
// shows it, so the two can be compared, and to set its mark there to the pixel. Not when the
// left photo is that close itself.
const closeUp = computed(() => {
  const { target, leftId, rightFocus: f } = props.tool
  const mark = target?.marks.find((m) => m.imageId === leftId)
  if (!mark || !f || !rightView.value || !leftView.value) return null
  const scale = rightView.value.view.scale * f.ratio
  if (leftView.value.view.scale > scale / 2) return null
  const { view, size } = leftView.value
  const p = toPanel(view, size, mark.px, mark.py)
  // Out of the way of the point itself.
  return { id: target.id, at: [mark.px, mark.py], scale, top: p.x < size.w / 2 && p.y > size.h / 2 }
})
// Where it looks is read once per point and photo, so correcting the mark does not move it.
const closeUpFocus = computed((was) => {
  const c = closeUp.value
  const key = c ? `${c.id} ${props.tool.leftId} ${props.tool.rightId}` : null
  return was && was.key === key ? was : { key, focus: c ? { at: c.at, scale: c.scale } : null }
})
const aimLabel = computed(() => (props.tool.targetNumber ? t('digitize3d.aim', { n: props.tool.targetNumber }) : ''))
const markedId = computed(() => props.tool.target?.id ?? props.tool.vertexId)
const noted = computed(() => props.tool.noted)
const notedText = computed(() => {
  const v = noted.value
  if (!v) return ''
  if (v.why) return tx(v.why)
  return t('digitize3d.point.good', { photos: v.photos, rms: v.rmsPx })
})
const otherTitle = computed(() =>
  props.tool.partners.length > 1
    ? t('digitize3d.otherTip', { n: props.tool.partners.length })
    : t(props.tool.line ? 'digitize3d.otherNone' : 'digitize3d.otherNoPoint'),
)
</script>

<template>
  <section class="dz" data-test="digitize-3d" :aria-label="t('digitize3d.title')">
    <header class="dz-bar">
      <div class="dz-kinds">
        <button
          v-for="k in kinds"
          :key="k.id"
          :class="{ active: k.id === tool.kind }"
          :aria-pressed="k.id === tool.kind"
          :title="k.tip"
          @click="emit('set-kind', k.id)"
        >
          {{ k.label }}
        </button>
      </div>
      <strong class="dz-do" data-test="digitize-instruction" aria-live="polite">{{ instruction }}</strong>
      <span v-if="progress" class="dz-progress">
        {{ progress.text }}<template v-if="progress.length"> · {{ progress.length }}</template>
      </span>
      <button
        class="btn dz-finish"
        :disabled="!tool.line"
        :title="t(tool.line ? 'digitize3d.finishTip' : 'digitize3d.finishNone')"
        @click="tool.finishLine()"
      >
        {{ t('digitize3d.finish', { kind: tool.kind }) }}
      </button>
    </header>

    <div class="dz-photos">
      <div class="dz-side" :class="{ now: tool.step === 'draw' }">
        <div class="dz-head">
          <span class="dz-badge">{{ 1 }}</span>
          <b>{{ t('digitize3d.left') }}</b>
          <span class="dz-space"></span>
          <button class="dz-small" :title="t('digitize3d.prev')" @click="tool.stepLeft(-1)">{{ '‹' }}</button>
          <select
            class="dz-pick"
            :value="tool.leftId"
            :title="t('digitize3d.pickPhoto')"
            :aria-label="t('digitize3d.pickPhoto')"
            @change="tool.showLeft(tool.photos[$event.target.selectedIndex].id)"
          >
            <option v-for="p in tool.photos" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <button class="dz-small" :title="t('digitize3d.nextPhoto')" @click="tool.stepLeft(1)">{{ '›' }}</button>
          <button class="dz-small" :title="t('digitize3d.turn')" @click="tool.turnLeft()">{{ '⟳' }}</button>
          <button class="dz-small" :title="t('digitize3d.whole')" @click="leftPanel?.fit()">{{ '⤢' }}</button>
        </div>
        <div class="dz-photo">
          <DigitizePanel
            v-if="left"
            ref="leftPanel"
            data-test="digitize-left"
            :image="left"
            :lines="tool.inLeft"
            :line-id="tool.lineId"
            :vertex-id="markedId"
            :turn="tool.leftTurn"
            :focus="tool.leftFocus"
            @view="leftView = $event"
            @place="emit('draw', $event)"
            @select="tool.selectVertex($event)"
            @move="emit('move-mark', { ...$event, imageId: tool.leftId })"
          />
          <div
            v-if="left && closeUp"
            class="dz-close"
            :class="{ top: closeUp.top }"
            :title="t('digitize3d.closeUpTip')"
          >
            <DigitizePanel
              data-test="digitize-close"
              :image="left"
              :lines="tool.inLeft"
              :line-id="tool.lineId"
              :turn="tool.leftTurn"
              :focus="closeUpFocus.focus"
              :loupe="false"
              @place="emit('move-mark', { ...$event, id: closeUp.id, imageId: tool.leftId })"
              @move="emit('move-mark', { ...$event, imageId: tool.leftId })"
            />
            <span class="dz-close-name">{{ t('digitize3d.closeUp', { n: tool.targetNumber }) }}</span>
          </div>
        </div>
      </div>

      <div class="dz-side" :class="{ now: tool.step === 'find' }">
        <div class="dz-head">
          <span class="dz-badge">{{ 2 }}</span>
          <b>{{ t('digitize3d.right') }}</b>
          <span class="dz-space"></span>
          <span v-if="right" class="dz-name" :title="right.name">{{ right.name }}</span>
          <span v-if="tool.partner" class="dz-angle" :title="t('digitize3d.angleTip')">
            {{ t('digitize3d.angle', { deg: tool.partner.angleDeg }) }}
          </span>
          <button
            class="dz-small wide"
            :disabled="tool.partners.length < 2"
            :title="otherTitle"
            @click="tool.otherPhoto()"
          >
            {{ t('digitize3d.other') }}
          </button>
          <button v-if="right" class="dz-small" :title="t('digitize3d.whole')" @click="rightPanel?.fit()">
            {{ '⤢' }}
          </button>
        </div>
        <div class="dz-photo">
          <DigitizePanel
            v-if="right"
            ref="rightPanel"
            data-test="digitize-right"
            :image="right"
            :lines="tool.inRight"
            :line-id="tool.lineId"
            :vertex-id="markedId"
            :turn="tool.rightTurn"
            :focus="heldFocus.focus"
            :aim-label="aimLabel"
            :placing="tool.step === 'find'"
            @view="rightView = $event"
            @place="emit('find', $event)"
            @select="tool.selectVertex($event)"
            @move="emit('move-mark', { ...$event, imageId: tool.rightId })"
          />
          <div v-else class="dz-empty">
            <p v-if="tool.step === 'find'">{{ t('digitize3d.nowhere') }}</p>
            <template v-else>
              <p class="dz-lead">{{ t('digitize3d.how.lead') }}</p>
              <ol>
                <li>{{ t('digitize3d.how.one') }}</li>
                <li>{{ t('digitize3d.how.two') }}</li>
                <li>{{ t('digitize3d.how.three') }}</li>
              </ol>
            </template>
          </div>
        </div>
      </div>

      <div v-if="noted" class="dz-note" data-test="digitize-note">
        <span class="dz-dot" :class="noted.state"></span>
        <span
          ><b>{{ t('digitize3d.point.name', { n: noted.n }) }}</b> · {{ notedText }}</span
        >
        <button v-if="!noted.chosen" class="dz-small wide" @click="tool.selectVertex(noted.id, { close: true })">
          {{ t('digitize3d.point.show') }}
        </button>
        <button v-else class="dz-small wide" @click="emit('remove-vertex', noted.id)">
          {{ t('digitize3d.point.remove') }}
        </button>
      </div>
    </div>

    <footer class="dz-lines">
      <span class="dz-dim">{{ t(tool.lineRows.length ? 'digitize3d.lines' : 'digitize3d.noLines') }}</span>
      <div class="dz-chips">
        <span v-for="l in tool.lineRows" :key="l.id" class="dz-chip" :class="{ active: l.id === tool.lineId }">
          <button
            class="dz-chip-pick"
            :title="t(l.id === tool.lineId ? 'digitize3d.finishTip' : 'digitize3d.pickLine', { name: l.name })"
            @click="tool.selectLine(l.id)"
          >
            {{ l.name }}
            <span class="dz-dim">{{
              lengthText(l.length) ?? t('digitize3d.progress', { n: l.in3d, all: l.points })
            }}</span>
          </button>
          <button
            class="dz-chip-x"
            :title="t('digitize3d.removeLine')"
            :aria-label="t('digitize3d.removeLine')"
            @click="emit('remove-line', l.id)"
          >
            {{ '×' }}
          </button>
        </span>
      </div>
      <template v-if="tool.lineRows.length">
        <label class="dz-check">
          <input type="checkbox" :checked="tool.showIn3d" @change="tool.setShowIn3d($event.target.checked)" />
          {{ t('digitize3d.showIn3d') }}
        </label>
        <button
          class="btn"
          :disabled="!tool.canExport"
          :title="t(tool.canExport ? 'digitize3d.exportTip' : 'digitize3d.exportNone')"
          @click="emit('export')"
        >
          {{ t('digitize3d.export') }}
        </button>
      </template>
    </footer>
  </section>
</template>

<style scoped>
.dz {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--text);
  font-size: 13px;
  container-type: inline-size;
}
.dz-bar,
.dz-lines {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: var(--panel);
}
.dz-bar {
  border-bottom: 1px solid var(--panel-border);
}
.dz-lines {
  border-top: 1px solid var(--panel-border);
  padding-block: 6px;
  /* The same with and without lines, so the photos do not change size at the first click. */
  min-height: 44px;
  box-sizing: border-box;
}
.dz-kinds {
  flex: 0 0 auto;
  display: flex;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  overflow: hidden;
}
.dz-kinds button {
  padding: 5px 12px;
  background: none;
  border: none;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.dz-kinds button:hover:not(.active) {
  background: var(--hover-bg);
}
.dz-kinds button.active {
  background: var(--accent);
  color: #fff;
}
.dz-do {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}
.dz-progress {
  color: var(--text-dim);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.dz-finish {
  white-space: nowrap;
}
.dz-photos {
  position: relative;
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  background: var(--panel-border);
}
.dz-side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--panel);
}
.dz-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 8px;
  border-top: 3px solid transparent;
  white-space: nowrap;
}
.dz-side.now .dz-head {
  border-top-color: var(--accent-hover);
}
.dz-side:not(.now) .dz-head b {
  color: var(--text-dim);
}
.dz-badge {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px solid var(--text-dim);
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 700;
}
.dz-side.now .dz-badge {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
  color: #fff;
}
.dz-space {
  flex: 1;
}
.dz-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dz-name,
.dz-angle,
.dz-dim {
  color: var(--text-dim);
  font-size: 12px;
}
.dz-pick {
  min-width: 0;
  max-width: 180px;
  height: 24px;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
}
.dz-small {
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  background: none;
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.dz-small.wide {
  flex: 0 0 auto;
  padding: 0 10px;
  font-size: 12px;
}
.dz-small:hover:not(:disabled) {
  background: var(--hover-bg);
}
.dz-small:disabled {
  opacity: 0.45;
  cursor: default;
}
.dz-photo {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.dz-close {
  position: absolute;
  left: 10px;
  bottom: 10px;
  width: clamp(120px, 32%, 240px);
  aspect-ratio: 1;
  max-height: 60%;
  border: 2px solid #ffe14d;
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
}
.dz-close.top {
  top: 10px;
  bottom: auto;
}
.dz-close-name {
  position: absolute;
  inset: 0 0 auto;
  padding: 2px 6px;
  background: rgba(0, 0, 0, 0.65);
  color: #ffe14d;
  font-size: 11px;
  font-weight: 600;
  pointer-events: none;
}
.dz-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  padding: 24px max(24px, 12%);
  background: var(--bg);
  line-height: 1.5;
}
.dz-empty p,
.dz-empty ol {
  margin: 0;
}
.dz-empty ol {
  padding-left: 20px;
  color: var(--text-dim);
}
.dz-lead {
  font-size: 15px;
  font-weight: 600;
}
.dz-note {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100% - 28px);
  padding: 7px 12px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
}
.dz-dot {
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #ff4fd8;
}
.dz-dot.solved {
  background: var(--tone-good);
}
.dz-dot.weak {
  background: var(--tone-warn);
}
.dz-dot.failed {
  background: var(--tone-bad);
}
.dz-chips {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 6px;
  overflow-x: auto;
}
.dz-chip {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  border: 1px solid var(--panel-border);
  border-radius: 14px;
}
.dz-chip.active {
  border-color: #ff4fd8;
}
.dz-chip button {
  background: none;
  border: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.dz-chip-pick {
  padding: 3px 2px 3px 12px;
}
.dz-chip-x {
  padding: 3px 10px 3px 6px;
  opacity: 0.6;
}
.dz-chip-x:hover {
  opacity: 1;
}
.dz-check {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
/* A narrow window: one photo above the other. */
@container (max-width: 760px) {
  .dz-bar {
    flex-wrap: wrap;
  }
  .dz-photos {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr 1fr;
  }
}
</style>
