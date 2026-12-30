<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { ref, computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import WarnBox from '../ui/WarnBox.vue'
import { MERGE_CLOUDS_DEFAULTS } from '../../../core/defaults.user.js'
import { mergeCloudsEffects } from '../../../core/stepEffects/mergeClouds.js'
import I18nText from '../../I18nText.vue'
import { t } from '../../../composables/useI18n.js'

// Merge Clouds — concatenate two or more dense clouds into a new one. Coordinates
// are taken verbatim: merge assumes the inputs already share a frame, exactly as
// cloud import does. There is no CRS reprojection here.
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  mergeCell: { type: Number, default: 0 },
})

const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and presets (useDialogSettings.js).
const dialog = useDialogSettings('merge-clouds', MERGE_CLOUDS_DEFAULTS)
const settings = dialog.settings
const selected = ref(props.clouds.slice(0, 2).map((c) => c.id))

function toggle(id) {
  // Preserve list order in the selection — merge concatenates in the order given,
  // and the sidebar order is the order the user reasons about.
  const on = selected.value.includes(id)
  selected.value = props.clouds.filter((c) => (c.id === id ? !on : selected.value.includes(c.id))).map((c) => c.id)
}

const chosen = computed(() => props.clouds.filter((c) => selected.value.includes(c.id)))
// Normals survive only if every input has them (a partial normal field would
// mislead Poisson, which reads normals as oriented evidence).
const losesNormals = computed(() => chosen.value.some((c) => c.nrm) && !chosen.value.every((c) => c.nrm))
// What each step does (core/stepEffects/mergeClouds.js).
const effects = computed(() => mergeCloudsEffects(settings.value, { chosen: chosen.value, mergeCell: props.mergeCell }))

function run() {
  dialog.remember()
  emit('run', {
    sourceIds: [...selected.value],
    settings: { cell: settings.value.cell },
    name: t('dialog.mergeClouds.name', { n: chosen.value.length }),
  })
}
</script>

<template>
  <ModalShell :title="t('dialog.mergeClouds.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <WarnBox v-if="clouds.length < 2">{{ t('dialog.mergeClouds.needsTwo') }}</WarnBox>

    <template v-else>
      <SettingsStep step="1" :title="t('dialog.mergeClouds.stepJoin')" :effect="effects.join">
        <SettingsField :hint="t('dialog.mergeClouds.sameFrame')">
          <label v-for="c in clouds" :key="c.id" class="checkbox-row">
            <input type="checkbox" class="checkbox" :checked="selected.includes(c.id)" @change="toggle(c.id)" />
            {{ t('dialog.mergeClouds.cloudItem', { name: c.name, n: c.count || 0 }) }}
          </label>
        </SettingsField>
      </SettingsStep>

      <SettingsStep
        step="2"
        :title="t('dialog.mergeClouds.stepOverlap')"
        :effect="effects.overlap"
        :inactive="!(settings.cell > 0)"
      >
        <SettingsField label-for="merge-cell" :unit="t('common.units')" :hint="t('dialog.mergeClouds.cellHint')">
          <template #label
            ><FieldHelp
              op="merge-clouds"
              param="cell"
              :value="settings.cell"
              :default-value="MERGE_CLOUDS_DEFAULTS.cell"
              >{{ t('dialog.mergeClouds.cell') }}</FieldHelp
            ></template
          >
          <input id="merge-cell" v-model.number="settings.cell" type="number" min="0" step="any" class="field-input" />
        </SettingsField>
      </SettingsStep>

      <WarnBox v-if="losesNormals"><I18nText k="dialog.mergeClouds.losesNormals" /></WarnBox>
    </template>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="selected.length < 2"
        :title="selected.length < 2 ? t('dialog.mergeClouds.selectTwo') : null"
        @click="run"
      >
        {{ t('dialog.mergeClouds.run') }}
      </button>
    </template>
  </ModalShell>
</template>
