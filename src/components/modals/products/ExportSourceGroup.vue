<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// An export's Source group (ExportModal.vue): which cloud, mesh or raster it writes (a
// select when there are several), or the one a sidebar Download… aimed it at; camera poses
// and calibration choose between estimated and imported or entered ones.
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import I18nText from '../../I18nText.vue'
import { t } from '../../../composables/useI18n.js'

defineProps({
  kind: { type: String, required: true },
  // ExportModal's choices ({ id, name, kind, count, textured, main }) and the one written.
  choices: { type: Array, default: () => [] },
  target: { type: String, default: '' },
  subject: { type: String, default: '' },
  // Camera poses / calibration: how many cameras each source has.
  sources: { type: Object, default: () => ({}) },
})
const settings = defineModel('settings', { type: Object, required: true })
const emit = defineEmits(['target'])

// The option text: its name, what it is and its size, and whether it is the main one.
function choiceLabel(c) {
  const main = c.main ? 'yes' : 'no'
  if (c.kind === 'mesh')
    return t('export.source.mesh', { name: c.name, n: c.count, textured: c.textured ? 'yes' : 'no', main })
  if (c.kind === 'dem' || c.kind === 'ortho') return t('export.source.raster', { name: c.name, main })
  return t('export.source.cloud', { name: c.name, kind: c.kind, n: c.count, main })
}
</script>

<template>
  <SettingsGroup :title="t('export.source.label')">
    <!-- Under the group's own Source title: no second label. -->
    <select
      v-if="choices.length"
      :value="target"
      :aria-label="t('export.source.label')"
      class="field-input field-select source-select"
      @change="(e) => emit('target', e.target.value)"
    >
      <option v-for="c in choices" :key="c.id" :value="c.id">{{ choiceLabel(c) }}</option>
    </select>
    <p v-else-if="subject" class="subject">
      <I18nText k="export.exporting" :params="{ name: subject }" />
    </p>
    <SettingsField v-if="kind === 'poses'" label-for="psrc">
      <template #label
        ><FieldHelp op="export-camera-poses" param="source">{{ t('export.source.label') }}</FieldHelp></template
      >
      <select id="psrc" v-model="settings.poseSource" class="field-input field-select">
        <option
          value="estimated"
          :disabled="!sources.estimated"
          :title="sources.estimated ? null : t('common.need.sparse')"
        >
          {{ t('export.source.posesEstimated', { n: sources.estimated ?? 0 }) }}
        </option>
        <option
          value="imported"
          :disabled="!sources.imported"
          :title="sources.imported ? null : t('export.source.noImportedPoses')"
        >
          {{ t('export.source.posesImported', { n: sources.imported ?? 0 }) }}
        </option>
      </select>
    </SettingsField>
    <SettingsField v-else-if="kind === 'sensors'" label-for="ssrc">
      <template #label
        ><FieldHelp op="export-calibration" param="source">{{ t('export.source.label') }}</FieldHelp></template
      >
      <select id="ssrc" v-model="settings.sensorSource" class="field-input field-select">
        <option
          value="estimated"
          :disabled="!sources.estimated"
          :title="sources.estimated ? null : t('common.need.sparse')"
        >
          {{ t('export.source.sensorsEstimated') }}
        </option>
        <option
          value="estimatedPerImage"
          :disabled="!sources.estimated"
          :title="sources.estimated ? null : t('common.need.sparse')"
        >
          {{ t('export.source.sensorsEstimatedPerImage', { n: sources.estimated ?? 0 }) }}
        </option>
        <option
          value="entered"
          :disabled="!sources.entered"
          :title="sources.entered ? null : t('export.source.noEnteredCalibration')"
        >
          {{ t('export.source.sensorsEntered', { n: sources.entered ?? 0 }) }}
        </option>
      </select>
    </SettingsField>
  </SettingsGroup>
</template>

<style scoped>
.source-select {
  align-self: flex-start;
  max-width: 100%;
}
.subject {
  margin: 0;
  font-size: 13px;
  overflow-wrap: anywhere;
}
</style>
