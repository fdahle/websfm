<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, reactive, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import {
  resolveCloudStyle,
  styleFields,
  classEntries,
  scalarRange,
  sharedElevationRange,
  rampCss,
  countOf,
} from '../../../core/products/cloudStyle.js'
import { useI18n } from '../../../composables/useI18n.js'
import { tieMetricsOf, loadTieMetrics, tieMetricsVersion } from '../../../utils/tieMetrics.js'

const props = defineProps({ cloud: { type: Object, required: true }, clouds: { type: Array, default: () => [] } })
const emit = defineEmits(['close', 'apply'])
const { t, tx } = useI18n()
const RAMPS = ['viridis', 'turbo', 'gray', 'rdylgn', 'rdbu']
const draft = reactive(JSON.parse(JSON.stringify(resolveCloudStyle(props.cloud))))
const fields = computed(() => styleFields(props.cloud))
watch(
  () => draft.field,
  (field) => {
    if (field !== 'elevation' && draft.range === 'local') draft.range = 'auto'
  },
)
const entries = computed(() => classEntries(props.cloud))
for (const entry of entries.value) {
  draft.classes[entry.value] = { colour: entry.colour, visible: true, ...draft.classes[entry.value] }
}
const isScalar = computed(
  () => !['rgb', 'single', 'texture', 'normal', 'attribute:classification'].includes(draft.field),
)
const isMesh = computed(() => props.cloud.kind === 'mesh')
const automaticRange = computed(() => {
  if (!isScalar.value) return null
  if (draft.field === 'elevation' && draft.range === 'auto') {
    return sharedElevationRange([
      ...props.clouds.filter((c) => c.id !== props.cloud.id),
      { ...props.cloud, style: draft },
    ])
  }
  if (draft.field.startsWith('tie:')) {
    void tieMetricsVersion.value // re-read once the measures land
    const tieMetrics = tieMetricsOf(props.cloud)
    if (!tieMetrics) return null
    return scalarRange({ ...props.cloud, tieMetrics }, draft.field)
  }
  return scalarRange(props.cloud, draft.field)
})
// A tie point measure is computed in a worker the first time it is picked.
watch(
  () => draft.field,
  (field) => field.startsWith('tie:') && loadTieMetrics(props.cloud),
  { immediate: true },
)
const validRange = computed(
  () =>
    !isScalar.value ||
    draft.range !== 'manual' ||
    (Number.isFinite(draft.min) && Number.isFinite(draft.max) && draft.max > draft.min),
)
const displayedRange = computed(() => (draft.range === 'manual' && validRange.value ? draft : automaticRange.value))
function apply(close = false) {
  if (!validRange.value) return
  emit('apply', { id: props.cloud.id, style: JSON.parse(JSON.stringify(draft)) })
  if (close) emit('close')
}
</script>

