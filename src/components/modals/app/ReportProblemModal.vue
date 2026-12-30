<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Report a problem: the bug button, Other ▸ App ▸ Report a problem and About's link. It
// opens no issue by itself. The user describes the problem, sees the open issues (those
// that share words with the description first) and adds the report to one of them, or
// opens a new one. The report is built here and copied or saved; nothing of the user's
// leaves the app unless they paste it (core/bugReport.js). The list of open issues is the
// only request, and it carries nothing of theirs.
import { ref, computed, watch, onMounted } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import { useI18n } from '../../../composables/useI18n.js'
import { copyToClipboard } from '../../../composables/useToasts.js'
import { useLog } from '../../../composables/useLog.js'
import { useLogStore } from '../../../stores/useLogStore.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { useQualityReport } from '../../../composables/useQualityReport.js'
import { collectSystemInfo } from '../../../utils/systemInfo.js'
import { systemSummaryLines } from '../../../core/systemSummary.js'
import { formatLogLines } from '../../../utils/logFormat.js'
import { downloadBlob } from '../../../utils/download.js'
import {
  ISSUES_URL,
  NEW_ISSUE_URL,
  OPEN_ISSUES_API,
  buildReport,
  keywords,
  parseIssues,
  rankIssues,
  reportFileName,
} from '../../../core/bugReport.js'

const emit = defineEmits(['close'])
const { t } = useI18n()
const projects = useProjectsStore()
const logStore = useLogStore()
const { entries } = useLog()
const quality = useQualityReport()

const description = ref('')

