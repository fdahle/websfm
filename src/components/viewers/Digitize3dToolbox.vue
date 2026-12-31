<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import FloatingToolbox from './FloatingToolbox.vue'
import { t, tx } from '../../composables/useI18n.js'
import { readableMetric } from '../../core/products/cloudUnits.js'

// Digitize 3D's toolbox over a photo (composables/useDigitize3d.js, which holds the tool's
// state and reads the clicks): the lines, the corners of the one being drawn with how well
// each is measured, and the photo to mark the next one in.
const props = defineProps({
  lines: { type: Array, default: () => [] }, // [{ id, name, kind }]
  line: { type: Object, default: null }, // the one a click draws on
  newKind: { type: String, default: 'line' },
  vertices: { type: Array, default: () => [] }, // useDigitize3d ▸ vertexRows
  vertexId: { type: String, default: null },
  aligned: { type: Boolean, default: true }, // the photo in front has a camera
  nextPhoto: { type: Object, default: null }, // { imageId, name, vertex }
  length: { type: Object, default: null }, // { length, unit }
  showIn3d: { type: Boolean, default: true },
  canExport: { type: Boolean, default: false },
})
const emit = defineEmits([
  'close',
  'select-line',
  'remove-line',
  'select-vertex',
  'remove-vertex',
  'new-line',
  'set-kind',
  'next-photo',
  'update:showIn3d',
  'export',
])

const chosen = computed(() => props.vertices.find((v) => v.id === props.vertexId) ?? null)
const instruction = computed(() => {
  if (!props.aligned) return t('digitize3d.click.notAligned')
  if (!props.line) return t('digitize3d.click.newLine', { kind: props.newKind })
  if (!chosen.value) return t('digitize3d.click.newVertex', { name: props.line.name })
  return t(`digitize3d.click.${chosen.value.here ? 'move' : 'mark'}`, { n: chosen.value.n, name: props.line.name })
})
const nextTitle = computed(() => {
  if (props.nextPhoto) return t('digitize3d.nextTip', { name: props.nextPhoto.name, n: props.nextPhoto.vertex })
  return t(props.vertices.length ? 'digitize3d.nextNone' : 'digitize3d.nextNoVertex')
})
const lengthText = computed(() => {
  if (!props.length) return null
  const { length, unit } = props.length
  if (unit !== 'm') return t('digitize3d.lengthValue', { v: length, unit: t('digitize3d.modelUnits') })
  const r = readableMetric(length)
  return t('digitize3d.lengthValue', { v: r.v, unit: r.unit })
})
const vertexTitle = (v) => (v.why ? tx(v.why) : t('digitize3d.selectVertex'))
</script>

