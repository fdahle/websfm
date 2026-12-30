<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Consent + progress for the on-demand ONNX model download (useModelsStore).
// Opened automatically the first time a learned backend (SuperPoint / LightGlue /
// SAM2 Smart Select) needs weights that aren't cached yet. The user approves once
// per machine; the weights land in Cache Storage and this never reappears for them.
// A model websfm may not redistribute (registry.js, SuperPoint) is handed over
// instead: a direct upstream link plus a file picker / drop target, cached the same
// way. Supplying the last missing file continues the run with no second click.
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useModelsStore } from '../../../stores/useModelsStore.js'
import ModalShell from '../ui/ModalShell.vue'
import I18nText from '../../I18nText.vue'
import { useI18n } from '../../../composables/useI18n.js'
import { modelLabel } from '../../../core/models/registry.js'

const models = useModelsStore()
const { t, tx } = useI18n()
// A size in the user's language: whole megabytes from 100 MB, one decimal below.
const mb = (bytes) => t(bytes >= 1e8 ? 'modelDownload.mbWhole' : 'modelDownload.mbOne', { v: bytes / 1e6 })
const { request, downloading, progress, errorMsg, totalLoaded, suppliedAll } = storeToRefs(models)

const totalMB = computed(() => mb(request.value?.totalBytes ?? 0))

function pct(item) {
  const p = progress.value[item.id]
  if (!p || !p.total) return 0
  return Math.min(100, Math.round((p.loaded / p.total) * 100))
}
const overallPct = computed(() => {
  const { loaded, total } = totalLoaded.value
  return total ? Math.min(1, loaded / total) : 0
})

// While downloading the modal is not dismissable (closing would leave a half-
// written cache entry). Backdrop/Escape close maps to decline only pre-download.
function onClose() {
  if (!downloading.value) models.decline()
}

const anyDownload = computed(() => (request.value?.items ?? []).some((m) => !m.userSupplied))
const anySupplied = computed(() => (request.value?.items ?? []).some((m) => m.userSupplied))

function onPick(item, ev) {
  const file = ev.target.files?.[0]
  ev.target.value = ''
  if (file) models.provideModelFile(item.id, file)
}
// The drop must not reach the window-level import router (it would try to import
// the .onnx as project data), hence .stop on the handlers below.
function onDrop(item, ev) {
  const file = ev.dataTransfer?.files?.[0]
  if (file) models.provideModelFile(item.id, file)
}
</script>

<template>
  <ModalShell
    v-if="request"
    :title="t('modelDownload.title')"
    :aria-label="t('modelDownload.title')"
    :dismissible="!downloading"
    @close="onClose"
  >
    <p class="mdl-intro">
      {{ t('modelDownload.intro', { download: anyDownload ? 'yes' : 'no', size: totalMB }) }}
    </p>

    <ul class="mdl-list">
      <li v-for="item in request.items" :key="item.id" class="mdl-item">
        <div class="mdl-row">
          <span class="mdl-label">{{ tx(modelLabel(item.id)) }}</span>
          <span class="mdl-size">{{ mb(item.approxBytes) }}</span>
        </div>
        <div v-if="item.license" class="mdl-license">
          {{ t('modelDownload.license') }}
          <a v-if="item.licenseUrl" :href="item.licenseUrl" target="_blank" rel="noopener noreferrer">{{
            item.license
          }}</a>
          <template v-else>{{ item.license }}</template>
        </div>
        <div v-if="item.userSupplied" class="mdl-byo" @dragover.prevent.stop @drop.prevent.stop="onDrop(item, $event)">
          <p v-if="item.ready" class="mdl-ok">{{ t('modelDownload.received') }}</p>
          <template v-else>
            <p class="mdl-byo-text">{{ t(item.byo === 'terms' ? 'modelDownload.byoTerms' : 'modelDownload.byo') }}</p>
            <ol class="mdl-steps">
              <li>
                <I18nText k="modelDownload.stepDownload" :params="{ file: item.sourceFile }"
                  ><template #link="{ text }"
                    ><a :href="item.sourceUrl" target="_blank" rel="noopener noreferrer">{{ text }}</a></template
                  ></I18nText
                >
              </li>
              <li>
                <!-- The input is hidden, so the label takes the focus and opens it from the keyboard. -->
                <label
                  class="btn mdl-pick"
                  tabindex="0"
                  role="button"
                  @keydown.enter.prevent="$event.currentTarget.querySelector('input')?.click()"
                  @keydown.space.prevent="$event.currentTarget.querySelector('input')?.click()"
                >
                  {{ t('modelDownload.choose') }}
                  <input type="file" accept=".onnx" hidden @change="onPick(item, $event)" />
                </label>
                {{ t('modelDownload.orDrop') }}
              </li>
            </ol>
          </template>
          <p v-if="item.fileError" class="mdl-error">{{ tx(item.fileError) }}</p>
        </div>
        <div v-if="downloading && !item.userSupplied" class="mdl-bar">
          <div class="mdl-bar-fill" :style="{ width: pct(item) + '%' }" />
        </div>
      </li>
    </ul>

    <p v-if="downloading" class="mdl-overall">{{ t('modelDownload.progress', { v: overallPct }) }}</p>
    <p v-if="errorMsg" class="mdl-error">{{ tx(errorMsg) }}</p>

    <template #footer>
      <button v-if="!downloading" class="btn" @click="models.decline()">{{ t('common.cancel') }}</button>
      <button
        v-if="!downloading && anyDownload"
        class="btn btn-primary"
        :disabled="!suppliedAll"
        :title="suppliedAll ? '' : t('modelDownload.needsFile')"
        @click="models.approve()"
      >
        {{ t('modelDownload.download', { size: totalMB }) }}
      </button>
      <button
        v-else-if="!downloading && anySupplied"
        class="btn btn-primary"
        disabled
        :title="t('modelDownload.waitingTitle')"
      >
        {{ t('modelDownload.waiting') }}
      </button>
      <button v-else class="btn" disabled :title="t('modelDownload.downloadingTitle')">
        {{ t('modelDownload.downloading') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
/* Above ProgressModal's overlay (z-index 300, its own scoped style). A stage that
   raises this prompt mid-run — a per-image detect, Smart Select — must stay
   clickable rather than sit under the progress backdrop. This sheet loads after
   ModalShell's modal.css (this component imports it), so it wins on source order at
   equal specificity. */
.overlay {
  z-index: 400;
}

.mdl-intro {
  margin: 0 0 14px;
  line-height: 1.5;
}
.mdl-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.mdl-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mdl-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}
.mdl-label {
  font-size: 13px;
}
.mdl-size {
  font-size: 12px;
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}
.mdl-license {
  font-size: 11px;
  opacity: 0.6;
}
.mdl-bar {
  height: 6px;
  border-radius: 3px;
  background: var(--panel-border);
  overflow: hidden;
}
.mdl-bar-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.15s linear;
}
.mdl-overall {
  margin: 14px 0 0;
  font-size: 13px;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
}
.mdl-error {
  margin: 12px 0 0;
  color: var(--danger, #e05252);
  font-size: 13px;
}
.mdl-byo {
  border: 1px dashed var(--panel-border);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 12px;
}
.mdl-byo-text {
  margin: 0 0 6px;
  line-height: 1.45;
}
.mdl-steps {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  line-height: 1.45;
}
.mdl-pick {
  font-size: 12px;
  padding: 2px 8px;
  cursor: pointer;
}
.mdl-ok {
  margin: 0;
  color: var(--success, #3fa76a);
}
</style>
