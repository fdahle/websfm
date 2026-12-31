<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { linearCrsUnit, metresPerCrsUnit } from '../../../core/crs.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'

import { ref, computed, onMounted, shallowRef, watch } from 'vue'
import StatTiles from '../ui/StatTiles.vue'
import DataTable from '../ui/DataTable.vue'
import AccuracyHistory from './AccuracyHistory.vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useGcpsStore } from '../../../stores/useGcpsStore.js'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { sampleDemAtGcps } from '../../../core/eval/demCheck.js'
import {
  asprsAccuracy,
  asprsLength,
  asprsUnitOk,
  checkpointResiduals,
  circularLinearError,
  leaveOneOutResiduals,
  LOO_MIN_CONTROLS,
} from '../../../core/eval/asprsAccuracy.js'
import { sampleDemAtGcpsFull } from '../../../utils/demCogSample.js'
import { geoidUndulationAt } from '../../../utils/geoidAt.js'
import { datumMixFindings, datumMixMessage } from '../../../core/eval/datumMix.js'
import WarnBox from '../ui/WarnBox.vue'
import { offersDemHold } from '../../../core/stepEffects/demHold.js'
import { usePosesStore } from '../../../stores/usePosesStore.js'
import { EVAL_THRESHOLDS as T } from '../../../core/eval/health.js'
import { useLog } from '../../../composables/useLog.js'
import { runLocked } from '../../../composables/useRunLock.js'
import { createLatest } from '../../../utils/latestOnly.js'
import { t, tx, uiLocale } from '../../../composables/useI18n.js'
import { scoped } from '../../../core/i18n/msg.js'

// Quality Report ▸ Accuracy: the three georeference-accuracy views (GCP residuals,
// pose residuals, DEM-vs-GCP vertical check) sub-tabbed — they all answer "how
// accurate is the georeferenced result". Thresholds come from EVAL_THRESHOLDS.
const recon = useReconstructionStore()
const gcpsStore = useGcpsStore()
const imagesStore = useImagesStore()
const { log } = useLog()

const tab = ref('gcps')
// The reference-DEM hold (Georeference ▸ Hold to a reference DEM) of the last run, when
// it had one (core/sfm/bundleSession.js runDemAnchoredBundleAdjust).
const hold = computed(() => recon.summary?.demHold ?? null)
// The a posteriori precision and control check of the last held solve
// (core/sfm/controlTest.js precisionSummary), when the run was held by control.
const precision = computed(() => recon.summary?.precision ?? null)
// The precision carries the control check: in full, or approximate for a model too large
// to invert (σ0 and the tests only).
const tested = computed(() => ['ok', 'approximate'].includes(precision.value?.status))
const TABS = computed(() => [
  'gcps',
  'poses',
  'scale',
  'dem',
  ...(hold.value ? ['hold'] : []),
  ...(precision.value ? ['precision'] : []),
])

const projects = useProjectsStore()
const crsUnit = computed(() => linearCrsUnit(projects.currentCrs))
const method = computed(() => recon.georef?.method ?? null)
// Placed by loose camera positions alone: the way to a better height, as a button that
// opens Georeference (it starts on Hold to a reference DEM without GCPs).
const emit = defineEmits(['action'])
const posesStore = usePosesStore()
const demOffer = computed(() =>
  offersDemHold({
    method: method.value,
    poses: posesStore.poses,
    unitsPerMetre: 1 / (metresPerCrsUnit(projects.currentCrs) ?? 1),
  }),
)
// Numbers in the user's language: d decimals, or n significant digits.
const fix = (v, d) => v.toLocaleString(uiLocale(), { minimumFractionDigits: d, maximumFractionDigits: d })
const sig = (v, n) => v.toLocaleString(uiLocale(), { minimumSignificantDigits: n, maximumSignificantDigits: n })
const fmtM = (v) => (v == null ? '—' : fix(v, 3))
const C = scoped('evalAccuracy.col')
const pair = (a, b) => t('evalAccuracy.pairOf', { a, b })
const tone = (v, thr) => (v == null ? undefined : v >= thr.bad ? 'bad' : v >= thr.warn ? 'warn' : 'ok')

