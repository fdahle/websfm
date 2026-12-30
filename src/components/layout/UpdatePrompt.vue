<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, watch } from 'vue'
import {
  updateReady,
  updateActive,
  updateStale,
  updateRequested,
  updateWaiting,
  updateDeployed,
  updateSignIn,
  reloadIntoUpdate,
  postponeUpdate,
  setUpdateBusy,
} from '../../composables/useAppUpdate.js'
import { t } from '../../composables/useI18n.js'
import { APP_VERSION, BUILD_ID, BUILD_SITE } from '../../utils/appBuild.js'

// "A new version is available": shown once a newly deployed service worker is
// installed and waiting. Reloading is disabled while work is in flight (the same
// condition that guards closing the tab), so an update never cuts a run short.
// When another tab already switched to the new version, this tab reloads by itself
// once its work has finished (composables/useAppUpdate.js), and says so.
// It also shows when version.json names a newer deploy than this tab (which build is
// where), or when that check met the site's sign-in instead (the dev site's sign-in
// expired, so the service worker could not see the update either).
const props = defineProps({
  busy: { type: Boolean, default: false },
  // What holds the tab (App.vue workInFlightReason): 'run' | 'workflow' | 'opening' | 'images' |
  // 'rasters' | 'saving' | 'saveFailed', or ''.
  busyReason: { type: String, default: '' },
})

// The tab's busy state drives the deferred reload, so report it even while hidden.
watch(
  () => props.busy,
  (busy) => setUpdateBusy(busy),
  { immediate: true },
)

// "… once <this>", for the reason the tab is busy (common.update.waitFor).
const WAIT_FOR = ['run', 'workflow', 'opening', 'images', 'rasters', 'saving', 'saveFailed']
const waitFor = computed(() =>
  t(`common.update.waitFor.${WAIT_FOR.includes(props.busyReason) ? props.busyReason : 'other'}`),
)
// A build as the badge beside the app's name shows it: "DEV 1a2b3c4", or "v1.2.0".
const buildLabel = (version, build) =>
  build ? t('about.badge.build', { id: build, site: BUILD_SITE ?? 'dev' }) : `v${version}`
// Only a newer deploy found by version.json, the normal update or not.
const versions = computed(() =>
  updateDeployed.value
    ? t('common.update.versions', {
        deployed: buildLabel(updateDeployed.value.version, updateDeployed.value.build),
        running: buildLabel(APP_VERSION, BUILD_ID),
      })
    : '',
)
// The check met a sign-in page, and no update is known by any other way.
const signInOnly = computed(
  () =>
    updateSignIn.value && !updateDeployed.value && !updateWaiting.value && !updateActive.value && !updateStale.value,
)
const title = computed(() => (signInOnly.value ? t('common.update.signInTitle') : t('common.update.title')))
const detail = computed(() => {
  const p = { waitFor: waitFor.value }
  if (signInOnly.value && !updateRequested.value)
    return props.busy ? t('common.update.signInBusy', p) : t('common.update.signIn')
  if (updateStale.value) return props.busy ? t('common.update.staleBusy', p) : t('common.update.stale')
  // Reload was pressed here: the new version is taking over this tab.
  if (updateRequested.value && updateActive.value)
    return props.busy ? t('common.update.switchingOnce', p) : t('common.update.switching')
  if (updateActive.value) return t('common.update.otherTab', p)
  if (updateRequested.value) return t('common.update.switching')
  return props.busy ? t('common.update.reloadOnce', p) : t('common.update.reloadTo')
})
</script>

<template>
  <!-- Teleported to <body> and exempt from the modal focus trap (utils/modalFocus.js):
       inside .app it would sit under modal overlays, the start-up project dialog
       among them, and could not be clicked. -->
  <Teleport to="body">
    <div v-if="updateReady" class="update-prompt" role="status" data-modal-exempt>
      <div class="up-text">
        <span class="up-title">{{ title }}</span>
        <span v-if="versions" class="up-detail">{{ versions }}</span>
        <span class="up-detail">{{ detail }}</span>
      </div>
      <div class="up-actions">
        <button v-if="!updateActive" class="up-later" @click="postponeUpdate">{{ t('common.update.later') }}</button>
        <button
          class="up-reload"
          :disabled="busy"
          :title="busy ? t('common.update.reloadTip', { waitFor }) : null"
          @click="reloadIntoUpdate"
        >
          {{ t('common.update.reload') }}
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.update-prompt {
  position: fixed;
  left: 16px;
  bottom: 16px;
  z-index: 3900; /* just below toasts */
  max-width: 360px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  padding: 10px 12px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-left: 3px solid var(--accent);
  border-radius: 6px;
  color: var(--text);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  font-size: 12px;
}
.up-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1 1 200px;
  min-width: 0;
}
.up-title {
  font-weight: 600;
}
.up-detail {
  color: var(--text-dim);
}
.up-actions {
  display: flex;
  gap: 6px;
  margin-left: auto;
}
.update-prompt button {
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}
.up-later {
  background: none;
  border: 1px solid var(--panel-border);
  color: var(--text);
}
.up-later:hover {
  background: var(--hover-bg);
}
.up-reload {
  background: var(--accent);
  border: 1px solid var(--accent);
  color: #fff;
}
.up-reload:hover:not(:disabled) {
  background: var(--accent-hover);
}
.up-reload:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
