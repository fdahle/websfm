<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { shiftRange } from '../../../core/verticalDatum.js'
import { t, tx, uiLocale, txError } from '../../../composables/useI18n.js'
import { ref, computed, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useModalsStore } from '../../../stores/useModalsStore.js'
import StatTiles from '../ui/StatTiles.vue'
import WarnBox from '../ui/WarnBox.vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useExternalStore } from '../../../stores/useExternalStore.js'
import { useFootprintsStore } from '../../../stores/useFootprintsStore.js'
import FieldHelp from '../../guide/FieldHelp.vue'
import { useQualityReport } from '../../../composables/useQualityReport.js'
import { waitsForRun } from '../../../composables/useRunLock.js'
import { differenceHistogram, differenceRange, differenceRgba } from '../../../core/eval/demCompare.js'
import { rdBuColor } from '../../../core/products/colormap.js'

// Quality Report ▸ Products: the computed DEM against an imported reference DEM
// (TODO.md ▸ A-6) — an area-wide, independent accuracy check, where DEM vs GCPs
// (Accuracy) is a handful of points. The numbers come from useQualityReport, so the
// exported report carries the same ones.
const recon = useReconstructionStore()
const external = useExternalStore()
const { demReferenceComparison, demReferenceTiles } = useQualityReport()
const { toolModal, coregisterInitial, qualityOpen } = storeToRefs(useModalsStore())

const refs = computed(() => external.demRasters)
const refId = ref(external.defaultDem?.id ?? refs.value[0]?.id ?? null)
watch(refs, (list) => {
  if (!list.some((r) => r.id === refId.value)) refId.value = list[0]?.id ?? null
})

// Polygon layers that can limit the comparison: stable ground, an area of interest.
const layers = computed(() => useFootprintsStore().sets.filter((s) => s.kind !== 'lines'))
const stableSetId = ref('')
const areaSetId = ref('')
watch(layers, (list) => {
  if (stableSetId.value && !list.some((s) => s.id === stableSetId.value)) stableSetId.value = ''
  if (areaSetId.value && !list.some((s) => s.id === areaSetId.value)) areaSetId.value = ''
})
const result = ref(null)
const error = ref('')
const loading = ref(false)
let runSeq = 0
async function run() {
  const seq = ++runSeq
  result.value = null
  error.value = ''
  if (!recon.dem || !refId.value) return
  loading.value = true
  try {
    const cmp = await demReferenceComparison(refId.value, {
      stableSetId: stableSetId.value || null,
      areaSetId: areaSetId.value || null,
    })
    if (seq === runSeq) result.value = cmp
  } catch (err) {
    if (seq === runSeq) error.value = txError(err)
  } finally {
    if (seq === runSeq) loading.value = false
  }
}
// The vertical offset is part of the cache key, so editing it in the raster's
// settings re-runs the comparison here too.
watch(
  () => [recon.dem, refId.value, external.rasterById(refId.value)?.vOffset, stableSetId.value, areaSetId.value],
  run,
  {
    immediate: true,
  },
)

const tiles = computed(() => demReferenceTiles(result.value))

// The co-registration offset, removed: Co-register DEM (Tools ▸ Products) on this
// reference and stable ground, which moves the DEM or the georeference onto it.
const canCoregister = computed(
  () =>
    !!result.value?.coreg &&
    !!recon.dem?.crs &&
    recon.dem.crs !== 'local' &&
    Math.hypot(...result.value.coreg.shift) > 0.5,
)
function openCoregister() {
  if (waitsForRun()) return
  coregisterInitial.value = {
    demId: recon.dem?.id ?? null,
    referenceId: refId.value,
    stableSetId: stableSetId.value || '',
  }
  qualityOpen.value = false
  toolModal.value = 'coregister-dem'
}
const unit = computed(() => result.value?.demUnit ?? '')
const range = computed(() => differenceRange(result.value?.stats))
const fmt = (v) =>
  `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString(uiLocale(), { minimumSignificantDigits: 3, maximumSignificantDigits: 3 })}`