// ── GCP accuracy (async; per-row toggle refits + re-runs) ──
const imageName = (id) => imagesStore.images.find((im) => im.id === id)?.name ?? id
const gcpRows = ref([])
const gcpLoading = ref(true)
// Only the newest refresh writes; a failed one still clears the spinner.
const gcpRefreshes = createLatest()
async function refreshGcps() {
  const token = gcpRefreshes.begin()
  gcpLoading.value = true
  try {
    await loadGcpRows(token)
  } finally {
    if (gcpRefreshes.isCurrent(token)) gcpLoading.value = false
  }
}
async function loadGcpRows(token) {
  const report = await recon.gcpAccuracyReport()
  if (!gcpRefreshes.isCurrent(token)) return
  const byId = new Map(report.map((r) => [r.gcpId, r]))
  gcpRows.value = gcpsStore.gcps.map((g) => {
    const r = byId.get(g.id)
    return {
      id: g.id,
      name: g.name,
      enabled: g.enabled !== false,
      role: g.role ?? 'control',
      viewCount: r ? r.viewCount : (g.observations?.length ?? 0),
      dx: r?.dx ?? null,
      dy: r?.dy ?? null,
      dz: r?.dz ?? null,
      dTotal: r?.dTotal ?? null,
      normalized: r?.normalized ?? null,
      normalizedAxes: r?.normalizedAxes ?? null,
      looDx: r?.looDx ?? null,
      looDy: r?.looDy ?? null,
      looDz: r?.looDz ?? null,
      looTotal: r?.looTotal ?? null,
      looNormalized: r?.looNormalized ?? null,
      looNormalizedAxes: r?.looNormalizedAxes ?? null,
      observations: r?.observations ?? [],
    }
  })
}
onMounted(() => {
  refreshGcps()
  refreshScale()
})
// One refit at a time: every toggle re-runs georeference() and the report, and two
// overlapping refits would race each other's result. The checkboxes are disabled
// while one is in flight (`toggling`), and the guard below backs that up.
const toggling = ref(false)
async function onToggle(row) {
  if (toggling.value || runLocked.value) return
  toggling.value = true
  try {
    gcpsStore.setGcpEnabled(row.id, !row.enabled)
    await recon.georeference()
    log(`GCP accuracy: refit after ${row.enabled ? 'disabling' : 'enabling'} "${row.name}"`, 'info', 'Evaluate')
  } catch (err) {
    log(`GCP accuracy: refit failed: ${err.message}`, 'error', 'Evaluate')
  } finally {
    try {
      await refreshGcps()
    } finally {
      toggling.value = false
    }
  }
}
const rmse = (rows, sel) => {
  const used = rows.filter((r) => sel(r) != null)
  if (!used.length) return null
  return Math.sqrt(used.reduce((a, r) => a + sel(r) ** 2, 0) / used.length)
}
const gcpStats = computed(() => {
  const controls = gcpRows.value.filter((r) => r.enabled && (r.role ?? 'control') === 'control' && r.dTotal != null)
  const checks = gcpRows.value.filter((r) => r.enabled && r.role === 'check' && r.dTotal != null)
  const loo = controls
    .filter((r) => r.looTotal != null)
    .map((r) => ({
      ...r,
      dx: r.looDx,
      dy: r.looDy,
      dz: r.looDz,
      dTotal: r.looTotal,
      normalized: r.looNormalized,
      normalizedAxes: r.looNormalizedAxes,
    }))
  const used = checks.length ? checks : loo.length >= 4 ? loo : controls
  const basis = checks.length ? 'check' : loo.length >= 4 ? 'loo' : 'control'
  const normalized = used.map((r) => r.normalized).filter(Number.isFinite)
  const maxAxes = used.map((r) => Math.max(...(r.normalizedAxes || []).map(Math.abs))).filter(Number.isFinite)
  return {
    n: used.length,
    total: gcpsStore.gcps.length,
    controls: controls.length,
    checks: checks.length,
    basis,
    rmseX: rmse(used, (r) => r.dx),
    rmseY: rmse(used, (r) => r.dy),
    rmseZ: rmse(used, (r) => r.dz),
    rmseTotal: rmse(used, (r) => r.dTotal),
    normalizedRms: normalized.length
      ? Math.sqrt(normalized.reduce((s, v) => s + v * v, 0) / (3 * normalized.length))
      : null,
    over2: maxAxes.filter((v) => v > 2).length,
    over3: maxAxes.filter((v) => v > 3).length,
  }
})
// The checkpoints' accuracy after ASPRS Edition 2, survey error counted in (the export's
// section, core/eval/asprsAccuracy.js); null without checkpoints or a linear CRS unit.
const asprs = computed(() => {
  if (!asprsUnitOk(crsUnit.value)) return null
  const checks = checkpointResiduals(gcpRows.value, gcpsStore.gcps)
  return checks.length ? asprsAccuracy(checks) : null
})
// CE90 / LE90 at the checkpoints, else from the control points left out one at a time;
// null from a fit's own residuals, which would flatter it.
const ceLe = computed(() => {
  if (!asprsUnitOk(crsUnit.value)) return null
  const checks = checkpointResiduals(gcpRows.value, gcpsStore.gcps)
  if (checks.length) return { basis: 'check', ...circularLinearError(checks) }
  const loo = leaveOneOutResiduals(gcpRows.value, gcpsStore.gcps)
  return loo.length >= LOO_MIN_CONTROLS ? { basis: 'loo', ...circularLinearError(loo) } : null
})
const gcpTiles = computed(() => {
  const s = gcpStats.value
  const tiles = [
    {
      label: t('evalAccuracy.tile.rmse', { basis: s.basis }),
      value: fmtM(s.rmseTotal),
      unit: crsUnit.value,
      tone: tone(s.rmseTotal, T.gcpRmse),
      hint: t('evalAccuracy.tile.rmseHint', { basis: s.basis }),
    },
    ...['X', 'Y', 'Z'].map((axis) => ({
      label: t('evalAccuracy.tile.rmseAxis', { axis }),
      value: fmtM(s[`rmse${axis}`]),
      unit: crsUnit.value,
    })),
    ...(asprs.value
      ? [
          {
            label: t('evalAccuracy.tile.asprs'),
            value: pair(
              asprsLength(asprs.value.h.product, crsUnit.value, uiLocale()),
              asprsLength(asprs.value.v.product, crsUnit.value, uiLocale()),
            ),
            tone: asprs.value.enoughPoints.h ? undefined : 'warn',
            hint: t('evalAccuracy.tile.asprsHint', { n: asprs.value.nH }),
          },
        ]
      : []),
    ...(ceLe.value
      ? [
          {
            label: t('evalAccuracy.tile.ceLe'),
            value: pair(
              asprsLength(ceLe.value.ce90, crsUnit.value, uiLocale()),
              asprsLength(ceLe.value.le90, crsUnit.value, uiLocale()),
            ),
            hint: t('evalAccuracy.tile.ceLeHint', { basis: ceLe.value.basis }),
          },
        ]
      : []),
    {
      label: t('evalAccuracy.tile.controlsChecks'),
      value: pair(s.controls, s.checks),
      hint: t('evalAccuracy.tile.pointsTotal', { n: s.total }),
    },
    {
      label: t('evalAccuracy.tile.normalizedRms'),
      value: s.normalizedRms == null ? '—' : fix(s.normalizedRms, 2),
      unit: 'σ',
      hint: t('evalAccuracy.tile.normalizedHint'),
    },
    {
      label: t('evalAccuracy.tile.overSigma'),
      value: pair(s.over2, s.over3),
      tone: s.over3 ? 'bad' : s.over2 ? 'warn' : undefined,
    },
  ]
  if (method.value)
    tiles.push({
      label: t('evalAccuracy.tile.source'),
      value: t('evalAccuracy.tile.sourceValue', { m: method.value === 'dem-hold' ? 'demHold' : method.value }),
      tone: method.value === 'poses' ? 'warn' : undefined,
      hint:
        method.value === 'poses'
          ? t('evalAccuracy.tile.sourcePoses')
          : method.value === 'dem-hold'
            ? t('evalAccuracy.tile.sourceDem')
            : undefined,
    })
  return tiles
})
const gcpColumns = [
  { key: 'enabled', label: C('on'), sortable: false },
  { key: 'name', label: C('name'), truncate: true },
  {
    key: 'role',
    label: C('role'),
    format: (v) => t(`gcps.table.roles.${['check', 'marker'].includes(v) ? v : 'control'}`),
  },
  { key: 'viewCount', label: C('views'), align: 'right' },
  { key: 'dx', label: 'ΔX', align: 'right', format: fmtM },
  { key: 'dy', label: 'ΔY', align: 'right', format: fmtM },
  { key: 'dz', label: 'ΔZ', align: 'right', format: fmtM },
  { key: 'dTotal', label: C('total'), align: 'right', format: fmtM },
  { key: 'normalized', label: C('normalized'), align: 'right', format: (v) => (v == null ? '—' : `${fix(v, 2)}σ`) },
]

