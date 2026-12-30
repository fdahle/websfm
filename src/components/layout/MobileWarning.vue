<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useMobileWarning } from '../../composables/useMobileWarning.js'
import { useI18n } from '../../composables/useI18n.js'
import I18nText from '../I18nText.vue'

// Blocking, up-front acknowledgement on phones/tablets. Deliberately NOT built on
// ModalShell: that shell closes on Escape and on a backdrop click, and this gate must
// be dismissed only by the explicit "I understand" button — an accidental tap outside
// would defeat the point. It also sits above every other layer (including the
// BrowserWarning toast at 9000), because it is the first thing the user should read.
// Detection + the persisted flag live in the shared composable so the
// Settings ▸ Display toggle stays in sync.
const { shouldWarn, acknowledge } = useMobileWarning()
const { t } = useI18n()
</script>

<template>
  <div v-if="shouldWarn" class="mobile-gate" role="alertdialog" aria-modal="true" aria-labelledby="mobile-gate-title">
    <div class="mg-panel">
      <div class="mg-icon">📱</div>
      <h2 id="mobile-gate-title" class="mg-title">{{ t('common.mobileWarning.title') }}</h2>
      <p class="mg-text">{{ t('common.mobileWarning.what') }}</p>
      <p class="mg-text"><I18nText k="common.mobileWarning.risk" /></p>
      <p class="mg-text">{{ t('common.mobileWarning.advice') }}</p>
      <button class="btn btn-primary mg-ok" type="button" autofocus @click="acknowledge">
        {{ t('common.mobileWarning.ok') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.mobile-gate {
  position: fixed;
  inset: 0;
  z-index: 9500;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  padding: 16px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.mg-panel {
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-top: 3px solid #e0a000;
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
  color: var(--text);
  width: 420px;
  max-width: 100%;
  /* Centred by auto margins, not align-items: a panel taller than the screen
     then scrolls from its top instead of losing it above the fold. */
  margin: auto;
  padding: 20px;
  text-align: center;
}
.mg-icon {
  font-size: 30px;
  line-height: 1;
}
.mg-title {
  margin: 10px 0 12px;
  font-size: 17px;
  font-weight: 600;
}
.mg-text {
  margin: 0 0 10px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-dim);
  text-align: left;
}
.mg-ok {
  margin-top: 6px;
  width: 100%;
  padding: 11px 14px;
  font-size: 14px;
}
</style>
