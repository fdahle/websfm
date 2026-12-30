<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { computed, ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import RunTimeHint from '../ui/RunTimeHint.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import PresetCards from '../ui/PresetCards.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { browserCaps } from '../../../utils/browserCaps.js'
import { useDatasetRecommendations } from '../../../composables/useDatasetRecommendations.js'
import { DEPTHMAP_DEFAULTS, DEPTHMAP_QUALITY_META } from '../../../core/defaults.user.js'
import { badgePreset } from '../../../core/recommendUi.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { depthMapEffects, keepMapsEffect } from '../../../core/stepEffects/depthMaps.js'
import { depthMapsKey, depthRunShape, reusableDepthMaps } from '../../../core/dense/depthReuse.js'
import { depthRunSettings } from '../../../core/runSettings.js'
import { t, tx } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('compute-depth')

const props = defineProps({
  // Every image (the largest original sets what Quality means) and how many have a
  // pose in the sparse model (one depth map each), for the steps' effect lines.
  images: { type: Array, default: () => [] },
  registered: { type: Number, default: 0 },
  // The project's scene type: what a blank "Consistent views" (auto) resolves to.
  sceneType: { type: String, default: null },
  // Keep valid depth maps: the saved maps, their settings key and the model they
  // belong to (core/dense/depthReuse.js), to say how many a run keeps.
  savedMaps: { type: Array, default: () => [] },
  // { mapsKey, cameraKeys } of the saved index, and uuid → depthCameraKey of the model now.
  savedMapsKey: { type: Object, default: null },
  cameraKeys: { type: Object, default: () => ({}) },
  model: { type: Object, default: null },
  // The region a run would apply ({ min, max }, or null).
  region: { type: Object, default: null },
})
const emit = defineEmits(['close', 'run'])

// Memory budget + GPU are machine-level (Settings ▸ Compute); read here, apply on run.
const { memBudgetBytes, memBudgetRamBytes, useGpu } = useComputeSettings()
// The GPU a run would use: asked for in Settings ▸ Compute, and present here (an adapter
// this browser offers; utils/browserCaps.js). Auto resolves its method on this.
const gpuPresent = ref(null)
browserCaps().then((c) => (gpuPresent.value = c.webgpu))
const gpuOn = computed(() => useGpu.value && gpuPresent.value !== false)
const { recommendations } = useDatasetRecommendations()

// Stage A — Build Depth Maps (PatchMatch MVS). Quality is the primary control
// (Metashape-style relative preset → the store resolves it to a working maxDim
// from the largest native image dimension). Advanced overrides are optional:
// maxDim (null ⇒ derive from quality) and bestK (null ⇒ auto per image).
// Defaults are the single source of truth in core/defaults.user.js; run() below
// transforms filterRelTol (%) and drops null overrides before dispatch.
// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('depth-maps', DEPTHMAP_DEFAULTS)
const settings = dialog.settings
// Run stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step). The two overrides may be blank (= auto); fields hidden by
// their toggle are not checked.
const f = (k, part = 'label') => ({ key: `depthMaps.field.${k}.${part}` })
const numbers = computed(() => {
  const s = settings.value
  return checkNumberFields(s, {
    filterRelTol: { ...R.filterRelTol, label: f('filterRelTol'), when: s.speckleFilter },
    maxGeomCost: { ...R.maxGeomCost, label: f('maxGeomCost'), when: s.geomConsistency },
    minConsistent: {
      ...R.minConsistent,
      label: f('minConsistent'),
      optional: true,
      when: s.geomConsistency,
    },
    minGeomAngleDeg: { ...R.minGeomAngleDeg, label: f('minGeomAngleDeg'), when: s.geomConsistency },
    minNcc: { ...R.minNcc, label: f('minNcc'), when: s.geomConsistency },
    maxDim: { ...R.maxDim, label: f('maxDim'), optional: true },
    maxSources: { ...R.maxSources, label: f('maxSources') },
    bestK: { ...R.bestK, label: f('bestK'), optional: true },
    window: { ...R.window, label: f('window') },
    iterations: { ...R.iterations, label: f('iterations') },
  })
})
const runReason = computed(() =>
  numbers.value.valid ? null : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

// Quality is a first-class field whose values ARE the cards, so the dataset
// recommendation marks the card it points at instead of adding a second one that
// would offer the same setting twice. Marking is inert — the user still picks.
const qualityRec = computed(() => recommendations.value.depthmap?.quality ?? null)
const qualityCards = computed(() =>
  badgePreset(DEPTHMAP_QUALITY_META, qualityRec.value?.value, {
    badge: t('common.recommended'),
    title: qualityRec.value?.reason,
  }),
)
// A working-resolution override (Advanced) replaces what Quality would derive —
// the store only maps quality → maxDim when no override is set — so say that on
// the cards rather than leave a selected card that does nothing.
const resolutionOverridden = computed(() => settings.value.maxDim > 0)
function selectQuality(id) {
  settings.value.quality = id
  // Picking a card IS a resolution choice; drop the override that would mask it.
  settings.value.maxDim = null
}
const qualityNote = computed(() => {
  if (resolutionOverridden.value) {
    return t('depthMaps.quality.overridden', { px: settings.value.maxDim })
  }
  const rec = qualityRec.value
  if (!rec) return ''
  const label = DEPTHMAP_QUALITY_META.find((p) => p.id === rec.value)?.label ?? rec.value
  return t('depthMaps.quality.recommended', { label, reason: rec.reason })
})

// What each step does to this project (core/stepEffects/depthMaps.js).
const nativeLong = computed(() =>
  props.images.reduce((m, im) => Math.max(m, im.meta?.width || 0, im.meta?.height || 0), 0),
)
const effects = computed(() =>
  depthMapEffects(settings.value, {
    registered: props.registered,
    nativeLong: nativeLong.value,
    sceneType: props.sceneType,
    gpu: gpuOn.value,
  }),
)
// One list of steps (useStepLayout.js): the steps register for the chain; each step's
// tuning folds in place.
provideStepLayout('depth-maps')

// What the run receives: the store keys kept maps on exactly this (depthReuse.js).
// (core/runSettings.js, shared with the Workflow Builder.)
const runSettings = computed(() =>
  depthRunSettings(settings.value, {
    useGpu: useGpu.value,
    memBudgetBytes: memBudgetBytes.value,
    ramBudgetBytes: memBudgetRamBytes.value,
  }),
)
const keptMaps = computed(() => {
  const m = props.model
  if (!m || !props.savedMaps.length) return 0
  return reusableDepthMaps({
    index: {
      maps: props.savedMaps,
      sparseCloudId: m.id,
      sparseCreatedAt: m.createdAt,
      mapsKey: props.savedMapsKey?.mapsKey,
      cameraKeys: props.savedMapsKey?.cameraKeys,
    },
    cloud: m,
    // As the run resolves it, short of a memory step-down the run alone can judge.
    key: depthMapsKey(
      depthRunShape(runSettings.value, {
        onGpu: gpuOn.value,
        nativeLong: nativeLong.value,
        sceneType: props.sceneType,
        region: props.region,
      }),
    ),
    cameraKeys: props.cameraKeys,
  }).length
})
const keepEffect = computed(() =>
  keepMapsEffect(settings.value, { registered: props.registered, kept: keptMaps.value }),
)

function run() {
  dialog.remember()
  emit('run', { ...runSettings.value })
}
</script>

<template>
  <ModalShell :title="t('depthMaps.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <!-- Cards, not a select: no value/default on the FieldHelp (the Guide marker's default shows). -->
    <div class="field-label">
      <FieldHelp op="depth-maps" param="quality">{{ t('depthMaps.quality.label') }}</FieldHelp>
    </div>
    <PresetCards
      :model-value="settings.quality"
      :base-id="settings.quality"
      :presets="qualityCards"
      :note="qualityNote"
      @select="selectQuality"
    />

    <SettingsStep
      step="1"
      :title="t('depthMaps.step.resolution')"
      :effect="effects.resolution"
      :more="props.savedMaps.length ? 4 : 3"
    >
      <template #tuning>
        <SettingsField label-for="maxDim" unit="px" :hint="t('depthMaps.field.maxDim.hint')">
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="maxDim"
              :value="settings.maxDim || 'auto'"
              :default-value="DEPTHMAP_DEFAULTS.maxDim || 'auto'"
              >{{ t('depthMaps.field.maxDim.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxDim)"
            id="maxDim"
            v-model.number="settings.maxDim"
            :aria-invalid="numbers.bad.maxDim"
            type="number"
            :placeholder="t('common.auto')"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="maxSources" :hint="t('depthMaps.field.maxSources.hint')">
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="maxSources"
              :value="settings.maxSources"
              :default-value="DEPTHMAP_DEFAULTS.maxSources"
              >{{ t('depthMaps.field.maxSources.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxSources)"
            id="maxSources"
            v-model.number="settings.maxSources"
            :aria-invalid="numbers.bad.maxSources"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="bestK" :hint="t('depthMaps.field.bestK.hint')">
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="bestK"
              :value="settings.bestK || 'auto'"
              :default-value="DEPTHMAP_DEFAULTS.bestK || 'auto'"
              >{{ t('depthMaps.field.bestK.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.bestK)"
            id="bestK"
            v-model.number="settings.bestK"
            :aria-invalid="numbers.bad.bestK"
            type="number"
            :placeholder="t('common.auto')"
            class="field-input"
          />
        </SettingsField>
        <SettingsField v-if="props.savedMaps.length">
          <template #label>
            <FieldHelp
              op="depth-maps"
              param="keepMaps"
              :value="settings.keepMaps"
              :default-value="DEPTHMAP_DEFAULTS.keepMaps"
              >{{ t('depthMaps.field.keepMaps.label') }}</FieldHelp
            >
          </template>
          <label class="checkbox-row"
            ><input v-model="settings.keepMaps" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
          >
          <template #hint>{{ tx(keepEffect) }}</template>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="2" :title="t('depthMaps.step.patchMatch')" :effect="effects.patchMatch" :more="3">
      <template #tuning>
        <SettingsField label-for="method" :hint="t('depthMaps.field.method.hint')">
          <template #label>
            <FieldHelp op="depth-maps" param="method">{{ t('depthMaps.field.method.label') }}</FieldHelp>
          </template>
          <select id="method" v-model="settings.method" class="field-select">
            <option value="auto">{{ t('depthMaps.field.method.auto') }}</option>
            <option value="full">{{ t('depthMaps.field.method.full') }}</option>
            <option value="fast">{{ t('depthMaps.field.method.fast') }}</option>
          </select>
        </SettingsField>

        <SettingsField label-for="window" unit="px" :hint="t('depthMaps.field.window.hint')">
          <template #label>
            <FieldHelp
              op="depth-maps"
              param="window"
              :value="settings.window"
              :default-value="DEPTHMAP_DEFAULTS.window"
              >{{ t('depthMaps.field.window.label') }}</FieldHelp
            >
          </template>
          <input
            v-bind="inputRange(R.window)"
            id="window"
            v-model.number="settings.window"
            :aria-invalid="numbers.bad.window"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="iterations" :hint="t('depthMaps.field.iterations.hint')">
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="iterations"
              :value="settings.iterations"
              :default-value="DEPTHMAP_DEFAULTS.iterations"
              >{{ t('depthMaps.field.iterations.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.iterations)"
            id="iterations"
            v-model.number="settings.iterations"
            :aria-invalid="numbers.bad.iterations"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="3"
      :title="t('depthMaps.step.speckle')"
      :effect="effects.speckle"
      :inactive="!settings.speckleFilter"
      :more="settings.speckleFilter ? 1 : 0"
    >
      <SettingsField :hint="t('depthMaps.field.speckleFilter.hint')">
        <template #label
          ><FieldHelp
            op="depth-maps"
            param="speckleFilter"
            :value="settings.speckleFilter"
            :default-value="DEPTHMAP_DEFAULTS.speckleFilter"
            >{{ t('depthMaps.field.speckleFilter.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.speckleFilter" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>
      <template #tuning>
        <SettingsField
          v-if="settings.speckleFilter"
          label-for="filterRelTol"
          unit="%"
          :hint="t('depthMaps.field.filterRelTol.hint')"
        >
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="filterRelTol"
              :value="settings.filterRelTol"
              :default-value="DEPTHMAP_DEFAULTS.filterRelTol"
              >{{ t('depthMaps.field.filterRelTol.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.filterRelTol)"
            id="filterRelTol"
            v-model.number="settings.filterRelTol"
            :aria-invalid="numbers.bad.filterRelTol"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep
      step="4"
      :title="t('depthMaps.step.crossView')"
      :effect="effects.crossView"
      :inactive="!settings.geomConsistency"
      :more="settings.geomConsistency ? 4 : 0"
    >
      <SettingsField :hint="t('depthMaps.field.geomConsistency.hint')">
        <template #label
          ><FieldHelp
            op="depth-maps"
            param="geomConsistency"
            :value="settings.geomConsistency"
            :default-value="DEPTHMAP_DEFAULTS.geomConsistency"
            >{{ t('depthMaps.field.geomConsistency.label') }}</FieldHelp
          ></template
        >
        <label class="checkbox-row"
          ><input v-model="settings.geomConsistency" type="checkbox" class="checkbox" />
          {{ t('common.enabled') }}</label
        >
      </SettingsField>
      <template #tuning>
        <SettingsField
          v-if="settings.geomConsistency"
          label-for="maxGeomCost"
          unit="px"
          :hint="t('depthMaps.field.maxGeomCost.hint')"
        >
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="maxGeomCost"
              :value="settings.maxGeomCost"
              :default-value="DEPTHMAP_DEFAULTS.maxGeomCost"
              >{{ t('depthMaps.field.maxGeomCost.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxGeomCost)"
            id="maxGeomCost"
            v-model.number="settings.maxGeomCost"
            :aria-invalid="numbers.bad.maxGeomCost"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField
          v-if="settings.geomConsistency"
          label-for="minConsistent"
          :hint="t('depthMaps.field.minConsistent.hint')"
        >
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="minConsistent"
              :value="settings.minConsistent || 'auto'"
              :default-value="DEPTHMAP_DEFAULTS.minConsistent || 'auto'"
              >{{ t('depthMaps.field.minConsistent.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minConsistent)"
            id="minConsistent"
            v-model.number="settings.minConsistent"
            :aria-invalid="numbers.bad.minConsistent"
            type="number"
            :placeholder="t('common.auto')"
            class="field-input"
          />
        </SettingsField>

        <SettingsField
          v-if="settings.geomConsistency"
          label-for="minGeomAngleDeg"
          unit="°"
          :hint="t('depthMaps.field.minGeomAngleDeg.hint')"
        >
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="minGeomAngleDeg"
              :value="settings.minGeomAngleDeg"
              :default-value="DEPTHMAP_DEFAULTS.minGeomAngleDeg"
              >{{ t('depthMaps.field.minGeomAngleDeg.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minGeomAngleDeg)"
            id="minGeomAngleDeg"
            v-model.number="settings.minGeomAngleDeg"
            :aria-invalid="numbers.bad.minGeomAngleDeg"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField v-if="settings.geomConsistency" label-for="minNcc" :hint="t('depthMaps.field.minNcc.hint')">
          <template #label
            ><FieldHelp
              op="depth-maps"
              param="minNcc"
              :value="settings.minNcc"
              :default-value="DEPTHMAP_DEFAULTS.minNcc"
              >{{ t('depthMaps.field.minNcc.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.minNcc)"
            id="minNcc"
            v-model.number="settings.minNcc"
            :aria-invalid="numbers.bad.minNcc"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <template #footer>
      <ShowAdvancedSettings />
      <RunTimeHint step="depth" :settings="settings" />
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!numbers.valid" :title="runReason" @click="run">
        {{ t('depthMaps.run') }}
      </button>
    </template>
  </ModalShell>
</template>
