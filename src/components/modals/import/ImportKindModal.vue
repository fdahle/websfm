<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import ModalShell from '../ui/ModalShell.vue'
import { useI18n } from '../../../composables/useI18n.js'

// Shown when a dropped file can't be classified automatically (typically a bare
// label + X/Y/Z list that is equally valid as GCPs or camera positions). The
// user picks how to interpret it; the choice opens the matching import modal.
defineProps({
  fileName: { type: String, default: 'file' },
})
const emit = defineEmits(['close', 'select'])

const { t } = useI18n()
// The kinds, each with its name and what it holds (dialog.importKind.<kind>, .desc.<kind>).
const KINDS = ['gcp', 'pose', 'sensor', 'fiducialObs', 'fiducialMarks', 'cloud']
</script>

<template>
  <ModalShell
    :title="t('dialog.importKind.title')"
    :aria-label="t('dialog.importKind.chooserLabel')"
    width="460px"
    @close="emit('close')"
  >
    <!-- One block child: the spacing below is the dialog's own margins, not the shell's gap. -->
    <div>
      <div class="filename">{{ fileName }}</div>
      <p class="intro">{{ t('dialog.importKind.intro') }}</p>

      <div class="choices">
        <button v-for="kind in KINDS" :key="kind" class="choice" @click="emit('select', kind)">
          <span class="choice-title">{{ t(`dialog.importKind.${kind}`) }}</span>
          <span class="choice-desc">{{ t(`dialog.importKind.desc.${kind}`) }}</span>
        </button>
      </div>
    </div>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.filename {
  font-size: 12px;
  color: var(--text-dim);
  margin-bottom: 10px;
  font-family: monospace;
}

.intro {
  font-size: 13px;
  color: var(--text-dim);
  margin: 0 0 14px;
}

.choices {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.choice {
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  padding: 11px 13px;
  cursor: pointer;
}
.choice:hover {
  border-color: var(--accent);
  background: var(--hover-bg);
}

.choice-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.choice-desc {
  font-size: 12px;
  color: var(--text-dim);
}
</style>
