<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import { SMOOTH_MESH_DEFAULTS } from '../../../core/defaults.user.js'
import { smoothMeshEffects, smoothMeshShorts } from '../../../core/stepEffects/smoothMesh.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('smooth-mesh')

// Smooth Mesh (Tools ▸ Mesh ▾) — Taubin λ/μ smoothing (core/products/meshEdit.js
// `taubinSmooth`). Unlike repeated Laplacian smoothing it does not shrink the
// surface. Non-destructive: adds a NEW mesh.
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and the presets (useDialogSettings.js).
const dialog = useDialogSettings('smooth-mesh', SMOOTH_MESH_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })
// μ must exceed λ in magnitude, or the second half-step cannot undo the shrink.
const valid = computed(
  () => settings.value.iterations >= 1 && settings.value.lambda > 0 && settings.value.mu < -settings.value.lambda,
)
// What the step does to this mesh (core/stepEffects/smoothMesh.js).
const effects = computed(() =>
  withShorts(
    smoothMeshEffects(settings.value, { triangles: source.value?.count ?? 0 }),
    smoothMeshShorts(settings.value, { triangles: source.value?.count ?? 0 }),
  ),
)
// Why Smooth is greyed out.
const blocked = computed(() =>
  !source.value ? t('common.need.mesh') : !valid.value ? t('smoothMesh.disabled.invalid') : '',
)

function run() {
  const s = settings.value
  dialog.remember()
  emit('run', {
    sourceIds: [sourceId.value],
    settings: { iterations: s.iterations, lambda: s.lambda, mu: s.mu, fixBoundary: !!s.fixBoundary },
    name: t('smoothMesh.resultName', { name: source.value?.name ?? t('smoothMesh.mesh') }),
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('smooth-mesh')
</script>

<template>
  <ModalShell :title="t('smoothMesh.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="smooth-src"
          v-model="sourceId"
          :label="t('smoothMesh.mesh')"
          :items="meshes"
          :option-label="meshOptionLabel"
          :hint="t('common.newMeshHint')"
        />
      </SettingsGroup>

      <SettingsStep step="1" :title="t('smoothMesh.step.smooth')" :effect="effects.smooth" :more="2">
        <SettingsField label-for="smooth-it" :hint="t('smoothMesh.field.iterations.hint')">
          <template #label
            ><FieldHelp
              op="smooth-mesh"
              param="iterations"
              :value="settings.iterations"
              :default-value="SMOOTH_MESH_DEFAULTS.iterations"
              >{{ t('smoothMesh.field.iterations.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.iterations)"
            id="smooth-it"
            v-model.number="settings.iterations"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <SettingsField :hint="t('smoothMesh.field.fixBoundary.hint')">
          <label class="checkbox-row"
            ><input v-model="settings.fixBoundary" type="checkbox" class="checkbox" />
            <FieldHelp
              op="smooth-mesh"
              param="fixBoundary"
              :value="settings.fixBoundary"
              :default-value="SMOOTH_MESH_DEFAULTS.fixBoundary"
              >{{ t('smoothMesh.field.fixBoundary.label') }}</FieldHelp
            ></label
          >
        </SettingsField>

        <template #tuning>
          <SettingsField label-for="smooth-l">
            <template #label
              ><FieldHelp
                op="smooth-mesh"
                param="lambda"
                :value="settings.lambda"
                :default-value="SMOOTH_MESH_DEFAULTS.lambda"
                >{{ t('smoothMesh.field.lambda.label') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.lambda)"
              id="smooth-l"
              v-model.number="settings.lambda"
              type="number"
              class="field-input"
            />
          </SettingsField>
          <SettingsField label-for="smooth-m" :hint="t('smoothMesh.field.mu.hint')">
            <template #label
              ><FieldHelp op="smooth-mesh" param="mu" :value="settings.mu" :default-value="SMOOTH_MESH_DEFAULTS.mu">{{
                t('smoothMesh.field.mu.label')
              }}</FieldHelp></template
            >
            <input
              v-bind="inputRange(R.mu)"
              id="smooth-m"
              v-model.number="settings.mu"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>
    </template>
    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('smoothMesh.run') }}
      </button>
    </template>
  </ModalShell>
</template>
