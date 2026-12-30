<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useDialogSettings } from '../../../composables/useDialogSettings.js'
import SettingsPresetsMenu from '../ui/SettingsPresetsMenu.vue'
import { blockRanges, inputRange } from '../../../core/settingRanges.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { computed } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import NoSourceWarn from '../ui/NoSourceWarn.vue'
import SourcePicker from '../ui/SourcePicker.vue'
import { useSourcePick, cloudOptionLabel } from '../../../composables/useSourcePick.js'
import { NORMALS_DEFAULTS } from '../../../core/defaults.user.js'
import { normalsEffects } from '../../../core/stepEffects/normals.js'
import { cameraCenter } from '../../../core/sfm/geometry.js'
import { t } from '../../../composables/useI18n.js'

// The ranges of this step's number settings, shared with `run` (core/settingRanges.js).
const R = blockRanges('estimate-normals')

// Estimate Normals (Tools ▸ Point Cloud ▾) — per-point normals from a local plane
// fit (core/products/cloudNormals.js). The point of it: an imported cloud usually
// arrives without normals, and the Poisson mesher cannot run without them. Adds a
// NEW cloud carrying the normals; positions and colour are unchanged.
const props = defineProps({
  clouds: { type: Array, default: () => [] },
  initialId: { type: String, default: null },
  // The main sparse model's cameras (Map uuid → { R, t }), for "towards the cameras".
  cameras: { type: Object, default: null },
})
const emit = defineEmits(['close', 'run'])

// The last run's settings in this project, and presets (useDialogSettings.js).
const dialog = useDialogSettings('estimate-normals', NORMALS_DEFAULTS)
const settings = dialog.settings
const { id: sourceId, item: source } = useSourcePick(() => props.clouds, { initialId: props.initialId })
const normalsOptionLabel = (c) =>
  c.nrm ? t('normals.hasNormals', { label: cloudOptionLabel(c) }) : cloudOptionLabel(c)
const hasCameras = computed(() => (props.cameras?.size ?? 0) > 0)

// 'auto': a computed cloud shares the model frame with the cameras, so "towards the
// nearest camera" is right even for walls and overhangs; an imported cloud may sit
// in another frame entirely, so it gets +Z (an aerial survey's up).
const resolvedOrient = computed(() => {
  const o = settings.value.orient
  if (o !== 'auto') return o
  return !source.value?.imported && hasCameras.value ? 'cameras' : 'up'
})
// What each step does to this cloud (core/stepEffects/normals.js).
const effects = computed(() =>
  normalsEffects(settings.value, { count: source.value?.count ?? 0, orient: resolvedOrient.value }),
)
// Why Estimate is greyed out.
const blocked = computed(() =>
  !source.value ? t('common.need.denseCloud') : !(settings.value.k >= 6) ? t('normals.disabled.k') : '',
)

function run() {
  dialog.remember()
  const kind = resolvedOrient.value
  let orient
  if (kind === 'cameras') {
    const points = new Float64Array(props.cameras.size * 3)
    let i = 0
    for (const cam of props.cameras.values()) points.set(cameraCenter(cam), 3 * i++)
    orient = { kind: 'viewpoints', points }
  } else if (kind === 'existing') orient = { kind: 'existing' }
  else orient = { kind: 'up', up: [0, 0, 1] }
  emit('run', {
    sourceIds: [sourceId.value],
    settings: { k: settings.value.k, orient },
    name: t('normals.resultName', { name: source.value?.name ?? t('common.cloud') }),
  })
}
</script>

<template>
  <ModalShell :title="t('normals.title')" @close="emit('close')">
    <template #actions>
      <SettingsPresetsMenu :dialog="dialog" />
    </template>
    <NoSourceWarn v-if="!clouds.length" kind="cloud" />
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SourcePicker
          id="nrm-src"
          v-model="sourceId"
          :label="t('common.cloud')"
          :items="clouds"
          :option-label="normalsOptionLabel"
          :hint="t('normals.sourceHint')"
        />
      </SettingsGroup>
      <SettingsStep step="1" :title="t('normals.step.fit')" :effect="effects.fit">
        <SettingsField label-for="nrm-k" :hint="t('normals.field.k.hint')">
          <template #label
            ><FieldHelp op="estimate-normals" param="k" :value="settings.k" :default-value="NORMALS_DEFAULTS.k">{{
              t('normals.field.k.label')
            }}</FieldHelp></template
          >
          <input v-bind="inputRange(R.k)" id="nrm-k" v-model.number="settings.k" type="number" class="field-input" />
        </SettingsField>
      </SettingsStep>
      <SettingsStep step="2" :title="t('normals.step.orient')" :effect="effects.orient">
        <SettingsField label-for="nrm-orient">
          <template #label
            ><FieldHelp op="estimate-normals" param="orient">{{ t('normals.field.orient.label') }}</FieldHelp></template
          >
          <select id="nrm-orient" v-model="settings.orient" class="field-select">
            <option value="auto">{{ t('normals.field.orient.option.auto') }}</option>
            <option
              value="cameras"
              :disabled="!hasCameras"
              :title="hasCameras ? null : t('normals.field.orient.noCameras')"
            >
              {{ t('normals.field.orient.option.cameras') }}
            </option>
            <option value="up">{{ t('normals.field.orient.option.up') }}</option>
            <option
              value="existing"
              :disabled="!source?.nrm"
              :title="source?.nrm ? null : t('normals.field.orient.noNormals')"
            >
              {{ t('normals.field.orient.option.existing') }}
            </option>
          </select>
        </SettingsField>
      </SettingsStep>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('normals.run') }}
      </button>
    </template>
  </ModalShell>
</template>
