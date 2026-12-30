<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, reactive, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t, tx } from '../../../composables/useI18n.js'

const props = defineProps({ session: { type: Object, required: true } })
const emit = defineEmits(['close', 'run'])
const db = computed(() => props.session.database)
const title = computed(() =>
  props.session.format
    ? t('importSfm.interop.title', { format: props.session.format })
    : t('importSfm.interop.titleAny'),
)
const ready = computed(() => props.session.status === 'ready')
// What the file holds decides the defaults. The dialog opens while the file is still
// being read, so they are set again once it is (they were all off before).
const defaults = (session) => ({
  images: false,
  calibration: !!session.database,
  features: !!session.database?.hasKeypoints,
  descriptors: !!session.database?.hasDescriptors,
  matches: !!session.database?.hasVerifiedMatches,
  matchSource: session.database?.hasVerifiedMatches ? 'verified' : 'raw',
  replaceMatches: false,
  modelIds:
    session.models
      ?.filter((m) => m.complete)
      .slice(0, 1)
      .map((m) => m.externalId) ?? [],
})
const options = reactive(defaults(props.session))
let defaultsSet = ready.value
watch(ready, (now) => {
  if (now && !defaultsSet) {
    defaultsSet = true
    Object.assign(options, defaults(props.session))
  }
})
const canImport = computed(
  () =>
    ready.value &&
    (options.images || options.calibration || options.features || options.matches || options.modelIds.length),
)
const I = (key, params) => t(`importSfm.interop.${key}`, params)
// Why the descriptors cannot be imported, or null.
const descriptorsReason = computed(() =>
  !options.features ? I('descriptorsNeedKeypoints') : !db.value?.hasDescriptors ? I('noDescriptors') : null,
)
const importReason = computed(() =>
  canImport.value ? null : !ready.value ? t('importSfm.interop.stillReading') : t('importSfm.interop.chooseSomething'),
)
</script>

<template>
  <ModalShell :title="title" @close="emit('close')">
    <div v-if="session.status === 'inspecting'" class="notice">{{ I('inspecting', { name: session.sourceName }) }}</div>
    <div v-else-if="session.status === 'error'" class="notice error">{{ tx(session.error) }}</div>
    <template v-else>
      <div class="source-head">
        <div>
          <strong>{{ session.format }}</strong><span>{{ session.sourceName }}</span>
        </div>
        <span v-if="db">{{ I('databaseSize', { mb: db.bytes / 1048576 }) }}</span>
      </div>

      <div class="stats">
        <div>
          <strong>{{ session.counts.externalImages }}</strong><span>{{
            I(db ? 'stat.databaseImages' : 'stat.sourceCameras')
          }}</span>
        </div>
        <div>
          <strong>{{ session.counts.matchedImages }}</strong><span>{{ I('stat.matched') }}</span>
        </div>
        <div>
          <strong>{{ session.counts.bundledImages }}</strong><span>{{ I('stat.bundled') }}</span>
        </div>
        <div>
          <strong>{{ session.models.length }}</strong><span>{{ I('stat.models') }}</span>
        </div>
      </div>

      <p v-if="db && !session.models.length" class="hint">
        {{ I('noModels') }}
      </p>
      <ul v-if="session.warnings.length" class="warnings">
        <li v-for="(warning, i) in session.warnings" :key="i">{{ tx(warning) }}</li>
      </ul>
      <p v-if="session.error" class="notice error">{{ tx(session.error) }}</p>

      <fieldset v-if="db">
        <legend>{{ I('database') }}</legend>
        <label
          ><input v-model="options.calibration" type="checkbox" />
          {{ I('calibration', { n: db.cameras.length }) }}</label
        >
        <label
          ><input v-model="options.features" type="checkbox" /> {{ I('keypoints', { n: db.features.length }) }}</label
        >
        <label :title="descriptorsReason" :class="{ disabled: !options.features || !db.hasDescriptors }"
          ><input
            v-model="options.descriptors"
            type="checkbox"
            :disabled="!options.features || !db.hasDescriptors"
            :title="descriptorsReason"
          />
          {{ I('descriptors') }}</label
        >
        <label :title="options.features ? null : I('matchesNeedKeypoints')" :class="{ disabled: !options.features }"
          ><input
            v-model="options.matches"
            type="checkbox"
            :disabled="!options.features"
            :title="options.features ? null : I('matchesNeedKeypoints')"
          />
          {{ I('matches') }}</label
        >
        <div v-if="options.matches" class="inline-options">
          <label :title="db.hasVerifiedMatches ? null : I('noVerified')"
            ><input
              v-model="options.matchSource"
              type="radio"
              value="verified"
              :disabled="!db.hasVerifiedMatches"
              :title="db.hasVerifiedMatches ? null : I('noVerified')"
            />
            {{ I('verified') }}</label
          >
          <label :title="db.hasRawMatches ? null : I('noRaw')"
            ><input
              v-model="options.matchSource"
              type="radio"
              value="raw"
              :disabled="!db.hasRawMatches"
              :title="db.hasRawMatches ? null : I('noRaw')"
            />
            {{ I('raw') }}</label
          >
          <label><input v-model="options.replaceMatches" type="checkbox" /> {{ I('replace') }}</label>
        </div>
      </fieldset>

      <fieldset v-if="session.bundledImages.length">
        <legend>{{ I('images') }}</legend>
        <label
          ><input v-model="options.images" type="checkbox" />
          {{ I('importImages', { n: session.bundledImages.length }) }}</label
        >
      </fieldset>

      <fieldset v-if="session.models.length">
        <legend>{{ I('models') }}</legend>
        <label
          :title="model.complete ? null : I('incompleteTip')"
          v-for="model in session.models"
          :key="model.externalId"
          :class="{ disabled: !model.complete }"
        >
          <input
            v-model="options.modelIds"
            type="checkbox"
            :value="model.externalId"
            :disabled="!model.complete"
            :title="model.complete ? null : I('incompleteTip')"
          />
          {{ I('model', { name: model.name, cameras: model.registeredImages, points: model.pointCount }) }}
          <span v-if="!model.complete">{{ I('incomplete') }}</span>
        </label>
      </fieldset>
    </template>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!canImport"
        :title="importReason"
        @click="emit('run', { ...options, modelIds: [...options.modelIds] })"
      >
        {{ I(session.status === 'importing' ? 'importing' : 'run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.source-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 14px;
}
.source-head div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.source-head span,
.hint {
  color: var(--text-dim);
  font-size: 12px;
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-bottom: 14px;
}
.stats div {
  padding: 9px;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  display: flex;
  flex-direction: column;
}
.stats strong {
  font-size: 17px;
}
.stats span {
  color: var(--text-dim);
  font-size: 11px;
}
fieldset {
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  margin: 12px 0 0;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
legend {
  color: var(--text-dim);
  font-size: 12px;
  padding: 0 5px;
}
label {
  font-size: 13px;
}
.disabled {
  opacity: 0.5;
}
.inline-options {
  margin-left: 23px;
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}
.warnings {
  margin: 8px 0;
  padding-left: 20px;
  color: var(--warning, #b87800);
  font-size: 12px;
}
.notice {
  padding: 18px 4px;
}
.error {
  color: var(--danger, #c33);
}
</style>
