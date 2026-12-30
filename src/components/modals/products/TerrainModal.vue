<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import FieldHelp from '../../guide/FieldHelp.vue'
import { ref, computed } from 'vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, rasterOptionLabel } from '../../../composables/useSourcePick.js'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import WarnBox from '../ui/WarnBox.vue'
import GlossaryTerm from '../../glossary/GlossaryTerm.vue'
import { TERRAIN_DEFAULTS } from '../../../core/defaults.user.js'
import { terrainEffects, terrainShorts } from '../../../core/stepEffects/terrain.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import FileNameField from '../ui/FileNameField.vue'
import { defaultExportName } from '../../../core/exportNames.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { t } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'

// Slope, Aspect, Hillshade (Tools ▸ Products ▾) — terrain derivatives of the DEM
// (Horn's method, as gdaldem; core/products/terrain.js), each downloaded as a
// GeoTIFF on the DEM's grid. Slope compares a height difference with a horizontal
// one, so both must be in the same unit: true for a metric or model-unit DEM; a
// projected CRS's scale factor k is corrected at the DEM centre.
const props = defineProps({
  // The project's DEMs, the main one first: the one to derive from is picked under Source.
  dems: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'run'])
const { id: demId, item: dem } = useSourcePick(() => props.dems)

const settings = ref({ ...TERRAIN_DEFAULTS, products: [...TERRAIN_DEFAULTS.products], compression: 'deflate' })
const PRODUCTS = ['slope', 'aspect', 'hillshade']
const has = (id) => settings.value.products.includes(id)
function toggle(id) {
  const on = has(id)
  settings.value.products = PRODUCTS.filter((p) => (p === id ? !on : has(p)))
}
const geographic = computed(() => /longlat|EPSG:4326\b/i.test(dem.value?.crs || ''))
// Export stays disabled while a sun angle is blank or out of range (rules = the
// inputs' own min/max); they only matter when a hillshade is requested.
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    azimuth: { label: { key: 'terrain.field.azimuth' }, min: 0, max: 360, when: has('hillshade') },
    altitude: { label: { key: 'terrain.field.altitude' }, min: 1, max: 90, when: has('hillshade') },
  }),
)
// Why Export is greyed out.
const blocked = computed(() =>
  !dem.value
    ? t('common.need.dem')
    : geographic.value
      ? t('terrain.disabled.geographic')
      : !settings.value.products.length
        ? t('terrain.disabled.none')
        : !numbers.value.valid
          ? t('common.invalidNumbers', { fields: numbers.value.invalid.map((f) => f.label) })
          : '',
)

// The steps as groups that open and close (docs/conventions.md ▸ Dialogs of a processing step).
provideStepLayout('terrain')

// The optional File name, and the name the export gets without one.
const fileName = ref('')
const projects = useProjectsStore()
const defaultName = computed(() => defaultExportName('terrain', { base: projects.currentProjectName || 'project' }))
// What each step does with this DEM (core/stepEffects/terrain.js).
const effects = computed(() => withShorts(terrainEffects(settings.value), terrainShorts(settings.value)))

function run() {
  const s = settings.value
  emit('run', {
    fileName: fileName.value,
    products: [...s.products],
    slopeUnits: s.slopeUnits,
    azimuth: s.azimuth,
    altitude: s.altitude,
    multidirectional: !!s.multidirectional,
    compression: s.compression,
    demId: demId.value,
  })
}
</script>

