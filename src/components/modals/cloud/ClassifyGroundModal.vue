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
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import WarnBox from '../ui/WarnBox.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { useSourcePick, cloudOptionLabel } from '../../../composables/useSourcePick.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { GROUND_DEFAULTS, CLASSIFY_DEFAULTS, CLASSIFY_POINTS_DEFAULTS } from '../../../core/defaults.user.js'
import { classifyGroundEffects, classifyGroundShorts } from '../../../core/stepEffects/classifyGround.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { cloudUnits } from '../../../core/products/cloudUnits.js'
import { anyCloudBounds, isStreamed } from '../../../core/lod/streamed.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('classify-ground')

// Classify Points (Tools ▸ Point Cloud ▾ ▸ Attributes) — labels every point of a
// dense cloud ground / above ground / low noise with a cloth simulation
// (core/products/groundFilter.js), so Build DEM ▸ Points ▸ Ground only can make a
// DTM, then buildings and low / medium / high vegetation among the points above it
// (core/products/pointClasses.js). Adds a NEW cloud carrying a LAS `classification`
// attribute, coloured by it. The operation keeps its id, classify-ground.
// The lengths are metres along the product vertical: the run handler resolves the
// frame (useDialogRuns groundRequest); a computed cloud without real-world scale
// is refused there, and this dialog says so before Run.
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
  // The store's currentFrameSignature: whether the project has metres at all.
  frameSignature: { type: Object, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and the presets (useDialogSettings.js).
const dialog = useDialogSettings('classify-ground', CLASSIFY_POINTS_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.clouds, { initialId: props.initialId })
// A streamed cloud's classes are in its octree's layout (it has no resident attributes).
const classified = (c) =>
  !!c?.attributes?.classification ||
  !!(c?.lod && !c.pos && c.lod.layout?.attributes?.some((a) => a.name === 'classification'))
const groundOptionLabel = (c) =>
  t('classifyGround.source.option', {
    label: cloudOptionLabel(c),
    classified: classified(c) ? 'yes' : 'no',
    streamed: c.lod && !c.pos ? 'yes' : 'no',
  })
const units = computed(() => cloudUnits(source.value, props.frameSignature))
const noScale = computed(() => units.value.unit === 'model')
const { memBudgetBytes } = useComputeSettings()

// Colour lets vegetation be found by being green (pointClasses.js); a streamed cloud
// says so in its octree's layout.
const colour = computed(() => !!source.value?.col || !!source.value?.lod?.layout?.colour)
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    clothResolution: { ...R.clothResolution, label: { key: 'classifyGround.field.clothResolution.label' } },
    classThreshold: { ...R.classThreshold, label: { key: 'classifyGround.field.classThreshold.label' } },
    minBuildingHeight: {
      ...R.minBuildingHeight,
      label: { key: 'classifyGround.field.minBuildingHeight.label' },
      when: settings.value.buildings,
    },
    minBuildingArea: {
      ...R.minBuildingArea,
      label: { key: 'classifyGround.field.minBuildingArea.label' },
      when: settings.value.buildings,
    },
    lowVegetationMax: {
      ...R.lowVegetationMax,
      label: { key: 'classifyGround.field.lowVegetationMax.label' },
      when: settings.value.vegetation,
    },
    mediumVegetationMax: {
      ...R.mediumVegetationMax,
      label: { key: 'classifyGround.field.mediumVegetationMax.label' },
      // Above the low vegetation as well: the dialog's own bound, over the table's.
      min: Math.max(R.mediumVegetationMax.min, settings.value.lowVegetationMax || 0),
      when: settings.value.vegetation,
    },
  }),
)
// What each step does to this cloud (core/stepEffects/classifyGround.js).
// The cloth's size from the source's box: its two longest sides, in metres, as the
// horizontal (the product frame is resolved at Run; this is the cost, roughly).
const extent = computed(() => {
  const b = anyCloudBounds(source.value)
  if (!b || noScale.value) return null
  const sides = [b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ].sort((a, c) => c - a)
  return [sides[0] * units.value.scale, sides[1] * units.value.scale]
})
const effects = computed(() =>
  withShorts(
    classifyGroundEffects(settings.value, {
      noScale: noScale.value,
      extent: extent.value,
      streamed: isStreamed(source.value),
      colour: colour.value,
    }),
    classifyGroundShorts(settings.value, {
      noScale: noScale.value,
      extent: extent.value,
      streamed: isStreamed(source.value),
      colour: colour.value,
    }),
  ),
)

