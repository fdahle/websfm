<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, reactive } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { FIELD_CHECK_DEFAULTS } from '../../../core/defaults.user.js'
import { fieldCheckWorkflow } from '../../../core/fieldCheck.js'
import { workflowPreflight } from '../../../core/workflow.js'
import { fieldCheckEffects } from '../../../core/stepEffects/fieldCheck.js'
import { t, tx } from '../../../composables/useI18n.js'

// Reconstruct ▸ Field Check: a quick look on site, before leaving, at whether the
// photos align and cover the area. Its own dialog: Run hands the steps to the workflow
// runner without keeping a workflow (useWorkflowWiring.js runFieldCheck), which opens
// the Coverage map when they finish; Open in Workflow Builder puts the same steps in
// the builder to change them (composables/useFieldCheck.js).
const props = defineProps({
  images: { type: Array, default: () => [] },
  // The workflow state the preflight reads (useWorkflowWiring.js workflowState).
  state: { type: Object, default: () => ({}) },
  // Another run going: Run waits for it.
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'run', 'open-builder'])

const settings = reactive({ ...FIELD_CHECK_DEFAULTS })

const scored = computed(() => props.images.filter((im) => im.quality?.sharpness != null).length)
const effects = computed(() => fieldCheckEffects(settings, { photos: props.images.length, scored: scored.value }))
// What stops the run before it starts, as the builder's preflight words it.
const blocked = computed(() => {
  const errors = workflowPreflight(fieldCheckWorkflow(settings), props.state).filter((x) => x.level === 'error')
  return errors.length ? tx(errors[0].message) : ''
})
const runReason = computed(() => (props.busy ? t('fieldCheck.busy') : blocked.value || null))

function run() {
  emit('run', { ...settings })
  emit('close')
}
</script>

<template>
  <ModalShell
    :title="t('fieldCheck.title')"
    :subtitle="t('fieldCheck.subtitle', { n: images.length })"
    width="520px"
    @close="emit('close')"
  >
    <p class="intro">{{ t('fieldCheck.intro') }}</p>

    <SettingsStep step="1" :title="t('fieldCheck.step.quality')" :effect="effects.quality">
      <SettingsField>
        <label class="checkbox-row"
          ><input v-model="settings.imageQuality" type="checkbox" class="checkbox" />
          <FieldHelp
            op="field-check"
            param="imageQuality"
            :value="settings.imageQuality"
            :default-value="FIELD_CHECK_DEFAULTS.imageQuality"
            >{{ t('fieldCheck.field.imageQuality') }}</FieldHelp
          ></label
        >
      </SettingsField>
    </SettingsStep>
    <SettingsStep step="2" :title="t('fieldCheck.step.align')" :effect="effects.align" />
    <SettingsStep step="3" :title="t('fieldCheck.step.coverage')" :effect="effects.coverage" />

    <p class="intro">{{ t('fieldCheck.later') }}</p>

    <template #footer>
      <button class="btn" :disabled="busy" :title="busy ? t('fieldCheck.busy') : null" @click="emit('open-builder')">
        {{ t('fieldCheck.openBuilder') }}
      </button>
      <span class="spacer" />
      <button class="btn" @click="emit('close')">{{ t('fieldCheck.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!runReason" :title="runReason" @click="run">
        {{ t('fieldCheck.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.intro {
  font-size: 12px;
  color: var(--text-dim);
  margin: 0;
  line-height: 1.45;
}
.spacer {
  flex: 1;
}
</style>
