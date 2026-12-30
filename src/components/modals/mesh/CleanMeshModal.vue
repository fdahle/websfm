<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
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
import { CLEAN_MESH_DEFAULTS } from '../../../core/defaults.user.js'
import { cleanMeshEffects, cleanMeshShorts } from '../../../core/stepEffects/cleanMesh.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('clean-mesh')

// Clean Mesh (Tools ▸ Mesh ▾) — the post-Poisson cleanup chain from
// core/products/meshEdit.js `cleanMesh`. Non-destructive: adds a NEW mesh.
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and the presets (useDialogSettings.js).
// (`methods` is only ever replaced, never changed in place: toggle below.)
const dialog = useDialogSettings('clean-mesh', CLEAN_MESH_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })

// Steps run in this order whatever is ticked (cleanMesh fixes it), so the numbered
// steps ARE the pipeline order.
const has = (id) => settings.value.methods.includes(id)
// Run stays disabled while a field of a chosen step is blank or out of range.
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    minFraction: { ...R.minFraction, label: { key: 'cleanMesh.field.minFraction' }, when: has('components') },
    minTriangles: { ...R.minTriangles, label: { key: 'cleanMesh.field.minTriangles' }, when: has('components') },
    maxEdgeFactor: { ...R.maxEdgeFactor, label: { key: 'cleanMesh.field.maxEdgeFactor' }, when: has('longEdges') },
    maxHoleEdges: {
      ...R.maxHoleEdges,
      label: { key: 'cleanMesh.field.maxHoleEdges' },
      // 0 = no hole filling: the range's `off` value.
      when: has('holes'),
    },
  }),
)
// Why the run button is greyed out.
const blocked = computed(() =>
  !source.value
    ? t('common.need.mesh')
    : !settings.value.methods.length
      ? t('cleanMesh.disabled.noStep')
      : !numbers.value.valid
        ? t('common.invalidNumbers', { fields: numbers.value.invalid.map((f) => f.label) })
        : '',
)
const ORDER = CLEAN_MESH_DEFAULTS.methods
function toggle(id) {
  const on = has(id)
  settings.value.methods = ORDER.filter((m) => (m === id ? !on : has(m)))
}
// What each step does to this mesh (core/stepEffects/cleanMesh.js).
const effects = computed(() =>
  withShorts(
    cleanMeshEffects(settings.value, { textured: !!source.value?.texture }),
    cleanMeshShorts(settings.value, { textured: !!source.value?.texture }),
  ),
)
// 0 = every loop, which closes an open surface's outer rim too.
const fillAll = computed({
  get: () => !(settings.value.maxHoleEdges > 0),
  set: (v) => {
    settings.value.maxHoleEdges = v ? 0 : CLEAN_MESH_DEFAULTS.maxHoleEdges
  },
})

