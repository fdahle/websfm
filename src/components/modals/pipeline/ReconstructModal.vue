<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { ref, computed } from 'vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import RunTimeHint from '../ui/RunTimeHint.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import WarnBox from '../ui/WarnBox.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import PresetCards from '../ui/PresetCards.vue'
import { useDatasetRecommendations } from '../../../composables/useDatasetRecommendations.js'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import {
  RECONSTRUCT_DEFAULTS,
  RECONSTRUCT_PRESETS,
  RECONSTRUCT_PRESET_META,
  EXTEND_DEFAULTS,
} from '../../../core/defaults.user.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { sparseEffects, sparseShorts, sparseModeEffect } from '../../../core/stepEffects/sparse.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { useI18n } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('reconstruct')

const props = defineProps({
  // Set when Georeference hands off here for its GCP-constrained adjustment path.
  // The reconstruction settings remain identical; only the framing and final action differ.
  groundControlAdjustment: { type: Boolean, default: false },
  // For the steps' effect lines: images in a usable matched pair, those pairs, sensors.
  linkedImages: { type: Number, default: 0 },
  // Images with a capture time (EXIF), which rolling shutter takes the motion from.
  timedImages: { type: Number, default: 0 },
  // Multispectral rigs among the photos: [{ label, bands, captures, reference }].
  cameraRigs: { type: Array, default: () => [] },
  pairs: { type: Number, default: 0 },
  // The GCPs and camera positions the solve is held to: { gcps, positions } (null: not known).
  control: { type: Object, default: null },
  sensors: { type: Number, default: 0 },
  // Camera groups that may hold photos of more than one camera: [{ label, groups }].
  sensorSplits: { type: Array, default: () => [] },
  // Photos that look like scanned film, their sensors not classified
  // (core/sensors/filmGuess.js): { sensorIds, images, signs } or null.
  filmGuess: { type: Object, default: null },
  // Add to the model: the main model's cameras, the images with features it lacks,
  // whether anything was built from it, and why it cannot take more (or null).
  modelCameras: { type: Number, default: 0 },
  newImages: { type: Number, default: 0 },
  hasProducts: { type: Boolean, default: false },
  extendBlocker: { type: [String, Object], default: null },
  // Settings to open with (Quality Report ▸ Try again…), or null.
  prefill: { type: Object, default: null },
})

// 'classify-sensors': answer the film question, { sensorIds, kind: 'film' | 'digital' }.
const emit = defineEmits(['close', 'run', 'classify-sensors'])
const { t, tx } = useI18n()
const filmGuessText = computed(() =>
  props.filmGuess
    ? t('sparse.filmGuess.text', {
        n: props.filmGuess.images,
        groups: props.filmGuess.sensorIds.length,
        why: ['noCamera', ...props.filmGuess.signs].map((k) => ({ key: `sidebar.sensors.filmSign.${k}` })),
      })
    : '',
)
const classify = (kind) => emit('classify-sensors', { sensorIds: props.filmGuess.sensorIds, kind })
const { recommendations } = useDatasetRecommendations()

// Prefill from the single source of truth (core/sfm/sfm.js falls back to the same
// values). Clone so edits don't mutate the shared constant.
const { addToModel: prefillAdd = null, ...prefillSettings } = props.prefill ?? {}
// The last run's settings in this project, and saved presets (useDialogSettings); a
// prefill (Try again) wins over them.
const existingCameras = ref(EXTEND_DEFAULTS.existingCameras)
const dialog = useDialogSettings('sparse-reconstruction', RECONSTRUCT_DEFAULTS, {
  initial: Object.keys(prefillSettings ?? {}).length ? prefillSettings : null,
  extra: { existingCameras },
  extraValid: { existingCameras: (v) => ['auto', 'fixed', 'refined'].includes(v) },
})
const settings = dialog.settings
// Run stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step).
// Add to the model or Rebuild: offered once a model exists, and Add is the start when it
// can take the images it lacks. Not a preset key: a card never changes the mode.
const canExtend = computed(() => props.modelCameras > 0 && !props.extendBlocker)
const mode = ref(
  prefillAdd === false ? 'rebuild' : canExtend.value && !props.groundControlAdjustment ? 'add' : 'rebuild',
)
const modes = computed(() => [
  { id: 'add', label: t('sparse.modes.add') },
  { id: 'rebuild', label: t('sparse.modes.rebuild') },
])
const modeSettings = computed(() => ({
  ...settings.value,
  addToModel: mode.value === 'add',
  existingCameras: existingCameras.value,
}))
const modeEffect = computed(() =>
  sparseModeEffect(modeSettings.value, {
    modelCameras: props.modelCameras,
    newImages: props.newImages,
    hasProducts: props.hasProducts,
    blocker: props.extendBlocker,
  }),
)
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    minMatchesForRegistration: { ...R.minMatchesForRegistration, label: t('sparse.minMatches') },
    reprjThreshold: { ...R.reprjThreshold, label: t('sparse.reprj') },
    baIterations: { ...R.baIterations, label: t('sparse.baIterations') },
  }),
)

