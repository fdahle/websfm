<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import { DECIMATE_MESH_DEFAULTS } from '../../../core/defaults.user.js'
import { decimateMeshEffects } from '../../../core/stepEffects/decimateMesh.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('decimate-mesh')

// Decimate Mesh (Tools ▸ Mesh ▾) — quadric edge collapse (Garland–Heckbert,
// core/products/meshDecimate.js): fewer triangles where the surface is flat, detail
// kept where it bends. Makes a big Poisson mesh light enough to view and share.
// Non-destructive: adds a NEW mesh.
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and presets (useDialogSettings.js).
const dialog = useDialogSettings('decimate-mesh', DECIMATE_MESH_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })
const MODES = computed(() => [
  { id: 'ratio', label: t('decimateMesh.field.targetMode.option.ratio') },
  { id: 'count', label: t('decimateMesh.field.targetMode.option.count') },
])

const target = computed(() => {
  const n = source.value?.count ?? 0
  const s = settings.value
  return s.targetMode === 'ratio'
    ? Math.round(n * Math.min(1, Math.max(0, s.targetRatio || 0)))
    : Math.min(n, Math.max(0, Math.round(s.targetTriangles || 0)))
})
const valid = computed(() => source.value && target.value >= 4 && target.value < source.value.count)
// What the step does to this mesh (core/stepEffects/decimateMesh.js).
const effects = computed(() =>
  decimateMeshEffects(settings.value, { triangles: source.value?.count ?? 0, target: target.value }),
)
// Why Decimate is greyed out.
const blocked = computed(() =>
  !source.value ? t('common.need.mesh') : valid.value ? '' : t('decimateMesh.disabled.target'),
)

function run() {
  dialog.remember()
  const s = settings.value
  emit('run', {
    sourceIds: [sourceId.value],
    settings:
      s.targetMode === 'ratio'
        ? { targetRatio: s.targetRatio, preserveBoundary: !!s.preserveBoundary }
        : { targetTriangles: Math.round(s.targetTriangles), preserveBoundary: !!s.preserveBoundary },
    name: t('decimateMesh.resultName', { name: source.value?.name ?? t('decimateMesh.mesh') }),
  })
}
</script>

<template>
  <ModalShell :title="t('decimateMesh.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="dec-src"
          v-model="sourceId"
          :label="t('decimateMesh.mesh')"
          :items="meshes"
          :option-label="meshOptionLabel"
          :hint="t('common.newMeshHint')"
        />
      </SettingsGroup>
      <SettingsStep step="1" :title="t('decimateMesh.step.collapse')" :effect="effects.collapse">
        <SettingsField>
          <template #label
            ><FieldHelp op="decimate-mesh" param="targetMode">{{
              t('decimateMesh.field.targetMode.label')
            }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.targetMode" :options="MODES" />
        </SettingsField>
        <SettingsField
          v-if="settings.targetMode === 'ratio'"
          label-for="dec-ratio"
          :unit="t('decimateMesh.field.targetRatio.unit')"
        >
          <template #label
            ><FieldHelp
              op="decimate-mesh"
              param="targetRatio"
              :value="settings.targetRatio"
              :default-value="DECIMATE_MESH_DEFAULTS.targetRatio"
              >{{ t('decimateMesh.field.targetRatio.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.targetRatio)"
            id="dec-ratio"
            v-model.number="settings.targetRatio"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <SettingsField v-else label-for="dec-count">
          <template #label
            ><FieldHelp
              op="decimate-mesh"
              param="targetTriangles"
              :value="settings.targetTriangles"
              :default-value="DECIMATE_MESH_DEFAULTS.targetTriangles"
              >{{ t('decimateMesh.field.targetTriangles.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.targetTriangles)"
            id="dec-count"
            v-model.number="settings.targetTriangles"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <SettingsField :hint="t('decimateMesh.field.preserveBoundary.hint')">
          <label class="checkbox-row"
            ><input v-model="settings.preserveBoundary" type="checkbox" class="checkbox" />
            <FieldHelp
              op="decimate-mesh"
              param="preserveBoundary"
              :value="settings.preserveBoundary"
              :default-value="DECIMATE_MESH_DEFAULTS.preserveBoundary"
              >{{ t('decimateMesh.field.preserveBoundary.label') }}</FieldHelp
            ></label
          >
        </SettingsField>
      </SettingsStep>
      <p v-if="source?.texture" class="field-hint">{{ t('decimateMesh.textured') }}</p>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('decimateMesh.run') }}
      </button>
    </template>
  </ModalShell>
</template>
