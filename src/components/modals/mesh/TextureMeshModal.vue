<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import PresetCards from '../ui/PresetCards.vue'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { useSourcePick, meshOptionLabel } from '../../../composables/useSourcePick.js'
import { TEXTURE_DEFAULTS, TEXTURE_PRESETS, TEXTURE_PRESET_META } from '../../../core/defaults.user.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { textureEffects, textureShorts } from '../../../core/stepEffects/texture.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { textureRunSettings } from '../../../core/runSettings.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('texture-mesh')

// Texture Mesh (Tools ▸ Mesh ▾): a photo texture from the registered cameras
// (core/products/texture/, dev/planning/plan-texture.md). Non-destructive: adds a NEW
// textured mesh.
const props = defineProps({
  meshes: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
  cameraCount: { type: Number, default: 0 },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('texture-mesh', TEXTURE_DEFAULTS)
const settings = dialog.settings
// Quality cards: texel scale and the atlas's page cap (deltas; Full ≡ the defaults).
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: TEXTURE_DEFAULTS,
  presets: TEXTURE_PRESETS,
  cards: TEXTURE_PRESET_META,
  initialId: 'high',
})
// Settings ▸ Compute: the WebGPU depth pass and the memory gate the page count obeys.
const { useGpu, memBudgetBytes } = useComputeSettings()
const { id: sourceId, item: source } = useSourcePick(() => props.meshes, { initialId: props.initialId })
const PAGE_SIZES = [2048, 4096, 8192]
// The numbers as their inputs allow them (a blank Seam penalty reached the run as '').
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    smoothness: { ...R.smoothness, label: { key: 'textureMesh.field.smoothness' } },
    maxPages: { ...R.maxPages, label: { key: 'textureMesh.field.maxPages' } },
  }),
)
// Why Texture is greyed out.
const blocked = computed(() =>
  !source.value
    ? t('common.need.mesh')
    : !props.cameraCount
      ? t('textureMesh.disabled.noCameras')
      : !numbers.value.valid
        ? t('common.invalidNumbers', { fields: numbers.value.invalid.map((f) => f.label) })
        : '',
)
const textured = computed(() => !!source.value?.texture)
// What each step does to this project (core/stepEffects/texture.js).
const effects = computed(() =>
  withShorts(
    textureEffects(settings.value, { triangles: source.value?.count ?? 0, cameras: props.cameraCount }),
    textureShorts(settings.value, { triangles: source.value?.count ?? 0, cameras: props.cameraCount }),
  ),
)

