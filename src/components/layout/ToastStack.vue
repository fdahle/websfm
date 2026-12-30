<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { toasts, clickToast } from '../../composables/useToasts.js'
import { t, tx } from '../../composables/useI18n.js'

// Renders the useToasts singleton. Mounted once, in App.vue.
</script>

<template>
  <Teleport to="body">
    <div class="toast-stack">
      <TransitionGroup name="toast">
        <div
          v-for="toast in toasts"
          :key="toast.id"
          class="toast"
          :class="toast.kind"
          role="status"
          :title="toast.action ? tx(toast.action) : t('toast.dismiss')"
          @click="clickToast(toast.id)"
        >
          <span class="toast-title">{{ tx(toast.title) }}</span>
          <span v-if="toast.detail" class="toast-detail">{{ tx(toast.detail) }}</span>
          <span v-if="toast.action" class="toast-action">{{ tx(toast.action) }}</span>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  right: 16px;
  bottom: 16px;
  /* Above modals (a copy can be triggered from one) and above the browser warning
     (9000), which sits in the same corner: a toast is short-lived and may be clicked. */
  z-index: 9100;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none; /* never blocks the viewport underneath */
}

.toast {
  pointer-events: auto;
  cursor: pointer;
  max-width: 380px;
  padding: 7px 12px;
  border-radius: 6px;
  border: 1px solid;
  background: var(--panel);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toast.success {
  border-color: #3f9e5a;
  background: color-mix(in srgb, #3f9e5a 16%, var(--panel));
}

/* A notice: neither a result nor a failure. */
.toast.info {
  border-color: var(--panel-border);
}

.toast.error {
  border-color: #c05252;
  background: color-mix(in srgb, #c05252 16%, var(--panel));
}

.toast-title {
  font-weight: 600;
  color: var(--text);
}

.toast-detail {
  font-family: ui-monospace, 'Cascadia Code', 'Fira Mono', monospace;
  font-size: 11px;
  color: var(--text-dim);
  /* A copied value can be long (a WKT string, a full coordinate triple) — clamp
     it rather than letting the toast grow across the viewport. */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* An error is a sentence, not a copied value: wrap it, up to three lines. */
.toast.error .toast-detail {
  font-family: inherit;
  white-space: normal;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

.toast-action {
  font-size: 11px;
  color: var(--accent);
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
</style>
