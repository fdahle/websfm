<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { t, txError } from '../../../composables/useI18n.js'
import I18nText from '../../I18nText.vue'
import { computed, onMounted, ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import WarnBox from '../ui/WarnBox.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import { sparseMetrics } from '../../../workers/computeClient.js'
import { packSparseCloud } from '../../../core/sfm/resultCodec.js'
import { selectedSparseIndices } from '../../../core/sfm/gradualSelection.js'
import { gradualSelectionEffects } from '../../../core/stepEffects/gradualSelection.js'
import { GRADUAL_SELECTION_DEFAULTS } from '../../../core/defaults.user.js'
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { inputRange, settingRange } from '../../../core/settingRanges.js'

// Gradual Selection (Tools ▸ Model ▾): select the main model's tie points by a criterion
// and a threshold, then delete them and adjust the model again (stores/reconstruction/
// cloudEdits.js mode 'sparse'). The last run's settings and presets (useDialogSettings).
const props = defineProps({ cloud: { type: Object, required: true } })
const emit = defineEmits(['close', 'run'])
const dialog = useDialogSettings('gradual-selection', GRADUAL_SELECTION_DEFAULTS)
const settings = dialog.settings
const metric = computed({
  get: () => settings.value.metric,
  set: (v) => (settings.value.metric = v),
})
const threshold = computed({
  get: () => settings.value.threshold,
  set: (v) => (settings.value.threshold = v),
})
const metrics = ref(null),
  error = ref('')
const selected = computed(() =>
  metrics.value && Number.isFinite(threshold.value)
    ? selectedSparseIndices(metrics.value, { metric: metric.value, threshold: Math.max(0, threshold.value) }).length
    : 0,
)
// The table's range (core/settingRanges.js); views step by whole numbers.
const thresholdRange = computed(() => settingRange('gradual-selection', 'threshold', metric.value))
const max = computed(() => (metric.value === 'error' ? 20 : metric.value === 'angle' ? 30 : 20))
const units = computed(() => t(`gradualSelection.unit.${metric.value}`))
// Why the run button is greyed out, in the order the dialog checks it.
const blocked = computed(() =>
  !metrics.value
    ? t('gradualSelection.disabled.measuring')
    : !(threshold.value >= 0)
      ? t('gradualSelection.disabled.threshold')
      : !selected.value
        ? t('gradualSelection.disabled.none')
        : props.cloud.points.length - selected.value < 6
          ? t('gradualSelection.disabled.tooFew')
          : '',
)
// What each step does to the model (core/stepEffects/gradualSelection.js).
const effects = computed(() =>
  gradualSelectionEffects(
    { metric: metric.value, threshold: threshold.value },
    { selected: metrics.value ? selected.value : null, total: props.cloud.points.length, error: error.value },
  ),
)
onMounted(async () => {
  try {
    metrics.value = await sparseMetrics(packSparseCloud(props.cloud).result)
  } catch (err) {
    error.value = txError(err)
  }
})
function run() {
  dialog.remember()
  emit('run', {
    mode: 'sparse',
    sourceIds: [props.cloud.id],
    settings: { metric: metric.value, threshold: threshold.value, createdAt: props.cloud.createdAt },
  })
}
</script>
<template>
  <ModalShell :title="t('gradualSelection.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <SettingsGroup :title="t('common.source')">
      <p class="source-line">
        <I18nText k="gradualSelection.source" :params="{ name: cloud.name, n: cloud.points.length }" />
      </p>
    </SettingsGroup>
    <SettingsStep step="1" :title="t('gradualSelection.step.select')" :effect="effects.select">
      <SettingsField label-for="gs-metric">
        <template #label
          ><FieldHelp op="gradual-selection" param="metric">{{
            t('gradualSelection.field.metric.label')
          }}</FieldHelp></template
        >
        <select id="gs-metric" v-model="metric" class="field-select">
          <option value="error">{{ t('gradualSelection.field.metric.option.error') }}</option>
          <option value="track">{{ t('gradualSelection.field.metric.option.track') }}</option>
          <option value="angle">{{ t('gradualSelection.field.metric.option.angle') }}</option>
        </select>
      </SettingsField>
      <SettingsField label-for="gs-threshold" :unit="units">
        <template #label
          ><FieldHelp
            op="gradual-selection"
            param="threshold"
            :value="threshold"
            :default-value="GRADUAL_SELECTION_DEFAULTS.threshold"
            >{{ t('gradualSelection.field.threshold.label') }}</FieldHelp
          ></template
        >
        <input
          v-bind="inputRange(thresholdRange)"
          id="gs-threshold"
          v-model.number="threshold"
          type="number"
          class="field-input"
        />
      </SettingsField>
      <input
        v-bind="inputRange(thresholdRange)"
        v-model.number="threshold"
        :aria-label="t('gradualSelection.field.threshold.aria')"
        type="range"
        :max="max"
        class="field-input range"
      />
    </SettingsStep>
    <SettingsStep step="2" :title="t('gradualSelection.step.refine')" :effect="effects.refine" />
    <WarnBox>{{ t('gradualSelection.warn') }}</WarnBox>
    <template #footer
      ><button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('gradualSelection.run') }}
      </button></template
    >
  </ModalShell>
</template>
<style scoped>
.source-line {
  font-size: 13px;
  color: var(--text);
}
</style>
