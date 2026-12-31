<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { t, tx, uiLocale } from '../../../composables/useI18n.js'
import { ref, watch, computed } from 'vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useQualityReport } from '../../../composables/useQualityReport.js'
import { diffSummaries } from '../../../core/eval/compareRuns.js'
import { createLatest } from '../../../utils/latestOnly.js'
import { ribbonCommandFor } from '../../../core/help/commands.js'
import { cmdKey } from '../../../core/help/ribbonText.js'

// Quality Report ▸ Overview (WS1). One status list answering "is my project healthy,
// where is it bad" — dot + label + value + hint per metric; click jumps to the owning
// section. The GCP report is async, so rows load lazily and recompute when
// recon.healthDirty moves (a GCP prune / refit). A compact "vs previous run" strip
// (WS5) sits on top when a run history exists. A row with a next step (a missing
// measure, a warning) has a button for it: the ribbon command that makes or fixes it,
// or the GCP view on the GCP that stands out; it emits `action` for the dialog to run.
const emit = defineEmits(['go', 'action'])
const recon = useReconstructionStore()
const { computeHealth } = useQualityReport()

const rows = ref([])
const loading = ref(true)

// healthDirty can move again while a report is computing: only the newest
// refresh writes, and a failed one still clears the spinner (finally).
const refreshes = createLatest()
async function refresh() {
  const token = refreshes.begin()
  loading.value = true
  try {
    const { rows: r } = await computeHealth()
    if (refreshes.isCurrent(token)) rows.value = r
  } finally {
    if (refreshes.isCurrent(token)) loading.value = false
  }
}
watch(() => recon.healthDirty, refresh, { immediate: true })

const counts = computed(() => {
  const c = { ok: 0, warn: 0, bad: 0, missing: 0 }
  for (const r of rows.value) c[r.status] = (c[r.status] ?? 0) + 1
  return c
})

// The button's words: the ribbon command's own label, or "GCP view".
function actionLabel(a) {
  if (a.gcp != null) return t('quality.overview.openGcp')
  const cmd = ribbonCommandFor({ dispatch: a.command })
  return cmd ? t(cmdKey(cmd, 'label')).replace(/-\n/g, '').replace(/\n/g, ' ') : a.command
}

// Its hover text: what the ribbon command does, as the ribbon's tooltip says it.
function actionTip(a) {
  if (a.gcp != null) return null
  const cmd = ribbonCommandFor({ dispatch: a.command })
  return cmd?.tip ? t(cmdKey(cmd, 'tip')) : null
}