// Quality presets are deltas over the defaults (medium ≡ defaults) and own the keys
// they patch (BA iterations, reprojection gate). `activePreset` derives from those
// (so editing one shows "· modified" automatically); `baseId` remembers which preset
// the current values came from, so the "· modified" tag + Reset target the right one.
// A card owns only the keys the presets patch, as Match and Mesh do: self-calibration,
// rolling shutter, the rig and the registration gate are choices about the camera and
// the block, not the quality ladder, so a card (and Reset) leaves them alone.
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: RECONSTRUCT_DEFAULTS,
  presets: RECONSTRUCT_PRESETS,
  cards: RECONSTRUCT_PRESET_META,
})

// Self-calibration: short <option> labels + a hint that explains the selected mode
// (the long prose lives in sparse.selfCalHint, one selection at a time, instead of
// overflowing the option). Each mode's catalogue key.
const SELF_CAL_MODES = [
  ['auto', 'auto'],
  ['none', 'none'],
  ['f', 'f'],
  ['f,cxcy', 'fcxcy'],
  ['f,k1', 'fk1'],
  ['f,cxcy,k1,k2,k3', 'fcxcyk123'],
  ['f,cxcy,k1,k2,k3,k4', 'fcxcyk1234'],
  ['f,cxcy,k1,k2,k3,p,b1,b2', 'fcxcyk123pb'],
]
const selfCalKey = (v) => SELF_CAL_MODES.find(([m]) => m === v)?.[1] ?? null
// Why a setting of the run cannot change now (its control's title), or null.
const fixedReason = computed(() =>
  adding.value ? t('sparse.fixedWhileAdding') : !(settings.value.baIterations > 0) ? t('sparse.needsBa') : null,
)
// What each step does to this project (core/stepEffects/sparse.js). U2 derives
// nothing to override for self-calibration — `auto` resolves per project inside
// core/sfm/sfm.js — but it knows WHICH branch this project takes, so the step says it.
const effects = computed(() =>
  withShorts(
    sparseEffects(modeSettings.value, {
      linkedImages: props.linkedImages,
      timedImages: props.timedImages,
      rigs: props.cameraRigs,
      pairs: props.pairs,
      sensors: props.sensors,
      splits: props.sensorSplits,
      autoReason: recommendations.value.sfm?.refineIntrinsics?.reason ?? null,
      control: props.control,
      modelCameras: props.modelCameras,
      newImages: props.newImages,
    }),
    sparseShorts(modeSettings.value, {
      linkedImages: props.linkedImages,
      timedImages: props.timedImages,
      rigs: props.cameraRigs,
      pairs: props.pairs,
      sensors: props.sensors,
      splits: props.sensorSplits,
      autoReason: recommendations.value.sfm?.refineIntrinsics?.reason ?? null,
      control: props.control,
      modelCameras: props.modelCameras,
      newImages: props.newImages,
    }),
  ),
)
const adding = computed(() => mode.value === 'add')
const blocked = computed(() => adding.value && !!props.extendBlocker)

