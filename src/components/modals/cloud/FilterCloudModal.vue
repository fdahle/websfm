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
import PresetCards from '../ui/PresetCards.vue'
import WarnBox from '../ui/WarnBox.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick } from '../../../composables/useSourcePick.js'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import { FILTER_CLOUD_DEFAULTS, FILTER_CLOUD_PRESETS, FILTER_CLOUD_PRESET_META } from '../../../core/defaults.user.js'
import { filterCloudEffects, filterCloudShorts } from '../../../core/stepEffects/filterCloud.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import I18nText from '../../I18nText.vue'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('filter-cloud')

// Filter Cloud — remove noise from a dense cloud. Non-destructive: the run adds a
// NEW cloud. Defaults are the single source of truth in core/defaults.user.js;
// core/products/cloudEdit.js keeps matching fallbacks. (Sparse gradual selection
// is its own tool now — Tools ▸ Model ▾ — since it acts on the model, not a cloud.)
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  // The dense run's merge cell (≈ one ground-sample-distance), used as the sensible
  // auto voxel size. 0 when unknown (an imported cloud, or a legacy run).
  mergeCell: { type: Number, default: 0 },
  // A deep link (Point Cloud ▾ ▸ Remove outliers / Subsample) starts on ONE
  // method, with its settings open; null ⇒ the normal preset.
  startMethod: { type: String, default: null },
  // The cloud selected when the dialog opened (falls back to the first one).
  initialId: { type: String, default: null },
})

const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and saved presets (useDialogSettings.js).
// A deep link opens on its one method with the defaults, and its run is not kept as the
// full dialog's last run.
const dialog = useDialogSettings('filter-cloud', FILTER_CLOUD_DEFAULTS, {
  initial: props.startMethod ? { methods: [props.startMethod] } : null,
})
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.clouds, { initialId: props.initialId })

// Methods run in this order, so the numbered steps ARE the pipeline order: cheap
// linear rejections first, the neighbour sweep last over the smallest cloud.
const METHODS = ['range', 'voxel', 'isolated', 'sor']
const has = (id) => settings.value.methods.includes(id)
function toggle(id) {
  const on = has(id)
  settings.value.methods = METHODS.filter((m) => (m === id ? !on : has(m)))
}

// A card (and Reset) restores every filter setting; any edit reads as "· modified".
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: FILTER_CLOUD_DEFAULTS,
  presets: FILTER_CLOUD_PRESETS,
  cards: FILTER_CLOUD_PRESET_META,
  ownedKeys: Object.keys(FILTER_CLOUD_DEFAULTS),
})

// 0 ⇒ auto. Voxel auto uses the dense run's merge cell on a cloud of the dense run (its
// cell is in the model's units); the core sizes one from the point spacing otherwise
// (cloudEdit.js autoVoxelCell), an imported cloud's too.
const sourceMergeCell = computed(() => (source.value && !source.value.imported ? props.mergeCell : 0))
const voxelAuto = computed(() => (settings.value.voxelCell > 0 ? settings.value.voxelCell : sourceMergeCell.value))
// What each step does to this cloud (core/stepEffects/filterCloud.js): messages,
// SettingsStep draws them in the user's language.
const effects = computed(() =>
  withShorts(
    filterCloudEffects(settings.value, { mergeCell: sourceMergeCell.value }),
    filterCloudShorts(settings.value, { mergeCell: sourceMergeCell.value }),
  ),
)

// Run stays disabled while a field of a chosen filter is blank or out of range (the
// inputs' own min / max / step).
const numbers = computed(() => {
  const s = settings.value
  const on = (m) => s.methods.includes(m)
  const f = (k) => ({ key: ['filterCloud', 'field', k, 'label'].join('.') })
  return checkNumberFields(s, {
    zMin: { ...R.zMin, label: f('zRange'), optional: true, when: on('range') },
    zMax: { ...R.zMax, label: f('zRange'), optional: true, when: on('range') },
    lumaMin: { label: f('lumaRange'), min: 0, max: 255, integer: true, optional: true, when: on('range') },
    lumaMax: { label: f('lumaRange'), min: 0, max: 255, integer: true, optional: true, when: on('range') },
    voxelCell: { ...R.voxelCell, label: f('voxelCell'), when: on('voxel') },
    isolatedCell: { ...R.isolatedCell, label: f('isolatedCell'), when: on('isolated') },
    isolatedMinNeighbors: { label: f('isolatedMinNeighbors'), min: 1, max: 26, integer: true, when: on('isolated') },
    isolatedMaxSupport: { label: f('isolatedMaxSupport'), min: 1, max: 64, integer: true, when: on('isolated') },
    sorK: { ...R.sorK, label: f('sorK'), when: on('sor') },
    sorStdRatio: { ...R.sorStdRatio, label: f('sorStdRatio'), when: on('sor') },
  })
})
// A range whose lower end is above its upper end keeps nothing.
const invertedRange = computed(() => {
  const s = settings.value
  if (!s.methods.includes('range')) return null
  const flip = (lo, hi) => Number.isFinite(lo) && Number.isFinite(hi) && lo > hi
  const field = flip(s.zMin, s.zMax) ? 'zRange' : flip(s.lumaMin, s.lumaMax) ? 'lumaRange' : null
  return field ? t('common.invertedRange', { field: t(`filterCloud.field.${field}.label`) }) : null
})
const invalidNumbers = computed(() =>
  numbers.value.valid
    ? invertedRange.value
    : t('common.invalidNumbers', {
        fields: [...new Set(numbers.value.invalid.map((x) => x.label.key))].map((key) => ({ key })),
      }),
)

