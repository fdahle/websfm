<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Hardware / capability / storage diagnostics. Split out of the About modal
// (which is now identity + acknowledgments + licenses) because this is a
// different job: what you point a user at when debugging "what GPU / is SIMD on
// / how much OPFS is left". Copy for bug report puts the same facts on the
// clipboard as a few lines of text (core/systemSummary.js), for the user to paste
// into an issue themselves.
import { ref, onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import * as opfs from '../../../utils/opfs.js'
import ModalShell from '../ui/ModalShell.vue'
import { collectSystemInfo } from '../../../utils/systemInfo.js'
import { systemSummaryText } from '../../../core/systemSummary.js'
import { copyToClipboard } from '../../../composables/useToasts.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { t, fmtBytes } from '../../../composables/useI18n.js'

const emit = defineEmits(['close'])
const { currentProject } = storeToRefs(useProjectsStore())

const gpu = ref(t('systemInfo.detecting'))
const cores = ref(navigator.hardwareConcurrency || t('systemInfo.unknown'))
const memory = ref(
  navigator.deviceMemory ? t('systemInfo.memoryGb', { gb: navigator.deviceMemory }) : t('systemInfo.unknown'),
)
const browserLine = ref(t('systemInfo.detecting'))
const webgl2 = ref(false)
const webgpu = ref(false)
const wasmSimd = ref(false)
// What WebSfM needs from the browser, and what a missing piece costs (core/browserSupport.js).
const support = ref([])

const opfsAvailable = ref(false)
const opfsDurable = ref(false)
const opfsUsed = ref(null)
const opfsQuota = ref(null)
const info = ref(null)

onMounted(async () => {
  const i = await collectSystemInfo({ project: currentProject.value })
  info.value = i
  gpu.value = i.gpu || t('systemInfo.unknown')
  browserLine.value = t('systemInfo.browserOn', { browser: i.browser, os: i.os })
  webgl2.value = !!i.webgl2
  webgpu.value = !!i.webgpu
  wasmSimd.value = !!i.simd
  support.value = i.support
  opfsAvailable.value = await opfs.isAvailable()
  opfsDurable.value = !!i.storage.durable
  opfsUsed.value = i.storage.used ?? null
  opfsQuota.value = i.storage.quota ?? null
})

const copySummary = () => info.value && copyToClipboard(systemSummaryText(info.value), 'summary')
</script>

<template>
  <ModalShell :title="t('systemInfo.title')" :aria-label="t('systemInfo.title')" @close="emit('close')">
    <div class="section-label">{{ t('systemInfo.section.system') }}</div>
    <div class="info-grid">
      <span class="info-key">{{ t('systemInfo.key.browser') }}</span>
      <span class="info-val">{{ browserLine }}</span>

      <span class="info-key">{{ t('systemInfo.key.gpu') }}</span>
      <span class="info-val gpu-val">{{ gpu }}</span>

      <span class="info-key">{{ t('systemInfo.key.cores') }}</span>
      <span class="info-val">{{ cores }}</span>

      <span class="info-key">{{ t('systemInfo.key.memory') }}</span>
      <span class="info-val">{{ memory }}</span>

      <span class="info-key">{{ t('systemInfo.key.webgl2') }}</span>
      <span class="info-val" :class="webgl2 ? 'ok' : 'warn'">{{
        webgl2 ? t('systemInfo.supported') : t('systemInfo.notSupported')
      }}</span>

      <span class="info-key">{{ t('systemInfo.key.webgpu') }}</span>
      <span class="info-val" :class="webgpu ? 'ok' : 'warn'">{{
        webgpu ? t('systemInfo.available') : t('systemInfo.notAvailable')
      }}</span>

      <span class="info-key">{{ t('systemInfo.key.simd') }}</span>
      <span class="info-val" :class="wasmSimd ? 'ok' : 'warn'">{{
        wasmSimd ? t('systemInfo.supported') : t('systemInfo.notSupported')
      }}</span>
    </div>

    <div class="section-divider" />

    <div class="section-label">{{ t('systemInfo.section.storage') }}</div>
    <div class="info-grid">
      <span class="info-key">{{ t('systemInfo.key.opfs') }}</span>
      <span class="info-val" :class="opfsAvailable ? 'ok' : 'warn'">
        {{ opfsAvailable ? t('systemInfo.available') : t('systemInfo.notAvailable') }}
      </span>

      <template v-if="opfsAvailable">
        <span class="info-key">{{ t('systemInfo.key.durable') }}</span>
        <span class="info-val" :class="opfsDurable ? 'ok' : 'warn'">
          {{ opfsDurable ? t('systemInfo.granted') : t('systemInfo.notGranted') }}
        </span>

        <span class="info-key">{{ t('systemInfo.key.used') }}</span>
        <span class="info-val">{{ fmtBytes(opfsUsed) }}</span>

        <span class="info-key">{{ t('systemInfo.key.quota') }}</span>
        <span class="info-val">{{ fmtBytes(opfsQuota) }}</span>
      </template>
    </div>

    <div class="section-divider" />

    <div class="section-label">{{ t('systemInfo.section.support') }}</div>
    <div class="support-list">
      <div v-for="f in support" :key="f.id" class="support-row">
        <span class="info-key">{{ t(`systemInfo.feature.${f.id}.label`) }}</span>
        <span class="info-val" :class="f.ok ? 'ok' : 'warn'">{{
          f.ok ? t('systemInfo.yes') : t('systemInfo.no')
        }}</span>
        <span v-if="!f.ok" class="support-without">{{ t(`systemInfo.feature.${f.id}.without`) }}</span>
      </div>
    </div>

    <template #footer>
      <button
        class="btn"
        :disabled="!info"
        :title="info ? t('systemInfo.copyTitle') : t('systemInfo.wait')"
        @click="copySummary"
      >
        {{ t('systemInfo.copy') }}
      </button>
      <button class="btn" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.section-divider {
  border: none;
  border-top: 1px solid var(--panel-border);
  margin: 14px 0;
}
.support-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.support-row {
  display: grid;
  grid-template-columns: 1fr auto;
  column-gap: 12px;
}
.support-without {
  grid-column: 1 / -1;
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.4;
}
.section-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-dim);
  margin-bottom: 10px;
}
.info-grid {
  display: grid;
  grid-template-columns: 120px 1fr;
  row-gap: 8px;
  align-items: start;
}
.info-key {
  font-size: 12px;
  color: var(--text-dim);
}
.info-val {
  font-size: 12px;
  color: var(--text);
}
.gpu-val {
  word-break: break-word;
  font-size: 11px;
}
.ok {
  color: var(--tone-good);
}
.warn {
  color: #e8a820;
}
</style>
