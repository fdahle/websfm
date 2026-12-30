<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { t } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'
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
import SegmentedControl from '../ui/SegmentedControl.vue'
import WarnBox from '../ui/WarnBox.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, statusTags } from '../../../composables/useSourcePick.js'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { MESH_DEFAULTS, MESH_PRESETS, MESH_PRESET_META } from '../../../core/defaults.user.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { meshEffects, meshShorts } from '../../../core/stepEffects/mesh.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import OutputStep from '../ui/OutputStep.vue'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { meshRunSettings } from '../../../core/runSettings.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('gen-mesh')

// Build Mesh (screened Poisson over a dense cloud). Defaults are the single source of
// truth in core/defaults.user.js (core/products/mesh.js keeps matching fallbacks).
// `sources` is the store's `meshSources` (dense clouds WITH normals) and
// `defaultSourceId` its `meshSource` pick — the store consumes the same pick, so the
// Source line here is what will be meshed. `hasDense` (any dense cloud, normals or not)
// only words the warning when nothing is eligible.
const props = defineProps({
  sources: { type: Array, default: () => [] },
  defaultSourceId: { type: String, default: null },
  hasDense: { type: Boolean, default: false },
  // The store's outputPlan('mesh'): what step 6 (Output) adds or replaces.
  output: { type: Object, default: null },
  // (sourceId) → Auto depth's inputs { count, spacing, extent } | null (the store's
  // meshDepthInputs), so the effect line names the depth the run will pick.
  depthBasisOf: { type: Function, default: null },
  // The registered photos the Texture step bakes from (0: it is not used).
  cameraCount: { type: Number, default: 0 },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('mesh', MESH_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.sources, { initialId: props.defaultSourceId })
const sourceLabel = (s) =>
  t('common.sourceOption.cloud', {
    name: s.name,
    count: s.count,
    tags:
      (s.derived ? ` · ${t('common.sourceOption.edited')}` : '') +
      (s.imported ? ` · ${t('common.sourceOption.imported')}` : '') +
      statusTags(s),
  })

// Quality presets set the octree depth (detail/cost lever; deltas over defaults) —
// only the depth: trimming, hole filling, floaters and colour are the user's.
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: MESH_DEFAULTS,
  presets: MESH_PRESETS,
  cards: MESH_PRESET_META,
})

// What each step does to this project (core/stepEffects/mesh.js).
const basis = computed(() => (source.value && props.depthBasisOf?.(sourceId.value)) ?? null)
const effects = computed(() => {
  const project = {
    source: source.value && { name: source.value.name, count: source.value.count },
    basis: basis.value,
    cameras: props.cameraCount,
  }
  return withShorts(meshEffects(settings.value, project), meshShorts(settings.value, project))
})

const TILE_OPTIONS = computed(() => [
  { id: 'auto', label: t('mesh.field.tiles.auto') },
  { id: 'off', label: t('mesh.field.tiles.off') },
])
const TRIM_OPTIONS = computed(() => [
  { id: 'off', label: t('mesh.field.trim.off') },
  { id: 'gentle', label: t('mesh.field.trim.gentle') },
  { id: 'strong', label: t('mesh.field.trim.strong') },
])

// Run stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step); the floater size is only checked while that cleanup is on.
const f = (k, part = 'label') => ({ key: `mesh.field.${k}.${part}` })
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    depth: { ...R.depth, label: f('depth') },
    leafSpacings: { ...R.leafSpacings, label: f('leafSpacings'), when: !(settings.value.depth > 0) },
    maxTriangles: {
      ...R.maxTriangles,
      label: f('maxTriangles'),
      when: !(settings.value.depth > 0),
    },
    screening: { ...R.screening, label: f('screening') },
    minPiecePct: { ...R.minPiecePct, label: f('minPiecePct'), when: settings.value.removeFloaters },
    distanceTrim: { ...R.distanceTrim, label: f('distanceTrim') },
  }),
)