const fmtVal = (r) => {
  if (r.value == null) return '—'
  if (typeof r.value !== 'number') return r.value
  const digits = Number.isInteger(r.value) ? 0 : 2
  return r.value.toLocaleString(uiLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// Run comparison (WS5): current summary vs the most recent in history.
const runDiff = computed(() => {
  const hist = recon.summaryHistory
  if (!recon.summary || !hist?.length) return null
  return diffSummaries(recon.summary, hist[hist.length - 1])
})
const arrow = (v) => (v === 'better' ? '▲' : v === 'worse' ? '▼' : '·')
function fmtDelta(d) {
  if (d.delta == null) return ''
  const digits = Math.abs(d.delta) >= 100 ? 0 : d.digits
  return d.delta.toLocaleString(uiLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: 'exceptZero',
  })
}
</script>

<template>
  <div v-if="loading" class="eval-loading">{{ t('quality.overview.loading') }}</div>
  <template v-else>
    <div class="ov-summary">
      <span class="chip chip-ok">{{ t('quality.overview.ok', { n: counts.ok }) }}</span>
      <span class="chip chip-warn">{{ t('quality.overview.warn', { n: counts.warn }) }}</span>
      <span class="chip chip-bad">{{ t('quality.overview.bad', { n: counts.bad }) }}</span>
      <span class="chip chip-missing">{{ t('quality.overview.missing', { n: counts.missing }) }}</span>
    </div>

    <div class="health-list">
      <div v-for="r in rows" :key="r.id" class="hline" :class="`st-${r.status}`" :data-row="r.id">
        <button class="hrow" @click="emit('go', r.section)">
          <span class="dot"></span>
          <span class="hlabel">{{ tx(r.label) }}</span>
          <span class="hval"
            >{{ fmtVal(r) }}<span v-if="r.unit && r.value != null" class="hunit">{{ r.unit }}</span></span
          >
          <span class="hhint">{{ tx(r.hint) }}</span>
          <span class="harrow">›</span>
        </button>
        <button v-if="r.action" class="btn hact" :title="actionTip(r.action)" @click="emit('action', r.action)">
          {{ actionLabel(r.action) }}
        </button>
      </div>
    </div>

    <div v-if="runDiff" class="run-strip">
      <div class="run-title">{{ t('quality.overview.vsPrevious') }}</div>
      <div class="run-metrics">
        <div v-for="d in runDiff" :key="d.key" class="run-metric" :class="`v-${d.verdict}`">
          <span class="rm-arrow">{{ arrow(d.verdict) }}</span>
          <span class="rm-label">{{ t(`quality.runDiff.${d.key}`) }}</span>
          <span class="rm-delta">{{ fmtDelta(d) }}{{ d.unit ? ` ${d.unit}` : '' }}</span>
        </div>
      </div>
    </div>
  </template>
</template>

<style scoped>
.eval-loading {
  padding: 24px;
  text-align: center;
  color: var(--text-dim);
}
.ov-summary {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.chip {
  font-size: 11px;
  border-radius: 999px;
  padding: 2px 9px;
  border: 1px solid var(--panel-border);
  color: var(--text-dim);
}
.chip-ok {
  color: var(--accent);
}
.chip-warn {
  color: var(--tone-warn);
}
.chip-bad {
  color: var(--tone-bad);
}

.health-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
/* The row's button and its next step share one grid, so the step sits before the arrow
   and the arrows of all rows line up. The step's column is empty in a row without one.
   The outer columns hold the row's side padding (10px) too. */
.hline {
  display: grid;
  grid-template-columns: 24px 180px 90px minmax(0, 1fr) auto 24px;
  align-items: center;
  column-gap: 10px;
}
.hact {
  grid-area: 1 / 5;
  white-space: nowrap;
  font-size: 12px;
  padding: 3px 10px;
}
.hrow {
  grid-area: 1 / 1 / 2 / -1;
  display: grid;
  grid-template-columns: subgrid;
  align-items: center;
  background: none;
  border: none;
  border-radius: 6px;
  padding: 8px 10px;
  cursor: pointer;
  font: inherit;
  text-align: left;
  color: var(--text);
}
.hrow:hover {
  background: var(--hover-bg);
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #888;
}
.st-ok .dot {
  background: var(--accent);
}
.st-warn .dot {
  background: var(--tone-warn);
}
.st-bad .dot {
  background: var(--tone-bad);
}
.st-missing .hrow {
  opacity: 0.55;
}
.hlabel {
  font-size: 13px;
}
.hval {
  font-size: 13px;
  font-weight: 600;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.hunit {
  margin-left: 0.25em;
  font-size: 11px;
  font-weight: 400;
  color: var(--text-dim);
}
.hhint {
  font-size: 11px;
  color: var(--text-dim);
}
.harrow {
  grid-column: 6;
  color: var(--text-dim);
  text-align: center;
}

.run-strip {
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  padding: 10px 12px;
}
.run-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 8px;
}
.run-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
}
.run-metric {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
}
.rm-arrow {
  font-size: 11px;
}
.v-better .rm-arrow,
.v-better .rm-delta {
  color: var(--accent);
}
.v-worse .rm-arrow,
.v-worse .rm-delta {
  color: var(--tone-bad);
}
.v-same .rm-arrow {
  color: var(--text-dim);
}
.rm-label {
  color: var(--text-dim);
}
.rm-delta {
  font-variant-numeric: tabular-nums;
}
</style>
