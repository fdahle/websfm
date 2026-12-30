<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import SegmentedControl from '../ui/SegmentedControl.vue'
import WarnBox from '../ui/WarnBox.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { COREG_DEFAULTS } from '../../../core/defaults.user.js'
import { coregisterEffects, coregisterShorts } from '../../../core/stepEffects/coregister.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { t, tx, txError } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'
import { fetchCopernicusDem } from '../../../composables/useCopernicusDem.js'
import { useLog } from '../../../composables/useLog.js'

// Co-register DEM (Tools ▸ Products ▾): a DEM against a reference DEM on stable ground,
// the steps xDEM chains — Nuth & Kääb's horizontal shift, a scale, the vertical shift, a
// tilt — applied to a copy of the DEM or to the georeference (core/products/demCoregistration.js,
// composables/useDemCoregistration.js). Quality Report ▸ DEM vs reference opens it with
// its reference and stable ground.
const props = defineProps({
  // DEM products, the main one first; references: imported reference DEMs.
  dems: { type: Array, default: () => [] },
  references: { type: Array, default: () => [] },
  // Polygon layers (useFootprintsStore sets) that can mark stable ground.
  layers: { type: Array, default: () => [] },
  initial: { type: Object, default: null }, // { demId, referenceId, stableSetId }
  georefCrs: { type: String, default: null },
  current: { type: Object, default: null }, // the store's coregistration
  builtIn: { type: Function, default: () => 'fit' }, // dem → 'moved' | 'fit' | null (useDemCoregistration)
})
const emit = defineEmits(['close', 'run', 'remove'])

const demId = ref(props.initial?.demId ?? props.dems[0]?.id ?? null)
const referenceId = ref(props.initial?.referenceId ?? props.references[0]?.id ?? null)
const stableSetId = ref(props.initial?.stableSetId ?? '')
// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('coregister-dem', COREG_DEFAULTS, { exclude: ['applyTo'] })
const settings = dialog.settings
watch(
  () => props.references,
  (list) => {
    if (!list.some((r) => r.id === referenceId.value)) referenceId.value = list[0]?.id ?? null
  },
)

const dem = computed(() => props.dems.find((d) => d.id === demId.value) ?? null)
const reference = computed(() => props.references.find((r) => r.id === referenceId.value) ?? null)
const stable = computed(() => props.layers.find((l) => l.id === stableSetId.value) ?? null)
const georef = computed(() => settings.value.applyTo === 'georeference')
// A georeference only shifts and tilts: a quadratic tilt chosen for the DEM steps down
// to a plane, as its option is disabled now.
watch(
  georef,
  (g) => {
    if (g && settings.value.tilt === 'quadratic') settings.value.tilt = 'plane'
  },
  { immediate: true },
)
const applyOptions = computed(() => [
  { id: 'dem', label: t('coregister.field.applyDem') },
  { id: 'georeference', label: t('coregister.field.applyGeoref') },
])

// The steps as groups that open and close (docs/conventions.md ▸ Dialogs of a processing step).
provideStepLayout('coregister-dem')

// What each step does with this DEM and reference (core/stepEffects/coregister.js).
const effects = computed(() => {
  const e = coregisterEffects(settings.value, {
    demName: dem.value?.name ?? 'DEM',
    demInCrs: !!dem.value?.crs && dem.value.crs !== 'local',
    demTiled: !!dem.value?.cog,
    demCrs: dem.value?.crs ?? null,
    referenceName: reference.value?.name ?? null,
    stableName: stable.value?.name ?? null,
    georefCrs: props.georefCrs,
    current: props.current,
    builtIn: dem.value ? props.builtIn(dem.value) : 'fit',
  })
  return withShorts(e, coregisterShorts(settings.value, { stableName: stable.value?.name ?? null }))
})
// Why Co-register is greyed out.
const blocked = computed(() =>
  !props.dems.length
    ? t('common.need.dem')
    : fetching.value
      ? t('coregister.disabled.fetching')
      : effects.value.blocked
        ? tx(effects.value.blocked)
        : '',
)

// Without a reference DEM of one's own: the Copernicus DEM over this DEM, fetched and
// imported as one (composables/useCopernicusDem.js), then chosen here.
const { log } = useLog()
const fetching = ref(false),
  fetchError = ref('')
const demInCrs = computed(() => !!dem.value?.crs && dem.value.crs !== 'local')
async function fetchCopDem() {
  fetching.value = true
  fetchError.value = ''
  try {
    const meta = await fetchCopernicusDem(dem.value, { onLog: log })
    referenceId.value = meta.id
  } catch (err) {
    fetchError.value = txError(err)
  } finally {
    fetching.value = false
  }
}

function run() {
  dialog.remember()
  emit('run', {
    demId: demId.value,
    referenceId: referenceId.value,
    stableSetId: stableSetId.value || null,
    ...settings.value,
  })
}
</script>

