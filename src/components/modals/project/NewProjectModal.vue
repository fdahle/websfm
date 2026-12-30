<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref } from 'vue'
import CrsPicker from '../../controls/CrsPicker.vue'
import Icon from '../../Icon.vue'
import ModalShell from '../ui/ModalShell.vue'
import I18nText from '../../I18nText.vue'
import { t, txError, fmtBytes } from '../../../composables/useI18n.js'
import { FOLDER_BROWSERS, folderStorageSupported } from '../../../core/io/folderProject.js'
import { takeNewProjectDraft } from '../../../composables/newProjectDraft.js'
import { EXAMPLES } from '../../../core/examples.js'

defineProps({
  canCancel: { type: Boolean, default: true },
})

const emit = defineEmits(['create', 'cancel', 'example'])

// The first example is offered as a way in for someone without photos of their own.
const [exampleId, example] = Object.entries(EXAMPLES)[0]

// Defaults, or — when this mount is the reopen after a failed create — what the
// user submitted then (composables/newProjectDraft.js), folder choice included.
const initial = takeNewProjectDraft({
  name: t('newProject.defaultName'),
  sceneType: 'aerial',
  crs: 'EPSG:4326',
  dirHandle: null,
})
const name = ref(initial.name)
const sceneType = ref(initial.sceneType)
const crs = ref(initial.crs)

// Storage backend. OPFS ('browser') is the default everywhere; the folder option
// needs showDirectoryPicker, which is Chromium-only. Elsewhere its card is shown
// disabled and says what it needs, so the choice exists in every browser.
const canUseFolder = folderStorageSupported()
const storage = ref(canUseFolder && initial.dirHandle ? 'folder' : 'browser')
// Picked here rather than at submit time: the directory picker itself needs a
// user gesture, and it is also the only way to show *which* folder was chosen.
const folderHandle = ref(canUseFolder ? initial.dirHandle : null)
const folderError = ref('')

async function pickFolder() {
  folderError.value = ''
  try {
    folderHandle.value = await window.showDirectoryPicker({ mode: 'readwrite' })
    storage.value = 'folder'
  } catch (err) {
    if (err?.name !== 'AbortError') folderError.value = txError(err)
  }
}

function submit() {
  const n = name.value.trim()
  if (!n) return
  if (storage.value === 'folder' && !folderHandle.value) {
    folderError.value = t('newProject.folder.chooseFirst')
    return
  }
  // Object-capture projects have no geographic CRS (scale is set manually).
  const crsValue = sceneType.value === 'object' ? null : crs.value
  emit('create', {
    name: n,
    sceneType: sceneType.value,
    crs: crsValue,
    dirHandle: storage.value === 'folder' ? folderHandle.value : null,
  })
}
</script>

