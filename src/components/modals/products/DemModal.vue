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
import OutputStep from '../ui/OutputStep.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { DEM_DEFAULTS } from '../../../core/defaults.user.js'
import { useComputeSettings } from '../../../composables/useComputeSettings.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { demEffects, demShorts, frameText } from '../../../core/stepEffects/raster.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { lasClassMessage } from '../../../core/products/cloudStyle.js'
import { t, tx } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { demRunSettings } from '../../../core/runSettings.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('gen-dem')

// Build DEM (Digital Surface Model). Rasterises the point cloud into a height
// grid in the chosen frame. Defaults are the single source of truth in
// core/defaults.user.js (core/products/dem.js keeps matching defensive fallbacks).
// `canGeoreference` / `projectCrs` come from the reconstruction store.
// `source` is the store's `demSource` getter — the cloud generateDem() will
// actually rasterise. Shown read-only: the pick is the store's, this only makes
// it visible. A sparse source is a legitimate (if coarse) run, so it warns and
// never gates the button.
const props = defineProps({
  canGeoreference: { type: Boolean, default: false },
  hasScale: { type: Boolean, default: false },
  projectCrs: { type: String, default: null },
  // Why the project-CRS option is off ('geographic' | 'evidence' | null) and, for a
  // geographic CRS, the projected one the camera positions suggest (store getters).
  georeferenceBlocker: { type: String, default: null },
  crsSuggestion: { type: Object, default: null },
  source: { type: Object, default: null },
  // The store's `groundSource`: the classified cloud Points ▸ Ground only uses.
  groundSource: { type: Object, default: null },
  // The store's estimateRasterSize('dem', settings): the size readout under the cell size.
  estimateSize: { type: Function, default: null },
  // The store's outputPlan('dem'): what step 5 (Output) adds or replaces.
  output: { type: Object, default: null },
})

const emit = defineEmits(['close', 'run', 'apply-crs-suggestion'])
// Whether the source cloud is outdated, for step 1's effect line.
const recon = useReconstructionStore()

// A georeferenced project defaults to the project CRS: a local-frame product has no
// map position (core/products/productLayers.js), so 'local' there would be a trap.
// Read once at open — a fact about the project, never re-applied over the user's pick.
// <FrameCrsField> keeps it valid afterwards (back to local when the georeference goes).
// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('dem', {
  ...DEM_DEFAULTS,
  crs: props.canGeoreference ? 'project' : DEM_DEFAULTS.crs,
})
const settings = dialog.settings
// A DTM has building- and tree-sized holes where non-ground points were removed,
// so choosing Ground only turns on the enclosed-gap fill (and All points turns it
// off again). The checkbox stays the user's after that, and a preset that sets both
// keeps its own fill.
watch(
  () => [settings.value.points, settings.value.fillHoles],
  ([p, fill], [p0, fill0]) => {
    if (p !== p0 && fill === fill0) settings.value.fillHoles = p === 'ground'
  },
)

const groundOnly = computed(() => settings.value.points === 'ground')
// Ground only and Classes… both read the classified cloud.
const classified = computed(() => settings.value.points !== 'all')
// Points ▸ Classes…: the classes Classify points writes, and Unclassified (other above ground).
const CLASS_CHOICES = [2, 3, 4, 5, 6, 1].map((code) => ({ code, label: lasClassMessage(code) }))
function toggleClass(code, on) {
  const set = new Set(settings.value.classes)
  if (on) set.add(code)
  else set.delete(code)
  settings.value.classes = [...set].sort((a, b) => a - b)
}
const noClasses = computed(() => settings.value.points === 'classes' && !settings.value.classes.length)
const activeSource = computed(() => (classified.value ? props.groundSource : props.source))
const isSparseSource = computed(() => activeSource.value?.kind === 'sparse')
const localUnit = computed(() => (props.hasScale ? 'm/px' : t('raster.modelUnits')))

// The machine-level memory budget (Settings ▸ Compute), injected at run() like
// the dense modals: it bounds the staged points and the grid.
const { memBudgetBytes } = useComputeSettings()

// Run stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step). GSD 0 is auto; blank is not — it would read as 0 silently.
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    gsd: { ...R.gsd, label: { key: 'raster.gsd' }, when: settings.value.sizeBy !== 'px' },
    longSide: { ...R.longSide, label: { key: 'raster.longSide' }, when: settings.value.sizeBy === 'px' },
    fillRadius: {
      ...R.fillRadius,
      label: { key: 'raster.dem.field.fillRadius.label' },
      when: settings.value.fillMethod !== 'none',
    },
  }),
)

