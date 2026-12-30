<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// A folder-backed project can only be read once the browser has granted this
// site read/write access to that directory — and `requestPermission` is rejected
// unless it comes from a user gesture. So the reconnect is a BUTTON, never an
// automatic retry: this dialog exists to supply that gesture.
//
// Chromium remembers the grant for sites the user returns to, so in practice
// this appears rarely — mostly after a long absence, or when the folder moved.
import ModalShell from '../ui/ModalShell.vue'
import WarnBox from '../ui/WarnBox.vue'
import I18nText from '../../I18nText.vue'
import { t, tx } from '../../../composables/useI18n.js'

defineProps({
  projectName: { type: String, default: '' },
  folderName: { type: String, default: '' },
  // 'prompt' | 'denied' → reconnect is possible; 'repick' → the handle is gone.
  mode: { type: String, default: 'prompt' },
  // Why the last try failed: a message (core/i18n/msg.js) or text.
  error: { type: [String, Object], default: '' },
})
const emit = defineEmits(['connect', 'repick', 'cancel'])
</script>

<template>
  <ModalShell
    :title="t(mode === 'repick' ? 'dialog.folderReconnect.titleFind' : 'dialog.folderReconnect.titleReconnect')"
    @close="emit('cancel')"
  >
    <p class="message">
      <I18nText
        :k="folderName ? 'dialog.folderReconnect.keepsNamed' : 'dialog.folderReconnect.keeps'"
        :params="{ project: projectName || t('dialog.folderReconnect.thisProject'), folder: folderName }"
      />
      {{ t(mode === 'repick' ? 'dialog.folderReconnect.gone' : 'dialog.folderReconnect.permission') }}
    </p>

    <WarnBox v-if="error">{{ tx(error) }}</WarnBox>

    <template #footer>
      <button class="btn" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button class="btn" @click="emit('repick')">{{ t('dialog.folderReconnect.choose') }}</button>
      <button v-if="mode !== 'repick'" class="btn btn-primary" @click="emit('connect')">
        {{ t('dialog.folderReconnect.connect') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.message {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
}
code {
  font-size: 12px;
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--hover-bg);
}
</style>
