<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed } from 'vue'
import { IMPORT_CLOUD_DEFAULTS } from '../../../core/defaults.user.js'
import ModalShell from '../ui/ModalShell.vue'
import { t } from '../../../composables/useI18n.js'

// Import settings for an already-parsed point cloud / mesh (the parseCloud worker
// op ran before this opens): shows what the file contains and offers the few
// knobs the format itself can't answer — source units, up-axis, and an optional
// voxel subsample. Coordinates import verbatim into the current frame (no CRS
// reprojection). `data` is { parsed, stats, fileName } from useModalsStore.
const props = defineProps({ data: { type: Object, required: true } })
const emit = defineEmits(['close', 'run'])

const settings = ref({ ...IMPORT_CLOUD_DEFAULTS })

const stats = computed(() => props.data.stats)
const isMesh = computed(() => stats.value.faces > 0)
const span = computed(() => {
  const { min, max } = stats.value.bbox
  return [0, 1, 2].map((i) => max[i] - min[i])
})

function run() {
  emit('run', { ...settings.value })
}
</script>

<template>
  <ModalShell
    :title="isMesh ? t('dialog.importCloud.titleMesh') : t('dialog.importCloud.titleCloud')"
    :aria-label="t('dialog.importCloud.titleCloud')"
    width="400px"
    @close="emit('close')"
  >
    <div class="filename">{{ data.fileName }}</div>
    <div class="stats">
      <span>{{ t(isMesh ? 'dialog.importCloud.vertices' : 'dialog.importCloud.points', { n: stats.points }) }}</span>
      <span v-if="stats.faces">{{ t('dialog.importCloud.triangles', { n: stats.faces }) }}</span>
      <span>{{ stats.hasColor ? t('dialog.importCloud.color') : t('dialog.importCloud.noColor') }}</span>
      <span v-if="!isMesh">{{
        stats.hasNormals ? t('dialog.importCloud.normals') : t('dialog.importCloud.noNormals')
      }}</span>
    </div>
    <div class="stats dim">
      <span>{{ t('dialog.importCloud.extent', { x: span[0], y: span[1], z: span[2] }) }}</span>
    </div>

    <div class="field">
      <label class="field-label" for="unit">{{ t('dialog.importCloud.units') }}</label>
      <select id="unit" v-model.number="settings.unitScale" class="field-input">
        <option :value="1">{{ t('dialog.importCloud.unit.m') }}</option>
        <option :value="0.01">{{ t('dialog.importCloud.unit.cm') }}</option>
        <option :value="0.001">{{ t('dialog.importCloud.unit.mm') }}</option>
      </select>
    </div>

    <label class="check-row">
      <input type="checkbox" v-model="settings.swapYZ" />
      <span>{{ t('dialog.importCloud.swapYZ') }}</span>
    </label>

    <div v-if="!isMesh" class="field">
      <label class="field-label" for="subcell">{{ t('dialog.importCloud.subsample') }}</label>
      <input
        id="subcell"
        v-model.number="settings.subsampleCell"
        type="number"
        min="0"
        step="any"
        class="field-input short"
      />
      <span class="field-hint">{{ t('dialog.importCloud.subsampleHint') }}</span>
    </div>

    <p class="field-hint">{{ t('dialog.importCloud.asIs') }}</p>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" @click="run">{{ t('dialog.importCloud.run') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.filename {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  word-break: break-all;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 12px;
  color: var(--text);
}
.stats.dim {
  color: var(--text-dim);
}
.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.field-hint {
  font-size: 11px;
  color: var(--text-dim);
}
.field-input {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 4px 8px;
}
.field-input.short {
  width: 110px;
}
.field-input:focus {
  outline: none;
  border-color: var(--accent);
}
.check-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text);
  cursor: pointer;
}
.check-row input {
  accent-color: var(--accent);
  width: 15px;
  height: 15px;
}
</style>
