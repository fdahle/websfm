<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import RunTimeHint from '../ui/RunTimeHint.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import PresetCards from '../ui/PresetCards.vue'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { DENSE_FUSE_DEFAULTS, DENSE_FUSE_PRESETS, DENSE_FUSE_PRESET_META } from '../../../core/defaults.user.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { denseEffects, denseShorts } from '../../../core/stepEffects/dense.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import OutputStep from '../ui/OutputStep.vue'
import { denseRunSettings } from '../../../core/runSettings.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('dense')

// The depth maps fusion reads, for the steps' effect lines; `output` is the store's
// outputPlan('dense'), what step 5 (Output) adds or replaces.
// `sceneType` is the project's, what an Auto Point position resolves by.
const props = defineProps({
  maps: { type: Number, default: 0 },
  sceneType: { type: String, default: null },
  output: { type: Object, default: null },
})
const emit = defineEmits(['close', 'run'])

// Memory budget for the fusion pre-flight is machine-level (Settings ▸ Compute).
const { memBudgetBytes, memBudgetRamBytes } = useComputeSettings()

// Stage B — Build Dense Cloud (fuse depth maps). `depthTolPct` is exposed as a
// percentage; converted to the fraction core/dense/mvs.js fuseDepthMaps expects. In
// Auto mode fusion picks minViews (from the map count) and the default maxCost.
// Defaults live in core/defaults.user.js; run() transforms depthTolPct (%) below.
// No dataset recommendation here by design: `auto` picks minViews from the map count,
// maxCost is a fixed loose backstop, and the geometric gates are dataset-independent
// (core/recommend.js `recommendFuse`). An empty banner is worse than none.
// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('dense-cloud', DENSE_FUSE_DEFAULTS)
const settings = dialog.settings
// Quality cards: point density, the sample step (deltas; Full ≡ the defaults).
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: DENSE_FUSE_DEFAULTS,
  presets: DENSE_FUSE_PRESETS,
  cards: DENSE_FUSE_PRESET_META,
  initialId: 'high',
})
// Run stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step); the hidden manual thresholds are only checked when shown.
const f = (k, part = 'label') => ({ key: `dense.field.${k}.${part}` })
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    minViews: { ...R.minViews, label: f('minViews'), when: !settings.value.auto },
    depthTolPct: { ...R.depthTolPct, label: f('depthTolPct') },
    maxCost: { ...R.maxCost, label: f('maxCost'), when: !settings.value.auto },
    step: { ...R.step, label: f('step', 'short') },
    minTriAngleDeg: { ...R.minTriAngleDeg, label: f('minTriAngleDeg') },
    maxIncidenceDeg: { ...R.maxIncidenceDeg, label: f('maxIncidenceDeg') },
  }),
)
const runReason = computed(() =>
  numbers.value.valid ? null : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

// What each step does to this project (core/stepEffects/dense.js).
const effects = computed(() =>
  withShorts(
    denseEffects(settings.value, { maps: props.maps, sceneType: props.sceneType }),
    denseShorts(settings.value, { maps: props.maps, sceneType: props.sceneType }),
  ),
)

function run() {
  dialog.remember()
  emit(
    'run',
    denseRunSettings(settings.value, {
      memBudgetBytes: memBudgetBytes.value,
      ramBudgetBytes: memBudgetRamBytes.value,
    }),
  )
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('dense-cloud')
</script>

<template>
  <ModalShell :title="t('dense.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <PresetCards
      :model-value="activePreset"
      :base-id="baseId"
      :presets="DENSE_FUSE_PRESET_META"
      @select="selectPreset"
    />

    <SettingsStep step="1" :title="t('dense.step.sample')" :effect="effects.sample" :more="1">
      <template #tuning>
        <SettingsField label-for="step" unit="px" :hint="t('dense.field.step.hint')">
          <template #label>
            <FieldHelp op="dense-cloud" param="step" :value="settings.step" :default-value="DENSE_FUSE_DEFAULTS.step">{{
              t('dense.field.step.label')
            }}</FieldHelp>
          </template>
          <input
            v-bind="inputRange(R.step)"
            id="step"
            v-model.number="settings.step"
            :aria-invalid="numbers.bad.step"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="2" :title="t('dense.step.agree')" :effect="effects.agree" :more="5">
      <template #tuning>
        <SettingsField :hint="t('dense.field.auto.hint')">
          <template #label
            ><FieldHelp
              op="dense-cloud"
              param="auto"
              :value="settings.auto"
              :default-value="DENSE_FUSE_DEFAULTS.auto"
              >{{ t('dense.field.auto.label') }}</FieldHelp
            >
            {{ t('dense.field.auto.recommended') }}</template
          >
          <label class="checkbox-row"
            ><input v-model="settings.auto" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
        </SettingsField>

        <SettingsField v-if="!settings.auto" label-for="minViews" :hint="t('dense.field.minViews.hint')">
          <template #label
            ><FieldHelp
              op="dense-cloud"
              param="minViews"
              :value="settings.minViews"
              :default-value="DENSE_FUSE_DEFAULTS.minViews"
              >{{ t('dense.field.minViews.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minViews)"
            id="minViews"
            v-model.number="settings.minViews"
            :aria-invalid="numbers.bad.minViews"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="depthTol" unit="%" :hint="t('dense.field.depthTolPct.hint')">
          <template #label
            ><FieldHelp
              op="dense-cloud"
              param="depthTolPct"
              :value="settings.depthTolPct"
              :default-value="DENSE_FUSE_DEFAULTS.depthTolPct"
              >{{ t('dense.field.depthTolPct.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.depthTolPct)"
            id="depthTol"
            v-model.number="settings.depthTolPct"
            :aria-invalid="numbers.bad.depthTolPct"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField v-if="!settings.auto" label-for="maxCost" :hint="t('dense.field.maxCost.hint')">
          <template #label
            ><FieldHelp
              op="dense-cloud"
              param="maxCost"
              :value="settings.maxCost"
              :default-value="DENSE_FUSE_DEFAULTS.maxCost"
              >{{ t('dense.field.maxCost.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxCost)"
            id="maxCost"
            v-model.number="settings.maxCost"
            :aria-invalid="numbers.bad.maxCost"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="position" :hint="t('dense.field.position.hint')">
          <template #label
            ><FieldHelp op="dense-cloud" param="position">{{ t('dense.field.position.label') }}</FieldHelp></template
          >
          <select id="position" v-model="settings.position" class="field-select">
            <option value="auto">{{ t('dense.field.position.auto') }}</option>
            <option value="mean">{{ t('dense.field.position.mean') }}</option>
            <option value="own">{{ t('dense.field.position.own') }}</option>
          </select>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="3" :title="t('dense.step.gates')" :effect="effects.gates" :more="2">
      <template #tuning>
        <SettingsField label-for="minTriAngle" unit="°" :hint="t('dense.field.minTriAngleDeg.hint')">
          <template #label
            ><FieldHelp
              op="dense-cloud"
              param="minTriAngleDeg"
              :value="settings.minTriAngleDeg"
              :default-value="DENSE_FUSE_DEFAULTS.minTriAngleDeg"
              >{{ t('dense.field.minTriAngleDeg.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minTriAngleDeg)"
            id="minTriAngle"
            v-model.number="settings.minTriAngleDeg"
            :aria-invalid="numbers.bad.minTriAngleDeg"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="maxIncidence" unit="°" :hint="t('dense.field.maxIncidenceDeg.hint')">
          <template #label
            ><FieldHelp
              op="dense-cloud"
              param="maxIncidenceDeg"
              :value="settings.maxIncidenceDeg"
              :default-value="DENSE_FUSE_DEFAULTS.maxIncidenceDeg"
              >{{ t('dense.field.maxIncidenceDeg.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxIncidenceDeg)"
            id="maxIncidence"
            v-model.number="settings.maxIncidenceDeg"
            :aria-invalid="numbers.bad.maxIncidenceDeg"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="4"
      :title="t('dense.step.isolated')"
      :effect="effects.isolated"
      :inactive="!settings.removeIsolated"
    >
      <SettingsField :hint="t('dense.field.removeIsolated.hint')">
        <template #label
          ><FieldHelp
            op="dense-cloud"
            param="removeIsolated"
            :value="settings.removeIsolated"
            :default-value="DENSE_FUSE_DEFAULTS.removeIsolated"
            >{{ t('dense.field.removeIsolated.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.removeIsolated" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>
    </SettingsStep>

    <OutputStep
      v-model="settings.replaceMain"
      step="5"
      op="dense-cloud"
      kind="dense"
      :plan="output"
      :default-value="DENSE_FUSE_DEFAULTS.replaceMain"
    />

    <template #footer>
      <ShowAdvancedSettings />
      <RunTimeHint step="dense" :settings="settings" />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!numbers.valid" :title="runReason" @click="run">
        {{ t('dense.run') }}
      </button>
    </template>
  </ModalShell>
</template>