function run() {
  const s = settings.value
  dialog.remember()
  emit('run', {
    sourceIds: [sourceId.value],
    settings: {
      methods: [...s.methods],
      minTriangles: s.minTriangles,
      minFraction: s.minFraction,
      maxEdgeFactor: s.maxEdgeFactor,
      maxHoleEdges: s.maxHoleEdges > 0 ? s.maxHoleEdges : 0,
    },
    name: t('cleanMesh.resultName', { name: source.value?.name ?? t('cleanMesh.source') }),
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('clean-mesh')
</script>

<template>
  <ModalShell :title="t('cleanMesh.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="clean-src"
          v-model="sourceId"
          :label="t('cleanMesh.source')"
          :items="meshes"
          :option-label="meshOptionLabel"
          :hint="t('common.newMeshHint')"
        />
      </SettingsGroup>

      <SettingsStep step="1" :title="t('cleanMesh.step.weld')" :effect="effects.weld" :inactive="!has('weld')">
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('weld')" @change="toggle('weld')" />
          {{ t('common.enabled') }}</label
        >
      </SettingsStep>

      <SettingsStep
        step="2"
        :title="t('cleanMesh.step.pieces')"
        :effect="effects.pieces"
        :inactive="!has('components')"
        :more="(has('components') || has('longEdges') || (has('holes') && !fillAll)) && has('components') ? 2 : 0"
      >
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('components')" @change="toggle('components')" />
          {{ t('common.enabled') }}</label
        >

        <template #tuning>
          <template v-if="(has('components') || has('longEdges') || (has('holes') && !fillAll)) && has('components')">
            <SettingsField label-for="clean-frac" :unit="t('cleanMesh.field.minFractionUnit')">
              <template #label
                ><FieldHelp
                  op="clean-mesh"
                  param="minFraction"
                  :value="settings.minFraction"
                  :default-value="CLEAN_MESH_DEFAULTS.minFraction"
                  >{{ t('cleanMesh.field.minFraction') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.minFraction)"
                id="clean-frac"
                v-model.number="settings.minFraction"
                type="number"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="clean-min" :unit="t('cleanMesh.field.minTrianglesUnit')">
              <template #label
                ><FieldHelp
                  op="clean-mesh"
                  param="minTriangles"
                  :value="settings.minTriangles"
                  :default-value="CLEAN_MESH_DEFAULTS.minTriangles"
                  >{{ t('cleanMesh.field.minTriangles') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.minTriangles)"
                id="clean-min"
                v-model.number="settings.minTriangles"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="3"
        :title="t('cleanMesh.step.bridges')"
        :effect="effects.bridges"
        :inactive="!has('longEdges')"
        :more="(has('components') || has('longEdges') || (has('holes') && !fillAll)) && has('longEdges') ? 1 : 0"
      >
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('longEdges')" @change="toggle('longEdges')" />
          {{ t('common.enabled') }}</label
        >

        <template #tuning>
          <template v-if="(has('components') || has('longEdges') || (has('holes') && !fillAll)) && has('longEdges')">
            <SettingsField
              label-for="clean-edge"
              :unit="t('cleanMesh.field.maxEdgeFactorUnit')"
              :hint="t('cleanMesh.field.maxEdgeFactorHint')"
            >
              <template #label
                ><FieldHelp
                  op="clean-mesh"
                  param="maxEdgeFactor"
                  :value="settings.maxEdgeFactor"
                  :default-value="CLEAN_MESH_DEFAULTS.maxEdgeFactor"
                  >{{ t('cleanMesh.field.maxEdgeFactor') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.maxEdgeFactor)"
                id="clean-edge"
                v-model.number="settings.maxEdgeFactor"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="4"
        :title="t('cleanMesh.step.holes')"
        :effect="effects.holes"
        :inactive="!has('holes')"
        :more="
          (has('components') || has('longEdges') || (has('holes') && !fillAll)) && has('holes') && !fillAll ? 1 : 0
        "
      >
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('holes')" @change="toggle('holes')" />
          {{ t('common.enabled') }}</label
        >
        <template v-if="has('holes')">
          <SettingsField :hint="t('cleanMesh.field.fillAllHint')">
            <label class="checkbox-row"
              ><input v-model="fillAll" type="checkbox" class="checkbox" />
              <FieldHelp op="clean-mesh" param="fillAll">{{ t('cleanMesh.field.fillAll') }}</FieldHelp></label
            >
          </SettingsField>
        </template>

        <template #tuning>
          <template
            v-if="(has('components') || has('longEdges') || (has('holes') && !fillAll)) && has('holes') && !fillAll"
          >
            <SettingsField label-for="clean-hole" :unit="t('cleanMesh.field.maxHoleEdgesUnit')">
              <template #label
                ><FieldHelp
                  op="clean-mesh"
                  param="maxHoleEdges"
                  :value="settings.maxHoleEdges"
                  :default-value="CLEAN_MESH_DEFAULTS.maxHoleEdges"
                  >{{ t('cleanMesh.field.maxHoleEdges') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.maxHoleEdges)"
                id="clean-hole"
                v-model.number="settings.maxHoleEdges"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep step="5" :title="t('cleanMesh.step.compact')" :effect="effects.compact" :inactive="!has('compact')">
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('compact')" @change="toggle('compact')" />
          {{ t('common.enabled') }}</label
        >
      </SettingsStep>
    </template>

    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('cleanMesh.run') }}
      </button>
    </template>
  </ModalShell>
</template>