<template>
  <ModalShell :title="t('coregister.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="!dems.length"><I18nText k="coregister.noDem" /></WarnBox>
    <template v-else>
      <div v-if="effects.current" class="current-row">
        <span class="field-hint">{{ tx(effects.current) }}</span>
        <button class="btn" type="button" @click="emit('remove')">{{ t('coregister.remove') }}</button>
      </div>
      <SettingsGroup :title="t('common.source')">
        <SettingsField :label="t('coregister.field.dem')" label-for="coreg-dem">
          <select id="coreg-dem" v-model="demId" class="field-select">
            <option v-for="d in dems" :key="d.id" :value="d.id">{{ d.name }}</option>
          </select>
        </SettingsField>
        <SettingsField label-for="coreg-ref">
          <template #label
            ><FieldHelp op="coregister-dem" param="reference">{{
              t('coregister.field.reference')
            }}</FieldHelp></template
          >
          <select
            id="coreg-ref"
            v-model="referenceId"
            class="field-select"
            :disabled="!references.length"
            :title="references.length ? null : t('coregister.field.noReference')"
          >
            <option v-if="!references.length" :value="null">{{ t('coregister.field.noneImported') }}</option>
            <option v-for="r in references" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
        </SettingsField>
        <SettingsField :hint="demInCrs ? t('coregister.field.fetchHint') : t('coregister.field.noCrs')">
          <button
            class="btn"
            type="button"
            :disabled="!demInCrs || fetching"
            :title="fetching ? t('coregister.field.fetching') : demInCrs ? null : t('coregister.field.noCrsTitle')"
            @click="fetchCopDem"
          >
            {{ fetching ? t('coregister.field.fetchingCop') : t('coregister.field.copernicus') }}
          </button>
        </SettingsField>
        <p v-if="fetchError" class="coreg-error" role="alert">{{ fetchError }}</p>
      </SettingsGroup>

      <SettingsStep step="1" :title="t('coregister.step.stable')" :effect="effects.stable">
        <SettingsField label-for="coreg-stable">
          <template #label
            ><FieldHelp op="coregister-dem" param="stableArea">{{ t('coregister.field.stable') }}</FieldHelp></template
          >
          <select id="coreg-stable" v-model="stableSetId" class="field-select">
            <option value="">{{ t('coregister.field.allCells') }}</option>
            <option v-for="l in layers" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
        </SettingsField>
      </SettingsStep>

      <SettingsStep step="2" :title="t('coregister.step.horizontal')" :effect="effects.horizontal">
        <SettingsField>
          <label class="checkbox-row"
            ><input v-model="settings.horizontal" type="checkbox" class="checkbox" />
            <FieldHelp
              op="coregister-dem"
              param="horizontal"
              :value="settings.horizontal"
              :default-value="COREG_DEFAULTS.horizontal"
              >{{ t('coregister.field.horizontal') }}</FieldHelp
            ></label
          >
        </SettingsField>
      </SettingsStep>

      <SettingsStep step="3" :title="t('coregister.step.scale')" :effect="effects.scale">
        <SettingsField>
          <label class="checkbox-row"
            ><input v-model="settings.scale" type="checkbox" class="checkbox" />
            <FieldHelp
              op="coregister-dem"
              param="scale"
              :value="settings.scale"
              :default-value="COREG_DEFAULTS.scale"
              >{{ t('coregister.field.scale') }}</FieldHelp
            ></label
          >
        </SettingsField>
      </SettingsStep>

      <SettingsStep step="4" :title="t('coregister.step.vertical')" :effect="effects.vertical">
        <SettingsField>
          <label class="checkbox-row"
            ><input v-model="settings.vertical" type="checkbox" class="checkbox" />
            <FieldHelp
              op="coregister-dem"
              param="vertical"
              :value="settings.vertical"
              :default-value="COREG_DEFAULTS.vertical"
              >{{ t('coregister.field.vertical') }}</FieldHelp
            ></label
          >
        </SettingsField>
      </SettingsStep>

      <SettingsStep step="5" :title="t('coregister.step.tilt')" :effect="effects.tilt">
        <SettingsField label-for="coreg-tilt">
          <template #label
            ><FieldHelp op="coregister-dem" param="tilt">{{ t('coregister.field.tilt') }}</FieldHelp></template
          >
          <select id="coreg-tilt" v-model="settings.tilt" class="field-select">
            <option value="off">{{ t('coregister.field.tiltOff') }}</option>
            <option value="plane">{{ t('coregister.field.tiltPlane') }}</option>
            <option value="quadratic" :disabled="georef" :title="georef ? t('coregister.field.quadraticGeoref') : null">
              {{ t('coregister.field.tiltQuadratic') }}
            </option>
          </select>
        </SettingsField>
      </SettingsStep>

      <SettingsStep step="6" :title="t('coregister.step.apply')" :effect="effects.apply">
        <SettingsField>
          <template #label
            ><FieldHelp op="coregister-dem" param="applyTo">{{ t('coregister.field.applyTo') }}</FieldHelp></template
          >
          <SegmentedControl v-model="settings.applyTo" :options="applyOptions" />
        </SettingsField>
      </SettingsStep>

      <WarnBox v-if="effects.blocked">{{ tx(effects.blocked) }}</WarnBox>
    </template>
    <template #footer>
      <ShowAdvancedSettings />
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('coregister.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.coreg-error {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
.current-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
</style>
