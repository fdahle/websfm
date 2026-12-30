<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Debug ▸ Project Summary (PLAN-debug-summary). A compact, copy-pasteable digest of
// the whole project's reconstruction health — the same classified numbers the Quality
// Report hub shows, but small enough to paste into a chat/issue to answer "did this run
// succeed?" without wading through a multi-thousand-line log. Markdown for reading, JSON
// for precise parsing; the toggle lets the user choose. Read-only — computes once on
// open (async, for the GCP report) from useQualityReport().computeDigest.
import { ref, computed, onMounted } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { t } from '../../../composables/useI18n.js'
import FlagsNote from '../../layout/FlagsNote.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import { useQualityReport } from '../../../composables/useQualityReport.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { copyToClipboard } from '../../../composables/useToasts.js'
import { useLog } from '../../../composables/useLog.js'

const emit = defineEmits(['close'])

const report = useQualityReport()
const projects = useProjectsStore()
const { log } = useLog()

const format = ref('markdown')
const formatOptions = computed(() =>
  ['markdown', 'json'].map((id) => ({ id, label: t(`dialog.debugSummary.format.${id}`) })),
)

const loading = ref(true)
const error = ref(null)
const markdown = ref('')
const json = ref('')

const text = computed(() => (format.value === 'json' ? json.value : markdown.value))

onMounted(async () => {
  try {
    const name = projects.currentProjectName ?? 'untitled'
    const out = await report.computeDigest(name)
    markdown.value = out.markdown
    json.value = out.json
    // Also stream the digest into log.ndjson (debug level, so Save TXT excludes it by
    // default). A baseline run's digest then lives in the saved record next to the log
    // lines it summarises, instead of only in whatever the user remembered to copy.
    // One entry per line, because the log store is line-oriented.
    for (const line of out.markdown.split('\n')) log(line, 'debug', 'System')
  } catch (e) {
    error.value = e?.message || String(e)
  } finally {
    loading.value = false
  }
})

function copy() {
  copyToClipboard(
    text.value,
    t('dialog.debugSummary.copied', { format: t(`dialog.debugSummary.format.${format.value}`) }),
  )
}
</script>

<template>
  <ModalShell
    :title="t('dialog.debugSummary.title')"
    :aria-label="t('dialog.debugSummary.label')"
    @close="emit('close')"
  >
    <p class="lede">{{ t('dialog.debugSummary.lede') }}</p>
    <FlagsNote class="flags" />

    <div class="toolbar">
      <SegmentedControl v-model="format" :options="formatOptions" />
    </div>

    <div v-if="loading" class="state">{{ t('dialog.debugSummary.computing') }}</div>
    <div v-else-if="error" class="state err">{{ t('dialog.debugSummary.failed', { error }) }}</div>
    <pre v-else class="digest">{{ text }}</pre>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.close') }}</button>
      <button
        class="btn btn-primary"
        :disabled="loading || !!error"
        :title="
          loading ? t('dialog.debugSummary.stillCollecting') : error ? t('dialog.debugSummary.notCollected') : null
        "
        @click="copy"
      >
        {{ t('dialog.debugSummary.copy') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.lede {
  font-size: 12.5px;
  color: var(--text-dim);
  line-height: 1.55;
  margin: 0 0 14px;
}
.toolbar {
  margin-bottom: 12px;
}
.flags {
  margin-bottom: 12px;
}
.state {
  padding: 24px 0;
  text-align: center;
  color: var(--text-dim);
  font-size: 13px;
}
.state.err {
  color: var(--danger, #e05252);
}
.digest {
  margin: 0;
  padding: 12px 14px;
  max-height: 52vh;
  overflow: auto;
  background: var(--code-bg, var(--panel-border));
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text);
  white-space: pre;
  tab-size: 2;
}
</style>