// Difference map: the comparison sub-grid on a diverging ramp centred on zero.
const mapUrl = computed(() => {
  const r = result.value
  if (!r?.compared || typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = r.width
  canvas.height = r.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.putImageData(new ImageData(differenceRgba(r, range.value, rdBuColor), r.width, r.height), 0, 0)
  return canvas.toDataURL('image/png')
})
const legendGradient = computed(
  () => `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((f) => `rgb(${rdBuColor(f).join(',')})`).join(', ')})`,
)

// Histogram over the 2nd–98th percentile (padded). Bars in the accent colour, not
// the map's ramp: its centre is near-white and would vanish on a light theme.
const hist = computed(() => {
  const s = result.value?.stats
  if (!s) return null
  // A floor on the span keeps a near-constant difference a spike, not 40 bins of
  // float noise between two identical labels.
  const half = 0.6 * Math.max(s.q98 - s.q02, 0.01)
  const mid = (s.q02 + s.q98) / 2
  const h = differenceHistogram(result.value.diff, mid - half, mid + half, 40)
  const peak = Math.max(1, ...h.counts)
  const pos = (v) => ((v - h.lo) / (h.hi - h.lo)) * 100
  return {
    ...h,
    bars: h.counts.map((n, i) => ({ height: (n / peak) * 100, n, centre: h.lo + (i + 0.5) * h.binWidth })),
    zeroAt: h.lo <= 0 && h.hi >= 0 ? pos(0) : null,
    medianAt: pos(s.median),
  }
})
</script>

<template>
  <div class="sec-title">{{ t('evalProducts.title') }}</div>

  <div v-if="!recon.dem" class="eval-loading">{{ t('evalProducts.noDem') }}</div>
  <div v-else-if="!refs.length" class="eval-loading">{{ t('evalProducts.noReference') }}</div>
  <template v-else>
    <div class="ref-row">
      <label class="field-label" for="eval-ref-dem">{{ t('evalProducts.reference') }}</label>
      <select v-if="refs.length > 1" id="eval-ref-dem" v-model="refId" class="field-select">
        <option v-for="r in refs" :key="r.id" :value="r.id">{{ r.name }}</option>
      </select>
      <span v-else id="eval-ref-dem" class="ref-name">{{ refs[0].name }}</span>
      <span v-if="result" class="ref-meta">
        {{ t('evalProducts.meta.datum', { datum: result.reference.datum }) }}
        <template v-if="result.reference.accuracy != null">{{
          t('evalProducts.meta.sigma', { sigma: result.reference.accuracy })
        }}</template>
        <template v-if="result.reference.vOffset">{{
          t('evalProducts.meta.offset', { offset: fmt(result.reference.vOffset) })
        }}</template>
        <template v-if="result.reference.conversion">{{
          t('evalProducts.meta.converted', {
            to: result.reference.conversion.to,
            range: shiftRange(result.reference.conversion),
          })
        }}</template>
      </span>
    </div>

    <div v-if="layers.length" class="ref-row">
      <label class="field-label" for="eval-stable"
        ><FieldHelp op="quality-report" param="stableArea">{{ t('evalProducts.stable') }}</FieldHelp></label
      >
      <select id="eval-stable" v-model="stableSetId" class="field-select">
        <option value="">{{ t('evalProducts.allCells') }}</option>
        <option v-for="l in layers" :key="l.id" :value="l.id">{{ l.name }}</option>
      </select>
      <label class="field-label" for="eval-area"
        ><FieldHelp op="quality-report" param="area">{{ t('evalProducts.area') }}</FieldHelp></label
      >
      <select id="eval-area" v-model="areaSetId" class="field-select">
        <option value="">{{ t('evalProducts.wholeDem') }}</option>
        <option v-for="l in layers" :key="l.id" :value="l.id">{{ l.name }}</option>
      </select>
      <span v-if="result?.filters?.excluded" class="ref-meta">
        {{ t('evalProducts.excluded', { n: result.filters.excluded }) }}</span
      >
    </div>

    <div v-if="loading" class="eval-loading">{{ t('evalProducts.comparing') }}</div>
    <WarnBox v-else-if="error">{{ error }}</WarnBox>
    <div v-else-if="result && !result.compared" class="eval-loading">{{ t('evalProducts.noOverlap') }}</div>
    <template v-else-if="result">
      <StatTiles :tiles="tiles" />
      <WarnBox v-for="(w, i) in result.warnings" :key="i">{{ tx(w) }}</WarnBox>
      <p v-if="canCoregister" class="align-row">
        <button class="btn" @click="openCoregister">{{ t('evalProducts.coregister') }}</button>
      </p>

      <div class="viz">
        <figure class="viz-map">
          <figcaption class="viz-title">{{ t('evalProducts.map') }}</figcaption>
          <img
            v-if="mapUrl"
            :src="mapUrl"
            :alt="t('evalProducts.mapAlt')"
            :style="{ aspectRatio: `${result.width} / ${result.height}` }"
          />
          <div class="legend-bar" :style="{ background: legendGradient }"></div>
          <div class="legend-labels">
            <span>{{ fmt(-range) }}</span><span>0</span><span>{{ fmt(range) }} {{ unit }}</span>
          </div>
          <div class="viz-foot">{{ t('evalProducts.mapFoot') }}</div>
        </figure>

        <figure v-if="hist" class="viz-hist">
          <figcaption class="viz-title">{{ t('evalProducts.hist') }}</figcaption>
          <div class="hist-plot">
            <div
              v-for="(b, i) in hist.bars"
              :key="i"
              class="hist-col"
              :title="t('evalProducts.binTip', { value: fmt(b.centre), unit, n: b.n })"
            >
              <div class="hist-bar" :style="{ height: b.height + '%' }"></div>
            </div>
            <div v-if="hist.zeroAt != null" class="hist-mark zero" :style="{ left: hist.zeroAt + '%' }"></div>
            <div
              class="hist-mark median"
              :style="{ left: hist.medianAt + '%' }"
              :title="t('evalProducts.median')"
            ></div>
          </div>
          <div class="legend-labels">
            <span>{{ fmt(hist.lo) }}</span><span>{{ fmt(hist.hi) }} {{ unit }}</span>
          </div>
          <div class="viz-foot">
            {{ t('evalProducts.histFoot') }}
            <template v-if="hist.below || hist.above">
              {{ t('evalProducts.beyond', { n: hist.below + hist.above }) }}
            </template>
          </div>
        </figure>
      </div>

      <p class="eval-note">
        {{ t('evalProducts.note', { step: result.step, nth: t('evalProducts.nth', { n: result.step }) }) }}
      </p>
    </template>
  </template>
</template>

<style scoped>
.sec-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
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
.ref-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.ref-name {
  font-size: 13px;
  color: var(--text);
}
.ref-meta {
  font-size: 11px;
  color: var(--text-dim);
}
.viz {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 16px;
}
figure {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.viz-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.viz-map img {
  width: 100%;
  max-height: 300px;
  object-fit: contain;
  image-rendering: pixelated;
}
.legend-bar {
  height: 8px;
  border-radius: 3px;
}
.legend-labels {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}
.viz-foot {
  font-size: 10px;
  color: var(--text-dim);
}
.hist-plot {
  position: relative;
  height: 160px;
  display: flex;
  align-items: flex-end;
  gap: 1px;
  border-bottom: 1px solid var(--panel-border);
}
.hist-col {
  flex: 1;
  height: 100%;
  display: flex;
  align-items: flex-end;
}
.hist-bar {
  width: 100%;
  background: var(--accent);
  border-radius: 2px 2px 0 0;
}
.hist-mark {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  pointer-events: auto;
}
.hist-mark.zero {
  border-left: 1px dashed var(--text-dim);
}
.hist-mark.median {
  border-left: 2px solid var(--text);
}
</style>