<template>
  <FloatingToolbox
    id="digitize-3d"
    :title="t('digitize3d.title')"
    :width="236"
    :close-title="t('digitize3d.close')"
    close-key="app.escape"
    @close="emit('close')"
  >
    <div class="dt-line" data-test="digitize-instruction">{{ instruction }}</div>

    <div class="dt-row">
      <button
        class="dt-new"
        :class="{ active: !line && newKind === 'line' }"
        :title="t('digitize3d.newLineTip')"
        @click="emit('new-line', 'line')"
      >
        {{ t('digitize3d.newLine') }}
      </button>
      <button
        class="dt-new"
        :class="{ active: !line && newKind === 'polygon' }"
        :title="t('digitize3d.newPolygonTip')"
        @click="emit('new-line', 'polygon')"
      >
        {{ t('digitize3d.newPolygon') }}
      </button>
    </div>

    <div class="dt-group">{{ t('digitize3d.lines', { n: lines.length }) }}</div>
    <div class="dt-list short">
      <div v-for="l in lines" :key="l.id" class="dt-item" :class="{ active: l.id === line?.id }">
        <button class="dt-pick" :title="t('digitize3d.pickLine', { name: l.name })" @click="emit('select-line', l.id)">
          <span class="dt-name">{{ l.name }}</span>
        </button>
        <button class="dt-del" :title="t('digitize3d.removeLine')" @click.stop="emit('remove-line', l.id)">×</button>
      </div>
      <div v-if="!lines.length" class="dt-empty">{{ t('digitize3d.noLines') }}</div>
    </div>

    <template v-if="line">
      <div class="dt-group">{{ t('digitize3d.vertices', { name: line.name }) }}</div>
      <div class="dt-list">
        <div v-for="v in vertices" :key="v.id" class="dt-item" :class="{ active: v.id === vertexId }">
          <button class="dt-pick" :title="vertexTitle(v)" @click="emit('select-vertex', v.id)">
            <span
              class="dt-dot"
              :class="{ on: v.here }"
              :title="t(v.here ? 'digitize3d.vertex.here' : 'digitize3d.vertex.notHere')"
            ></span>
            <span>{{ v.n }}</span>
            <span class="dt-state" :class="v.state">{{ tx(v.text) }}</span>
          </button>
          <button class="dt-del" :title="t('digitize3d.removeVertex')" @click.stop="emit('remove-vertex', v.id)">
            ×
          </button>
        </div>
      </div>

      <button class="tb-textbtn dt-btn" :disabled="!nextPhoto" :title="nextTitle" @click="emit('next-photo')">
        {{ t('digitize3d.next') }}
      </button>

      <div v-if="lengthText" class="dt-fact">
        <span>{{ t(line.kind === 'polygon' ? 'digitize3d.perimeter' : 'digitize3d.length') }}</span>
        <span>{{ lengthText }}</span>
      </div>
      <label class="dt-check" :title="t('digitize3d.closedTip')">
        <input
          type="checkbox"
          :checked="line.kind === 'polygon'"
          @change="emit('set-kind', $event.target.checked ? 'polygon' : 'line')"
        />
        {{ t('digitize3d.closed') }}
      </label>
    </template>

    <template v-if="lines.length">
      <label class="dt-check">
        <input type="checkbox" :checked="showIn3d" @change="emit('update:showIn3d', $event.target.checked)" />
        {{ t('digitize3d.showIn3d') }}
      </label>
      <button
        class="tb-textbtn dt-btn"
        :disabled="!canExport"
        :title="t(canExport ? 'digitize3d.exportTip' : 'digitize3d.exportNone')"
        @click="emit('export')"
      >
        {{ t('digitize3d.export') }}
      </button>
    </template>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.dt-line {
  font-size: 12px;
  color: var(--text);
  margin-bottom: 6px;
}
.dt-row {
  display: flex;
  gap: 4px;
}
.dt-new {
  flex: 1;
  text-align: left;
  background: none;
  border: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-dim);
  padding: 4px 6px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.dt-new:hover,
.dt-item:hover {
  background: var(--hover-bg);
}
.dt-new.active,
.dt-item.active {
  background: var(--accent);
  color: #fff;
}
.dt-group {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-dim);
  padding: 6px 6px 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dt-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: min(200px, 30vh);
  overflow-y: auto;
}
.dt-list.short {
  max-height: min(110px, 20vh);
}
.dt-item {
  display: flex;
  align-items: center;
  border-radius: 4px;
  color: var(--text);
}
.dt-pick {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  text-align: left;
  background: none;
  border: none;
  color: inherit;
  font-size: 12px;
  padding: 4px 6px;
  cursor: pointer;
}
.dt-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dt-state {
  margin-left: auto;
  color: var(--text-dim);
}
.dt-state.weak,
.dt-state.failed {
  color: #e0a030;
}
.dt-item.active .dt-state {
  color: #fff;
}
.dt-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  border: 1px solid currentColor;
}
.dt-dot.on {
  background: currentColor;
}
.dt-del {
  flex: 0 0 auto;
  background: none;
  border: none;
  color: inherit;
  opacity: 0.6;
  font-size: 14px;
  line-height: 1;
  padding: 2px 6px;
  cursor: pointer;
}
.dt-del:hover {
  opacity: 1;
}
.dt-btn {
  display: block;
  width: 100%;
  margin-top: 6px;
  font-size: 12px;
}
.dt-fact {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  padding: 6px 6px 0;
}
.dt-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 6px 6px 0;
}
.dt-empty {
  font-size: 11px;
  color: var(--text-dim);
  padding: 4px 6px;
}
</style>
