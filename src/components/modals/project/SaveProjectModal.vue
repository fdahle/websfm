<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Export project file — the only choice is whether to carry the recomputable-but-
// expensive data (transcoded image blobs, depth maps, DEM/ortho products). The live
// sizes are shown because that is the only number that makes the trade-off decidable.
// There is no size ceiling (ZIP64 past 4 GB, utils/zip.js); a browser without a save
// dialog assembles the file before it downloads, which the dialog says.
import { ref, computed, onMounted } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import WarnBox from '../ui/WarnBox.vue'
import * as opfs from '../../../utils/opfs.js'
import { ARCHIVE_DERIVED_DIRS, shouldArchivePath } from '../../../core/io/projectArchive.js'
import I18nText from '../../I18nText.vue'
import { useI18n, fmtBytes } from '../../../composables/useI18n.js'

const props = defineProps({
  projectId: { type: String, required: true },
  projectName: { type: String, default: 'Project' },
})
const emit = defineEmits(['close', 'run'])
const { t } = useI18n()

const includeDerived = ref(true)
const sizes = ref(null) // { all, derived } bytes, or null while measuring

onMounted(async () => {
  let all = 0
  let derived = 0
  for await (const { relPath, file } of opfs.walkProjectFiles(props.projectId)) {
    if (!shouldArchivePath(relPath)) continue
    all += file.size
    if (ARCHIVE_DERIVED_DIRS.includes(relPath.split('/')[0])) derived += file.size
  }
  sizes.value = { all, derived }
})

const estimate = computed(() => {
  if (!sizes.value) return null
  return includeDerived.value ? sizes.value.all : sizes.value.all - sizes.value.derived
})
// Firefox and Safari: no save dialog, so the file is gathered before it downloads.
const buffered = typeof window === 'undefined' || !window.showSaveFilePicker
// Past this, a gathered file is worth a word of warning: it needs that much room
// while it is put together (utils/projectFile.js openArchiveSink).
const BUFFERED_WARN_BYTES = 2 * 1024 ** 3
</script>

<template>
  <ModalShell :title="t('dialog.saveProject.title')" @close="emit('close')">
    <p class="intro"><I18nText k="dialog.saveProject.intro" /></p>

    <SettingsField :hint="t('dialog.saveProject.derivedHint')">
      <label class="check-row">
        <input v-model="includeDerived" type="checkbox" />
        <span>{{ t('dialog.saveProject.derived') }}</span>
      </label>
    </SettingsField>

    <div class="size-row">
      <span v-if="!sizes" class="dim">{{ t('dialog.saveProject.measuring') }}</span>
      <template v-else>
        <span><I18nText k="dialog.saveProject.size" :params="{ size: fmtBytes(estimate) }" /></span>
        <span v-if="sizes.derived" class="dim">
          {{ t('dialog.saveProject.derivedSize', { size: fmtBytes(sizes.derived) }) }}
        </span>
      </template>
    </div>

    <WarnBox v-if="buffered && estimate > BUFFERED_WARN_BYTES">{{ t('dialog.saveProject.buffered') }}</WarnBox>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!sizes"
        :title="sizes ? null : t('dialog.saveProject.stillMeasuring')"
        @click="emit('run', { includeDerived })"
      >
        {{ t('dialog.saveProject.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.intro {
  margin: 0 0 16px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-dim);
}
.check-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  cursor: pointer;
}
.size-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  margin-top: 4px;
}
.dim {
  color: var(--text-dim);
}
</style>