<template>
  <!-- Not cancellable (no project to go back to): backdrop, Escape and × do nothing. -->
  <ModalShell
    class="new-project"
    :title="t('newProject.title')"
    width="460px"
    :dismissible="canCancel"
    @close="emit('cancel')"
  >
    <div class="form">
      <label class="field-label">{{ t('newProject.name') }}</label>
      <input
        v-model="name"
        class="name-input"
        type="text"
        :placeholder="t('newProject.defaultName')"
        maxlength="80"
        autofocus
        @keydown.enter="submit"
      />

      <label class="field-label" style="margin-top: 20px">{{ t('newProject.sceneType') }}</label>
      <div class="scene-cards">
        <button class="scene-card" :class="{ active: sceneType === 'aerial' }" @click="sceneType = 'aerial'">
          <span class="scene-icon"><Icon name="plane" /></span>
          <span class="scene-name">{{ t('newProject.aerial.name') }}</span>
          <span class="scene-desc">{{ t('newProject.aerial.desc') }}</span>
        </button>
        <button class="scene-card" :class="{ active: sceneType === 'object' }" @click="sceneType = 'object'">
          <span class="scene-icon"><Icon name="cube" /></span>
          <span class="scene-name">{{ t('newProject.object.name') }}</span>
          <span class="scene-desc">{{ t('newProject.object.desc') }}</span>
        </button>
      </div>

      <label class="field-label" style="margin-top: 20px">{{ t('newProject.storage') }}</label>
      <div class="scene-cards">
        <button class="scene-card" :class="{ active: storage === 'browser' }" @click="storage = 'browser'">
          <span class="scene-icon"><Icon name="browser" /></span>
          <span class="scene-name">{{ t('newProject.browser.name') }}</span>
          <span class="scene-desc"><I18nText k="newProject.browser.desc" /></span>
        </button>
        <button
          class="scene-card"
          :class="{ active: storage === 'folder' }"
          :disabled="!canUseFolder"
          :title="canUseFolder ? undefined : t('newProject.folder.needs', { browsers: FOLDER_BROWSERS })"
          @click="pickFolder"
        >
          <span class="scene-icon"><Icon name="folder" /></span>
          <span class="scene-name">{{ t('newProject.folder.name') }}</span>
          <span class="scene-desc">
            <I18nText v-if="folderHandle" k="newProject.folder.chosen" :params="{ name: folderHandle.name }" />
            <template v-else>{{ t('newProject.folder.desc') }}</template>
            <span v-if="!canUseFolder" class="scene-needs">{{
              t('newProject.folder.needsSentence', { browsers: FOLDER_BROWSERS })
            }}</span>
          </span>
        </button>
      </div>
      <span v-if="folderError" class="crs-hint error">{{ folderError }}</span>

      <label class="field-label" style="margin-top: 20px">{{ t('newProject.crs.label') }}</label>
      <CrsPicker
        v-model="crs"
        :disabled="sceneType === 'object'"
        :title="sceneType === 'object' ? t('newProject.crs.objectReason') : null"
      />
      <span class="crs-hint">{{
        sceneType === 'object' ? t('newProject.crs.objectHint') : t('newProject.crs.hint')
      }}</span>
    </div>

    <template #footer>
      <button
        type="button"
        class="example-link"
        :title="
          t('newProject.example.tip', {
            count: example.imageCount,
            credit: example.credit,
            license: example.license,
            size: fmtBytes(example.approxBytes),
          })
        "
        @click="emit('example', exampleId)"
      >
        {{ t('newProject.example.open') }}
      </button>
      <button v-if="canCancel" class="btn" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!name.trim()"
        :title="name.trim() ? null : t('newProject.nameFirst')"
        @click="submit"
      >
        {{ t('newProject.create') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
/* The CRS search list drops below the last field; the shell's scrolling body would
   clip it, so this body does not scroll (it never did — the dialog is short). */
.new-project :deep(.modal-body) {
  overflow: visible;
}

/* One column so the shell's 12px body gap does not apply; spacing below is the
   dialog's own (label margins). */
.form {
  display: flex;
  flex-direction: column;
}

/* The way in for someone without photos: left of the buttons, in the footer, so it
   never adds height to a dialog that already nearly fills a small window. */
.example-link {
  margin-right: auto;
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  font-size: 12px;
  color: var(--accent);
  cursor: pointer;
}

.example-link:hover {
  text-decoration: underline;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-dim);
  margin-bottom: 8px;
}

.name-input {
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 7px 10px;
  width: 100%;
  box-sizing: border-box;
  outline: none;
}

.name-input:focus {
  border-color: var(--accent);
}

/* The pair shares one row track set (icon / name / description) and each card
   is a `subgrid` over it, so the two headings sit on the same baseline even when
   one description wraps to more lines. Where subgrid is unsupported it degrades
   to plain auto rows, which the fixed-size icon box already keeps aligned. */
.scene-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: auto auto 1fr;
  gap: 10px;
}

.scene-card {
  display: grid;
  grid-row: span 3;
  grid-template-rows: subgrid;
  justify-items: start;
  gap: 8px;
  padding: 14px;
  background: var(--bg);
  border: 2px solid var(--panel-border);
  border-radius: 7px;
  cursor: pointer;
  text-align: left;
  font: inherit;
  color: var(--text);
  transition: border-color 0.1s;
}

.scene-card:hover:not(:disabled) {
  border-color: var(--text-dim);
}

.scene-card:disabled {
  cursor: default;
  color: var(--text-dim);
}

.scene-needs {
  display: block;
  margin-top: 4px;
  font-style: italic;
}

.scene-card.active {
  border-color: var(--accent);
  background: rgba(14, 99, 156, 0.1);
}

/* Fixed box, so every card's heading starts at the same y regardless of the
   glyph inside it (the old text icons each had their own size and baseline). */
.scene-icon {
  display: block;
  width: 22px;
  height: 22px;
  color: var(--text-dim);
}

.scene-card.active .scene-icon,
.scene-card:hover:not(:disabled) .scene-icon {
  color: var(--accent);
}

.scene-name {
  font-size: 13px;
  font-weight: 600;
}

.scene-desc {
  font-size: 11px;
  color: var(--text-dim);
  line-height: 1.4;
}

.crs-hint {
  display: block;
  margin-top: 7px;
  font-size: 11px;
  color: var(--text-dim);
  line-height: 1.4;
}

.crs-hint.error {
  color: #e55;
}

.scene-desc code {
  font-size: 10px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--hover-bg);
}
</style>
