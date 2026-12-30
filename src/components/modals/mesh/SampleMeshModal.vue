<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import { SAMPLE_MESH_DEFAULTS } from '../../../core/defaults.user.js'
import { sampleMeshEffects } from '../../../core/stepEffects/sampleMesh.js'
import { t } from '../../../composables/useI18n.js'

// Sample to Points (Tools ▸ Mesh ▾) — area-uniform random samples of the surface
// as a NEW dense cloud with face normals and interpolated colour, so every cloud
// tool (and the DEM) can consume a mesh (core/products/meshEdit.js `sampleMesh`).
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and presets (useDialogSettings.js).
const dialog = useDialogSettings('sample-mesh', SAMPLE_MESH_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })
const MAX = 50_000_000
// What the step does to this mesh (core/stepEffects/sampleMesh.js).
const effects = computed(() => sampleMeshEffects(settings.value, { triangles: source.value?.count ?? 0 }))

function run() {
  dialog.remember()
  emit('run', {
    sourceIds: [sourceId.value],
    settings: { count: Math.round(settings.value.count), seed: 1 },
    name: t('dialog.sampleMesh.name', { name: source.value?.name ?? t('dialog.sampleMesh.mesh') }),
  })
}
</script>

<template>
  <ModalShell :title="t('dialog.sampleMesh.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="sample-src"
          v-model="sourceId"
          :label="t('dialog.sampleMesh.mesh')"
          :items="meshes"
          :option-label="meshOptionLabel"
        />
      </SettingsGroup>
      <SettingsStep step="1" :title="t('dialog.sampleMesh.step')" :effect="effects.sample">
        <SettingsField label-for="sample-n">
          <template #label
            ><FieldHelp
              op="sample-mesh"
              param="count"
              :value="settings.count"
              :default-value="SAMPLE_MESH_DEFAULTS.count"
              >{{ t('dialog.sampleMesh.count') }}</FieldHelp
            ></template
          >
          <input
            id="sample-n"
            v-model.number="settings.count"
            type="number"
            min="1000"
            :max="MAX"
            step="100000"
            class="field-input"
          />
        </SettingsField>
      </SettingsStep>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!source || !(settings.count >= 1000 && settings.count <= MAX)"
        :title="
          !source
            ? t('dialog.noSource.mesh')
            : !(settings.count >= 1000 && settings.count <= MAX)
              ? t('dialog.sampleMesh.countRange', { min: 1000, max: MAX })
              : null
        "
        @click="run"
      >
        {{ t('dialog.sampleMesh.run') }}
      </button>
    </template>
  </ModalShell>
</template>