function run() {
  const s = settings.value
  const nz = (v) => (Number.isFinite(v) ? v : null)
  if (!props.startMethod) dialog.remember()
  emit('run', {
    sourceIds: [sourceId.value],
    settings: {
      methods: [...s.methods],
      sor: { k: s.sorK, stdRatio: s.sorStdRatio },
      voxel: { cell: voxelAuto.value },
      isolated: {
        cell: s.isolatedCell,
        minNeighbors: s.isolatedMinNeighbors,
        maxSupport: s.isolatedMaxSupport,
      },
      range: { zMin: nz(s.zMin), zMax: nz(s.zMax), lumaMin: nz(s.lumaMin), lumaMax: nz(s.lumaMax) },
    },
    name: t('filterCloud.resultName', { name: source.value?.name ?? t('common.cloud') }),
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('filter-cloud')
</script>

<template>
  <ModalShell
    :title="t(`filterCloud.title.${startMethod === 'sor' || startMethod === 'voxel' ? startMethod : 'filter'}`)"
    @close="emit('close')"
  >
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="!clouds.length"><I18nText k="filterCloud.noCloud" /></WarnBox>

    <template v-else>
      <PresetCards
        :model-value="activePreset"
        :base-id="baseId"
        :presets="FILTER_CLOUD_PRESET_META"
        @select="selectPreset"
      />

      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="filter-src"
          v-model="sourceId"
          :label="t('common.cloud')"
          :items="clouds"
          :hint="t('filterCloud.sourceHint')"
        />
      </SettingsGroup>

      <SettingsStep step="1" :title="t('filterCloud.step.range')" :effect="effects.range" :inactive="!has('range')">
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('range')" @change="toggle('range')" />
          {{ t('common.enabled') }}</label
        >
        <template v-if="has('range')">
          <SettingsField :hint="t('filterCloud.field.zRange.hint')">
            <template #label
              ><FieldHelp op="filter-cloud" param="zRange">{{
                t('filterCloud.field.zRange.label')
              }}</FieldHelp></template
            >
            <div class="input-row">
              <input
                v-bind="inputRange(R.zMin)"
                v-model.number="settings.zMin"
                type="number"
                class="field-input"
                :placeholder="t('common.min')"
              />
              <input
                v-bind="inputRange(R.zMax)"
                v-model.number="settings.zMax"
                type="number"
                class="field-input"
                :placeholder="t('common.max')"
              />
            </div>
          </SettingsField>
          <SettingsField unit="0–255" :hint="t('filterCloud.field.lumaRange.hint')">
            <template #label
              ><FieldHelp op="filter-cloud" param="lumaRange">{{
                t('filterCloud.field.lumaRange.label')
              }}</FieldHelp></template
            >
            <div class="input-row">
              <input
                v-model.number="settings.lumaMin"
                type="number"
                min="0"
                max="255"
                step="1"
                class="field-input"
                :placeholder="t('common.min')"
              />
              <input
                v-model.number="settings.lumaMax"
                type="number"
                min="0"
                max="255"
                step="1"
                class="field-input"
                :placeholder="t('common.max')"
              />
            </div>
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep
        step="2"
        :title="t('filterCloud.step.voxel')"
        :effect="effects.voxel"
        :inactive="!has('voxel')"
        :more="(has('voxel') || has('isolated') || has('sor')) && has('voxel') ? 1 : 0"
      >
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('voxel')" @change="toggle('voxel')" />
          {{ t('common.enabled') }}</label
        >

        <template #tuning>
          <template v-if="(has('voxel') || has('isolated') || has('sor')) && has('voxel')">
            <SettingsField
              label-for="filter-voxel"
              :unit="t('common.units')"
              :hint="
                sourceMergeCell > 0 && !(settings.voxelCell > 0)
                  ? t('filterCloud.field.voxelCell.hintMerge', { cell: sourceMergeCell })
                  : t('filterCloud.field.voxelCell.hintAuto')
              "
            >
              <template #label
                ><FieldHelp
                  op="filter-cloud"
                  param="voxelCell"
                  :value="settings.voxelCell"
                  :default-value="FILTER_CLOUD_DEFAULTS.voxelCell"
                  >{{ t('filterCloud.field.voxelCell.label') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.voxelCell)"
                id="filter-voxel"
                v-model.number="settings.voxelCell"
                type="number"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="3"
        :title="t('filterCloud.step.isolated')"
        :effect="effects.isolated"
        :inactive="!has('isolated')"
        :more="(has('voxel') || has('isolated') || has('sor')) && has('isolated') ? 3 : 0"
      >
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('isolated')" @change="toggle('isolated')" />
          {{ t('common.enabled') }}</label
        >

        <template #tuning>
          <template v-if="(has('voxel') || has('isolated') || has('sor')) && has('isolated')">
            <SettingsField
              label-for="filter-iso-cell"
              :unit="t('common.units')"
              :hint="t('filterCloud.field.isolatedCell.hint')"
            >
              <template #label
                ><FieldHelp
                  op="filter-cloud"
                  param="isolatedCell"
                  :value="settings.isolatedCell"
                  :default-value="FILTER_CLOUD_DEFAULTS.isolatedCell"
                  >{{ t('filterCloud.field.isolatedCell.label') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.isolatedCell)"
                id="filter-iso-cell"
                v-model.number="settings.isolatedCell"
                type="number"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="filter-iso-nb" :hint="t('filterCloud.field.isolatedMinNeighbors.hint')">
              <template #label
                ><FieldHelp
                  op="filter-cloud"
                  param="isolatedMinNeighbors"
                  :value="settings.isolatedMinNeighbors"
                  :default-value="FILTER_CLOUD_DEFAULTS.isolatedMinNeighbors"
                  >{{ t('filterCloud.field.isolatedMinNeighbors.label') }}</FieldHelp
                ></template
              >
              <input
                id="filter-iso-nb"
                v-model.number="settings.isolatedMinNeighbors"
                type="number"
                min="1"
                max="26"
                step="1"
                class="field-input"
              />
            </SettingsField>
            <SettingsField
              label-for="filter-iso-sup"
              :unit="t('filterCloud.field.isolatedMaxSupport.unit')"
              :hint="t('filterCloud.field.isolatedMaxSupport.hint')"
            >
              <template #label
                ><FieldHelp
                  op="filter-cloud"
                  param="isolatedMaxSupport"
                  :value="settings.isolatedMaxSupport"
                  :default-value="FILTER_CLOUD_DEFAULTS.isolatedMaxSupport"
                  >{{ t('filterCloud.field.isolatedMaxSupport.label') }}</FieldHelp
                ></template
              >
              <input
                id="filter-iso-sup"
                v-model.number="settings.isolatedMaxSupport"
                type="number"
                min="1"
                max="64"
                step="1"
                class="field-input"
              />
            </SettingsField>
          </template>
        </template>
      </SettingsStep>

      <SettingsStep
        step="4"
        :title="t('filterCloud.step.sor')"
        :effect="effects.sor"
        :inactive="!has('sor')"
        :more="(has('voxel') || has('isolated') || has('sor')) && has('sor') ? 2 : 0"
      >
        <label class="checkbox-row"
          ><input type="checkbox" class="checkbox" :checked="has('sor')" @change="toggle('sor')" />
          {{ t('common.enabled') }}</label
        >

        <template #tuning>
          <template v-if="(has('voxel') || has('isolated') || has('sor')) && has('sor')">
            <SettingsField label-for="filter-sor-k" :hint="t('filterCloud.field.sorK.hint')">
              <template #label
                ><FieldHelp
                  op="filter-cloud"
                  param="sorK"
                  :value="settings.sorK"
                  :default-value="FILTER_CLOUD_DEFAULTS.sorK"
                  >{{ t('filterCloud.field.sorK.label') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.sorK)"
                id="filter-sor-k"
                v-model.number="settings.sorK"
                type="number"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="filter-sor-std" unit="σ" :hint="t('filterCloud.field.sorStdRatio.hint')">
              <template #label
                ><FieldHelp
                  op="filter-cloud"
                  param="sorStdRatio"
                  :value="settings.sorStdRatio"
                  :default-value="FILTER_CLOUD_DEFAULTS.sorStdRatio"
                  >{{ t('filterCloud.field.sorStdRatio.label') }}</FieldHelp
                ></template
              >
              <input
                v-bind="inputRange(R.sorStdRatio)"
                id="filter-sor-std"
                v-model.number="settings.sorStdRatio"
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
      <button
        class="btn btn-primary"
        :disabled="!source || !settings.methods.length || !numbers.valid || !!invertedRange"
        :title="
          !source
            ? t('common.need.denseCloud')
            : !settings.methods.length
              ? t('filterCloud.disabled.noFilter')
              : invalidNumbers
        "
        @click="run"
      >
        {{ t('filterCloud.run') }}
      </button>
    </template>
  </ModalShell>
</template>
