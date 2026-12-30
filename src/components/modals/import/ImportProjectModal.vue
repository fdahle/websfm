<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsField from '../ui/SettingsField.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import WarnBox from '../ui/WarnBox.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import I18nText from '../../I18nText.vue'
import { useI18n } from '../../../composables/useI18n.js'

// Import ▸ Project into this project (composables/useProjectMerge.js): another project's
// photos, features, matches, sensors, GCP marks and camera positions join this one, and
// its model either stays behind or is merged into this one (core/sfm/modelMerge.js). A
// colleague's .websfm file is opened first (Open existing ▸ Project file…), which makes
// it a project in this list. Two settings, so no numbered steps.
const props = defineProps({
  // The other projects: [{ id, name, folderName? }].
  projects: { type: Array, default: () => [] },
  // Whether this project has a model to merge into.
  hasModel: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'run'])
const { t } = useI18n()

const sourceId = ref(props.projects[0]?.id ?? null)
const label = (p) =>
  p.folderName
    ? t('dialog.importProject.optionFolder', { name: p.name, folder: p.folderName })
    : t('dialog.importProject.option', { name: p.name })
const source = computed(() => props.projects.find((p) => p.id === sourceId.value) ?? null)
const model = ref('merge')
const align = ref('auto')
const alignReason = computed(() =>
  model.value !== 'merge'
    ? t('dialog.importProject.alignLeft')
    : !props.hasModel
      ? t('dialog.importProject.alignNoModel')
      : null,
)
</script>

<template>
  <ModalShell :title="t('dialog.importProject.title')" @close="emit('close')">
    <WarnBox v-if="!projects.length">{{ t('dialog.importProject.none') }}</WarnBox>
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="imp-proj-src"
          v-model="sourceId"
          :label="t('dialog.importProject.project')"
          :items="projects"
          :option-label="label"
          :hint="t('dialog.importProject.sourceHint')"
        />
      </SettingsGroup>
      <p class="field-hint">{{ t('dialog.importProject.what') }}</p>
      <SettingsGroup :title="t('dialog.importProject.model')">
        <SettingsField label-for="imp-proj-model">
          <template #label
            ><FieldHelp op="import-project" param="model">{{ t('dialog.importProject.itsModel') }}</FieldHelp></template
          >
          <select id="imp-proj-model" v-model="model" class="field-select">
            <option value="merge">
              {{ hasModel ? t('dialog.importProject.merge') : t('dialog.importProject.bringIn') }}
            </option>
            <option value="leave">{{ t('dialog.importProject.leave') }}</option>
          </select>
        </SettingsField>
        <SettingsField label-for="imp-proj-align">
          <template #label
            ><FieldHelp op="import-project" param="align">{{ t('dialog.importProject.placeBy') }}</FieldHelp></template
          >
          <select
            id="imp-proj-align"
            v-model="align"
            class="field-select"
            :disabled="!!alignReason"
            :title="alignReason"
          >
            <option v-for="a in ['auto', 'photos', 'gcps', 'georef']" :key="a" :value="a">
              {{ t(`dialog.importProject.align.${a}`) }}
            </option>
          </select>
        </SettingsField>
        <p v-if="model === 'leave'" class="field-hint">
          <I18nText k="dialog.importProject.leaveHint" />
        </p>
      </SettingsGroup>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!source"
        :title="source ? null : t('dialog.importProject.choose')"
        @click="emit('run', sourceId, { model, align })"
      >
        {{ t('dialog.importProject.run') }}
      </button>
    </template>
  </ModalShell>
</template>
