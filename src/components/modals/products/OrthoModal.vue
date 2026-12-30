<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import { linearCrsUnit } from '../../../core/crs.js'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsField from '../ui/SettingsField.vue'
import WarnBox from '../ui/WarnBox.vue'
import FrameCrsField from '../ui/FrameCrsField.vue'
import RasterSizeField from '../ui/RasterSizeField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ShowAdvancedSettings from '../ui/ShowAdvancedSettings.vue'
import RunTimeHint from '../ui/RunTimeHint.vue'
import { provideStepLayout } from '../../../composables/useStepLayout.js'
import PresetCards from '../ui/PresetCards.vue'
import { usePresetSettings } from '../../../composables/usePresetSettings.js'
import OutputStep from '../ui/OutputStep.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { ORTHO_DEFAULTS, ORTHO_PRESETS, ORTHO_PRESET_META } from '../../../core/defaults.user.js'
import { orthoCostCeiling } from '../../../core/products/ortho.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { orthoEffects, orthoShorts, frameText } from '../../../core/stepEffects/raster.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { orthoRunSettings } from '../../../core/runSettings.js'
import { t, tx } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('gen-ortho')

// Build Orthophoto. Reprojects each cell of a SURFACE through the cached depth
// maps (occlusion via their depth planes, colour from their RGB planes). The
// surface supplies the height per ground cell — a DEM is one option, not a
// requirement (core/products/surface.js). Defaults are the single source of truth
// in core/defaults.user.js; run() transforms depthTolRel (%) and maxCost (0 ⇒ ∞).
//
// `surfaces` is the store's `orthoSurfaces` getter — the same list generateOrtho()
// consumes, so what's offered here and what runs can't disagree.
const props = defineProps({
  surfaces: { type: Array, default: () => [] },
  canGeoreference: { type: Boolean, default: false },
  hasScale: { type: Boolean, default: false },
  demUnit: { type: String, default: null },
  projectCrs: { type: String, default: null },
  // Why the project-CRS option is off ('geographic' | 'evidence' | null) and, for a
  // geographic CRS, the projected one the camera positions suggest (store getters).
  georeferenceBlocker: { type: String, default: null },
  crsSuggestion: { type: Object, default: null },
  // Settings of the depth-map run the ortho will sample (the store's depthSummary
  // .settings), or null when unknown — they set the Max match cost's effective ceiling.
  depthSettings: { type: Object, default: null },
  // The store's estimateRasterSize('ortho', settings): the size readout.
  estimateSize: { type: Function, default: null },
  // The store's outputPlan('ortho'): what step 6 (Output) adds or replaces.
  output: { type: Object, default: null },
})

const emit = defineEmits(['close', 'run', 'apply-crs-suggestion'])

// A georeferenced project defaults to the project CRS: a local-frame product has no
// map position (core/products/productLayers.js), so 'local' there would be a trap.
// Read once at open — a fact about the project, never re-applied over the user's pick.
// <FrameCrsField> keeps it valid afterwards (back to local when the georeference goes).
// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('orthophoto', {
  ...ORTHO_DEFAULTS,
  crs: props.canGeoreference ? 'project' : ORTHO_DEFAULTS.crs,
})
const settings = dialog.settings
// Quality cards: the mosaic's seamlines and seam blending, the ortho's cost lever.
const { baseId, activePreset, selectPreset } = usePresetSettings({
  settings,
  defaults: ORTHO_DEFAULTS,
  presets: ORTHO_PRESETS,
  cards: ORTHO_PRESET_META,
})

// Keep the remembered surface while it is there; otherwise open on the first available
// one rather than a dead default (with a mesh built and no DEM, 'dem' would greet the
// user disabled).
const firstAvailable = props.surfaces.find((s) => s.available)
if (firstAvailable && !props.surfaces.find((s) => s.id === settings.value.surface)?.available)
  settings.value.surface = firstAvailable.id

const chosen = computed(() => props.surfaces.find((s) => s.id === settings.value.surface) ?? null)
// A DEM surface carries the frame it was built in; only mesh/plane pick one here.
const framePicked = computed(() => settings.value.surface !== 'dem')
const canRun = computed(() => !!chosen.value?.available)
const outputUnit = computed(() => {
  if (!framePicked.value)
    return props.demUnit && props.demUnit !== 'model' ? `${props.demUnit}/px` : t('raster.modelUnits')
  return settings.value.crs === 'project'
    ? `${linearCrsUnit(props.projectCrs)}/px`
    : props.hasScale
      ? 'm/px'
      : t('raster.modelUnits')
})