// ── Pose residuals (WS2.5: XY vs Z split) ──
const poseRows = computed(() =>
  recon.poseResidualReport().map((r) => ({ id: r.uuid, ...r, dxy: Math.hypot(r.dx, r.dy) })),
)
const poseStats = computed(() => {
  const rows = poseRows.value
  return {
    n: rows.length,
    rmse: rmse(rows, (r) => r.dTotal),
    rmseXY: rmse(rows, (r) => r.dxy),
    rmseZ: rmse(rows, (r) => r.dz),
  }
})
const poseTiles = computed(() => [
  {
    label: t('evalAccuracy.tile.rmseTotal'),
    value: fmtM(poseStats.value.rmse),
    unit: crsUnit.value,
    tone: tone(poseStats.value.rmse, T.poseRmse),
    hint: t('evalAccuracy.tile.warnAbove', { v: T.poseRmse.warn, unit: crsUnit.value }),
  },
  { label: t('evalAccuracy.tile.rmseH'), value: fmtM(poseStats.value.rmseXY), unit: crsUnit.value, hint: 'XY' },
  { label: t('evalAccuracy.tile.rmseV'), value: fmtM(poseStats.value.rmseZ), unit: crsUnit.value, hint: 'Z' },
  { label: t('evalAccuracy.tile.posesCompared'), value: poseStats.value.n },
])
const poseColumns = [
  { key: 'name', label: C('image'), truncate: true },
  {
    key: 'source',
    label: C('source'),
    format: (v) => (v === 'exif' ? t('evalAccuracy.exif') : t('evalAccuracy.imported')),
  },
  { key: 'dx', label: 'ΔX', align: 'right', format: fmtM },
  { key: 'dy', label: 'ΔY', align: 'right', format: fmtM },
  { key: 'dz', label: 'ΔZ', align: 'right', format: fmtM },
  { key: 'dTotal', label: C('total'), align: 'right', format: fmtM },
]

