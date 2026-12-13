<script setup>
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import WarnBox from '../ui/WarnBox.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import StatTiles from '../ui/StatTiles.vue'
import { meshMeasure } from '../../../core/products/meshEdit.js'
import { cloudUnits, formatMeasure } from '../../../core/products/cloudUnits.js'
import I18nText from '../../I18nText.vue'
import { useI18n } from '../../../composables/useI18n.js'

// Area & Volume (Tools ▸ Mesh ▾) — read-only. One linear pass over the triangles
// (core/products/meshEdit.js `meshMeasure`, topology read on a welded copy so an
// STL-style import is not all boundary), cheap enough to run on open. Volume is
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
watch(
  source,
  (m) => {
    result.value = m ? meshMeasure(m) : null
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

<style scoped src="../ui/modal.css"></style>