<template>
  <ModalShell :title="isMesh ? t('cloudStyle.titleMesh') : t('cloudStyle.title')" @close="emit('close')">
    <div class="cloud-heading">
      <strong>{{ cloud.name }}</strong><span>{{
        t('cloudStyle.count', { n: countOf(cloud), mesh: cloud.kind === 'mesh' ? 'yes' : 'no' })
      }}</span>
    </div>
    <SettingsField :label="t('cloudStyle.colourBy')" label-for="cloud-style-field">
      <select id="cloud-style-field" v-model="draft.field" class="field-input field-select">
        <option v-for="field in fields" :key="field.value" :value="field.value">{{ tx(field.label) }}</option>
      </select>
    </SettingsField>
    <p v-if="draft.field === 'texture'" class="field-hint">{{ t('cloudStyle.textureHint') }}</p>
    <p v-else-if="draft.field === 'rgb'" class="field-hint">{{ t('cloudStyle.rgbHint') }}</p>
    <p v-else-if="draft.field === 'normal'" class="field-hint">{{ t('cloudStyle.normalHint') }}</p>
    <SettingsField v-else-if="draft.field === 'single'" :label="t('cloudStyle.colour')" label-for="cloud-style-colour">
      <input id="cloud-style-colour" v-model="draft.colour" type="color" />
    </SettingsField>
    <template v-else-if="draft.field === 'attribute:classification'">
      <div class="class-heading">
        <span>{{ t('cloudStyle.classes') }}</span><span>{{ t('cloudStyle.points') }}</span>
      </div>
      <div class="class-list">
        <div v-for="entry in entries" :key="entry.value" class="class-row">
          <input
            v-if="cloud.kind !== 'mesh'"
            v-model="draft.classes[entry.value].visible"
            type="checkbox"
            class="checkbox"
            :aria-label="t('cloudStyle.showClass', { label: entry.label })"
          />
          <input
            v-model="draft.classes[entry.value].colour"
            type="color"
            :aria-label="t('cloudStyle.classColour', { label: entry.label })"
          />
          <span>{{ t('cloudStyle.classRow', { value: entry.value, label: entry.label }) }}</span><span
            class="class-count"
            >{{ t('cloudStyle.number', { n: entry.count }) }}</span
          >
        </div>
      </div>
    </template>
    <template v-else>
      <SettingsField :label="t('cloudStyle.ramp')" label-for="cloud-style-ramp">
        <select id="cloud-style-ramp" v-model="draft.ramp" class="field-input field-select">
          <option v-for="r in RAMPS" :key="r" :value="r">{{ t(`cloudStyle.ramps.${r}`) }}</option>
        </select>
      </SettingsField>
      <div class="ramp" :style="{ background: rampCss(draft.ramp) }"></div>
      <div class="range-labels">
        <span>{{ displayedRange ? t('cloudStyle.value', { v: displayedRange.min }) : '' }}</span><span>{{
          displayedRange ? t('cloudStyle.value', { v: displayedRange.max }) : ''
        }}</span>
      </div>
      <SettingsField :label="t('cloudStyle.range')" label-for="cloud-style-range">
        <select id="cloud-style-range" v-model="draft.range" class="field-input field-select">
          <option value="auto">
            {{ draft.field === 'elevation' ? t('cloudStyle.autoShared') : t('cloudStyle.autoThis') }}
          </option>
          <option v-if="draft.field === 'elevation'" value="local">{{ t('cloudStyle.autoLocal') }}</option>
          <option value="manual">{{ t('cloudStyle.manual') }}</option>
        </select>
      </SettingsField>
      <p v-if="draft.field === 'elevation' && draft.range === 'auto'" class="field-hint">
        {{ t('cloudStyle.sharedHint') }}
      </p>
      <div v-if="draft.range === 'manual'" class="range-inputs">
        <SettingsField :label="t('cloudStyle.min')" label-for="cloud-style-min"
          ><input id="cloud-style-min" v-model.number="draft.min" type="number" step="any" class="field-input"
        /></SettingsField>
        <SettingsField :label="t('cloudStyle.max')" label-for="cloud-style-max"
          ><input id="cloud-style-max" v-model.number="draft.max" type="number" step="any" class="field-input"
        /></SettingsField>
      </div>
      <p v-if="!validRange" class="error">{{ t('cloudStyle.badRange') }}</p>
    </template>
    <SettingsField
      :label="t('cloudStyle.opacity')"
      label-for="cloud-style-opacity"
      :unit="t('cloudStyle.percent', { v: draft.opacity })"
    >
      <input
        id="cloud-style-opacity"
        v-model.number="draft.opacity"
        type="range"
        min="0"
        max="1"
        step="0.01"
        class="field-input range"
      />
    </SettingsField>
    <template v-if="isMesh">
      <label class="checkbox-row"
        ><input v-model="draft.wireframe" type="checkbox" class="checkbox" /> {{ t('cloudStyle.wireframe') }}</label
      >
      <p class="field-hint">{{ t('cloudStyle.wireframeHint') }}</p>
    </template>
    <p class="field-hint">
      {{ t('cloudStyle.hint') }}
    </p>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn"
        :disabled="!validRange"
        :title="validRange ? null : t('cloudStyle.badRangeTitle')"
        @click="apply()"
      >
        {{ t('cloudStyle.apply') }}
      </button>
      <button
        class="btn btn-primary"
        :disabled="!validRange"
        :title="validRange ? null : t('cloudStyle.badRangeTitle')"
        @click="apply(true)"
      >
        {{ t('cloudStyle.ok') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.cloud-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.cloud-heading span,
.class-count,
.range-labels {
  font-size: 12px;
  color: var(--text-dim);
}
input[type='color'] {
  width: 28px;
  height: 26px;
  padding: 1px;
  border: 1px solid var(--panel-border);
  background: transparent;
  border-radius: 4px;
  cursor: pointer;
}
.class-heading,
.range-labels {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
}
.range-labels {
  margin-top: -6px;
}
.class-list {
  max-height: 260px;
  overflow: auto;
  margin-bottom: 18px;
}
.class-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 0;
  font-size: 12px;
}
.class-count {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.ramp {
  height: 14px;
  border-radius: 4px;
}
.range-inputs {
  display: flex;
  gap: 12px;
}
.range-inputs > * {
  flex: 1;
  min-width: 0;
}
.range-inputs .field-input {
  width: 100%;
}
.error {
  color: var(--danger);
  font-size: 12px;
}
</style>