// ── Scale bars (D6) ──
// Every bar reports a residual, whether or not it defined the scale: with a
// georeference present the bars are independent CHECKS against the CRS fit. That
// is the same rule that keeps the GCP report non-robust — a disagreeing bar is
// exactly the disagreement the report exists to surface.
const scaleRows = ref([])
const scaleResolved = ref({ unit: 'model', scale: 1, source: null })
const scaleLoading = ref(true)
async function refreshScale() {
  scaleLoading.value = true
  try {
    scaleResolved.value = await recon.effectiveFrameSpec()
    const rows = await recon.scaleBarReport(scaleResolved.value.unit !== 'model' ? scaleResolved.value.scale : null)
    scaleRows.value = rows.map((r) => ({ ...r, absResidual: r.residualM == null ? null : Math.abs(r.residualM) }))
  } finally {
    scaleLoading.value = false
  }
}
const scaleStats = computed(() => {
  const used = scaleRows.value.filter((r) => r.enabled && r.residualM != null)
  const weightedSquaredError = used.reduce((sum, r) => {
    const weight = r.accuracyM > 0 ? 1 / (r.accuracyM * r.accuracyM) : 1
    return sum + weight * r.residualM * r.residualM
  }, 0)
  const weightSum = used.reduce((sum, r) => sum + (r.accuracyM > 0 ? 1 / (r.accuracyM * r.accuracyM) : 1), 0)
  return {
    n: used.length,
    total: scaleRows.value.length,
    rms: weightSum ? Math.sqrt(weightedSquaredError / weightSum) : null,
    worst: used.length ? Math.max(...used.map((r) => Math.abs(r.residualM))) : null,
    unmeasured: scaleRows.value.filter((r) => r.enabled && r.modelDistance == null).length,
  }
})
const scaleTiles = computed(() => {
  const s = scaleStats.value
  const src = scaleResolved.value.source
  return [
    {
      label: t('evalAccuracy.tile.scaleSource'),
      value: t('evalAccuracy.tile.scaleSourceValue', { src: src ?? 'none' }),
      tone: src ? undefined : 'warn',
      hint: src === 'georef' ? t('evalAccuracy.tile.scaleChecks') : src ? null : t('evalAccuracy.tile.scaleNone'),
    },
    {
      label: t('evalAccuracy.tile.metresPerUnit'),
      value: scaleResolved.value.unit !== 'model' ? sig(scaleResolved.value.scale, 6) : '—',
    },
    { label: t('evalAccuracy.tile.weightedRms'), value: s.rms == null ? '—' : sig(s.rms, 3), unit: 'm' },
    { label: t('evalAccuracy.tile.worst'), value: s.worst == null ? '—' : sig(s.worst, 3), unit: 'm' },
    { label: t('evalAccuracy.tile.barsReported'), value: pair(s.n, s.total) },
    {
      label: t('evalAccuracy.tile.unmeasurable'),
      value: s.unmeasured,
      tone: s.unmeasured ? 'warn' : undefined,
      hint: s.unmeasured ? t('evalAccuracy.tile.unmeasurableHint') : null,
    },
  ]
})
const scaleColumns = [
  { key: 'name', label: C('bar'), truncate: true },
  { key: 'enabled', label: C('inFit'), format: (v) => (v ? t('evalAccuracy.yes') : t('evalAccuracy.no')) },
  { key: 'knownDistanceM', label: C('known'), align: 'right', format: (v) => (v == null ? '—' : `${sig(v, 6)} m`) },
  {
    key: 'accuracyM',
    label: '± 1σ',
    align: 'right',
    format: (v) => (v == null ? t('evalAccuracy.equalWeight') : `${sig(v, 3)} m`),
  },
  { key: 'modelDistance', label: C('model'), align: 'right', format: (v) => (v == null ? '—' : sig(v, 6)) },
  { key: 'measuredM', label: C('measured'), align: 'right', format: (v) => (v == null ? '—' : `${sig(v, 6)} m`) },
  {
    key: 'residualM',
    label: C('residual'),
    align: 'right',
    format: (v, r) => (v == null ? tx(r.reason) || '—' : `${v >= 0 ? '+' : '−'}${sig(Math.abs(v), 3)} m`),
  },
  {
    key: 'normalizedResidual',
    label: C('normalized'),
    align: 'right',
    format: (v) => (v == null ? '—' : `${fix(v, 2)}σ`),
  },
]

