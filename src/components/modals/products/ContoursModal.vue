<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import FieldHelp from '../../guide/FieldHelp.vue'
import { ref, computed, watch } from 'vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, rasterOptionLabel } from '../../../composables/useSourcePick.js'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import WarnBox from '../ui/WarnBox.vue'
import { CONTOUR_DEFAULTS } from '../../../core/defaults.user.js'
import { contourLevels, MAX_CONTOUR_LEVELS } from '../../../core/products/contours.js'
import { contoursEffects, contoursShorts } from '../../../core/stepEffects/contours.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import FileNameField from '../ui/FileNameField.vue'
import { defaultExportName } from '../../../core/exportNames.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { t } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'

// Contours (Tools ▸ Products ▾) — contour lines traced from the DEM (marching
// squares, core/products/contours.js), added to the map as a line layer and, if
// asked, downloaded as GeoJSON or DXF. A DEM without a CRS cannot go on the map's
// layers, so its contours are always downloaded. The DEM itself is not changed.
// Heights and the interval are in the DEM's own vertical unit.
const props = defineProps({
  // The project's DEMs, the main one first: the one to trace is picked under Source.
  dems: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('contours', CONTOUR_DEFAULTS, { exclude: ['format'] })
const settings = dialog.settings
const { id: demId, item: dem } = useSourcePick(() => props.dems)
const onMap = computed(() => !!dem.value?.crs && dem.value.crs !== 'local')
// A DEM without a place on the map's layers is always downloaded.
watch(
  onMap,
  (on) => {
    if (!on && settings.value.format === 'none') settings.value.format = 'geojson'
  },
  { immediate: true },
)
const unit = computed(() =>
  dem.value?.unit === 'model' ? t('contours.unit.model') : dem.value?.unit || t('common.units'),
)

// ≈ 25 levels over the height range, rounded to a 1·2·5 × 10ⁿ step — the interval a
// cartographer would pick, not 3.7183.
const autoInterval = computed(() => {
  const span = (dem.value?.zMax ?? 0) - (dem.value?.zMin ?? 0)
  if (!(span > 0)) return 1
  const raw = span / 25
  const p = 10 ** Math.floor(Math.log10(raw))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p
})
const interval = computed(() => (settings.value.interval > 0 ? settings.value.interval : autoInterval.value))
const levelCount = computed(() => {
  try {
    return contourLevels({ min: dem.value.zMin, max: dem.value.zMax }, { interval: interval.value }).length
  } catch {
    return Infinity
  }
})
// Export stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step). An interval of 0 is auto; blank is not.
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    interval: { label: { key: 'contours.field.interval' }, min: 0 },
    indexEvery: { label: { key: 'contours.field.indexEvery' }, min: 1, integer: true },
    smooth: { label: { key: 'contours.field.smooth' }, min: 0, max: 10, integer: true },
    generalize: { label: { key: 'contours.field.generalize' }, min: 0, max: 20 },
    minCells: { label: { key: 'contours.field.minCells' }, min: 0 },
  }),
)
// Why the run button is greyed out.
const blocked = computed(() =>
  !dem.value
    ? t('common.need.dem')
    : !numbers.value.valid
      ? t('common.invalidNumbers', { fields: numbers.value.invalid.map((f) => f.label) })
      : levelCount.value > MAX_CONTOUR_LEVELS
        ? t('contours.disabled.tooMany')
        : !(levelCount.value > 0)
          ? t('contours.disabled.none')
          : '',
)

// The optional File name, and the name the export gets without one.
const fileName = ref('')
const projects = useProjectsStore()
const defaultName = computed(() => defaultExportName('contours', { base: projects.currentProjectName || 'project' }))
// What each step does with this DEM (core/stepEffects/contours.js).
const effects = computed(() =>
  withShorts(
    contoursEffects(settings.value, {
      interval: interval.value,
      levels: levelCount.value,
      max: MAX_CONTOUR_LEVELS,
      zMin: dem.value?.zMin ?? 0,
      zMax: dem.value?.zMax ?? 0,
      unit: unit.value,
      onMap: onMap.value,
      gsd: dem.value?.gsd ?? 0,
    }),
    contoursShorts(settings.value, {
      interval: interval.value,
      levels: levelCount.value,
      max: MAX_CONTOUR_LEVELS,
      zMin: dem.value?.zMin ?? 0,
      zMax: dem.value?.zMax ?? 0,
      unit: unit.value,
      onMap: onMap.value,
      gsd: dem.value?.gsd ?? 0,
    }),
  ),
)

