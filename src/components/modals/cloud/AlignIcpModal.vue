<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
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
import WarnBox from '../ui/WarnBox.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, referenceOptionLabel } from '../../../composables/useSourcePick.js'
import { ICP_DEFAULTS } from '../../../core/defaults.user.js'
import { alignIcpEffects, alignIcpShorts } from '../../../core/stepEffects/alignIcp.js'
import { withShorts } from '../../../core/stepEffects/format.js'
import { estimateSpacing } from '../../../core/products/cloudEdit.js'
import { anyCloudBounds, isStreamed } from '../../../core/lod/streamed.js'
import { checkNumberFields } from '../../../utils/numberFields.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('align-icp')

// Align to Reference (Tools ▸ Point Cloud ▾) — ICP, point-to-plane where the
// reference has normals (core/products/icp.js `icpAlign`). It REFINES: the
// two clouds must already overlap within the correspondence radius — do a rough
// alignment first (Align by point pairs, Transform, or georeferencing). Adds the
// aligned source as a NEW cloud; the transform and RMS go to the log.
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  // Candidate references: dense clouds and meshes.
  references: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and saved presets (useDialogSettings).
const dialog = useDialogSettings('align-icp', ICP_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.clouds, { initialId: props.initialId })
// The reference is never the source: picking the current reference to move re-picks
// another one rather than leaving "Onto" blank.
const {
  id: referenceId,
  item: reference,
  options: refChoices,
} = useSourcePick(() => props.references, { exclude: sourceId })
const unitLabel = computed(() => t(source.value?.imported ? 'alignIcp.unit.file' : 'alignIcp.unit.model'))
// A streamed source's from its octree's box (it is aligned on a sample, but the
// radius stays the whole cloud's, as the store sets it).
const autoRadius = computed(() =>
  source.value ? 10 * (estimateSpacing(anyCloudBounds(source.value), source.value.count) || 1) : 0,
)
// Align stays disabled while a field is blank or out of range (rules = the inputs'
// own min/max/step). A radius of 0 is auto; blank is not.
const numbers = computed(() =>
  checkNumberFields(settings.value, {
    maxDistance: { ...R.maxDistance, label: { key: 'alignIcp.field.radius' } },
    maxIterations: { ...R.maxIterations, label: { key: 'alignIcp.field.iterations' } },
    sampleCount: { ...R.sampleCount, label: { key: 'alignIcp.field.sample' } },
  }),
)
// Why the run button is greyed out.
const blocked = computed(() =>
  !source.value
    ? t('alignIcp.disabled.noCloud')
    : !reference.value
      ? t('alignIcp.disabled.noReference')
      : !numbers.value.valid
        ? t('common.invalidNumbers', { fields: numbers.value.invalid.map((f) => f.label) })
        : '',
)
// What each step does (core/stepEffects/alignIcp.js).
const effects = computed(() =>
  withShorts(
    alignIcpEffects(settings.value, {
      sourceName: source.value?.name,
      autoRadius: autoRadius.value,
      unit: unitLabel.value,
      planar: reference.value?.kind === 'mesh' || !!reference.value?.nrm,
      streamedPoints: isStreamed(source.value) ? source.value.count : 0,
    }),
    alignIcpShorts(settings.value, {
      sourceName: source.value?.name,
      autoRadius: autoRadius.value,
      unit: unitLabel.value,
      planar: reference.value?.kind === 'mesh' || !!reference.value?.nrm,
      streamedPoints: isStreamed(source.value) ? source.value.count : 0,
    }),
  ),
)

function run() {
  const s = settings.value
  dialog.remember()
  emit('run', {
    sourceIds: [sourceId.value, referenceId.value],
    settings: {
      maxIterations: s.maxIterations,
      maxDistance: s.maxDistance > 0 ? s.maxDistance : 0,
      sampleCount: s.sampleCount,
      pointToPlane: !!s.pointToPlane,
      estimateScale: !!s.estimateScale,
      fileUnits: !!source.value?.imported,
    },
    name: t('alignIcp.resultName', { name: source.value?.name ?? '' }),
  })
}