const runReason = computed(() =>
  numbers.value.valid ? null : t('common.invalidNumbers', { fields: numbers.value.invalid.map((x) => x.label) }),
)

// What a run gets: the size field shown (a cell size, or a long side in px), only
// when set — 0 ⇒ the worker's auto (core/runSettings.js, shared with the Workflow Builder).
function runSettings() {
  return demRunSettings(settings.value, { memBudgetBytes: memBudgetBytes.value })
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
    return JSON.stringify([s.crs, s.extent, s.points, s.sizeBy, s.gsd, s.longSide, memBudgetBytes.value])
  },
  () => {
    if (!props.estimateSize) return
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
const cellUnit = computed(() =>
  settings.value.crs === 'project' ? `${linearCrsUnit(props.projectCrs)}/px` : localUnit.value,
)
const effects = computed(() => {
  const s = activeSource.value
  return withShorts(
    demEffects(settings.value, {
      // A streamed cloud is read from its octree, as finely as the cell size needs.
      source: s && {
        kind: s.kind,
        name: s.name,
        count: s.count,
        streamed: !!(s.cloud && !s.cloud.pos && s.cloud.lod),
        outdated: !!s.cloud && recon.productStatus(s.cloud).outdated,
      },
      estimate: estimate.value,
      unit: cellUnit.value,
      frame: frameText(settings.value.crs, { projectCrs: props.projectCrs, hasScale: props.hasScale }),
    }),
    demShorts(settings.value, {
      // A streamed cloud is read from its octree, as finely as the cell size needs.
      source: s && {
        kind: s.kind,
        name: s.name,
        count: s.count,
        streamed: !!(s.cloud && !s.cloud.pos && s.cloud.lod),
        outdated: !!s.cloud && recon.productStatus(s.cloud).outdated,
      },
      estimate: estimate.value,
      unit: cellUnit.value,
      frame: frameText(settings.value.crs, { projectCrs: props.projectCrs, hasScale: props.hasScale }),
    }),
  )
})

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('dem')
</script>

<template>
  <ModalShell :title="t('raster.dem.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>

    <SettingsStep step="1" :title="t('raster.dem.step.points')" :effect="effects.points">
      <SettingsField
        label-for="dem-points"
        :hint="groundSource ? t('raster.dem.field.points.hintGround') : t('raster.dem.field.points.hintNoGround')"
      >
        <template #label
          ><FieldHelp op="dem" param="points">{{ t('raster.dem.field.points.label') }}</FieldHelp></template
        >
        <select id="dem-points" v-model="settings.points" class="field-input field-select">
          <option value="all">{{ t('raster.dem.field.points.all') }}</option>
          <option
            value="ground"
            :disabled="!groundSource"
            :title="groundSource ? null : t('raster.dem.field.points.classifyFirst')"
          >
            {{ t('raster.dem.field.points.ground') }}
          </option>
          <option
            value="classes"
            :disabled="!groundSource"
            :title="groundSource ? null : t('raster.dem.field.points.classifyFirst')"
          >
            {{ t('raster.dem.field.points.classes') }}
          </option>
        </select>
      </SettingsField>
      <SettingsField v-if="settings.points === 'classes'" :hint="t('raster.dem.field.classes.hint')">
        <template #label
          ><FieldHelp op="dem" param="classes">{{ t('raster.dem.field.classes.label') }}</FieldHelp></template
        >
        <div class="class-choices">
          <label v-for="c in CLASS_CHOICES" :key="c.code" class="checkbox-row">
            <input
              type="checkbox"
              class="checkbox"
              :checked="settings.classes.includes(c.code)"
              @change="(e) => toggleClass(c.code, e.target.checked)"
            />
            {{ tx(c.label) }}
          </label>
        </div>
      </SettingsField>

      <WarnBox v-if="isSparseSource"><I18nText k="raster.dem.sparseWarn" /></WarnBox>
    </SettingsStep>

    <SettingsStep step="2" :title="t('raster.dem.step.grid')" :effect="effects.grid" :more="1">
      <FrameCrsField
        id="dem-crs"
        v-model="settings.crs"
        real-world="heights"
        help-op="dem"
        :can-georeference="canGeoreference"
        :has-scale="hasScale"
        :project-crs="projectCrs"
        :georeference-blocker="georeferenceBlocker"
        :crs-suggestion="crsSuggestion"
        @apply-crs-suggestion="(s) => emit('apply-crs-suggestion', s)"
      />

      <RasterSizeField
        id="dem"
        op="dem"
        :defaults="DEM_DEFAULTS"
        v-model:size-by="settings.sizeBy"
        v-model:gsd="settings.gsd"
        v-model:long-side="settings.longSide"
        :unit="cellUnit"
        :gsd-hint="t('raster.dem.field.gsdHint')"
        :invalid="numbers.bad"
        :estimate="estimate"
      />

      <template #tuning>
        <!-- The raw min/max lets far background (an oblique capture sees almost to the
             horizon) set the raster size; the dense core keeps the site. The run logs
             how many points the core leaves out. -->
        <SettingsField label-for="dem-extent" :hint="t('raster.dem.field.extent.hint')">
          <template #label
            ><FieldHelp op="dem" param="extent">{{ t('raster.dem.field.extent.label') }}</FieldHelp></template
          >
          <select id="dem-extent" v-model="settings.extent" class="field-input field-select">
            <option value="core">{{ t('raster.dem.field.extent.core') }}</option>
            <option value="all">{{ t('raster.dem.field.extent.all') }}</option>
          </select>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="3" :title="t('raster.dem.step.cell')" :effect="effects.cell" :more="1">
      <template #tuning>
        <SettingsField label-for="dem-agg" :hint="t('raster.dem.field.aggregate.hint')">
          <template #label
            ><FieldHelp op="dem" param="aggregate">{{ t('raster.dem.field.aggregate.label') }}</FieldHelp></template
          >
          <select id="dem-agg" v-model="settings.aggregate" class="field-input field-select">
            <option value="median">{{ t('raster.dem.field.aggregate.median') }}</option>
            <option value="max">{{ t('raster.dem.field.aggregate.max') }}</option>
            <option value="mean">{{ t('raster.dem.field.aggregate.mean') }}</option>
            <option value="min">{{ t('raster.dem.field.aggregate.min') }}</option>
          </select>
        </SettingsField>
      </template>
    </SettingsStep>

    <SettingsStep step="4" :title="t('raster.dem.step.fill')" :effect="effects.fill" :more="2">
      <SettingsField :hint="t('raster.dem.field.fillHoles.hint')">
        <template #label>
          <FieldHelp op="dem" param="fillHoles" :value="settings.fillHoles" :default-value="DEM_DEFAULTS.fillHoles">{{
            t('raster.dem.field.fillHoles.label')
          }}</FieldHelp>
        </template>
        <label class="checkbox-row"
          ><input v-model="settings.fillHoles" type="checkbox" class="checkbox" /> {{ t('common.enabled') }}</label
        >
      </SettingsField>

      <template #tuning>
        <SettingsField label-for="dem-fill-method" :hint="t('raster.dem.field.fillMethod.hint')">
          <template #label
            ><FieldHelp op="dem" param="fillMethod">{{ t('raster.dem.field.fillMethod.label') }}</FieldHelp></template
          >
          <select id="dem-fill-method" v-model="settings.fillMethod" class="field-input field-select">
            <option value="idw">{{ t('raster.dem.field.fillMethod.idw') }}</option>
            <option value="nearest">{{ t('raster.dem.field.fillMethod.nearest') }}</option>
            <option value="none">{{ t('raster.dem.field.fillMethod.none') }}</option>
          </select>
        </SettingsField>

        <!-- The radius never expands the raster extent; it only fills cells with a
             measured neighbour inside this search distance. -->
        <SettingsField
          v-if="settings.fillMethod !== 'none'"
          label-for="dem-fill"
          unit="px"
          :hint="isSparseSource ? t('raster.dem.field.fillRadius.hintSparse') : t('raster.dem.field.fillRadius.hint')"
        >
          <template #label
            ><FieldHelp
              op="dem"
              param="fillRadius"
              :value="settings.fillRadius"
              :default-value="DEM_DEFAULTS.fillRadius"
              >{{ t('raster.dem.field.fillRadius.label') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.fillRadius)"
            id="dem-fill"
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
      step="5"
      op="dem"
      kind="dem"
      :plan="output"
      :default-value="DEM_DEFAULTS.replaceMain"
    />

    <template #footer>
      <ShowAdvancedSettings />
      <RunTimeHint step="dem" :settings="settings" />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!numbers.valid || (classified && !groundSource) || noClasses"
        :title="
          classified && !groundSource
            ? t('raster.dem.classifyFirst')
            : noClasses
              ? t('raster.dem.chooseClass')
              : runReason
        "
        @click="run"
      >
        {{ groundOnly ? t('raster.dem.runDtm') : t('raster.dem.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.class-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}
/* DEM/aggregation selects read better full-width. */
.field-select {
  width: 100%;
}
</style>
