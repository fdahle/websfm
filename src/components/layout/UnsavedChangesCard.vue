<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import {
  discardAllPersistenceFailures,
  pendingPersistence,
  persistenceFailures,
  retryPersistence,
} from '../../utils/persistence.js'
import { isStorageFull } from '../../utils/opfs.js'
import { clearStorageFullDecline } from '../../utils/storageFull.js'
import { isFolderProject } from '../../core/io/folderProject.js'
import { useProjectsStore } from '../../stores/useProjectsStore.js'
import { confirmDialog } from '../../composables/useConfirmations.js'
import { t } from '../../composables/useI18n.js'

// Saves that failed (utils/persistence.js), until they succeed or are dismissed. A
// full browser storage says so and offers the way out — a folder on disk, where the
// saves are retried (useProjectLifecycle moveCurrentProjectToFolder ▸ reopenMoved) —
// or, without folders (Firefox, Safari), what frees space. A save that cannot
// succeed (its file is gone) would otherwise keep the card up for good: Dismiss.
const props = defineProps({
  // () => the move (useProjectLifecycle moveCurrentProjectToFolder).
  moveToFolder: { type: Function, required: true },
  // () => opens Project settings, where recomputable data can be cleared.
  openProjectSettings: { type: Function, required: true },
})

const projects = useProjectsStore()
const { currentProject, folderSupported } = storeToRefs(projects)

const full = computed(() => persistenceFailures.value.some((f) => isStorageFull(f.error)))
const canMove = computed(() => full.value && folderSupported.value && !isFolderProject(currentProject.value))
const count = computed(() => persistenceFailures.value.length)

function move() {
  clearStorageFullDecline()
  props.moveToFolder()
}

async function dismiss() {
  const ok = await confirmDialog({
    title: t('common.unsaved.dismissTitle'),
    message: t('common.unsaved.dismissMessage', { n: count.value }),
    confirmLabel: t('common.dismiss'),
  })
  if (ok) discardAllPersistenceFailures()
}
</script>

<template>
  <div v-if="count" role="alert" class="persistence-error">
    <template v-if="full">
      <span class="persistence-title">{{ t('common.unsaved.fullTitle') }}</span>
      <span class="persistence-detail">
        {{ t('common.unsaved.notSaved', { n: count }) }}
        <template v-if="canMove">{{ t('common.unsaved.moveHint') }}</template>
        <template v-else-if="!isFolderProject(currentProject)">{{ t('common.unsaved.freeHint') }}</template>
        <template v-else>{{ t('common.unsaved.diskFull') }}</template>
      </span>
    </template>
    <template v-else>
      <span class="persistence-title">{{ t('common.unsaved.title') }}</span>
      <span class="persistence-detail">{{
        persistenceFailures[0].error?.message || t('common.unsaved.writeFailed')
      }}</span>
    </template>
    <div class="persistence-actions">
      <button
        v-if="canMove"
        class="btn btn-primary"
        :disabled="pendingPersistence > 0"
        :title="pendingPersistence > 0 ? t('common.unsaved.waitSaves') : null"
        @click="move"
      >
        {{ t('common.unsaved.move') }}
      </button>
      <button v-else-if="full && !isFolderProject(currentProject)" class="btn" @click="openProjectSettings">
        {{ t('common.unsaved.projectSettings') }}
      </button>
      <button
        class="btn"
        :disabled="pendingPersistence > 0"
        :title="pendingPersistence > 0 ? t('common.unsaved.waitSaves') : null"
        @click="retryPersistence().catch(() => {})"
      >
        {{ t('common.unsaved.retry') }}
      </button>
      <button class="btn" @click="dismiss">{{ t('common.dismiss') }}</button>
    </div>
  </div>
</template>

<style scoped>
/* Styled as an error toast (layout/ToastStack.vue), but it stays until the writes
   succeed, and sits bottom-left so the toasts on the right stay readable. */
.persistence-error {
  position: fixed;
  bottom: 16px;
  left: 16px;
  z-index: 500;
  max-width: 440px;
  padding: 9px 12px;
  border-radius: 6px;
  border: 1px solid #c05252;
  background: color-mix(in srgb, #c05252 16%, var(--panel));
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}
.persistence-title {
  font-weight: 600;
  color: var(--text);
}
.persistence-detail {
  color: var(--text-dim);
}
.persistence-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}
.persistence-actions .btn {
  font-size: 12px;
  padding: 3px 12px;
}
</style>
