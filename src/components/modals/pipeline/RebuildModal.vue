<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, ref, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { REBUILD_DEFAULTS } from '../../../core/defaults.user.js'
import { BLOCK_OF, rebuildFacts } from '../../../core/rebuildPlan.js'
import { createWorkflow, WORKFLOW_BLOCK_BY_ID, workflowPreflight } from '../../../core/workflow.js'
import { rebuildEffects } from '../../../core/stepEffects/rebuild.js'
import { outdatedMainProducts, rebuildBlocks, rebuildSteps } from '../../../composables/useRebuildOutdated.js'
import { fieldLabel, fieldValue, formatValue } from '../../../composables/blockFieldText.js'
import { t, tOr, tx } from '../../../composables/useI18n.js'

// Reconstruct ▸ Rebuild Outdated: the steps that build the outdated main products again,
// in order, each with the settings it last ran with. Run hands them to the workflow runner
// without keeping a workflow (useWorkflowWiring.js runRebuild); Open in Workflow Builder
// puts the same steps in the builder to change them. Georeference needs the user, so it is
// not run: its step opens the dialog, and Run waits until the model has a fit again.
const props = defineProps({
  // The workflow state the preflight reads (useWorkflowWiring.js workflowState).
  state: { type: Object, default: () => ({}) },
  // Another run going: Run waits for it.
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'run', 'open-builder', 'georeference'])

const outdated = computed(() => outdatedMainProducts())
// The products left as they are, by kind: every other one is rebuilt.
const left = ref(new Set())
const replace = ref(REBUILD_DEFAULTS.replace)
const picked = computed(() => outdated.value.map((p) => p.kind).filter((k) => !left.value.has(k)))
const types = computed(() => rebuildSteps())
const needed = computed(() => rebuildSteps(picked.value))
const effects = computed(() =>
  rebuildEffects(types.value, { outdated: outdated.value, picked: picked.value, needed: needed.value }),
)
const kindOf = (type) => Object.keys(BLOCK_OF).find((k) => BLOCK_OF[k] === type) ?? null
const title = (type) => tOr(`workflowBuilder.block.${type}`, WORKFLOW_BLOCK_BY_ID.get(type)?.label ?? type)

function toggle(kind) {
  const next = new Set(left.value)
  if (!next.delete(kind)) next.add(kind)
  left.value = next
}

// The settings each step runs with, read once per set of steps.
const blocks = ref([])
watch(
  () => types.value.join('|'),
  async () => {
    const list = types.value
    const made = await rebuildBlocks(list)
    if (list.join('|') === types.value.join('|')) blocks.value = made
  },
  { immediate: true },
)
// "Quality: high · Geometric consistency: on". A label's "(0 = auto)" goes: a 0 reads as auto.
function settingsOf(type) {
  const block = blocks.value.find((b) => b.type === type)
  const spec = WORKFLOW_BLOCK_BY_ID.get(type)
  if (!block || !spec) return ''
  const fields = [...(spec.fields ?? []), ...(spec.advanced ?? [])]
  return rebuildFacts(type, block.settings)
    .map((key) => fields.find((f) => f.key === key))
    .filter(Boolean)
    .map((f) => {
      const value = block.settings[f.key]
      const shown = f.type === 'number' && !(value > 0) ? formatValue(null) : fieldValue(f, value)
      return `${fieldLabel(type, f).replace(/\s*\([^)]*\)$/, '')}: ${shown}`
    })
    .join(' · ')
}

const waitsForGeoref = computed(() => needed.value.includes('georeference'))
// What stops the run before it starts, as the builder's preflight words it.
const blocked = computed(() => {
  const run = blocks.value.filter((b) => needed.value.includes(b.type))
  const errors = workflowPreflight({ ...createWorkflow(''), blocks: run }, props.state).filter(
    (x) => x.level === 'error',
  )
  return errors.length ? tx(errors[0].message) : ''
})
const runReason = computed(() =>
  props.busy
    ? t('rebuild.busy')
    : !picked.value.length
      ? t(outdated.value.length ? 'rebuild.pick' : 'rebuild.none')
      : waitsForGeoref.value
        ? t('rebuild.georefFirst')
        : blocked.value || null,
)
const builderReason = computed(() =>
  props.busy
    ? t('rebuild.busy')
    : !picked.value.length
      ? t(outdated.value.length ? 'rebuild.pick' : 'rebuild.none')
      : null,
)
const request = () => ({
  kinds: [...picked.value],
  names: outdated.value.filter((p) => picked.value.includes(p.kind)).map((p) => p.name),
  replace: replace.value,
})
function run() {
  emit('run', request())
  emit('close')
}
</script>

<template>
  <ModalShell
    :title="t('rebuild.title')"
    :subtitle="outdated.length ? t('rebuild.subtitle', { n: outdated.length }) : ''"
    width="560px"
    @close="emit('close')"
  >
    <p class="intro">{{ t(outdated.length ? 'rebuild.intro' : 'rebuild.none') }}</p>

    <SettingsStep
      v-for="(type, i) in types"
      :key="type"
      :step="i + 1"
      :title="title(type)"
      :effect="effects[type]"
      :inactive="!needed.includes(type)"
      :data-step="type"
    >
      <label v-if="kindOf(type)" class="checkbox-row"
        ><input
          type="checkbox"
          class="checkbox"
          :checked="picked.includes(kindOf(type))"
          @change="toggle(kindOf(type))"
        />
        {{ t(`rebuild.field.kind.${kindOf(type)}`) }}</label
      >
      <button
        v-else-if="type === 'georeference' && needed.includes(type)"
        class="btn step-btn"
        :disabled="busy"
        :title="busy ? t('rebuild.busy') : null"
        @click="emit('georeference')"
      >
        {{ t('rebuild.georeference') }}
      </button>
      <p v-if="needed.includes(type) && settingsOf(type)" class="settings">
        {{ t('rebuild.settings', { list: settingsOf(type) }) }}
      </p>
    </SettingsStep>

    <SettingsField v-if="outdated.length">
      <label class="checkbox-row"
        ><input v-model="replace" type="checkbox" class="checkbox" />
        <FieldHelp op="rebuild-outdated" param="replace" :value="replace" :default-value="REBUILD_DEFAULTS.replace">{{
          t('rebuild.field.replace')
        }}</FieldHelp></label
      >
    </SettingsField>

    <template #footer>
      <button class="btn" :disabled="!!builderReason" :title="builderReason" @click="emit('open-builder', request())">
        {{ t('rebuild.openBuilder') }}
      </button>
      <span class="spacer" />
      <button class="btn" @click="emit('close')">{{ t('rebuild.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!runReason" :title="runReason" @click="run">
        {{ t('rebuild.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.intro,
.settings {
  font-size: 12px;
  color: var(--text-dim);
  margin: 0;
  line-height: 1.45;
}
.step-btn {
  align-self: flex-start;
}
.spacer {
  flex: 1;
}
</style>