function run() {
  dialog.remember()
  emit('run', adding.value ? { ...modeSettings.value } : { ...settings.value })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('sparse-reconstruction')
</script>

<template>
  <ModalShell :title="props.groundControlAdjustment ? t('sparse.titleGcp') : t('sparse.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <p v-if="props.groundControlAdjustment" class="adjust-intro">{{ t('sparse.adjustIntro') }}</p>
    <SettingsGroup v-if="props.modelCameras > 0 && !props.groundControlAdjustment" :title="t('sparse.model')">
      <SettingsField>
        <template #label
          ><FieldHelp op="sparse-reconstruction" param="addToModel">{{ t('sparse.mode') }}</FieldHelp></template
        >
        <SegmentedControl v-model="mode" :options="modes" />
        <template #hint>{{ tx(modeEffect) }}</template>
      </SettingsField>
      <SettingsField v-if="adding" label-for="existingCameras">
        <template #label
          ><FieldHelp op="sparse-reconstruction" param="existingCameras">{{
            t('sparse.existingCameras')
          }}</FieldHelp></template
        >
        <select
          id="existingCameras"
          v-model="existingCameras"
          class="field-input field-select"
          :disabled="blocked"
          :title="blocked ? tx(extendBlocker) : null"
        >
          <option value="auto">{{ t('sparse.existing.auto') }}</option>
          <option value="fixed">{{ t('sparse.existing.fixed') }}</option>
          <option value="refined">{{ t('sparse.existing.refined') }}</option>
        </select>
      </SettingsField>
    </SettingsGroup>

    <!-- Not behind Advanced: no setting here helps, only a split in Sensors does. -->
    <WarnBox v-if="effects.splits">{{ tx(effects.splits) }}</WarnBox>
    <!-- The focal a scan starts from depends on it: asked before the run, not after. -->
    <WarnBox v-if="filmGuess">
      {{ filmGuessText }}
      <span class="film-guess-actions">
        <button class="btn btn-primary" @click="classify('film')">{{ t('sparse.filmGuess.film') }}</button>
        <button class="btn" @click="classify('digital')">{{ t('sparse.filmGuess.digital') }}</button>
      </span>
    </WarnBox>

    <PresetCards
      :model-value="activePreset"
      :base-id="baseId"
      :presets="RECONSTRUCT_PRESET_META"
      @select="selectPreset"
    />

    <SettingsStep step="1" :title="t('sparse.step.register')" :effect="effects.register" :more="3">
      <template #tuning>
        <SettingsField label-for="minMatches" :unit="t('sparse.pts')" :hint="t('sparse.minMatchesHint')">
          <template #label>
            <FieldHelp
              op="sparse-reconstruction"
              param="minMatchesForRegistration"
              :value="settings.minMatchesForRegistration"
              :default-value="RECONSTRUCT_DEFAULTS.minMatchesForRegistration"
              >{{ t('sparse.minMatches') }}</FieldHelp
            >
          </template>
          <input
            v-bind="inputRange(R.minMatchesForRegistration)"
            id="minMatches"
            v-model.number="settings.minMatchesForRegistration"
            :aria-invalid="numbers.bad.minMatchesForRegistration"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="reprj" :unit="t('sparse.detectionPx')" :hint="t('sparse.reprjHint')">
          <template #label>
            <FieldHelp
              op="sparse-reconstruction"
              param="reprjThreshold"
              :value="settings.reprjThreshold"
              :default-value="RECONSTRUCT_DEFAULTS.reprjThreshold"
              >{{ t('sparse.reprj') }}</FieldHelp
            >
          </template>
          <input
            v-bind="inputRange(R.reprjThreshold)"
            id="reprj"
            v-model.number="settings.reprjThreshold"
            :aria-invalid="numbers.bad.reprjThreshold"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="guidedMatching">
          <template #label>
            <FieldHelp op="sparse-reconstruction" param="guidedMatching">{{ t('sparse.guidedMatching') }}</FieldHelp>
          </template>
          <select
            id="guidedMatching"
            v-model="settings.guidedMatching"
            class="field-input field-select"
            :disabled="adding"
            :title="adding ? t('sparse.fixedWhileAdding') : null"
          >
            <option value="off">{{ t('sparse.guidedMatchingOption.off') }}</option>
            <option value="on">{{ t('sparse.guidedMatchingOption.on') }}</option>
          </select>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="2"
      :title="t('sparse.step.ba')"
      :effect="effects.ba"
      :inactive="!(settings.baIterations > 0)"
      :more="1"
    >
      <template #tuning>
        <SettingsField label-for="baIter" :hint="t('sparse.baIterationsHint')">
          <template #label>
            <FieldHelp
              op="sparse-reconstruction"
              param="baIterations"
              :value="settings.baIterations"
              :default-value="RECONSTRUCT_DEFAULTS.baIterations"
              >{{ t('sparse.baIterations') }}</FieldHelp
            >
          </template>
          <input
            v-bind="inputRange(R.baIterations)"
            id="baIter"
            v-model.number="settings.baIterations"
            :aria-invalid="numbers.bad.baIterations"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="3"
      :title="t('sparse.step.calibration')"
      :effect="effects.calibration"
      :inactive="adding || !(settings.baIterations > 0) || settings.refineIntrinsics === 'none'"
      :more="1"
    >
      <template #tuning>
        <SettingsField label-for="refineIntr">
          <template #label>
            <FieldHelp op="sparse-reconstruction" param="refineIntrinsics">{{ t('sparse.selfCal') }}</FieldHelp>
          </template>
          <!-- Self-calibration happens inside bundle adjustment; with 0 iterations it never runs. -->
          <select
            id="refineIntr"
            v-model="settings.refineIntrinsics"
            class="field-input field-select"
            :disabled="adding || !(settings.baIterations > 0)"
            :title="fixedReason"
          >
            <option v-for="[value, key] in SELF_CAL_MODES" :key="value" :value="value">
              {{ t(`sparse.selfCalOption.${key}`) }}
            </option>
          </select>
          <template #hint>{{
            selfCalKey(settings.refineIntrinsics)
              ? t(`sparse.selfCalHint.${selfCalKey(settings.refineIntrinsics)}`)
              : ''
          }}</template>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="4"
      :title="t('sparse.step.rollingShutter')"
      experimental="rollingShutter"
      :effect="effects.rollingShutter"
      :inactive="adding || !(settings.baIterations > 0) || settings.rollingShutter !== 'on'"
    >
      <SettingsField label-for="rollingShutter">
        <template #label>
          <FieldHelp op="sparse-reconstruction" param="rollingShutter">{{ t('sparse.rollingShutter') }}</FieldHelp>
        </template>
        <select
          id="rollingShutter"
          v-model="settings.rollingShutter"
          class="field-input field-select"
          :disabled="adding || !(settings.baIterations > 0)"
          :title="fixedReason"
        >
          <option value="off">{{ t('sparse.rollingShutterOption.off') }}</option>
          <option value="on">{{ t('sparse.rollingShutterOption.on') }}</option>
        </select>
      </SettingsField>
    </SettingsStep>

    <SettingsStep
      step="5"
      :title="t('sparse.step.rig')"
      experimental="cameraRig"
      :effect="effects.cameraRig"
      :inactive="adding || !cameraRigs.length || settings.cameraRig === 'off'"
    >
      <SettingsField label-for="cameraRig">
        <template #label>
          <FieldHelp op="sparse-reconstruction" param="cameraRig">{{ t('sparse.rig') }}</FieldHelp>
        </template>
        <select
          id="cameraRig"
          v-model="settings.cameraRig"
          class="field-input field-select"
          :disabled="adding || !cameraRigs.length"
          :title="adding ? t('sparse.fixedWhileAdding') : !cameraRigs.length ? t('sparse.noRig') : null"
        >
          <option value="on">{{ t('sparse.rigOption.on') }}</option>
          <option value="off">{{ t('sparse.rigOption.off') }}</option>
        </select>
      </SettingsField>
    </SettingsStep>

    <SettingsStep
      step="6"
      :title="t('sparse.step.refraction')"
      :effect="effects.refraction"
      :inactive="adding || !(settings.baIterations > 0) || settings.atmosphericRefraction === 'off'"
    >
      <SettingsField label-for="atmosphericRefraction">
        <template #label>
          <FieldHelp op="sparse-reconstruction" param="atmosphericRefraction">{{ t('sparse.refraction') }}</FieldHelp>
        </template>
        <select
          id="atmosphericRefraction"
          v-model="settings.atmosphericRefraction"
          class="field-input field-select"
          :disabled="adding || !(settings.baIterations > 0)"
          :title="fixedReason"
        >
          <option value="on">{{ t('sparse.refractionOption.on') }}</option>
          <option value="off">{{ t('sparse.refractionOption.off') }}</option>
        </select>
      </SettingsField>
    </SettingsStep>

    <template #footer>
      <ShowAdvancedSettings />
      <RunTimeHint step="sparse" :settings="settings" />

      <button class="btn" @click="emit('close')">{{ t('sparse.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!numbers.valid || blocked"
        :title="
          blocked
            ? tx(modeEffect)
            : numbers.valid
              ? null
              : t('common.invalidNumbers', { fields: numbers.invalid.map((x) => x.label) })
        "
        @click="run"
      >
        {{
          props.groundControlAdjustment ? t('sparse.run.gcp') : adding ? t('sparse.run.add') : t('sparse.run.rebuild')
        }}
      </button>
    </template>
  </ModalShell>
</template>

<!-- Field-control classes (.field-input/.field-select) style THIS modal's own inputs,
     which are passed as slot content (compiled in this component's scope, so scoped CSS
     applies here — not inside SettingsField). .btn lives in the global stylesheet. -->
<style scoped>
.film-guess-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.adjust-intro {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text);
}
</style>
