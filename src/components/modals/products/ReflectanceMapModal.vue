<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import FieldHelp from '../../guide/FieldHelp.vue'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import WarnBox from '../ui/WarnBox.vue'
import ExperimentalBadge from '../../layout/ExperimentalBadge.vue'
import { REFLECTANCE_DEFAULTS } from '../../../core/defaults.user.js'
import { reflectanceEffects } from '../../../core/stepEffects/reflectance.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import I18nText from '../../I18nText.vue'
import { t } from '../../../composables/useI18n.js'

// Products ▸ Reflectance map — a multispectral camera's bands on the DEM, in reflectance
// (core/products/reflectanceMap.js). The map becomes a reference raster: Style bands…
// shows a band, a composite or an index such as NDVI.
const props = defineProps({
  // { label, bands, captures, panelCaptures, dls, thermal } of the project's rig, or null.
  rig: { type: Object, default: null },
  // The main DEM's record, or null.
  dem: { type: Object, default: null },
})
const emit = defineEmits(['close', 'run'])

const dialog = useDialogSettings('reflectance-map', REFLECTANCE_DEFAULTS)
const settings = dialog.settings
const unit = computed(() =>
  props.dem?.unit === 'model' ? t('reflectance.unit.model') : props.dem?.unit || t('common.units'),
)
const numbers = computed(() =>
  checkNumberFields(settings.value, { gsd: { label: { key: 'reflectance.field.gsd.label' }, min: 0 } }),
)
// Why Build is greyed out, in the order the dialog says it.
const blocked = computed(() =>
  !props.rig
    ? t('reflectance.disabled.noRig')
    : !props.dem
      ? t('common.need.dem')
      : !numbers.value.valid
        ? t('common.invalidNumbers', { fields: [{ key: 'reflectance.field.gsd.label' }] })
        : '',
)
// What each step does (core/stepEffects/reflectance.js): messages, SettingsStep draws
// them in the user's language.
const effects = computed(() => reflectanceEffects(settings.value, { rig: props.rig, dem: props.dem }))

function run() {
  dialog.remember()
  emit('run', { ...settings.value })
}
</script>

<template>
  <ModalShell :title="t('reflectance.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <template #badge><ExperimentalBadge id="reflectance" /></template>
    <WarnBox v-if="!rig">{{ t('reflectance.noRig') }}</WarnBox>
    <WarnBox v-else-if="!dem"><I18nText k="reflectance.noDem" /></WarnBox>
    <template v-else>
      <SettingsStep step="1" :title="t('reflectance.step.calibrate')" :effect="effects.calibration">
        <SettingsField label-for="rf-cal">
          <template #label
            ><FieldHelp op="reflectance-map" param="calibration">{{
              t('reflectance.field.calibration.label')
            }}</FieldHelp></template
          >
          <select id="rf-cal" v-model="settings.calibration" class="field-select">
            <option value="auto">{{ t('reflectance.field.calibration.option.auto') }}</option>
            <option value="panel+dls">{{ t('reflectance.field.calibration.option.panelDls') }}</option>
            <option value="panel">{{ t('reflectance.field.calibration.option.panel') }}</option>
            <option value="dls">{{ t('reflectance.field.calibration.option.dls') }}</option>
            <option value="radiance">{{ t('reflectance.field.calibration.option.radiance') }}</option>
          </select>
        </SettingsField>
      </SettingsStep>
      <SettingsStep step="2" :title="t('reflectance.step.grid')" :effect="effects.grid">
        <SettingsField label-for="rf-gsd" :unit="unit" :hint="t('reflectance.field.gsd.hint')">
          <template #label
            ><FieldHelp
              op="reflectance-map"
              param="gsd"
              :value="settings.gsd"
              :default-value="REFLECTANCE_DEFAULTS.gsd"
              >{{ t('reflectance.field.gsd.label') }}</FieldHelp
            ></template
          >
          <input
            id="rf-gsd"
            v-model.number="settings.gsd"
            :aria-invalid="numbers.bad.gsd"
            type="number"
            min="0"
            step="any"
            class="field-input"
          />
        </SettingsField>
      </SettingsStep>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked" @click="run">
        {{ t('reflectance.run') }}
      </button>
    </template>
  </ModalShell>
</template>