// ── The open issues ──
const issues = ref(null) // null while loading
const issuesFailed = ref(false)
async function loadIssues() {
  issues.value = null
  issuesFailed.value = false
  try {
    const res = await fetch(OPEN_ISSUES_API, { headers: { Accept: 'application/vnd.github+json' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    issues.value = parseIssues(await res.json())
  } catch {
    issuesFailed.value = true
    issues.value = []
  }
}
const ranked = computed(() => rankIssues(issues.value ?? [], description.value))
const matching = computed(() => ranked.value.filter((i) => i.score > 0).length)
const hasWords = computed(() => keywords(description.value).length > 0)

// ── What goes in ──
const withSystem = ref(true)
const withLog = ref(false)
const withDetail = ref(false)
const withSummary = ref(false)

const systemLines = ref(null)
const logEntries = ref([])
const summary = ref(null) // Markdown once made
const summaryLoading = ref(false)
const summaryError = ref('')

onMounted(async () => {
  loadIssues()
  try {
    systemLines.value = systemSummaryLines(await collectSystemInfo({ project: projects.currentProject }))
  } catch {
    systemLines.value = null
  }
  // The project's whole saved log, as Save TXT writes it; without one, what is on screen.
  let all
  try {
    all = await logStore.readAll()
  } catch {
    all = []
  }
  logEntries.value = all?.length ? all : [...entries.value]
})

const logLines = computed(() => formatLogLines(logEntries.value, { debug: withDetail.value }))

const hasProject = computed(() => !!projects.currentProjectId)
watch(withSummary, async (on) => {
  if (!on || summary.value != null || summaryLoading.value) return
  summaryLoading.value = true
  summaryError.value = ''
  try {
    summary.value = (await quality.computeDigest(projects.currentProjectName ?? 'untitled')).markdown
  } catch (e) {
    summaryError.value = e?.message || String(e)
  } finally {
    summaryLoading.value = false
  }
})

const parts = computed(() => ({
  description: description.value,
  system: withSystem.value ? systemLines.value : null,
  log: withLog.value ? logLines.value : null,
  summary: withSummary.value ? summary.value : null,
}))
// What goes to GitHub fits its limit (the log keeps its newest lines); a saved file keeps all.
const report = computed(() => buildReport(parts.value))
const empty = computed(() => !report.value.text)
const cut = computed(() => report.value.logKept < report.value.logTotal)

// ── Sending it on, by hand ──
const pasteNow = ref(false)
async function copy() {
  return copyToClipboard(report.value.text, t('report.copied'))
}
// Copy first, then open the page: the clipboard needs the dialog's window in focus.
async function copyAndOpen(url) {
  if (!(await copy())) return
  window.open(url, '_blank', 'noopener,noreferrer')
  pasteNow.value = true
}
function save() {
  downloadBlob(reportFileName(), buildReport({ ...parts.value, max: Infinity }).text, 'text/markdown')
}
</script>

<template>
  <ModalShell :title="t('report.title')" :aria-label="t('report.title')" width="640px" @close="emit('close')">
    <div class="field">
      <label class="field-label" for="report-what">{{ t('report.describe.label') }}</label>
      <textarea
        id="report-what"
        v-model="description"
        class="field-input what"
        rows="4"
        :placeholder="t('report.describe.placeholder')"
      />
    </div>

    <div class="section-sep" />

    <div class="field">
      <div class="field-label">{{ t('report.issues.heading') }}</div>
      <div class="field-hint">{{ t('report.issues.lede') }}</div>
      <div v-if="issues === null" class="field-hint">{{ t('report.issues.loading') }}</div>
      <div v-else-if="issuesFailed" class="issues-failed">
        <span class="field-hint">{{ t('report.issues.failed') }}</span>
        <button class="link-btn" @click="loadIssues">{{ t('report.issues.retry') }}</button>
        <a class="link-btn" :href="ISSUES_URL" target="_blank" rel="noopener noreferrer">{{
          t('report.issues.openList')
        }}</a>
      </div>
      <div v-else-if="!ranked.length" class="field-hint">{{ t('report.issues.none') }}</div>
      <template v-else>
        <div class="field-hint">
          {{ t('report.issues.count', { n: ranked.length }) }}
          <template v-if="hasWords"> · {{ t('report.issues.matching', { n: matching }) }}</template>
        </div>
        <ul class="issues">
          <li v-for="i in ranked" :key="i.number" class="issue" :class="{ hit: i.score > 0 }">
            <a
              class="issue-title"
              :href="i.url"
              target="_blank"
              rel="noopener noreferrer"
              :title="t('report.issues.openTitle', { n: i.number })"
            >
              <span class="issue-number">{{ t('report.issues.number', { n: i.number }) }}</span> {{ i.title }}
            </a>
            <span class="issue-meta">
              <span v-for="l in i.labels" :key="l" class="issue-label">{{ l }}</span>
              <span v-if="i.comments">{{ t('report.issues.comments', { n: i.comments }) }}</span>
            </span>
            <button
              class="btn issue-add"
              :disabled="empty"
              :title="empty ? t('report.needsText') : t('report.issues.addTitle', { n: i.number })"
              @click="copyAndOpen(i.url)"
            >
              {{ t('report.issues.add') }}
            </button>
          </li>
        </ul>
      </template>
      <div class="field-hint">{{ t('report.issues.privacy') }}</div>
    </div>

    <div class="section-sep" />

    <div class="field">
      <div class="field-label">{{ t('report.include.heading') }}</div>
      <label class="checkbox-row">
        <input v-model="withSystem" type="checkbox" class="checkbox" />
        {{ t('report.include.system') }}
      </label>
      <div class="field-hint indent">{{ t('report.include.systemHint') }}</div>
      <label class="checkbox-row">
        <input v-model="withLog" type="checkbox" class="checkbox" />
        {{ t('report.include.log') }}
      </label>
      <div class="field-hint indent">{{ t('report.include.logHint', { n: logLines.length }) }}</div>
      <label v-if="withLog" class="checkbox-row indent">
        <input v-model="withDetail" type="checkbox" class="checkbox" />
        {{ t('report.include.logDetail') }}
      </label>
      <label class="checkbox-row" :title="hasProject ? '' : t('report.include.summaryNeedsProject')">
        <input
          v-model="withSummary"
          type="checkbox"
          class="checkbox"
          :disabled="!hasProject"
          :title="hasProject ? '' : t('report.include.summaryNeedsProject')"
        />
        {{ t('report.include.summary') }}
      </label>
      <div class="field-hint indent">
        <template v-if="withSummary && summaryLoading">{{ t('report.include.summaryLoading') }}</template>
        <template v-else-if="withSummary && summaryError">
          {{ t('report.include.summaryFailed', { error: summaryError }) }}
        </template>
        <template v-else>{{ t('report.include.summaryHint') }}</template>
      </div>
    </div>

    <div class="section-sep" />

    <div class="field">
      <div class="field-label">{{ t('report.preview.heading') }}</div>
      <pre v-if="!empty" class="preview">{{ report.text }}</pre>
      <div v-else class="field-hint">{{ t('report.preview.empty') }}</div>
      <div v-if="cut" class="field-hint">
        {{ t('report.preview.logCut', { kept: report.logKept, total: report.logTotal }) }}
      </div>
      <div v-if="pasteNow" class="field-hint paste-now">{{ t('report.pasteNow') }}</div>
    </div>

    <template #footer>
      <button
        class="btn"
        :disabled="empty"
        :title="empty ? t('report.needsText') : t('report.copyTitle')"
        @click="copy"
      >
        {{ t('report.copy') }}
      </button>
      <button
        class="btn"
        :disabled="empty"
        :title="empty ? t('report.needsText') : t('report.saveTitle')"
        @click="save"
      >
        {{ t('report.save') }}
      </button>
      <button
        class="btn btn-primary"
        :disabled="empty"
        :title="empty ? t('report.needsText') : t('report.newIssueTitle')"
        @click="copyAndOpen(NEW_ISSUE_URL)"
      >
        {{ t('report.newIssue') }}
      </button>
      <button class="btn" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
.what {
  width: 100%;
  resize: vertical;
  min-height: 72px;
}
.issues {
  list-style: none;
  margin: 4px 0;
  padding: 0;
  max-height: 200px;
  overflow-y: auto;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
}
.issue {
  display: grid;
  grid-template-columns: 1fr auto;
  column-gap: 8px;
  align-items: center;
  padding: 5px 8px;
  border-bottom: 1px solid var(--panel-border);
}
.issue:last-child {
  border-bottom: none;
}
.issue.hit {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.issue-title {
  font-size: 12px;
  color: var(--text);
  text-decoration: none;
  overflow-wrap: anywhere;
}
.issue-title:hover {
  text-decoration: underline;
}
.issue-number {
  color: var(--text-dim);
}
.issue-meta {
  grid-column: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--text-dim);
}
.issue-label {
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  padding: 0 6px;
}
.issue-add {
  grid-column: 2;
  grid-row: 1 / span 2;
  font-size: 12px;
}
.issues-failed {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}
.indent {
  margin-left: 22px;
}
.preview {
  margin: 0;
  max-height: 180px;
  overflow: auto;
  padding: 8px;
  font-size: 11px;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
}
.paste-now {
  color: var(--accent);
}
</style>