// The machine's whole memory limit (Settings ▸ Compute): how many tiles solve at once.
// The Texture step also takes the WebGPU depth pass and the memory gate its page count obeys.
const { memBudgetRamBytes, useGpu, memBudgetBytes } = useComputeSettings()
// The texture resolution, as Texture Mesh's quality cards (TEXTURE_PRESET_META) name it.
const TEXTURE_QUALITY = computed(() => [
  { id: 'high', label: t('textureMesh.preset.high.label') },
  { id: 'medium', label: t('textureMesh.preset.medium.label') },
  { id: 'low', label: t('textureMesh.preset.low.label') },
])
const runReason = computed(() =>
  !source.value
    ? t('common.need.denseCloud')
    : numbers.value.valid
      ? null
      : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

function run() {
  dialog.remember()
  emit('run', {
    ...meshRunSettings(settings.value, {
      ramBudgetBytes: memBudgetRamBytes.value,
      useGpu: useGpu.value,
      memBudgetBytes: memBudgetBytes.value,
    }),
    sourceId: sourceId.value,
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('mesh')
</script>

<template>
  <ModalShell :title="t('mesh.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="!sources.length && !hasDense"><I18nText k="mesh.noDense" /></WarnBox>
    <WarnBox v-else-if="!sources.length"><I18nText k="mesh.noNormals" /></WarnBox>

    <SourcePicker
      v-if="sources.length"
      id="mesh-source"
      v-model="sourceId"
      variant="inline"
      :items="sources"
      :option-label="sourceLabel"
    />

    <PresetCards :model-value="activePreset" :base-id="baseId" :presets="MESH_PRESET_META" @select="selectPreset" />

    <SettingsStep step="1" :title="t('mesh.step.solve')" :effect="effects.solve" :more="settings.depth > 0 ? 3 : 5">
      <template #tuning>
        <SettingsField label-for="mesh-depth" :unit="t('mesh.field.depth.unit')" :hint="t('mesh.field.depth.hint')">
          <template #label>
            <FieldHelp op="mesh" param="depth" :value="settings.depth" :default-value="MESH_DEFAULTS.depth">{{
              t('mesh.field.depth.label')
            }}</FieldHelp>
          </template>
          <input
            v-bind="inputRange(R.depth)"
            id="mesh-depth"
            v-model.number="settings.depth"
            :aria-invalid="numbers.bad.depth"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <template v-if="!(settings.depth > 0)">
          <SettingsField
            label-for="mesh-leaf"
            :unit="t('mesh.field.leafSpacings.unit')"
            :hint="t('mesh.field.leafSpacings.hint')"
          >
            <template #label>
              <FieldHelp
                op="mesh"
                param="leafSpacings"
                :value="settings.leafSpacings"
                :default-value="MESH_DEFAULTS.leafSpacings"
                >{{ t('mesh.field.leafSpacings.label') }}</FieldHelp
              >
            </template>
            <input
              v-bind="inputRange(R.leafSpacings)"
              id="mesh-leaf"
              v-model.number="settings.leafSpacings"
              :aria-invalid="numbers.bad.leafSpacings"
              type="number"
              class="field-input"
            />
          </SettingsField>
          <SettingsField
            label-for="mesh-maxtri"
            :unit="t('mesh.field.maxTriangles.unit')"
            :hint="t('mesh.field.maxTriangles.hint')"
          >
            <template #label>
              <FieldHelp
                op="mesh"
                param="maxTriangles"
                :value="settings.maxTriangles"
                :default-value="MESH_DEFAULTS.maxTriangles"
                >{{ t('mesh.field.maxTriangles.label') }}</FieldHelp
              >
            </template>
            <input
              v-bind="inputRange(R.maxTriangles)"
              id="mesh-maxtri"
              v-model.number="settings.maxTriangles"
              :aria-invalid="numbers.bad.maxTriangles"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
        <SettingsField label-for="mesh-screen" :hint="t('mesh.field.screening.hint')">
          <template #label
            ><FieldHelp
              op="mesh"
              param="screening"
              :value="settings.screening"
              :default-value="MESH_DEFAULTS.screening"
              >{{ t('mesh.field.screening.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.screening)"
            id="mesh-screen"
            v-model.number="settings.screening"
            :aria-invalid="numbers.bad.screening"
            type="number"
            class="field-input"
          />
        </SettingsField>
        <SettingsField :hint="t('mesh.field.tiles.hint')">
          <template #label
            ><FieldHelp op="mesh" param="tiles">{{ t('mesh.field.tiles.label') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.tiles" :options="TILE_OPTIONS" />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="2" :title="t('mesh.step.trim')" :effect="effects.trim" :more="1">
      <SettingsField :hint="t('mesh.field.trim.hint')">
        <template #label
          ><FieldHelp op="mesh" param="trim">{{ t('mesh.field.trim.label') }}</FieldHelp></template
        >
        <SegmentedControl v-model="settings.trim" :options="TRIM_OPTIONS" />
      </SettingsField>

      <template #tuning>
        <SettingsField
          label-for="mesh-dist"
          :unit="t('mesh.field.distanceTrim.unit')"
          :hint="t('mesh.field.distanceTrim.hint')"
        >
          <template #label
            ><FieldHelp
              op="mesh"
              param="distanceTrim"
              :value="settings.distanceTrim"
              :default-value="MESH_DEFAULTS.distanceTrim"
              >{{ t('mesh.field.distanceTrim.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.distanceTrim)"
            id="mesh-dist"
            v-model.number="settings.distanceTrim"
            :aria-invalid="numbers.bad.distanceTrim"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="3" :title="t('mesh.step.holes')" :effect="effects.holes" :inactive="settings.trim === 'off'">
      <SettingsField v-if="settings.trim !== 'off'" :hint="t('mesh.field.fillHoles.hint')">
        <template #label
          ><FieldHelp
            op="mesh"
            param="fillHoles"
            :value="settings.fillHoles"
            :default-value="MESH_DEFAULTS.fillHoles"
            >{{ t('mesh.field.fillHoles.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.fillHoles" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>
    </SettingsStep>

    <SettingsStep
      step="4"
      :title="t('mesh.step.floaters')"
      :effect="effects.floaters"
      :inactive="!settings.removeFloaters"
      :more="settings.removeFloaters ? 1 : 0"
    >
      <SettingsField :hint="t('mesh.field.removeFloaters.hint')">
        <template #label
          ><FieldHelp
            op="mesh"
            param="removeFloaters"
            :value="settings.removeFloaters"
            :default-value="MESH_DEFAULTS.removeFloaters"
            >{{ t('mesh.field.removeFloaters.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.removeFloaters" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>

      <template #tuning>
        <template v-if="settings.removeFloaters">
          <SettingsField label-for="mesh-minpiece" unit="%" :hint="t('mesh.field.minPiecePct.hint')">
            <template #label
              ><FieldHelp
                op="mesh"
                param="minPiecePct"
                :value="settings.minPiecePct"
                :default-value="MESH_DEFAULTS.minPiecePct"
                >{{ t('mesh.field.minPiecePct.label') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.minPiecePct)"
              id="mesh-minpiece"
              v-model.number="settings.minPiecePct"
              :aria-invalid="numbers.bad.minPiecePct"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </template>
    </SettingsStep>
    <SettingsStep step="5" :title="t('mesh.step.colour')" :effect="effects.colour" :inactive="!settings.colorize">
      <SettingsField :hint="t('mesh.field.colorize.hint')">
        <template #label
          ><FieldHelp op="mesh" param="colorize" :value="settings.colorize" :default-value="MESH_DEFAULTS.colorize">{{
            t('mesh.field.colorize.label')
          }}</FieldHelp></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.colorize" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>
    </SettingsStep>

    <SettingsStep
      step="6"
      :title="t('mesh.step.texture')"
      :effect="effects.texture"
      :inactive="!settings.texture || !cameraCount"
      :more="settings.texture ? 1 : 0"
    >
      <SettingsField :hint="t('mesh.field.texture.hint')">
        <template #label
          ><FieldHelp op="mesh" param="texture" :value="settings.texture" :default-value="MESH_DEFAULTS.texture">{{
            t('mesh.field.texture.label')
          }}</FieldHelp></template
        >
        <label class="checkbox-row" :title="cameraCount ? null : t('mesh.noCameras')"
          ><input
            v-model="settings.texture"
            type="checkbox"
            class="checkbox"
            :disabled="!cameraCount"
            :title="cameraCount ? null : t('mesh.noCameras')"
          />
          {{ t('common.enabled') }}</label
        >
      </SettingsField>
      <template #tuning>
        <SettingsField v-if="settings.texture" :hint="t('mesh.field.textureQuality.hint')">
          <template #label
            ><FieldHelp op="mesh" param="textureQuality">{{
              t('mesh.field.textureQuality.label')
            }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.textureQuality" :options="TEXTURE_QUALITY" />
        </SettingsField>
      </template>
    </SettingsStep>

    <OutputStep
      v-model="settings.replaceMain"
      step="7"
      op="mesh"
      kind="mesh"
      :plan="output"
      :default-value="MESH_DEFAULTS.replaceMain"
    />

    <template #footer>
      <ShowAdvancedSettings />
      <RunTimeHint step="mesh" :settings="settings" />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!source || !numbers.valid" :title="runReason" @click="run">
        {{ t('mesh.run') }}
      </button>
    </template>
  </ModalShell>
</template>
