<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Sidebar ▸ Sensors ▸ Split camera group…: split one sensor into several, by the
// suggestion (core/sensors/splitSuggestions.js), by scan format or by roll. The groups
// are only proposed here; Split applies them (useSensorsStore.splitSensor).
import { computed, ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { splitBy } from '../../../core/sensors/splitSuggestions.js'
import { SENSOR_TUNING } from '../../../core/tuning.js'
import I18nText from '../../I18nText.vue'
import { t } from '../../../composables/useI18n.js'

const props = defineProps({
  sensor: { type: Object, required: true },
  // [{ id, name, sensorId, meta, fiducialDetections }]
  images: { type: Array, default: () => [] },
  // This sensor's entry of suggestSensorSplits, or null.
  suggestion: { type: Object, default: null },
})
const emit = defineEmits(['close', 'split'])

const film = computed(() => props.sensor.kind === 'film')
// A film camera's image size is its scan format (the catalogue's {kind}).
const kind = computed(() => (film.value ? 'film' : 'digital'))
const by = ref(props.suggestion ? 'suggested' : 'format')
const options = computed(() => [
  { id: 'suggested', label: t('dialog.splitSensor.option.suggested'), disabled: !props.suggestion },
  { id: 'format', label: t('dialog.splitSensor.option.format', { kind: kind.value }) },
  { id: 'roll', label: t('dialog.splitSensor.option.roll') },
])
const groups = computed(() =>
  by.value === 'suggested' ? (props.suggestion?.groups ?? []) : splitBy(props.sensor, props.images, by.value),
)
const nameOf = computed(() => new Map(props.images.map((im) => [im.id, im.name])))
// A few photo names of a group, for the table.
function examples(ids) {
  const names = ids.slice(0, 3).map((id) => nameOf.value.get(id))
  return ids.length > 3 ? `${names.join(', ')} …` : names.join(', ')
}
</script>

<template>
  <ModalShell :title="t('dialog.splitSensor.title')" width="min(94vw, 680px)" @close="emit('close')">
    <p class="intro"><I18nText k="dialog.splitSensor.intro" :params="{ name: sensor.label, kind }" /></p>

    <ul v-if="suggestion" class="evidence">
      <li v-if="suggestion.formats.length">
        {{
          t('dialog.splitSensor.formats', {
            kind,
            list: suggestion.formats.map((f) => ({
              key: 'dialog.splitSensor.format',
              params: { format: f.key, n: f.images },
            })),
          })
        }}
      </li>
      <li v-for="m in suggestion.misfits" :key="m.roll">
        {{ t('dialog.splitSensor.misfit', { roll: m.roll, n: m.images, fit: m.medianUm, others: m.othersUm }) }}
      </li>
    </ul>
    <p v-else class="hint">{{ t('dialog.splitSensor.nothing', { kind }) }}</p>

    <div class="row">
      <span class="lbl"
        ><FieldHelp op="camera-groups" param="splitBy">{{ t('dialog.splitSensor.splitBy') }}</FieldHelp></span
      >
      <SegmentedControl v-model="by" :options="options" />
    </div>

    <table class="groups">
      <thead>
        <tr>
          <th>{{ t('dialog.splitSensor.col.group') }}</th>
          <th>{{ t('dialog.splitSensor.col.photos') }}</th>
          <th>{{ t('dialog.splitSensor.col.examples') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="g in groups" :key="g.label">
          <td>{{ g.label }}</td>
          <td :class="{ small: g.small }" :title="g.small ? t('dialog.splitSensor.fewerTerms') : ''">
            {{ g.imageIds.length }}
          </td>
          <td class="names">{{ examples(g.imageIds) }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="groups.length < 2" class="hint">{{ t('dialog.splitSensor.oneGroup') }}</p>
    <p v-else-if="groups.some((g) => g.small)" class="hint">
      {{ t('dialog.splitSensor.small', { n: SENSOR_TUNING.splitMinImages }) }}
    </p>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="groups.length < 2"
        :title="groups.length < 2 ? t('dialog.splitSensor.oneGroupTip') : null"
        @click="emit('split', groups)"
      >
        {{ t('dialog.splitSensor.run', { n: groups.length }) }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.intro {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
}
.evidence {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.6;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
}
.hint {
  font-size: 12px;
  color: var(--text-dim);
  margin: 0;
}
.groups {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.groups th,
.groups td {
  text-align: left;
  padding: 3px 6px;
  border-bottom: 1px solid var(--panel-border);
}
.groups th {
  color: var(--text-dim);
  font-weight: 500;
}
.small {
  color: var(--warn, #d9a441);
}
.names {
  color: var(--text-dim);
}
</style>