// One list of steps (useStepLayout.js): each registers for the step chain, its tuning
// folded in place.
provideStepLayout('align-icp')
</script>

<template>
  <ModalShell :title="t('alignIcp.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="!clouds.length || !refChoices.length">{{ t('alignIcp.noInputs') }}</WarnBox>
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="icp-src"
          v-model="sourceId"
          :label="t('alignIcp.source.move')"
          :items="clouds"
          :hint="t('alignIcp.source.moveHint')"
        />
        <SourcePicker
          id="icp-ref"
          v-model="referenceId"
          :label="t('alignIcp.source.onto')"
          :items="refChoices"
          :option-label="referenceOptionLabel"
          :hint="t('alignIcp.source.ontoHint')"
        />
      </SettingsGroup>

      <SettingsStep step="1" :title="t('alignIcp.step.pair')" :effect="effects.pair" :more="1">
        <SettingsField
          label-for="icp-radius"
          :unit="unitLabel"
          :hint="t('alignIcp.field.radiusHint', { r: autoRadius })"
        >
          <template #label
            ><FieldHelp
              op="align-icp"
              param="maxDistance"
              :value="settings.maxDistance"
              :default-value="ICP_DEFAULTS.maxDistance"
              >{{ t('alignIcp.field.radius') }}</FieldHelp
            ></template
          >
          <input
            v-bind="inputRange(R.maxDistance)"
            id="icp-radius"
            v-model.number="settings.maxDistance"
            :aria-invalid="numbers.bad.maxDistance"
            type="number"
            class="field-input"
          />
        </SettingsField>

        <template #tuning>
          <SettingsField label-for="icp-n" :hint="t('alignIcp.field.sampleHint')">
            <template #label
              ><FieldHelp
                op="align-icp"
                param="sampleCount"
                :value="settings.sampleCount"
                :default-value="ICP_DEFAULTS.sampleCount"
                >{{ t('alignIcp.field.sample') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.sampleCount)"
              id="icp-n"
              v-model.number="settings.sampleCount"
              :aria-invalid="numbers.bad.sampleCount"
              type="number"
              class="field-input"
            />
          </SettingsField>
        </template>
      </SettingsStep>
      <SettingsStep step="2" :title="t('alignIcp.step.solve')" :effect="effects.solve" :more="2">
        <SettingsField :hint="t('alignIcp.field.scaleHint')">
          <label class="checkbox-row"
            ><input v-model="settings.estimateScale" type="checkbox" class="checkbox" />
            <FieldHelp
              op="align-icp"
              param="estimateScale"
              :value="settings.estimateScale"
              :default-value="ICP_DEFAULTS.estimateScale"
              >{{ t('alignIcp.field.scale') }}</FieldHelp
            ></label
          >
        </SettingsField>

        <template #tuning>
          <SettingsField label-for="icp-it">
            <template #label
              ><FieldHelp
                op="align-icp"
                param="maxIterations"
                :value="settings.maxIterations"
                :default-value="ICP_DEFAULTS.maxIterations"
                >{{ t('alignIcp.field.iterations') }}</FieldHelp
              ></template
            >
            <input
              v-bind="inputRange(R.maxIterations)"
              id="icp-it"
              v-model.number="settings.maxIterations"
              :aria-invalid="numbers.bad.maxIterations"
              type="number"
              class="field-input"
            />
          </SettingsField>
          <SettingsField>
            <label class="checkbox-row"
              ><input v-model="settings.pointToPlane" type="checkbox" class="checkbox" />
              <FieldHelp
                op="align-icp"
                param="pointToPlane"
                :value="settings.pointToPlane"
                :default-value="ICP_DEFAULTS.pointToPlane"
                >{{ t('alignIcp.field.pointToPlane') }}</FieldHelp
              ></label
            >
          </SettingsField>
        </template>
      </SettingsStep>
    </template>
    <template #footer>
      <ShowAdvancedSettings />

      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('alignIcp.run') }}
      </button>
    </template>
  </ModalShell>
</template>