// The depth maps' own Minimum NCC floor already removed every pixel above this cost, so
// a Max match cost at or above it gates nothing (null = no floor applied, or unknown).
const costCeiling = computed(() => orthoCostCeiling(props.depthSettings))
const costIneffective = computed(
  () => costCeiling.value != null && settings.value.maxCost > 0 && settings.value.maxCost >= costCeiling.value,
)
const F = (key) => t(`raster.ortho.field.${key}`)
const seamlineHint = computed(() =>
  settings.value.seamline === 'nadir' ? F('seamline.hintNadir') : F('seamline.hintGraphcut'),
)
const seamBlendHint = computed(() =>
  settings.value.seamBlend === 'feather' ? F('seamBlend.hintFeather') : F('seamBlend.hintMultiband'),
)
const blendHint = computed(() =>
  settings.value.blend === 'best'
    ? F('blend.hintBest')
    : settings.value.blend === 'average'
      ? F('blend.hintAverage')
      : F('blend.hintMosaic'),
)
// A surface in the picker: its name, what it is, and whether it can be used.
function surfaceOption(s) {
  const option = s.detail ? t('raster.ortho.field.surface.option', { label: s.label, detail: s.detail }) : tx(s.label)
  return s.available ? option : t('raster.ortho.field.surface.unavailable', { option })
}

// The machine-level memory budget (Settings ▸ Compute), injected at run() like
// Build DEM: it sizes the run's map/photo cache and gates its working set.
const { memBudgetBytes } = useComputeSettings()

// Run stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step). 0 is a meaningful GSD / max cost; blank is not. Fields hidden
// by their blend / fill choice are not checked.
const numbers = computed(() => {
  const s = settings.value
  return checkNumberFields(s, {
    gsd: { ...R.gsd, label: { key: 'raster.gsd' }, when: s.sizeBy !== 'px' },
    longSide: { ...R.longSide, label: { key: 'raster.longSide' }, when: s.sizeBy === 'px' },
    seamWidth: {
      ...R.seamWidth,
      label: { key: 'raster.ortho.field.seamWidth.label' },
      when: s.blend === 'mosaic' && s.seamBlend === 'feather',
    },
    depthTolRel: { ...R.depthTolRel, label: { key: 'raster.ortho.field.depthTolRel.label' } },
    maxCost: { ...R.maxCost, label: { key: 'raster.ortho.field.maxCost.label' } },
    fillRadius: {
      ...R.fillRadius,
      label: { key: 'raster.ortho.field.fillRadius.label' },
      when: s.fillMethod !== 'none',
    },
  })
})