function run() {
  dialog.remember()
  emit('run', {
    sourceId: sourceId.value,
    settings: textureRunSettings(settings.value, { useGpu: useGpu.value, memBudgetBytes: memBudgetBytes.value }),
    name: t('textureMesh.resultName', { name: source.value?.name ?? t('textureMesh.source') }),
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('texture-mesh')
</script>

<template>
  <ModalShell :title="t('textureMesh.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!meshes.length" kind="mesh" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="tex-src"
          v-model="sourceId"
          :label="t('textureMesh.source')"
          :items="meshes"
          :option-label="meshOptionLabel"
          :hint="t('textureMesh.sourceHint')"
        />
        <p v-if="textured" class="field-hint">{{ t('textureMesh.textured') }}</p>
        <p v-if="!cameraCount" class="warn-box">{{ t('textureMesh.noCameras') }}</p>
      </SettingsGroup>
      <PresetCards
        :model-value="activePreset"
        :base-id="baseId"
        :presets="TEXTURE_PRESET_META"
        @select="selectPreset"
      />

      <SettingsStep step="1" :title="t('textureMesh.step.visibility')" :effect="effects.visibility" :more="2">
        <template #tuning>
          <SettingsField :hint="t('textureMesh.field.useMasksHint')">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="useMasks"
                :value="settings.useMasks"
                :default-value="TEXTURE_DEFAULTS.useMasks"
                >{{ t('textureMesh.field.useMasks') }}</FieldHelp
              ></template
            >
            <label class="checkbox-row"
              ><input v-model="settings.useMasks" type="checkbox" class="checkbox" />
              {{ t('textureMesh.field.useMasksBox') }}</label
            >
          </SettingsField>
          <SettingsField :hint="t('textureMesh.field.photoConsistencyHint')">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="photoConsistency"
                :value="settings.photoConsistency"
                :default-value="TEXTURE_DEFAULTS.photoConsistency"
                >{{ t('textureMesh.field.photoConsistency') }}</FieldHelp
              ></template
            >
            <label class="checkbox-row"
              ><input v-model="settings.photoConsistency" type="checkbox" class="checkbox" />
              {{ t('textureMesh.field.photoConsistencyBox') }}</label
            >
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep step="2" :title="t('textureMesh.step.selection')" :effect="effects.selection" :more="2">
        <template #tuning>
          <SettingsField label-for="tex-unseen">
            <template #label
              ><FieldHelp op="texture-mesh" param="unseen">{{ t('textureMesh.field.unseen') }}</FieldHelp></template
            >
            <select id="tex-unseen" v-model="settings.unseen" class="field-input field-select">
              <option value="colour">{{ t('textureMesh.field.unseenColour') }}</option>
              <option value="remove">{{ t('textureMesh.field.unseenRemove') }}</option>
            </select>
          </SettingsField>
          <SettingsField label-for="tex-smooth">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="smoothness"
                :value="settings.smoothness"
                :default-value="TEXTURE_DEFAULTS.smoothness"
                >{{ t('textureMesh.field.smoothness') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.smoothness)"
              id="tex-smooth"
              v-model.number="settings.smoothness"
              :aria-invalid="numbers.bad.smoothness"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep step="3" :title="t('textureMesh.step.atlas')" :effect="effects.atlas" :more="3">
        <template #tuning>
          <SettingsField label-for="tex-res">
            <template #label
              ><FieldHelp op="texture-mesh" param="maxScale">{{ t('textureMesh.field.maxScale') }}</FieldHelp></template
            >
            <select id="tex-res" v-model.number="settings.maxScale" class="field-input field-select">
              <option :value="1">{{ t('textureMesh.field.native') }}</option>
              <option :value="0.5">{{ t('textureMesh.field.half') }}</option>
              <option :value="0.25">{{ t('textureMesh.field.quarter') }}</option>
            </select>
          </SettingsField>
          <SettingsField label-for="tex-page" unit="px">
            <template #label
              ><FieldHelp op="texture-mesh" param="pageSize">{{ t('textureMesh.field.pageSize') }}</FieldHelp></template
            >
            <select id="tex-page" v-model.number="settings.pageSize" class="field-input field-select">
              <option v-for="p in PAGE_SIZES" :key="p" :value="p">
                {{ t('textureMesh.field.pageOption', { p }) }}
              </option>
            </select>
          </SettingsField>
          <SettingsField label-for="tex-pages" :unit="t('textureMesh.field.maxPagesUnit')">
            <template #label
              ><FieldHelp
                op="texture-mesh"
                param="maxPages"
                :value="settings.maxPages"
                :default-value="TEXTURE_DEFAULTS.maxPages"
                >{{ t('textureMesh.field.maxPages') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.maxPages)"
              id="tex-pages"
              v-model.number="settings.maxPages"
              :aria-invalid="numbers.bad.maxPages"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep
        step="4"
        :title="t('textureMesh.step.colour')"
        :effect="effects.colour"
        :inactive="!settings.levelColours"
      >
        <SettingsField :hint="t('textureMesh.field.levelColoursHint')">
          <template #label
            ><FieldHelp
              op="texture-mesh"
              param="levelColours"
              :value="settings.levelColours"
              :default-value="TEXTURE_DEFAULTS.levelColours"
              >{{ t('textureMesh.field.levelColours') }}</FieldHelp
            ></template
          >
          <label class="checkbox-row"
            ><input v-model="settings.levelColours" type="checkbox" class="checkbox" />
            {{ t('textureMesh.field.levelColoursBox') }}</label
          >
        </SettingsField>
      </SettingsStep>
    </template>
    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('textureMesh.run') }}
      </button>
    </template>
  </ModalShell>
</template>