<template>
  <ModalShell :title="t('terrain.title')" @close="emit('close')">
    <WarnBox v-if="!dem"><I18nText k="terrain.noDem" /></WarnBox>
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="tr-dem"
          v-model="demId"
          :label="t('clipRaster.dem')"
          :items="dems"
          :option-label="rasterOptionLabel"
        />
      </SettingsGroup>
      <WarnBox v-if="geographic">{{ t('terrain.geographic') }}</WarnBox>
      <template v-else>
        <SettingsStep step="1" :title="t('terrain.step.slope')" :effect="effects.slope" :inactive="!has('slope')">
          <label class="checkbox-row"
            ><input type="checkbox" class="checkbox" :checked="has('slope')" @change="toggle('slope')" />
            <I18nText k="terrain.make.slope"
              ><template #term="{ text }"
                ><GlossaryTerm id="terrain-derivatives">{{ text }}</GlossaryTerm></template
              ></I18nText
            ></label
          >
          <SettingsField v-if="has('slope')" label-for="tr-units">
            <template #label
              ><FieldHelp op="terrain-derivatives" param="slopeUnits">{{
                t('terrain.field.units')
              }}</FieldHelp></template
            >
            <select id="tr-units" v-model="settings.slopeUnits" class="field-select">
              <option value="degrees">{{ t('terrain.field.degrees') }}</option>
              <option value="percent">{{ t('terrain.field.percent') }}</option>
            </select>
          </SettingsField>
        </SettingsStep>
        <SettingsStep step="2" :title="t('terrain.step.aspect')" :effect="effects.aspect" :inactive="!has('aspect')">
          <label class="checkbox-row"
            ><input type="checkbox" class="checkbox" :checked="has('aspect')" @change="toggle('aspect')" />
            <I18nText k="terrain.make.aspect"
              ><template #term="{ text }"
                ><GlossaryTerm id="terrain-derivatives">{{ text }}</GlossaryTerm></template
              ></I18nText
            ></label
          >
        </SettingsStep>
        <SettingsStep
          step="3"
          :title="t('terrain.step.hillshade')"
          :effect="effects.hillshade"
          :inactive="!has('hillshade')"
        >
          <label class="checkbox-row"
            ><input type="checkbox" class="checkbox" :checked="has('hillshade')" @change="toggle('hillshade')" />
            <I18nText k="terrain.make.hillshade"
              ><template #term="{ text }"
                ><GlossaryTerm id="terrain-derivatives">{{ text }}</GlossaryTerm></template
              ></I18nText
            ></label
          >
          <template v-if="has('hillshade')">
            <SettingsField label-for="tr-az" unit="°" :hint="t('terrain.field.azimuthHint')">
              <template #label
                ><FieldHelp
                  op="terrain-derivatives"
                  param="azimuth"
                  :value="settings.azimuth"
                  :default-value="TERRAIN_DEFAULTS.azimuth"
                  >{{ t('terrain.field.azimuth') }}</FieldHelp
                ></template
              >
              <input
                id="tr-az"
                v-model.number="settings.azimuth"
                :aria-invalid="numbers.bad.azimuth"
                type="number"
                min="0"
                max="360"
                step="5"
                class="field-input"
              />
            </SettingsField>
            <SettingsField label-for="tr-alt" unit="°">
              <template #label
                ><FieldHelp
                  op="terrain-derivatives"
                  param="altitude"
                  :value="settings.altitude"
                  :default-value="TERRAIN_DEFAULTS.altitude"
                  >{{ t('terrain.field.altitude') }}</FieldHelp
                ></template
              >
              <input
                id="tr-alt"
                v-model.number="settings.altitude"
                :aria-invalid="numbers.bad.altitude"
                type="number"
                min="1"
                max="90"
                step="5"
                class="field-input"
              />
            </SettingsField>
            <SettingsField :hint="t('terrain.field.multidirectionalHint')">
              <label class="checkbox-row"
                ><input v-model="settings.multidirectional" type="checkbox" class="checkbox" />
                <FieldHelp
                  op="terrain-derivatives"
                  param="multidirectional"
                  :value="settings.multidirectional"
                  :default-value="TERRAIN_DEFAULTS.multidirectional"
                  >{{ t('terrain.field.multidirectional') }}</FieldHelp
                ></label
              >
            </SettingsField>
          </template>
        </SettingsStep>
        <SettingsStep
          step="4"
          :title="t('terrain.step.save')"
          :effect="effects.save"
          :inactive="!settings.products.length"
        >
          <SettingsField label-for="tr-comp">
            <template #label
              ><FieldHelp op="terrain-derivatives" param="compression">{{
                t('terrain.field.compression')
              }}</FieldHelp></template
            >
            <select id="tr-comp" v-model="settings.compression" class="field-select">
              <option value="deflate">{{ t('terrain.field.deflate') }}</option>
              <option value="none">{{ t('terrain.field.none') }}</option>
            </select>
          </SettingsField>
          <FileNameField v-model="fileName" :default-name="defaultName" />
        </SettingsStep>
      </template>
    </template>
    <template #footer>
      <ShowAdvancedSettings />
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('terrain.run') }}
      </button>
    </template>
  </ModalShell>
</template>