const runReason = computed(() =>
  noScale.value
    ? t('classifyGround.noScaleTitle')
    : numbers.value.valid
      ? null
      : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

function run() {
  const {
    vegetation,
    buildings,
    lowVegetationMax,
    mediumVegetationMax,
    minBuildingHeight,
    minBuildingArea,
    ...ground
  } = settings.value
  dialog.remember()
  emit('run', {
    sourceIds: [sourceId.value],
    settings: {
      ...ground,
      aboveGround: { vegetation, buildings, lowVegetationMax, mediumVegetationMax, minBuildingHeight, minBuildingArea },
      memBudgetBytes: memBudgetBytes.value,
    },
    name: t('classifyGround.name', {
      name: source.value?.name ?? t('common.cloud'),
      classified: vegetation || buildings ? 'yes' : 'no',
    }),
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('classify-ground')
</script>

<template>
  <ModalShell :title="t('classifyGround.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!clouds.length" kind="cloud" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="gnd-src"
          v-model="sourceId"
          :label="t('common.cloud')"
          :items="clouds"
          :option-label="groundOptionLabel"
          :hint="t('classifyGround.source.hint')"
        />
        <WarnBox v-if="noScale">{{ t('classifyGround.warn.noScale') }}</WarnBox>
        <WarnBox v-else-if="classified(source)">{{ t('classifyGround.warn.classified') }}</WarnBox>
        <p v-if="source?.imported" class="field-hint">{{ t('classifyGround.warn.imported') }}</p>
      </SettingsGroup>

      <SettingsStep
        step="1"
        :title="t('classifyGround.step.cloth')"
        :effect="effects.cloth"
        :inactive="noScale"
        :more="2"
      >
        <SettingsField label-for="gnd-rigid" :hint="t('classifyGround.field.rigidness.hint')">
          <template #label
            ><FieldHelp op="classify-ground" param="rigidness">{{
              t('classifyGround.field.rigidness.label')
            }}</FieldHelp></template
          >
          <select id="gnd-rigid" v-model.number="settings.rigidness" class="field-input field-select">
            <option :value="1">{{ t('classifyGround.field.rigidness.steep') }}</option>
            <option :value="2">{{ t('classifyGround.field.rigidness.rolling') }}</option>
            <option :value="3">{{ t('classifyGround.field.rigidness.flat') }}</option>
          </select>
        </SettingsField>

        <template #tuning>
          <SettingsField label-for="gnd-res" unit="m" :hint="t('classifyGround.field.clothResolution.hint')">
            <template #label>
              <FieldHelp
                op="classify-ground"
                param="clothResolution"
                :value="settings.clothResolution"
                :default-value="GROUND_DEFAULTS.clothResolution"
                >{{ t('classifyGround.field.clothResolution.label') }}</FieldHelp
              >
            </template>
            <input
              v-bind="inputRange(R.clothResolution)"
              id="gnd-res"
              v-model.number="settings.clothResolution"
              :aria-invalid="numbers.bad.clothResolution"
              type="number"
              class="field-input"
            />
          </SettingsField>
          <SettingsField :hint="t('classifyGround.field.slopeSmoothing.hint')">
            <template #label>
              <FieldHelp
                op="classify-ground"
                param="slopeSmoothing"
                :value="settings.slopeSmoothing"
                :default-value="GROUND_DEFAULTS.slopeSmoothing"
                >{{ t('classifyGround.field.slopeSmoothing.label') }}</FieldHelp
              >
            </template>
            <label class="checkbox-row"
              ><input v-model="settings.slopeSmoothing" type="checkbox" class="checkbox" />
              {{ t('common.enabled') }}</label
            >
          </SettingsField>
        </template>
      </SettingsStep>
      <SettingsStep
        step="2"
        :title="t('classifyGround.step.label')"
        :effect="effects.label"
        :inactive="noScale"
        :more="2"
      >
        <template #tuning>
          <SettingsField label-for="gnd-thr" unit="m" :hint="t('classifyGround.field.classThreshold.hint')">
            <template #label>
              <FieldHelp
                op="classify-ground"
                param="classThreshold"
                :value="settings.classThreshold"
                :default-value="GROUND_DEFAULTS.classThreshold"
                >{{ t('classifyGround.field.classThreshold.label') }}</FieldHelp
              >
            </template>
            <input
              v-bind="inputRange(R.classThreshold)"
              id="gnd-thr"
              v-model.number="settings.classThreshold"
              :aria-invalid="numbers.bad.classThreshold"
              type="number"
              class="field-input"
            />
          </SettingsField>
          <SettingsField label-for="gnd-extent" :hint="t('classifyGround.field.extent.hint')">
            <template #label
              ><FieldHelp op="classify-ground" param="extent">{{
                t('classifyGround.field.extent.label')
              }}</FieldHelp></template
            >
            <select id="gnd-extent" v-model="settings.extent" class="field-input field-select">
              <option value="core">{{ t('classifyGround.field.extent.core') }}</option>
              <option value="all">{{ t('classifyGround.field.extent.all') }}</option>
            </select>
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep
        step="3"
        :title="t('classifyGround.step.buildings')"
        :effect="effects.buildings"
        :inactive="noScale || !settings.buildings"
        :more="settings.buildings ? 2 : 0"
      >
        <SettingsField :hint="t('classifyGround.field.buildings.hint')">
          <template #label>
            <FieldHelp
              op="classify-ground"
              param="buildings"
              :value="settings.buildings"
              :default-value="CLASSIFY_DEFAULTS.buildings"
              >{{ t('classifyGround.field.buildings.label') }}</FieldHelp
            >
          </template>
          <label class="checkbox-row"
            ><input v-model="settings.buildings" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
        </SettingsField>

        <template #tuning>
          <template v-if="settings.buildings">
            <SettingsField label-for="cls-bh" unit="m" :hint="t('classifyGround.field.minBuildingHeight.hint')">
              <template #label>
                <FieldHelp
                  op="classify-ground"
                  param="minBuildingHeight"
                  :value="settings.minBuildingHeight"
                  :default-value="CLASSIFY_DEFAULTS.minBuildingHeight"
                  >{{ t('classifyGround.field.minBuildingHeight.label') }}</FieldHelp
                >
              </template>
              <input
                v-bind="inputRange(R.minBuildingHeight)"
                id="cls-bh"
                v-model.number="settings.minBuildingHeight"
                :aria-invalid="numbers.bad.minBuildingHeight"
                type="number"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="cls-ba" unit="m²" :hint="t('classifyGround.field.minBuildingArea.hint')">
              <template #label>
                <FieldHelp
                  op="classify-ground"
                  param="minBuildingArea"
                  :value="settings.minBuildingArea"
                  :default-value="CLASSIFY_DEFAULTS.minBuildingArea"
                  >{{ t('classifyGround.field.minBuildingArea.label') }}</FieldHelp
                >
              </template>
              <input
                v-bind="inputRange(R.minBuildingArea)"
                id="cls-ba"
                v-model.number="settings.minBuildingArea"
                :aria-invalid="numbers.bad.minBuildingArea"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>
      <SettingsStep
        step="4"
        :title="t('classifyGround.step.vegetation')"
        :effect="effects.vegetation"
        :inactive="noScale || !settings.vegetation"
        :more="settings.vegetation ? 2 : 0"
      >
        <SettingsField :hint="t('classifyGround.field.vegetation.hint')">
          <template #label>
            <FieldHelp
              op="classify-ground"
              param="vegetation"
              :value="settings.vegetation"
              :default-value="CLASSIFY_DEFAULTS.vegetation"
              >{{ t('classifyGround.field.vegetation.label') }}</FieldHelp
            >
          </template>
          <label class="checkbox-row"
            ><input v-model="settings.vegetation" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
        </SettingsField>

        <template #tuning>
          <template v-if="settings.vegetation">
            <SettingsField label-for="cls-low" unit="m" :hint="t('classifyGround.field.lowVegetationMax.hint')">
              <template #label>
                <FieldHelp
                  op="classify-ground"
                  param="lowVegetationMax"
                  :value="settings.lowVegetationMax"
                  :default-value="CLASSIFY_DEFAULTS.lowVegetationMax"
                  >{{ t('classifyGround.field.lowVegetationMax.label') }}</FieldHelp
                >
              </template>
              <input
                v-bind="inputRange(R.lowVegetationMax)"
                id="cls-low"
                v-model.number="settings.lowVegetationMax"
                :aria-invalid="numbers.bad.lowVegetationMax"
                type="number"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="cls-med" unit="m" :hint="t('classifyGround.field.mediumVegetationMax.hint')">
              <template #label>
                <FieldHelp
                  op="classify-ground"
                  param="mediumVegetationMax"
                  :value="settings.mediumVegetationMax"
                  :default-value="CLASSIFY_DEFAULTS.mediumVegetationMax"
                  >{{ t('classifyGround.field.mediumVegetationMax.label') }}</FieldHelp
                >
              </template>
              <input
                id="cls-med"
                v-model.number="settings.mediumVegetationMax"
                v-bind="inputRange(R.mediumVegetationMax)"
                :aria-invalid="numbers.bad.mediumVegetationMax"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>
    </template>
    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!source || noScale || !numbers.valid" :title="runReason" @click="run">
        {{ t('classifyGround.run') }}
      </button>
    </template>
  </ModalShell>
</template>
