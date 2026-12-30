<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import FloatingToolbox from './FloatingToolbox.vue'
import { useI18n } from '../../composables/useI18n.js'

// The Region tool's toolbox (Tools ▸ Model ▾ ▸ Region): edits the DRAFT box the 3D
// view draws, until Apply stores it as the reconstruction region
// (core/products/region.js). Coordinates are the sparse model's own (model units).
// The box shapes the next depth-map / fusion / mesh / DEM run — nothing already
// computed is cut.
const props = defineProps({
  // { min:[x,y,z], max:[x,y,z] } — v-model.
  modelValue: { type: Object, required: true },
  // 'none' | 'active' | 'stale' — what is saved now.
  savedState: { type: String, default: 'none' },
  canFitDense: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'fit', 'apply', 'clear', 'close'])
const { t } = useI18n()

const AXES = ['X', 'Y', 'Z']
function set(which, axis, value) {
  const v = Number(value)
  if (!Number.isFinite(v)) return
  const next = { min: [...props.modelValue.min], max: [...props.modelValue.max] }
  next[which][axis] = v
  emit('update:modelValue', next)
}
const valid = computed(() => [0, 1, 2].every((a) => props.modelValue.max[a] > props.modelValue.min[a]))
const fmt = (v) => Number(v.toPrecision(6))
</script>

<template>
  <FloatingToolbox
    id="region"
    :title="t('toolbox.region.title')"
    :width="300"
    :close-title="t('toolbox.region.close')"
    close-key="app.escape"
    @close="emit('close')"
  >
    <div class="tb-hint">
      {{ t('toolbox.region.hint') }}
      <template v-if="savedState === 'stale'"> {{ t('toolbox.region.stale') }}</template>
    </div>
    <div class="grid">
      <span></span><span class="head">{{ t('toolbox.region.min') }}</span
      ><span class="head">{{ t('toolbox.region.max') }}</span>
      <template v-for="(a, i) in AXES" :key="a">
        <span class="axis">{{ a }}</span>
        <input
          class="tb-input"
          type="number"
          step="any"
          :value="fmt(modelValue.min[i])"
          :aria-label="t('toolbox.region.axisMin', { axis: a })"
          @change="set('min', i, $event.target.value)"
        />
        <input
          class="tb-input"
          type="number"
          step="any"
          :value="fmt(modelValue.max[i])"
          :aria-label="t('toolbox.region.axisMax', { axis: a })"
          @change="set('max', i, $event.target.value)"
        />
      </template>
    </div>
    <div class="tb-row">
      <button class="tb-textbtn" :title="t('toolbox.region.fitSparseTitle')" @click="emit('fit', 'sparse')">
        {{ t('toolbox.region.fitSparse') }}
      </button>
      <button
        class="tb-textbtn"
        :disabled="!canFitDense"
        :title="canFitDense ? t('toolbox.region.fitDenseTitle') : t('toolbox.region.noDense')"
        @click="emit('fit', 'dense')"
      >
        {{ t('toolbox.region.fitDense') }}
      </button>
    </div>
    <div class="tb-row">
      <button
        class="tb-textbtn primary"
        :disabled="!valid"
        :title="valid ? null : t('toolbox.region.noSize')"
        @click="emit('apply')"
      >
        {{ t('toolbox.region.apply') }}
      </button>
      <button
        class="tb-textbtn danger"
        :disabled="savedState === 'none'"
        :title="savedState === 'none' ? t('toolbox.region.noneSet') : null"
        @click="emit('clear')"
      >
        {{ t('toolbox.region.remove') }}
      </button>
    </div>
  </FloatingToolbox>
</template>

<style scoped src="./toolbox.css"></style>
<style scoped>
.grid {
  display: grid;
  grid-template-columns: 16px 1fr 1fr;
  gap: 4px 6px;
  align-items: center;
  margin: 8px 0;
  font-size: 11px;
}
.head {
  color: var(--text-dim);
  text-align: center;
}
.axis {
  color: var(--text-dim);
  font-weight: 600;
}
</style>