// ── DEM vs GCPs ──
const demGcps = computed(() =>
  gcpsStore.gcps.filter(
    (g) =>
      g.enabled !== false &&
      (g.role === 'control' || g.role === 'check') &&
      Number.isFinite(g.x) &&
      Number.isFinite(g.y) &&
      Number.isFinite(g.z),
  ),
)
// A block-built DEM (SAT-3) is sampled at full resolution from its COG; the overview's
// rows stand in until those arrive.
const demRowsFull = shallowRef(null)
watch(
  [() => recon.dem, demGcps],
  async ([dem, gcps], _old, onCleanup) => {
    let stale = false
    onCleanup(() => {
      stale = true
    })
    demRowsFull.value = null
    if (!dem?.cog || !gcps.length) return
    const rows = await sampleDemAtGcpsFull(dem, gcps)
    if (!stale) demRowsFull.value = rows
  },
  { immediate: true },
)
const demRows = computed(() =>
  (demRowsFull.value ?? sampleDemAtGcps(recon.dem, demGcps.value)).map((r) => ({
    id: r.gcpId,
    ...r,
    absDz: r.dz == null ? null : Math.abs(r.dz),
  })),
)
// ── Vertical datum check (core/eval/datumMix.js): an offset of ±N between camera
// positions, checkpoints or the DEM and the GCPs ──
const geoidN = ref(null)
watch(
  // Every comparison here is against the GCPs, so N is taken at them.
  [() => projects.currentCrs, () => gcpsStore.gcps.length],
  async (_n, _o, onCleanup) => {
    let stale = false
    onCleanup(() => (stale = true))
    const n = await geoidUndulationAt(gcpsStore.gcps, projects.currentCrs)
    if (!stale) geoidN.value = n
  },
  { immediate: true },
)
const datumWarnings = computed(() => {
  const groups = [
    { kind: 'poses', dz: poseRows.value.map((r) => r.dz) },
    { kind: 'checkpoints', dz: gcpRows.value.filter((r) => r.enabled && r.role === 'check').map((r) => r.dz) },
    { kind: 'demGcps', dz: recon.dem ? demRows.value.map((r) => r.dz) : [] },
  ]
  const len = (v) => `${fix(v, 2)} ${crsUnit.value}`
  return datumMixFindings({
    groups,
    N: geoidN.value,
    metresPerUnit: metresPerCrsUnit(projects.currentCrs) ?? 1,
  }).map((f) => datumMixMessage(f, len))
})
const demStats = computed(() => {
  const sampled = demRows.value.filter((r) => r.dz != null)
  const n = sampled.length
  return {
    n,
    outside: demRows.value.length - n,
    rmse: rmse(sampled, (r) => r.dz),
    bias: n ? sampled.reduce((a, r) => a + r.dz, 0) / n : null,
  }
})
const demTiles = computed(() => [
  {
    label: t('evalAccuracy.tile.dzRmse'),
    value: fmtM(demStats.value.rmse),
    unit: crsUnit.value,
    tone: tone(demStats.value.rmse, T.demDzRmse),
    hint: t('evalAccuracy.tile.warnAbove', { v: T.demDzRmse.warn, unit: crsUnit.value }),
  },
  {
    label: t('evalAccuracy.tile.bias'),
    value: fmtM(demStats.value.bias),
    unit: crsUnit.value,
    tone: demStats.value.bias != null && Math.abs(demStats.value.bias) > 0.5 ? 'warn' : undefined,
    hint: t('evalAccuracy.tile.biasHint'),
  },
  { label: t('evalAccuracy.tile.sampled'), value: demStats.value.n },
  {
    label: t('evalAccuracy.tile.outside'),
    value: demStats.value.outside,
    tone: demStats.value.outside ? 'warn' : undefined,
  },
])
// ── Reference DEM hold (F13) ──
const holdTiles = computed(() => {
  const h = hold.value
  if (!h) return []
  const first = h.rounds[0],
    last = h.after ?? h.rounds.at(-1)
  return [
    {
      label: t('evalAccuracy.tile.held'),
      value: first?.used ?? 0,
      hint: t('evalAccuracy.tile.heldHint', { n: first?.candidates ?? 0 }),
    },
    { label: t('evalAccuracy.tile.leftOut'), value: first?.rejected ?? 0, hint: t('evalAccuracy.tile.leftOutHint') },
    {
      label: t('evalAccuracy.tile.nmadBefore'),
      value: fmtM(first?.nmad),
      unit: crsUnit.value,
      hint: t('evalAccuracy.tile.vsDem'),
    },
    {
      label: t('evalAccuracy.tile.nmadAfter'),
      value: fmtM(last?.nmad),
      unit: crsUnit.value,
      hint: t('evalAccuracy.tile.vsDem'),
    },
    {
      label: t('evalAccuracy.tile.medianAfter'),
      value: fmtM(last?.median),
      unit: crsUnit.value,
      hint: t('evalAccuracy.tile.minusDem'),
    },
  ]
})
const holdRows = computed(() => {
  const h = hold.value
  if (!h) return []
  const rows = h.rounds.map((r, i) => ({ id: i, when: t('evalAccuracy.round', { n: i + 1 }), ...r }))
  if (h.after) rows.push({ id: 'after', when: t('evalAccuracy.after'), ...h.after })
  return rows
})
const holdColumns = [
  { key: 'when', label: C('when') },
  { key: 'used', label: C('held'), align: 'right' },
  { key: 'rejected', label: C('leftOut'), align: 'right' },
  { key: 'median', label: C('medianDh'), align: 'right', format: fmtM },
  { key: 'nmad', label: 'NMAD', align: 'right', format: fmtM },
]
// ── Precision and control check ──
const imageNameByUuid = (u) => imagesStore.images.find((im) => im.uuid === u)?.name ?? u
const fmtDeg = (v) => (v == null ? '—' : sig(v, 2))
const fmtF = (v) => (v == null ? '—' : fix(v, 2))
const precisionTiles = computed(() => {
  const p = precision.value
  if (!tested.value) return []
  const cs = p.cameraStats
  const items = [...p.positions, ...p.gcps]
  const failing = items.filter((q) => q.verdict === 'fail').length
  const excluded = items.filter((q) => q.verdict === 'excluded').length
  return [
    {
      label: t('evalAccuracy.tile.sigma0'),
      value: fmtF(p.sigma0),
      hint: t('evalAccuracy.tile.sigma0Hint'),
    },
    ...(cs
      ? [
          {
            label: t('evalAccuracy.tile.camSigma'),
            value: [cs.e, cs.n, cs.u].map(fmtM).join(' / '),
            unit: 'm',
            hint: t('evalAccuracy.tile.camSigmaHint'),
          },
          {
            label: t('evalAccuracy.tile.oriSigma'),
            value: pair(fmtDeg(cs.tilt), fmtDeg(cs.swing)),
            unit: '°',
            hint: t('evalAccuracy.tile.oriSigmaHint'),
          },
        ]
      : []),
    ...(p.ties.n
      ? [
          {
            label: t('evalAccuracy.tile.tieSigma'),
            value: pair(fmtM(p.ties.h.median), fmtM(p.ties.v.median)),
            unit: 'm',
            hint: t('evalAccuracy.tile.tieSigmaHint', {
              h: fmtM(p.ties.h.p95),
              v: fmtM(p.ties.v.p95),
              n: p.ties.n,
            }),
          },
        ]
      : []),
    {
      label: t('evalAccuracy.tile.controlCheck'),
      value: pair(failing, excluded),
      tone: failing ? 'warn' : excluded ? 'warn' : 'ok',
      hint: t('evalAccuracy.tile.controlCheckHint', { n: items.filter((q) => q.verdict !== 'unchecked').length }),
    },
  ]
})
const GROUP_ORDER = ['ties', 'marks', 'gcps', 'dem', 'positions', 'orientations']
const groupRows = computed(() =>
  GROUP_ORDER.filter((k) => precision.value?.groups?.[k]).map((k) => ({
    id: k,
    kind: t(`evalAccuracy.group.${k}`),
    ...precision.value.groups[k],
  })),
)
const groupColumns = [
  { key: 'kind', label: C('kind') },
  { key: 'n', label: C('count'), align: 'right' },
  { key: 'r', label: C('redundancy'), align: 'right', format: (v) => fix(v, 1) },
  { key: 'sigma0', label: 'σ0', align: 'right', format: fmtF },
]
// Each camera's σ (precisionSummary: E, N, Up in m; angles in ° about the camera's own
// axes, the last its swing), the least fixed first.
const cameraSigmaRows = computed(() =>
  tested.value ? (precision.value.cameras ?? []).map((c) => ({ id: c.uuid, name: imageNameByUuid(c.uuid), ...c })) : [],
)
const cameraSigmaColumns = [
  { key: 'name', label: C('image'), truncate: true },
  { key: 'e', label: 'σE', align: 'right', format: fmtM },
  { key: 'n', label: 'σN', align: 'right', format: fmtM },
  { key: 'u', label: 'σUp', align: 'right', format: fmtM },
  { key: 'x', label: C('sigmaAboutX'), align: 'right', format: fmtDeg },
  { key: 'y', label: C('sigmaAboutY'), align: 'right', format: fmtDeg },
  { key: 'z', label: C('sigmaSwing'), align: 'right', format: fmtDeg },
]
const controlRows = computed(() => {
  const p = precision.value
  if (!tested.value) return []
  const row = (q, kind, i) => ({
    id: `${kind}:${q.uuid ?? q.name ?? i}`,
    name: kind === 'position' ? imageNameByUuid(q.uuid) : (q.name ?? '—'),
    kind: t(`evalAccuracy.controlKind.${kind}`),
    dE: q.d?.[0] ?? null,
    dN: q.d?.[1] ?? null,
    dU: q.d?.[2] ?? null,
    dTotal: q.d ? Math.hypot(...q.d) : null,
    ratio: q.ratio ?? null,
    verdict: t(`evalAccuracy.verdict.${q.verdict}`),
  })
  return [...p.positions.map((q, i) => row(q, 'position', i)), ...p.gcps.map((q, i) => row(q, 'gcp', i))]
})
const controlColumns = [
  { key: 'name', label: C('name'), truncate: true },
  { key: 'kind', label: C('kind') },
  { key: 'dE', label: 'ΔE', align: 'right', format: fmtM },
  { key: 'dN', label: 'ΔN', align: 'right', format: fmtM },
  { key: 'dU', label: 'ΔUp', align: 'right', format: fmtM },
  { key: 'dTotal', label: C('total'), align: 'right', format: fmtM },
  { key: 'ratio', label: C('testRatio'), align: 'right', format: fmtF },
  { key: 'verdict', label: C('verdict') },
]
const demColumns = [
  { key: 'name', label: C('gcp'), truncate: true },
  { key: 'demZ', label: C('demZ'), align: 'right', format: fmtM },
  { key: 'gcpZ', label: C('gcpZ'), align: 'right', format: fmtM },
  { key: 'dz', label: 'ΔZ', align: 'right', format: (v, r) => (r.dz == null ? t('evalAccuracy.outside') : fmtM(v)) },
  { key: 'absDz', label: '|ΔZ|', align: 'right', format: fmtM },
]
</script>