const runReason = computed(() =>
  numbers.value.valid ? null : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

// What a run gets (core/runSettings.js, shared with the Workflow Builder).
function runSettings() {
  return orthoRunSettings(settings.value, { memBudgetBytes: memBudgetBytes.value })
}
function run() {
  dialog.remember()
  emit('run', runSettings())
}

// The size the run would build, re-estimated (debounced) when what sets it changes.
const estimate = ref(null)
let estimateGen = 0,
  estimateTimer = null
watch(
  () => {
    const s = settings.value
    return JSON.stringify([s.surface, s.crs, s.extent, s.sizeBy, s.gsd, s.longSide, memBudgetBytes.value])
  },
  () => {
    if (!props.estimateSize || !canRun.value) {
      estimate.value = null
      return
    }
    clearTimeout(estimateTimer)
    const gen = ++estimateGen
    if (typeof estimate.value !== 'object' || !estimate.value) estimate.value = 'loading'
    estimateTimer = setTimeout(async () => {
      let e
      try {
        e = await props.estimateSize(runSettings())
      } catch {
        e = null
      }
      if (gen === estimateGen) estimate.value = e
    }, 250)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(estimateTimer))

// What each step does to this project (core/stepEffects/raster.js).
const effects = computed(() =>
  withShorts(
    orthoEffects(settings.value, {
      surface: chosen.value,
      estimate: estimate.value,
      unit: outputUnit.value,
      frame: framePicked.value
        ? frameText(settings.value.crs, { projectCrs: props.projectCrs, hasScale: props.hasScale })
        : null,
      costCeiling: costCeiling.value,
    }),
    orthoShorts(settings.value, {
      surface: chosen.value,
      estimate: estimate.value,
      unit: outputUnit.value,
      frame: framePicked.value
        ? frameText(settings.value.crs, { projectCrs: props.projectCrs, hasScale: props.hasScale })
        : null,
      costCeiling: costCeiling.value,
    }),
  ),
)

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('orthophoto')
</script>

<template>
  <ModalShell :title="t('raster.ortho.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <PresetCards :model-value="activePreset" :base-id="baseId" :presets="ORTHO_PRESET_META" @select="selectPreset" />

    <SettingsStep step="1" :title="t('raster.ortho.step.surface')" :effect="effects.surface">
      <SettingsField label-for="ortho-surface" :hint="chosen?.hint ? tx(chosen.hint) : F('surface.hint')">
        <template #label
          ><FieldHelp op="orthophoto" param="surface">{{ F('surface.label') }}</FieldHelp></template
        >
        <select id="ortho-surface" v-model="settings.surface" class="field-input field-select">
          <option
            v-for="s in surfaces"
            :key="s.id"
            :value="s.id"
            :disabled="!s.available"
            :title="s.available ? null : tx(s.hint)"
          >
            {{ surfaceOption(s) }}
          </option>
        </select>
      </SettingsField>

      <WarnBox v-if="!canRun"><I18nText k="raster.ortho.warn.noSurface" /></WarnBox>

      <WarnBox v-else-if="settings.surface === 'dem'"><I18nText k="raster.ortho.warn.demHoles" /></WarnBox>
    </SettingsStep>

    <SettingsStep step="2" :title="t('raster.ortho.step.grid')" :effect="effects.grid" :more="framePicked ? 1 : 0">
      <!-- A DEM already fixes the frame; mesh/plane surfaces are built here, so
           they need the same choice Build DEM offers. v-show, not v-if: the field
           keeps the frame valid (and remembers an applied CRS suggestion) while a
           DEM surface hides it. -->
      <FrameCrsField
        v-show="framePicked"
        id="ortho-crs"
        v-model="settings.crs"
        help-op="orthophoto"
        :can-georeference="canGeoreference"
        :has-scale="hasScale"
        :project-crs="projectCrs"
        :georeference-blocker="georeferenceBlocker"
        :crs-suggestion="crsSuggestion"
        @apply-crs-suggestion="(s) => emit('apply-crs-suggestion', s)"
      />

      <RasterSizeField
        id="ortho"
        op="orthophoto"
        :defaults="ORTHO_DEFAULTS"
        v-model:size-by="settings.sizeBy"
        v-model:gsd="settings.gsd"
        v-model:long-side="settings.longSide"
        :unit="outputUnit"
        :gsd-hint="F('gsdHint')"
        :invalid="numbers.bad"
        :estimate="estimate"
      />

      <template #tuning>
        <template v-if="framePicked">
          <!-- The raw min/max lets far background (an oblique capture sees almost to the
             horizon) set the raster size; the dense core keeps the site. The run logs
             how many points the core leaves out. -->
          <SettingsField label-for="ortho-extent" :hint="F('extent.hint')">
            <template #label
              ><FieldHelp op="orthophoto" param="extent">{{ F('extent.label') }}</FieldHelp></template
            >
            <select id="ortho-extent" v-model="settings.extent" class="field-input field-select">
              <option value="core">{{ t('raster.ortho.field.extent.core') }}</option>
              <option value="all">{{ t('raster.ortho.field.extent.all') }}</option>
            </select>
          </SettingsField>
        </template>
      </template>
    </SettingsStep>

    <SettingsStep step="3" :title="t('raster.ortho.step.visibility')" :effect="effects.visibility" :more="2">
      <template #tuning>
        <SettingsField label-for="ortho-tol" unit="%" :hint="F('depthTolRel.hint')">
          <template #label>
            <FieldHelp
              op="orthophoto"
              param="depthTolRel"
              :value="settings.depthTolRel"
              :default-value="ORTHO_DEFAULTS.depthTolRel"
              >{{ F('depthTolRel.label') }}</FieldHelp
            >
          </template>
          <input
            v-bind="inputRange(R.depthTolRel)"
            id="ortho-tol"
            v-model.number="settings.depthTolRel"
            :aria-invalid="numbers.bad.depthTolRel"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <SettingsField label-for="ortho-cost" :hint="F('maxCost.hint')">
          <template #label>
            <FieldHelp
              op="orthophoto"
              param="maxCost"
              :value="settings.maxCost || t('common.off')"
              :default-value="ORTHO_DEFAULTS.maxCost || t('common.off')"
              >{{ F('maxCost.label') }}</FieldHelp
            >
          </template>
          <input
            v-bind="inputRange(R.maxCost)"
            id="ortho-cost"
            v-model.number="settings.maxCost"
            :aria-invalid="numbers.bad.maxCost"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <WarnBox v-if="costIneffective">
          {{ t('raster.ortho.warn.costMoot', { ncc: depthSettings.minNcc, ceiling: costCeiling }) }}
        </WarnBox>
      </template>
    </SettingsStep>

    <SettingsStep step="4" :title="t('raster.ortho.step.blend')" :effect="effects.blend" :more="5">
      <template #tuning>
        <SettingsField label-for="ortho-blend" :hint="blendHint">
          <template #label
            ><FieldHelp op="orthophoto" param="blend">{{ F('blend.label') }}</FieldHelp></template
          >
          <select id="ortho-blend" v-model="settings.blend" class="field-input field-select">
            <option value="mosaic">{{ t('raster.ortho.field.blend.mosaic') }}</option>
            <option value="best">{{ t('raster.ortho.field.blend.best') }}</option>
            <option value="average">{{ t('raster.ortho.field.blend.average') }}</option>
          </select>
        </SettingsField>

        <!-- These act only on a mosaic: best/average have no regions to place, balance or blend. -->
        <template v-if="settings.blend === 'mosaic'">
          <SettingsField label-for="ortho-seamline" :hint="seamlineHint">
            <template #label
              ><FieldHelp op="orthophoto" param="seamline">{{ F('seamline.label') }}</FieldHelp></template
            >
            <select id="ortho-seamline" v-model="settings.seamline" class="field-input field-select">
              <option value="graphcut">{{ t('raster.ortho.field.seamline.graphcut') }}</option>
              <option value="nadir">{{ t('raster.ortho.field.seamline.nadir') }}</option>
            </select>
          </SettingsField>
          <SettingsField label-for="ortho-balance" :hint="F('colourBalance.hint')">
            <template #label
              ><FieldHelp
                op="orthophoto"
                param="colourBalance"
                :value="settings.colourBalance"
                :default-value="ORTHO_DEFAULTS.colourBalance"
                >{{ F('colourBalance.label') }}</FieldHelp
              ></template
            >
            <label class="checkbox-row">
              <input id="ortho-balance" v-model="settings.colourBalance" type="checkbox" class="checkbox" />
              {{ t('common.enabled') }}
            </label>
          </SettingsField>
          <SettingsField label-for="ortho-seam-blend" :hint="seamBlendHint">
            <template #label
              ><FieldHelp op="orthophoto" param="seamBlend">{{ F('seamBlend.label') }}</FieldHelp></template
            >
            <select id="ortho-seam-blend" v-model="settings.seamBlend" class="field-input field-select">
              <option value="multiband">{{ t('raster.ortho.field.seamBlend.multiband') }}</option>
              <option value="feather">{{ t('raster.ortho.field.seamBlend.feather') }}</option>
            </select>
          </SettingsField>
          <SettingsField
            v-if="settings.seamBlend === 'feather'"
            label-for="ortho-seam"
            unit="%"
            :hint="F('seamWidth.hint')"
          >
            <template #label
              ><FieldHelp
                op="orthophoto"
                param="seamWidth"
                :value="settings.seamWidth"
                :default-value="ORTHO_DEFAULTS.seamWidth"
                >{{ F('seamWidth.label') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.seamWidth)"
              id="ortho-seam"
              v-model.number="settings.seamWidth"
              :aria-invalid="numbers.bad.seamWidth"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </template>
    </SettingsStep>

    <SettingsStep
      step="5"
      :title="t('raster.ortho.step.fill')"
      :effect="effects.fill"
      :inactive="settings.fillMethod === 'none'"
      :more="2"
    >
      <template #tuning>
        <SettingsField label-for="ortho-fill-method" :hint="F('fillMethod.hint')">
          <template #label
            ><FieldHelp op="orthophoto" param="fillMethod">{{ F('fillMethod.label') }}</FieldHelp></template
          >
          <select id="ortho-fill-method" v-model="settings.fillMethod" class="field-input field-select">
            <option value="idw">{{ t('raster.ortho.field.fillMethod.idw') }}</option>
            <option value="nearest">{{ t('raster.ortho.field.fillMethod.nearest') }}</option>
            <option value="none">{{ t('raster.ortho.field.fillMethod.none') }}</option>
          </select>
        </SettingsField>

        <SettingsField
          v-if="settings.fillMethod !== 'none'"
          label-for="ortho-fill"
          unit="px"
          :hint="F('fillRadius.hint')"
        >
          <template #label
            ><FieldHelp
              op="orthophoto"
              param="fillRadius"
              :value="settings.fillRadius"
              :default-value="ORTHO_DEFAULTS.fillRadius"
              >{{ F('fillRadius.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.fillRadius)"
            id="ortho-fill"
            v-model.number="settings.fillRadius"
            :aria-invalid="numbers.bad.fillRadius"
            type="number"
            class="field-input"
          />
        </SettingsField>
      </template>
    </SettingsStep>

    <OutputStep
      v-model="settings.replaceMain"
      step="6"
      op="orthophoto"
      kind="ortho"
      :plan="output"
      :default-value="ORTHO_DEFAULTS.replaceMain"
    />

    <template #footer>
      <ShowAdvancedSettings />
      <RunTimeHint step="ortho" :settings="settings" />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!canRun || !numbers.valid"
        :title="!canRun ? (chosen?.hint ? tx(chosen.hint) : t('raster.ortho.noSurface')) : runReason"
        @click="run"
      >
        {{ t('raster.ortho.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.field-select {
  width: 100%;
}
</style>