function run() {
  const s = settings.value
  dialog.remember()
  emit('run', {
    interval: interval.value,
    indexEvery: s.indexEvery,
    smooth: s.smooth,
    generalize: s.generalize,
    minCells: s.minCells,
    format: s.format,
    fileName: fileName.value,
    demId: demId.value,
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('contours')
</script>

<template>
  <ModalShell :title="t('contours.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="!dem"><I18nText k="contours.noDem" /></WarnBox>
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="ct-dem"
          v-model="demId"
          :label="t('clipRaster.dem')"
          :items="dems"
          :option-label="rasterOptionLabel"
        />
      </SettingsGroup>
      <SettingsStep step="1" :title="t('contours.step.levels')" :effect="effects.levels">
        <SettingsField
          label-for="ct-int"
          :unit="unit"
          :hint="t('contours.field.intervalHint', { v: autoInterval, unit })"
        >
          <template #label
            ><FieldHelp
              op="contours"
              param="interval"
              :value="settings.interval"
              :default-value="CONTOUR_DEFAULTS.interval"
              >{{ t('contours.field.interval') }}</FieldHelp
            ></template
          >
          <input
            id="ct-int"
            v-model.number="settings.interval"
            :aria-invalid="numbers.bad.interval"
            type="number"
            min="0"
            step="any"
            class="field-input"
          />
        </SettingsField>
        <SettingsField
          label-for="ct-index"
          :unit="t('contours.field.indexEveryUnit')"
          :hint="t('contours.field.indexEveryHint')"
        >
          <template #label
            ><FieldHelp
              op="contours"
              param="indexEvery"
              :value="settings.indexEvery"
              :default-value="CONTOUR_DEFAULTS.indexEvery"
              >{{ t('contours.field.indexEvery') }}</FieldHelp
            ></template
          >
          <input
            id="ct-index"
            v-model.number="settings.indexEvery"
            :aria-invalid="numbers.bad.indexEvery"
            type="number"
            min="1"
            step="1"
            class="field-input"
          />
        </SettingsField>
      </SettingsStep>
      <SettingsStep step="2" :title="t('contours.step.shape')" :effect="effects.shape" :more="3">
        <template #tuning>
          <SettingsField
            label-for="ct-gen"
            :unit="t('contours.field.generalizeUnit')"
            :hint="t('contours.field.generalizeHint')"
          >
            <template #label
              ><FieldHelp
                op="contours"
                param="generalize"
                :value="settings.generalize"
                :default-value="CONTOUR_DEFAULTS.generalize"
                >{{ t('contours.field.generalize') }}</FieldHelp
              ></template
            >
            <input
              id="ct-gen"
              v-model.number="settings.generalize"
              :aria-invalid="numbers.bad.generalize"
              type="number"
              min="0"
              max="20"
              step="0.5"
              class="field-input"
            />
          </SettingsField>
          <SettingsField
            label-for="ct-smooth"
            :unit="t('contours.field.smoothUnit')"
            :hint="t('contours.field.smoothHint')"
          >
            <template #label
              ><FieldHelp
                op="contours"
                param="smooth"
                :value="settings.smooth"
                :default-value="CONTOUR_DEFAULTS.smooth"
                >{{ t('contours.field.smooth') }}</FieldHelp
              ></template
            >
            <input
              id="ct-smooth"
              v-model.number="settings.smooth"
              :aria-invalid="numbers.bad.smooth"
              type="number"
              min="0"
              max="10"
              step="1"
              class="field-input"
            />
          </SettingsField>
          <SettingsField
            label-for="ct-min"
            :unit="t('contours.field.minCellsUnit')"
            :hint="t('contours.field.minCellsHint')"
          >
            <template #label
              ><FieldHelp
                op="contours"
                param="minCells"
                :value="settings.minCells"
                :default-value="CONTOUR_DEFAULTS.minCells"
                >{{ t('contours.field.minCells') }}</FieldHelp
              ></template
            >
            <input
              id="ct-min"
              v-model.number="settings.minCells"
              :aria-invalid="numbers.bad.minCells"
              type="number"
              min="0"
              step="1"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>

      <SettingsStep step="3" :title="t('contours.step.result')" :effect="effects.result">
        <SettingsField label-for="ct-fmt">
          <template #label
            ><FieldHelp op="contours" param="format">{{ t('contours.field.format') }}</FieldHelp></template
          >
          <select id="ct-fmt" v-model="settings.format" class="field-select">
            <option v-if="onMap" value="none">{{ t('contours.field.formatNone') }}</option>
            <option value="geojson">{{ t('contours.field.formatGeojson') }}</option>
            <option value="dxf">{{ t('contours.field.formatDxf') }}</option>
          </select>
        </SettingsField>
        <FileNameField v-if="settings.format !== 'none'" v-model="fileName" :default-name="defaultName" />
      </SettingsStep>
    </template>
    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('contours.run') }}
      </button>
    </template>
  </ModalShell>
</template>
