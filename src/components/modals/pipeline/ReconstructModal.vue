<script setup>
import { ref, computed } from 'vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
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
  extendBlocker: { type: String, default: null },
  // Settings to open with (Quality Report ▸ Try again…), or null.
  prefill: { type: Object, default: null },
})

// 'classify-sensors': answer the film question, { sensorIds, kind: 'film' | 'digital' }.
const emit = defineEmits(['close', 'run', 'classify-sensors'])
const { t } = useI18n()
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
const modes = [
  { id: 'add', label: 'Add to the model' },
  { id: 'rebuild', label: 'Rebuild' },
]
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
    minMatchesForRegistration: { label: 'Min correspondences', min: 6, max: 500, integer: true },
    reprjThreshold: { label: 'Reprojection threshold', min: 0.5, max: 20 },
    baIterations: { label: 'Bundle adjustment iterations', min: 0, max: 200, integer: true },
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
// (the long prose lives here, one selection at a time, instead of overflowing the option).
const SELF_CAL_HINTS = {
  'auto':
    'Per camera group: one with a calibrated lens keeps it; the others solve focal + k1, then k2 / principal point / k3 (k4 on a four-term fisheye) as their own photos allow. Fixed ticks in the Sensors table are always held. Best for EXIF-only cameras and film scans.',
  'none': 'Trust the sensor table as-is; bundle adjustment does not touch intrinsics.',
  'f': 'Solve one shared focal length per sensor.',
  'f,cxcy': 'Solve focal length and principal point per sensor.',
  'f,k1': 'Solve focal length and the first radial distortion coefficient.',
  'f,cxcy,k1,k2,k3': 'Solve focal, principal point and all three radial coefficients (needs many well-spread views).',
  'f,cxcy,k1,k2,k3,k4':
    'Solve focal, principal point and all four fisheye terms of a Fisheye (k1–k4) lens; on any other lens the same as k1,k2,k3.',
}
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
  <ModalShell
    :title="props.groundControlAdjustment ? 'Adjust with Ground Control' : 'Sparse Reconstruction'"
    @close="emit('close')"
  >
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <p v-if="props.groundControlAdjustment" class="adjust-intro">
      Rebuild the sparse model with the eligible GCPs included in bundle adjustment. When it succeeds, the model will
      automatically be fitted to the project CRS.
    </p>
    <SettingsGroup v-if="props.modelCameras > 0 && !props.groundControlAdjustment" title="Model">
      <SettingsField>
        <template #label><FieldHelp op="sparse-reconstruction" param="addToModel">Mode</FieldHelp></template>
        <SegmentedControl v-model="mode" :options="modes" />
        <template #hint>{{ modeEffect }}</template>
      </SettingsField>
      <SettingsField v-if="adding" label-for="existingCameras">
        <template #label
          ><FieldHelp op="sparse-reconstruction" param="existingCameras">Existing cameras</FieldHelp></template
        >
        <select
          id="existingCameras"
          v-model="existingCameras"
          class="field-input field-select"
          :disabled="blocked"
          :title="blocked ? extendBlocker : null"
        >
          <option value="auto">Auto (recommended)</option>
          <option value="fixed">Fixed</option>
          <option value="refined">Refined</option>
        </select>
      </SettingsField>
    </SettingsGroup>

    <!-- Not behind Advanced: no setting here helps, only a split in Sensors does. -->
    <WarnBox v-if="effects.splits">{{ effects.splits }}</WarnBox>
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

    <SettingsStep step="1" title="Register images" :effect="effects.register" :more="2">
      <template #tuning>
        <SettingsField
          label-for="minMatches"
          unit="pts"
          hint="Minimum 3D–2D pairs required to register a new camera via PnP."
        >
          <template #label>
            <FieldHelp
              op="sparse-reconstruction"
              param="minMatchesForRegistration"
              :value="settings.minMatchesForRegistration"
              :default-value="RECONSTRUCT_DEFAULTS.minMatchesForRegistration"
              >Min correspondences</FieldHelp
            >
          </template>
          <input
            id="minMatches"
            v-model.number="settings.minMatchesForRegistration"
            :aria-invalid="numbers.bad.minMatchesForRegistration"
            type="number"
            min="6"
            max="500"
            step="1"
            class="field-input"
          />
        </SettingsField>

        <SettingsField
          label-for="reprj"
          unit="detection px"
          hint="Inlier threshold for camera-pose RANSAC. Lower = stricter. Measured at
                the detection resolution, so it scales automatically on downscaled images."
        >
          <template #label>
            <FieldHelp
              op="sparse-reconstruction"
              param="reprjThreshold"
              :value="settings.reprjThreshold"
              :default-value="RECONSTRUCT_DEFAULTS.reprjThreshold"
              >Reprojection threshold</FieldHelp
            >
          </template>
          <input
            id="reprj"
            v-model.number="settings.reprjThreshold"
            :aria-invalid="numbers.bad.reprjThreshold"
            type="number"
            min="0.5"
            max="20"
            step="0.5"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="2"
      title="Bundle adjustment"
      :effect="effects.ba"
      :inactive="!(settings.baIterations > 0)"
      :more="1"
    >
      <template #tuning>
        <SettingsField
          label-for="baIter"
          hint="Bundle-adjustment iterations per pass. 0 skips bundle adjustment — and with it self-calibration."
        >
          <template #label>
            <FieldHelp
              op="sparse-reconstruction"
              param="baIterations"
              :value="settings.baIterations"
              :default-value="RECONSTRUCT_DEFAULTS.baIterations"
              >Bundle adjustment iterations</FieldHelp
            >
          </template>
          <input
            id="baIter"
            v-model.number="settings.baIterations"
            :aria-invalid="numbers.bad.baIterations"
            type="number"
            min="0"
            max="200"
            step="5"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="3"
      title="Self-calibration"
      :effect="effects.calibration"
      :inactive="adding || !(settings.baIterations > 0) || settings.refineIntrinsics === 'none'"
      :more="1"
    >
      <template #tuning>
        <SettingsField label-for="refineIntr">
          <template #label>
            <FieldHelp op="sparse-reconstruction" param="refineIntrinsics">Self-calibration</FieldHelp>
          </template>
          <!-- Self-calibration happens inside bundle adjustment; with 0 iterations it never runs. -->
          <select
            id="refineIntr"
            v-model="settings.refineIntrinsics"
            class="field-input field-select"
            :disabled="adding || !(settings.baIterations > 0)"
            :title="
              adding
                ? 'Fixed while adding images to the model: Rebuild to change it'
                : !(settings.baIterations > 0)
                  ? 'Needs bundle adjustment: set its iterations above 0'
                  : null
            "
          >
            <option value="auto">Auto (recommended)</option>
            <option value="none">Off — use sensor table</option>
            <option value="f">Focal length</option>
            <option value="f,cxcy">Focal + principal point</option>
            <option value="f,k1">Focal + radial k1</option>
            <option value="f,cxcy,k1,k2,k3">Focal + principal point + k1,k2,k3</option>
            <option value="f,cxcy,k1,k2,k3,k4">Focal + principal point + k1–k4 (fisheye)</option>
          </select>
          <template #hint>{{ SELF_CAL_HINTS[settings.refineIntrinsics] ?? '' }}</template>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="4"
      title="Rolling shutter"
      experimental="rollingShutter"
      :effect="effects.rollingShutter"
      :inactive="adding || !(settings.baIterations > 0) || settings.rollingShutter !== 'on'"
    >
      <SettingsField label-for="rollingShutter">
        <template #label>
          <FieldHelp op="sparse-reconstruction" param="rollingShutter">Rolling shutter</FieldHelp>
        </template>
        <select
          id="rollingShutter"
          v-model="settings.rollingShutter"
          class="field-input field-select"
          :disabled="adding || !(settings.baIterations > 0)"
          :title="
            adding
              ? 'Fixed while adding images to the model: Rebuild to change it'
              : !(settings.baIterations > 0)
                ? 'Needs bundle adjustment: set its iterations above 0'
                : null
          "
        >
          <option value="off">Off</option>
          <option value="on">Estimate the readout time</option>
        </select>
      </SettingsField>
    </SettingsStep>

    <SettingsStep
      step="5"
      title="Camera rig"
      experimental="cameraRig"
      :effect="effects.cameraRig"
      :inactive="adding || !cameraRigs.length || settings.cameraRig === 'off'"
    >
      <SettingsField label-for="cameraRig">
        <template #label>
          <FieldHelp op="sparse-reconstruction" param="cameraRig">Multispectral rig</FieldHelp>
        </template>
        <select
          id="cameraRig"
          v-model="settings.cameraRig"
          class="field-input field-select"
          :disabled="adding || !cameraRigs.length"
          :title="
            adding
              ? 'Fixed while adding images to the model: Rebuild to change it'
              : !cameraRigs.length
                ? 'No multispectral camera rig among the images'
                : null
          "
        >
          <option value="on">One pose per capture</option>
          <option value="off">One pose per photo</option>
        </select>
      </SettingsField>
    </SettingsStep>

    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">Cancel</button>
      <button
        class="btn btn-primary"
        :disabled="!numbers.valid || blocked"
        :title="blocked ? modeEffect : numbers.reason"
        @click="run"
      >
        {{ props.groundControlAdjustment ? 'Adjust & Georeference' : adding ? 'Add Images' : 'Run Reconstruction' }}
      </button>
    </template>
  </ModalShell>
</template>

<!-- Field-control classes (.field-input/.field-select) style THIS modal's own inputs,
     which are passed as slot content (compiled in this component's scope, so scoped CSS
     applies here — not inside SettingsField). .btn lives in the global stylesheet. -->
<style scoped src="../ui/modal.css"></style>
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
