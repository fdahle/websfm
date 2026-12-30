<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import WarnBox from '../ui/WarnBox.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import StatTiles from '../ui/StatTiles.vue'
import { measureMesh } from '../../../workers/computeClient.js'
import { cloudUnits, formatMeasure } from '../../../core/products/cloudUnits.js'
import I18nText from '../../I18nText.vue'
import { useI18n, txError } from '../../../composables/useI18n.js'

// Area & Volume (Tools ▸ Mesh ▾) — read-only. One linear pass over the triangles
// (core/products/meshEdit.js `meshMeasure`, topology read on a welded copy so an
// STL-style import is not all boundary), on a worker: the weld takes seconds on a mesh
// of millions of triangles, which would freeze the window as it opens. Volume is
// reported only for a watertight, consistently wound mesh; anything else would be
// a number with no meaning, so the dialog says why instead.
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
  // The store's currentFrameSignature: what a model unit means right now.
  frameSignature: { type: Object, default: null },
})
const emit = defineEmits(['close'])
const { t, tx } = useI18n()

const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })
const units = computed(() => cloudUnits(source.value, props.frameSignature))
const result = ref(null)
const measuring = ref(false)
const error = ref('')
// The latest request wins: a mesh picked while another is measured replaces it.
let asked = 0
watch(
  source,
  async (m) => {
    const ask = ++asked
    result.value = null
    error.value = ''
    if (!m) return
    measuring.value = true
    try {
      const r = await measureMesh(m)
      if (ask === asked) result.value = r
    } catch (err) {
      if (ask === asked) error.value = txError(err)
    } finally {
      if (ask === asked) measuring.value = false
    }
  },
  { immediate: true },
)

const tiles = computed(() => {
  const r = result.value
  if (!r) return []
  return [
    { label: t('dialog.meshMeasure.area'), value: tx(formatMeasure(r.area, units.value, 2)) },
    {
      label: t('dialog.meshMeasure.volume'),
      value: r.volume == null ? t('dialog.meshMeasure.notClosed') : tx(formatMeasure(r.volume, units.value, 3)),
    },
    { label: t('dialog.meshMeasure.triangles'), value: t('dialog.meshMeasure.number', { n: r.triangles }) },
    { label: t('dialog.meshMeasure.pieces'), value: t('dialog.meshMeasure.number', { n: r.components }) },
  ]
})
const whyNoVolume = computed(() => {
  const r = result.value
  if (!r || r.volume != null) return ''
  const parts = []
  if (r.boundaryEdges) parts.push(t('dialog.meshMeasure.holes', { n: r.boundaryEdges }))
  if (r.nonManifoldEdges) parts.push(t('dialog.meshMeasure.nonManifold', { n: r.nonManifoldEdges }))
  if (r.inconsistentEdges) parts.push(t('dialog.meshMeasure.inconsistent', { n: r.inconsistentEdges }))
  return parts.join(', ')
})
</script>

<template>
  <ModalShell :title="t('dialog.meshMeasure.title')" @close="emit('close')">
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup :title="t('dialog.meshMeasure.mesh')">
        <SourcePicker
          id="measure-src"
          v-model="sourceId"
          :label="t('dialog.meshMeasure.mesh')"
          :items="meshes"
          :option-label="meshOptionLabel"
        />
      </SettingsGroup>
      <p v-if="measuring" class="field-hint">{{ t('dialog.meshMeasure.measuring') }}</p>
      <WarnBox v-else-if="error">{{ t('dialog.meshMeasure.failed', { error }) }}</WarnBox>
      <StatTiles :tiles="tiles" />
      <WarnBox v-if="whyNoVolume">
        <I18nText k="dialog.meshMeasure.noVolume" :params="{ why: whyNoVolume }" />
      </WarnBox>
      <!-- A textured mesh's joined vertices are its per-piece UV copies: nothing to clean. -->
      <p v-if="result?.weldedVertices && !source?.uv" class="field-hint">
        <I18nText k="dialog.meshMeasure.welded" :params="{ n: result.weldedVertices }" />
      </p>
      <p v-if="units.unit !== 'm'" class="field-hint">
        {{ units.unit === 'model' ? t('dialog.meshMeasure.modelUnits') : t('dialog.meshMeasure.fileUnits') }}
      </p>
    </template>
    <template #footer>
      <button class="btn btn-primary" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </ModalShell>
</template>
