<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import StatTiles from '../ui/StatTiles.vue'
import DataTable from '../ui/DataTable.vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { t } from '../../../composables/useI18n.js'

// Quality Report ▸ Dense (WS2.4): split into two clearly-labelled groups — "Per-map
// coverage" (a table) and "Fusion cull breakdown" (tiles, only when a dense summary
// exists). GSD is now real (persisted per-map MEDIAN valid depth ÷ fx); pre-v3
// indexes fall back to the depth midpoint and mark it "~".
const recon = useReconstructionStore()
const imagesStore = useImagesStore()
const nameByUuid = computed(() => new Map(imagesStore.images.map((im) => [im.uuid, im.name])))

function coverageOf(depth) {
  if (!depth || !depth.length) return { validPx: 0, depthMin: null, depthMax: null, depthMedian: null }
  let valid = 0,
    min = Infinity,
    max = -Infinity
  const vals = []
  for (let i = 0; i < depth.length; i++) {
    const d = depth[i]
    if (d > 0) {
      valid++
      vals.push(d)
      if (d < min) min = d
      if (d > max) max = d
    }
  }
  if (!valid) return { validPx: 0, depthMin: null, depthMax: null, depthMedian: null }
  vals.sort((a, b) => a - b)
  return { validPx: valid, depthMin: min, depthMax: max, depthMedian: vals[vals.length >> 1] }
}

const rows = computed(() => {
  const meta = recon.depthMapsMeta
  const live = recon.depthMaps
  let src
  if (meta.length) {
    src = meta.map((m) => ({ ...m, fx: m.K?.fx ?? null }))
  } else {
    src = [...live.values()].map((m) => ({
      uuid: m.uuid,
      width: m.width,
      height: m.height,
      fx: m.K?.fx ?? null,
      ...coverageOf(m.depth),
    }))
  }
  return src.map((m) => {
    const px = m.width * m.height
    const pctValid = m.validPx != null && px ? (m.validPx / px) * 100 : null
    // Real GSD from median depth (v3); else midpoint (approximate, flagged).
    let repDepth = m.depthMedian ?? null
    let approx = false
    if (repDepth == null && m.depthMin != null && m.depthMax != null) {
      repDepth = (m.depthMin + m.depthMax) / 2
      approx = true
    }
    const gsd = repDepth != null && m.fx ? repDepth / m.fx : null
    return {
      id: m.uuid,
      name: nameByUuid.value.get(m.uuid) ?? m.uuid,
      dims: `${m.width}×${m.height}`,
      pctValid,
      depthMin: m.depthMin,
      depthMax: m.depthMax,
      depthMedian: m.depthMedian ?? null,
      gsd,
      approx,
    }
  })
})

const ds = computed(() => recon.denseSummary)
const DECIMALS = { 1: 'quality.decimal1', 2: 'quality.decimal2', 3: 'quality.decimal3', 4: 'quality.decimal4' }
const num = (v, d = 3) => (v == null ? '—' : t(DECIMALS[d], { v }))
const pct = (v) => num(v, 1)

const cullTiles = computed(() => {
  const d = ds.value
  if (!d) return null
  const cb = d.cullBreakdown ?? {}
  return [
    { label: t('quality.dense.tile.costMedian'), value: num(d.costMedian) },
    { label: t('quality.dense.tile.kept'), value: pct(d.keptPct), unit: '%' },
    { label: t('quality.dense.tile.mergeCell'), value: num(d.mergeCell) },
    { label: t('quality.dense.tile.noDepth'), value: pct(cb.noDepthPct), unit: '%' },
    { label: t('quality.dense.tile.highCost'), value: pct(cb.highCostPct), unit: '%' },
    { label: t('quality.dense.tile.lowViews'), value: pct(cb.lowViewsPct), unit: '%' },
    { label: t('quality.dense.tile.lowParallax'), value: pct(cb.lowParallaxPct), unit: '%' },
    { label: t('quality.dense.tile.grazing'), value: pct(cb.grazingPct), unit: '%' },
  ]
})

const col = (k) => t(`quality.dense.col.${k}`)
const columns = computed(() => [
  { key: 'name', label: col('image'), truncate: true },
  { key: 'dims', label: col('size'), sortable: false },
  {
    key: 'pctValid',
    label: col('valid'),
    align: 'right',
    format: (v) => (v == null ? '—' : t('quality.dense.percent', { v })),
  },
  { key: 'depthMedian', label: col('depthMedian'), align: 'right', format: (v) => num(v, 2) },
  { key: 'depthMin', label: col('min'), align: 'right', format: (v) => num(v, 2) },
  { key: 'depthMax', label: col('max'), align: 'right', format: (v) => num(v, 2) },
  {
    key: 'gsd',
    label: col('gsd'),
    align: 'right',
    format: (v, r) => (v == null ? '—' : r.approx ? t('quality.dense.approx', { v: num(v, 4) }) : num(v, 4)),
  },
])
</script>

<template>
  <div v-if="!rows.length" class="eval-loading">{{ t('quality.dense.none') }}</div>
  <template v-else>
    <div class="grp-label">
      {{ t('quality.dense.coverage') }}
      <span class="grp-note">{{ t('quality.dense.maps', { n: recon.depthMapCount }) }}</span>
    </div>
    <DataTable
      :columns="columns"
      :rows="rows"
      sort-key="pctValid"
      sort-dir="asc"
      :empty-text="t('quality.dense.none')"
    />
    <p class="eval-note">{{ t('quality.dense.note') }}</p>

    <template v-if="cullTiles">
      <div class="grp-label">{{ t('quality.dense.cull') }}</div>
      <StatTiles :tiles="cullTiles" />
      <p class="eval-note">{{ t('quality.dense.cullNote') }}</p>
    </template>
  </template>
</template>

<style scoped>
.eval-loading {
  padding: 24px;
  text-align: center;
  color: var(--text-dim);
}
.eval-note {
  font-size: 11px;
  color: var(--text-dim);
  margin: 2px 0 0;
}
.grp-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  margin-top: 4px;
}
.grp-note {
  font-weight: 400;
  color: var(--text-dim);
}
</style>
