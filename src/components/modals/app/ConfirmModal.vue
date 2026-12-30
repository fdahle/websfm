<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup lang="ts">
import { ref } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t } from '../../../composables/useI18n.js'

// Generic confirmation dialog for destructive/irreversible actions. Driven by the
// caller: pass a title/message, listen for confirm/cancel. Cancel takes the initial
// focus (utils/modalFocus.js honours `autofocus`) — the safe default for a
// destructive action, checked by tests/browser/hardening.spec.js — so Enter on open
// cancels; Enter activates whichever button is focused. Esc, the backdrop and ×
// cancel. `danger` styles the confirm button red. `dontAsk` adds a "Don't ask
// again" checkbox; its state rides along on `confirm` (cancelling never stores it).
// `altLabel` adds a second answer between Cancel and confirm, for a choice of two
// (useConfirmations chooseDialog), emitted as `alt`.
defineProps({
  // Left empty: the catalogue's "Are you sure?", Confirm and Cancel.
  title: { type: String, default: '' },
  message: { type: String, default: '' },
  confirmLabel: { type: String, default: '' },
  cancelLabel: { type: String, default: '' },
  danger: { type: Boolean, default: false },
  dontAsk: { type: Boolean, default: false },
  altLabel: { type: String, default: '' },
})
const emit = defineEmits(['confirm', 'cancel', 'alt'])
const dontAskAgain = ref(false)
</script>

<template>
  <!-- `confirm-overlay` lands on the shell's root overlay (attribute fallthrough). -->
  <ModalShell class="confirm-overlay" :title="title || t('common.confirm.title')" width="380px" @close="emit('cancel')">
    <p class="message">{{ message }}</p>
    <label v-if="dontAsk" class="dont-ask">
      <input v-model="dontAskAgain" type="checkbox" />
      {{ t('common.confirm.dontAsk') }}
    </label>

    <template #footer>
      <button class="btn" autofocus @click="emit('cancel')">{{ cancelLabel || t('common.cancel') }}</button>
      <button v-if="altLabel" class="btn" @click="emit('alt')">{{ altLabel }}</button>
      <button class="btn" :class="danger ? 'btn-danger' : 'btn-primary'" @click="emit('confirm', dontAskAgain)">
        {{ confirmLabel || t('common.confirm.ok') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
/* Above the project picker (z 300), which asks through this dialog too; the
   shell's own overlay is z 200. Two classes outrank the shell's `.overlay`. */
.overlay.confirm-overlay {
  z-index: 350;
}
.message {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text);
}
.dont-ask {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-dim);
  cursor: pointer;
}
.btn-danger {
  background: #c0453a;
  border-color: #c0453a;
  color: #fff;
}
.btn-danger:hover {
  opacity: 0.88;
}
</style>