<template>
  <WarnBox v-for="(m, i) in datumWarnings" :key="i">
    <strong>{{ t('evalAccuracy.datumMix.title') }}.</strong> {{ tx(m) }}
  </WarnBox>
  <div v-if="demOffer" class="dem-offer">
    <p>{{ t('evalAccuracy.demOffer.text') }}</p>
    <button class="btn" :title="t('evalAccuracy.demOffer.title')" @click="emit('action', { command: 'georeference' })">
      {{ t('evalAccuracy.demOffer.button') }}
    </button>
  </div>
  <div class="seg-row">
    <button v-for="id in TABS" :key="id" class="seg-btn" :class="{ active: tab === id }" @click="tab = id">
      {{ t(`evalAccuracy.tab.${id}`) }}
    </button>
  </div>

  <!-- GCP accuracy -->
  <template v-if="tab === 'gcps'">
    <div v-if="gcpLoading" class="eval-loading">{{ t('evalAccuracy.computing') }}</div>
    <template v-else>
      <AccuracyHistory />
      <StatTiles :tiles="gcpTiles" />
      <DataTable
        :columns="gcpColumns"
        :rows="gcpRows"
        sort-key="dTotal"
        sort-dir="desc"
        :empty-text="t('evalAccuracy.noGcps')"
      >
        <template #cell-enabled="{ row }">
          <input
            type="checkbox"
            class="checkbox"
            :checked="row.enabled"
            :disabled="toggling || runLocked"
            :title="toggling ? t('evalAccuracy.refitting') : runLocked ? t('ribbon.reason.running') : ''"
            @click.stop="onToggle(row)"
          />
        </template>
        <template #expanded="{ row }">
          <div v-if="row.observations.length" class="obs-list">
            <div v-for="o in row.observations" :key="o.imageId" class="obs-row">
              <span class="obs-name">{{ imageName(o.imageId) }}</span>
              <span class="obs-px">{{ o.reprojPx != null ? t('evalAccuracy.px', { v: o.reprojPx }) : '—' }}</span>
            </div>
          </div>
          <div v-else class="obs-empty">{{ t('evalAccuracy.noObs') }}</div>
        </template>
      </DataTable>
      <p class="eval-note">
        {{ t('evalAccuracy.gcpNote') }}
      </p>
    </template>
  </template>

  <!-- Pose residuals -->
  <template v-else-if="tab === 'poses'">
    <div v-if="!recon.georef" class="eval-loading">{{ t('evalAccuracy.georefFirst') }}</div>
    <template v-else>
      <StatTiles :tiles="poseTiles" />
      <DataTable
        :columns="poseColumns"
        :rows="poseRows"
        sort-key="dTotal"
        sort-dir="desc"
        :empty-text="t('evalAccuracy.noPoses')"
      />
      <p class="eval-note">{{ t('evalAccuracy.poseNote') }}</p>
    </template>
  </template>

  <!-- Scale bars -->
  <template v-else-if="tab === 'scale'">
    <div v-if="scaleLoading" class="eval-loading">{{ t('evalAccuracy.measuring') }}</div>
    <template v-else>
      <StatTiles :tiles="scaleTiles" />
      <DataTable
        :columns="scaleColumns"
        :rows="scaleRows"
        sort-key="absResidual"
        sort-dir="desc"
        :empty-text="t('evalAccuracy.noBars')"
      />
      <p class="eval-note">
        {{ t('evalAccuracy.scaleNote') }}
      </p>
    </template>
  </template>

  <!-- Reference DEM hold -->
  <template v-else-if="tab === 'hold' && hold">
    <StatTiles :tiles="holdTiles" />
    <DataTable :columns="holdColumns" :rows="holdRows" />
    <p class="eval-note">
      {{
        t('evalAccuracy.holdNote', {
          reference: hold.reference,
          sigma: fmtM(hold.sigma),
          unit: crsUnit,
          frame: hold.frame === 'gcps' ? 'gcps' : 'poses',
        })
      }}
    </p>
  </template>

  <!-- Precision and control check -->
  <template v-else-if="tab === 'precision' && precision">
    <div v-if="!tested" class="eval-loading">
      {{ t('evalAccuracy.precisionNone', { why: precision.status === 'too-large' ? 'tooLarge' : precision.status }) }}
    </div>
    <template v-else>
      <div v-if="precision.status === 'approximate'" class="warn-box">{{ t('evalAccuracy.precisionApprox') }}</div>
      <StatTiles :tiles="precisionTiles" />
      <DataTable v-if="precision.status === 'ok'" :columns="groupColumns" :rows="groupRows" />
      <DataTable
        :columns="controlColumns"
        :rows="controlRows"
        sort-key="ratio"
        sort-dir="desc"
        :empty-text="t('evalAccuracy.noControl')"
      />
      <DataTable
        v-if="cameraSigmaRows.length"
        :columns="cameraSigmaColumns"
        :rows="cameraSigmaRows"
        sort-key="u"
        sort-dir="desc"
      />
      <p class="eval-note">{{ t('evalAccuracy.precisionNote', { stage: precision.stage }) }}</p>
    </template>
  </template>

  <!-- DEM vs GCPs -->
  <template v-else>
    <div v-if="!recon.dem" class="eval-loading">{{ t('evalAccuracy.noDem') }}</div>
    <template v-else>
      <StatTiles :tiles="demTiles" />
      <DataTable
        :columns="demColumns"
        :rows="demRows"
        sort-key="absDz"
        sort-dir="desc"
        :empty-text="t('evalAccuracy.noDemGcps')"
      />
      <p class="eval-note">
        {{ t('evalAccuracy.demNote') }}
      </p>
    </template>
  </template>
</template>

<style scoped>
.eval-loading {
  padding: 24px;
  text-align: center;
  color: var(--text-dim);
}
.dem-offer {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--text-dim);
}
.dem-offer p {
  flex: 1;
  margin: 0;
}
.dem-offer .btn {
  flex-shrink: 0;
}
.eval-note {
  font-size: 11px;
  color: var(--text-dim);
  margin: 2px 0 0;
}
.obs-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.obs-row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  font-size: 12px;
}
.obs-name {
  color: var(--text);
}
.obs-px {
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
}
.obs-empty {
  font-size: 12px;
  color: var(--text-dim);
}
</style>
