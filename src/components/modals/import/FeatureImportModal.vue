<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, reactive } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t, tx } from '../../../composables/useI18n.js'
import { useFeatureImport } from '../../../composables/useFeatureImport.js'

// Import ▸ Keypoints or Matches: what the files hold, and what of it to import
// (composables/useFeatureImport.js).
const { featureImportSession: session, closeFeatureImport, commitFeatureImport } = useFeatureImport()
const s = computed(() => session.value)
const ready = computed(() => s.value?.status === 'ready')
const busy = computed(() => s.value?.status === 'importing')
const counts = computed(() => s.value?.counts ?? {})
const options = reactive({
  keypoints: true,
  matches: true,
  verify: true,
  replaceMatches: false,
})
// Matches on the files' own keypoints need those keypoints imported.
const matchesWithoutKeypoints = computed(() => counts.value.pairs - counts.value.ownPairs)
const matchesReason = computed(() =>
  !counts.value.pairs
    ? t('featureImport.reason.noMatches')
    : !options.keypoints && !matchesWithoutKeypoints.value
      ? t('featureImport.reason.needKeypoints')
      : null,
)
const keypointsReason = computed(() => (counts.value.keypointImages ? null : t('featureImport.reason.noKeypoints')))
const canImport = computed(
  () => ready.value && ((options.keypoints && !keypointsReason.value) || (options.matches && !matchesReason.value)),
)
const importReason = computed(() =>
  busy.value
    ? t('featureImport.reason.busy')
    : !ready.value
      ? t('featureImport.reason.reading')
      : canImport.value
        ? null
        : t('featureImport.reason.nothing'),
)
function run() {
  commitFeatureImport({
    keypoints: options.keypoints && !keypointsReason.value,
    matches: options.matches && !matchesReason.value,
    verify: options.verify,
    replaceMatches: options.replaceMatches,
  })
}
</script>

<template>
  <ModalShell v-if="s" :title="t('featureImport.title')" @close="closeFeatureImport">
    <div v-if="s.status === 'inspecting'" class="notice">
      {{ t('featureImport.reading', { name: s.sourceName }) }}
    </div>
    <div v-else-if="s.status === 'error' && !s.counts" class="notice error">{{ tx(s.error) }}</div>
    <template v-else>
      <div class="stats">
        <div>
          <strong>{{ t('featureImport.count', { n: counts.keypointImages }) }}</strong><span>{{
            t('featureImport.stat.keypointImages')
          }}</span>
        </div>
        <div>
          <strong>{{ t('featureImport.count', { n: counts.keypoints }) }}</strong><span>{{
            t('featureImport.stat.keypoints')
          }}</span>
        </div>
        <div>
          <strong>{{ t('featureImport.count', { n: counts.pairs }) }}</strong><span>{{
            t('featureImport.stat.pairs')
          }}</span>
        </div>
        <div>
          <strong>{{ t('featureImport.count', { n: counts.matches }) }}</strong><span>{{
            t('featureImport.stat.matches')
          }}</span>
        </div>
      </div>
      <ul v-if="s.warnings.length" class="warnings">
        <li v-for="(warning, i) in s.warnings" :key="i">{{ tx(warning) }}</li>
      </ul>
      <p v-if="s.error" class="notice error">{{ tx(s.error) }}</p>

      <fieldset>
        <legend>{{ t('featureImport.legend') }}</legend>
        <label :title="keypointsReason" :class="{ disabled: keypointsReason }"
          ><input v-model="options.keypoints" type="checkbox" :disabled="!!keypointsReason" :title="keypointsReason" />
          {{ t('featureImport.keypoints', { n: counts.keypointImages }) }}</label
        >
        <p v-if="options.keypoints && counts.replaced" class="hint indent">
          {{ t('featureImport.replaced', { n: counts.replaced }) }}
        </p>
        <p v-if="options.keypoints && !keypointsReason" class="hint indent">
          {{ t('featureImport.noDescriptors') }}
        </p>
        <label :title="matchesReason" :class="{ disabled: matchesReason }"
          ><input v-model="options.matches" type="checkbox" :disabled="!!matchesReason" :title="matchesReason" />
          {{ t('featureImport.matches', { n: counts.pairs }) }}</label
        >
        <p v-if="options.matches && counts.onExisting" class="hint indent">
          {{ t('featureImport.onExisting', { n: counts.onExisting }) }}
        </p>
        <div v-if="options.matches && !matchesReason" class="inline-options">
          <label :title="t('featureImport.verifyTitle')"
            ><input v-model="options.verify" type="checkbox" /> {{ t('featureImport.verify') }}</label
          >
          <label :title="t('featureImport.replaceTitle')"
            ><input v-model="options.replaceMatches" type="checkbox" /> {{ t('featureImport.replace') }}</label
          >
        </div>
        <p v-if="options.matches && !options.verify" class="hint indent">
          {{ t('featureImport.unverified') }}
        </p>
      </fieldset>
      <p v-if="busy && s.progress" class="hint">
        {{ t('featureImport.progress', { done: s.progress.done, total: s.progress.total }) }}
      </p>
    </template>

    <template #footer>
      <button
        class="btn"
        :disabled="busy"
        :title="busy ? t('featureImport.reason.busy') : null"
        @click="closeFeatureImport"
      >
        {{ t('common.cancel') }}
      </button>
      <button class="btn btn-primary" :disabled="!canImport || busy" :title="importReason" @click="run">
        {{ busy ? t('featureImport.importing') : t('featureImport.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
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
.stats span,
.hint {
  color: var(--text-dim);
  font-size: 12px;
}
.hint {
  margin: 0;
}
.indent {
  margin-left: 23px;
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
