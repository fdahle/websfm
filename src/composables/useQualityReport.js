// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { render } from '../core/i18n/index.js'
import { msg, scoped } from '../core/i18n/msg.js'
import { linearCrsUnit, metresPerCrsUnit } from '../core/crs.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
// Shared assembly for the Quality Report hub (PLAN-eval-quality-hub). Marshals the
// reactive stores into the PLAIN snapshot the pure `core/eval/*` fns consume, so the
// Overview health rows and the exported HTML report are built from ONE source and
// cannot drift. Sync pieces are reactive computeds; the async pieces (the GCP report)
// are pulled on demand, keyed on `recon.healthDirty` so a GCP prune refreshes them.

import { computed } from 'vue'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { usePosesStore } from '../stores/usePosesStore.js'
import { demLayerTest } from './demLayerTest.js'
import { sparseModelStats } from '../core/eval/sparseStats.js'
import { completedMatchGraphHealth } from '../core/eval/matchGraph.js'
import { perImageResiduals, unregisteredReason, leftOutPhotos, secondaryModelOf } from '../core/eval/imageStats.js'
import { sampleDemAtGcpsFull } from '../utils/demCogSample.js'
import { geoidUndulationAt } from '../utils/geoidAt.js'
import { datumMixFindings, datumMixMessage } from '../core/eval/datumMix.js'
import { residualField } from '../core/eval/residualField.js'
import { colourSafe } from './useUiSettings.js'
import { compareDemToReference } from '../core/eval/demCompare.js'
import { rasterUnits } from '../core/products/rasterUnits.js'
import { focalDelta } from '../core/eval/calibration.js'
import { projectHealth } from '../core/eval/health.js'
import { estimatedIntrinsics } from '../core/sfm/cameraEstimated.js'
import { resolveK } from '../core/sfm/reconstruction.js'
import { buildReportHtml } from '../core/products/report.js'
import { reportText } from '../core/products/reportText.js'
import { runStripRows, trackLengthChart } from '../core/eval/reportExtras.js'
import {
  asprsDemSection,
  asprsReportSection,
  checkpointResiduals,
  circularLinearSection,
} from '../core/eval/asprsAccuracy.js'
import { methodsUsed } from '../core/help/methodsUsed.js'
import { citeShort, formatReference } from '../core/help/references.js'
import { isFisheyeModel } from '../core/sfm/distortion.js'
import { buildProjectDigest, digestToMarkdown, digestToJson } from '../core/eval/summaryDigest.js'
import { buildVerdict } from '../core/sfm/verdict.js'
import { changedFlags } from '../stores/tuningOverrides.js'
import {
  featureHasher,
  matchHasher,
  featureRows,
  matchRows,
  FINGERPRINT_ALGORITHM,
} from '../core/eval/runFingerprint.js'

// The DEM comparison's words (quality.demRef.*): the Products section shows them in the
// user's language; the exported report renders them in English (renderTile).
const Q = scoped('quality.demRef')
// The health rows with their label and hint as text: in English for the digest (a bug
// report), in the report's language for the exported report.
const renderHealthRows = (rows, lang = 'en') =>
  rows.map((r) => ({ ...r, label: render(r.label, lang), hint: r.hint == null ? r.hint : render(r.hint, lang) }))
const renderTile = (tile, lang = 'en') => ({
  ...tile,
  label: render(tile.label, lang),
  value: render(tile.value, lang),
  hint: tile.hint == null ? tile.hint : render(tile.hint, lang),
})

// Roles the report names. 'marker' is a scale-bar endpoint (no surveyed position),
// so a binary control/check ternary would silently mislabel it as ground control.
const REPORT_ROLES = ['control', 'check', 'marker']

// DEM vs reference DEM: one comparison, cached at module scope so reopening the hub,
// switching sections and the HTML export reuse it. Keyed on everything that moves
// the numbers: the DEM build, the reference raster, its vertical offset and CRS.
let demRefCache = null // { key, promise }
let demRefLastRasterId = null
let demRefLastFilters = {} // { stableSetId, areaSetId }: the hub's last choice, for the export

// A product preview as a JPEG data URL at most `maxSide` px, on white (a DEM's no-data
// is transparent), so the exported report stays a few hundred KB per picture.
async function previewDataUrl(blob, maxSide = 900) {
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * k)),
    h = Math.max(1, Math.round(bmp.height * k))
  const canvas = new OffscreenCanvas(w, h)
  // Read back (convertToBlob): a CPU-backed canvas, so a lost GPU never yields black.
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close?.()
  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  const bytes = new Uint8Array(await out.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/jpeg;base64,${btoa(bin)}`
}

// The exported report's scale-bar rows (stores/reconstruction/scaling.js ▸ scaleBarReport):
// written out as text in the report's language, as the rest of the report.
export const scaleBarRows = (barRows, lang = 'en') => {
  const { say, sig, num } = reportText(lang)
  return barRows.map((b) => ({
    name: b.name,
    used: say(msg(b.enabled ? 'qualityExport.scale.yes' : 'qualityExport.scale.no')),
    known: b.knownDistanceM == null ? '—' : `${sig(b.knownDistanceM, 6)} m`,
    sigma: b.accuracyM == null ? say(msg('qualityExport.scale.equalWeight')) : `${sig(b.accuracyM, 3)} m`,
    measured: b.measuredM == null ? '—' : `${sig(b.measuredM, 6)} m`,
    residual:
      b.residualM == null
        ? render(b.reason, lang) || '—'
        : `${b.residualM >= 0 ? '+' : '−'}${sig(Math.abs(b.residualM), 3)} m`,
    normalized: b.normalizedResidual == null ? '—' : `${num(b.normalizedResidual, 2)}σ`,
  }))
}

export function useQualityReport() {
  const recon = useReconstructionStore()
  const imagesStore = useImagesStore()
  const matchesStore = useMatchesStore()
  const sensorsStore = useSensorsStore()
  const gcpsStore = useGcpsStore()
  const external = useExternalStore()

  const cameras = computed(() => recon.sparseCameras)
  const points = computed(() => recon.mainSparseCloud?.points ?? [])
  const imageIds = computed(() => imagesStore.images.map((im) => im.uuid))
  const nameByUuid = computed(() => new Map(imagesStore.images.map((im) => [im.uuid, im.name])))
  const projects = useProjectsStore()
  const crsUnit = computed(() => linearCrsUnit(projects.currentCrs))
  // The georeference's height datum, in words for the report (`say`: its language).
  const verticalDatumLabel = (say) => {
    const d = recon.validGeoref?.verticalDatum ?? 'unknown'
    if (d === 'unknown') return say(msg('qualityExport.gcp.datum.unknown'))
    if (d === 'ellipsoidal') return say(msg('qualityExport.gcp.datum.ellipsoidal'))
    return d.startsWith('geoid:') ? say(msg('qualityExport.gcp.datum.geoid', { name: d.slice(6) })) : d
  }

  // Heavy per-model statistics, computed once per model and shared by every section,
  // the export and the digest (core/eval/sparseStats.js memoises on the model's
  // identity) — not once per section mount, and nothing until the hub reads them.
  const modelStats = computed(() => sparseModelStats(cameras.value, points.value))
  const reproj = computed(() => modelStats.value.reproj)
  const histogram = computed(() => modelStats.value.histogram)
  const perImage = computed(() => modelStats.value.perImage)
  const coverage = computed(() => modelStats.value.coverage)
  // Photos per patch of ground (aerial): only computed when the Coverage section reads it.
  const overlap = computed(() => modelStats.value.overlap)

  // Null before matching has produced any terminal result; an empty accepted
  // graph after a completed run remains a real (split) result.
  const graph = computed(() => completedMatchGraphHealth(matchesStore.matchStore.values(), imageIds.value))

  const selfCal = computed(() => recon.summary?.selfCalDistortion ?? null)

  // Per-sensor refined-vs-nominal focal (reused by the calibration section + health).
  const sensorRows = computed(() => {
    const cams = cameras.value
    return sensorsStore.sensors
      .map((sensor) => {
        const imgs = imagesStore.images.filter((im) => im.sensorId === sensor.id)
        const cs = imgs.map((im) => cams.get(im.uuid)).filter(Boolean)
        const fxs = cs.map((c) => estimatedIntrinsics(c)?.focal).filter((v) => v != null)
        const refinedFx = fxs.length ? fxs.reduce((a, b) => a + b, 0) / fxs.length : null
        const rep = imgs.find((im) => im.meta) ?? imgs[0]
        const nominal = rep ? resolveK(rep.meta ?? {}, sensor) : null
        const delta = focalDelta(refinedFx, nominal?.fx ?? null)
        return {
          id: sensor.id,
          label: sensor.label,
          nCams: cs.length,
          refinedFx,
          nominalFx: nominal?.fx ?? null,
          delta,
        }
      })
      .filter((r) => r.nCams > 0)
  })
  const uuidsOfSensor = (id) => imagesStore.images.filter((im) => im.sensorId === id).map((im) => im.uuid)
  const focalDeltas = computed(() => sensorRows.value.map((r) => r.delta.deltaPct))

  // Mean per-map valid-depth coverage %, from the index meta (or live planes).
  const depth = computed(() => {
    const meta = recon.depthMapsMeta
    let rows
    if (meta.length) {
      rows = meta.map((m) => ({ valid: m.validPx, px: m.width * m.height }))
    } else {
      rows = [...recon.depthMaps.values()].map((m) => {
        let valid = 0
        for (let i = 0; i < (m.depth?.length ?? 0); i++) if (m.depth[i] > 0) valid++
        return { valid, px: m.width * m.height }
      })
    }
    if (!rows.length) return null
    const pcts = rows.filter((r) => r.valid != null && r.px).map((r) => (r.valid / r.px) * 100)
    if (!pcts.length) return { coveragePct: null, mapCount: recon.depthMapCount }
    return { coveragePct: pcts.reduce((a, b) => a + b, 0) / pcts.length, mapCount: recon.depthMapCount }
  })

  // Async pull of the georef-dependent reports (GCP is async; pose/DEM are sync but
  // gated on the same georef, so grouped here). Returns the parts, keyed on caller.
  async function georefReports() {
    if (!recon.georef) return { gcpReport: null, poseReport: null, demCheck: null }
    const gcpReport = await recon.gcpAccuracyReport()
    const poseReport = recon.poseResidualReport()
    const gcps = gcpsStore.gcps.filter((g) => g.enabled !== false && g.x != null && g.y != null)
    const demCheck = recon.dem && gcps.length ? await sampleDemAtGcpsFull(recon.dem, gcps) : null
    return { gcpReport, poseReport, demCheck }
  }

  // The full plain snapshot for projectHealth + the health rows. Async for the GCP
  // report; call on hub open and whenever recon.healthDirty changes.
  async function computeHealth() {
    const { gcpReport, poseReport, demCheck } = await georefReports()
    const snapshot = {
      imageCount: imagesStore.images.length,
      registeredCount: cameras.value.size,
      reproj: points.value.length ? reproj.value : null,
      histogram: points.value.length ? histogram.value : null,
      graph: graph.value,
      selfCal: selfCal.value,
      focalDeltas: focalDeltas.value.length ? focalDeltas.value : null,
      gcpReport,
      poseReport,
      demCheck,
      depth: depth.value,
      crsUnit: crsUnit.value,
      // Georeferencing is an aerial step (the ribbon offers it there only).
      georef:
        projects.currentSceneType === 'object'
          ? undefined
          : recon.validGeoref
            ? (recon.validGeoref.crs ?? projects.currentCrs)
            : null,
      hasGcps: gcpsStore.gcps.some((g) => g.enabled !== false),
      hasPositions: usePosesStore().poses.some(
        (p) => p.enabled !== false && Number.isFinite(p.x) && Number.isFinite(p.y),
      ),
      // Photos per patch of ground: an aerial block's measure only (around an object
      // the top-down map means nothing).
      overlapShares:
        projects.currentSceneType !== 'object' && points.value.length && overlap.value?.cols
          ? overlap.value.shares
          : null,
    }
    // The reports come back with the rows so callers that need both (the export)
    // don't pull them a second time: gcpAccuracyReport re-triangulates every GCP,
    // and two pulls could straddle a mid-edit change and disagree.
    return { snapshot, rows: projectHealth(snapshot), gcpReport, poseReport, demCheck }
  }

  // Computed DEM minus the reference DEM `rasterId`, over their overlap (core/eval/
  // demCompare.js), plus what the reader needs to trust the sign and the units.
  // Throws with a user-facing reason (model-frame DEM, unreadable reference).
  // → null without a DEM or that raster, else { ...comparison, demUnit, refUnit,
  //   reference: { id, name, datum, accuracy, vOffset, conversion }, warnings: string[] }
  //   `filters`: { stableSetId, areaSetId } — polygon layers (useFootprintsStore) that
  //   limit the comparison to stable ground and to an area of interest; the result's
  //   `filters` names them and counts the cells they left out.
  function demReferenceComparison(rasterId, filters = demRefLastFilters) {
    const dem = recon.dem
    const meta = external.rasterById(rasterId)
    if (!dem || !meta || meta.kind !== 'dem') return Promise.resolve(null)
    demRefLastRasterId = rasterId
    demRefLastFilters = filters
    const footprints = useFootprintsStore()
    const layer = (id) => (id ? (footprints.sets.find((s) => s.id === id) ?? null) : null)
    const stable = layer(filters.stableSetId),
      area = layer(filters.areaSetId)
    const key = [
      stable ? `${stable.id}:${stable.footprints.length}` : '',
      area ? `${area.id}:${area.footprints.length}` : '',
      dem.createdAt,
      dem.width,
      dem.height,
      dem.crs,
      meta.id,
      meta.crs,
      meta.vOffset || 0,
      meta.planeStyleStamp ?? '',
      dem.verticalDatum ?? '',
      meta.verticalDatum ?? '',
    ].join('|')
    if (demRefCache?.key === key) return demRefCache.promise
    const promise = (async () => {
      // Strict: a reference hole is missing coverage, not a neighbour's height. In
      // the DEM's vertical datum when the reference's converts to it.
      const { sample, conversion } = await external.referenceDemSampler(meta.id, dem.crs ?? null, {
        strict: true,
        datum: dem.verticalDatum ?? null,
      })
      const include = await demLayerTest(dem, [stable, area], projects.currentCrs)
      // A DEM in a CRS is also co-registered (Nuth & Kääb): a horizontal offset against
      // the reference reads as height error on every slope.
      const cmp = await compareDemToReference(dem, sample, {
        include,
        coregister: !!dem.crs && dem.crs !== 'local',
      })
      const demUnit = rasterUnits(dem).vertical
      const refUnit = rasterUnits(meta).vertical
      const warnings = []
      // Only two KNOWN units can disagree: a geographic reference (SRTM, Copernicus
      // in EPSG:4326) has no linear unit to infer its heights from.
      const known = (u) => u === 'm' || u === 'ft' || u === 'US-ft'
      if (known(demUnit) && known(refUnit) && demUnit !== refUnit) {
        warnings.push(Q('warn.units', { dem: demUnit, ref: refUnit }))
      }
      const demDatum = dem.verticalDatum ?? 'unknown',
        refDatum = meta.verticalDatum || 'unknown'
      // A DEM's datum is unknown unless its control declared one (most camera-GPS
      // fits), so only the reference's missing declaration is worth a warning.
      if (refDatum === 'unknown') {
        warnings.push(Q('warn.noDatum'))
      } else if (demDatum !== 'unknown' && !conversion && demDatum !== refDatum) {
        warnings.push(Q('warn.datums', { dem: demDatum, ref: refDatum }))
      }
      if (!meta.crs) warnings.push(Q('warn.noCrs'))
      return {
        ...cmp,
        demUnit,
        refUnit,
        warnings,
        filters: { stable: stable?.name ?? null, area: area?.name ?? null, excluded: cmp.excluded },
        reference: {
          id: meta.id,
          name: meta.name,
          datum: meta.verticalDatum || 'unknown',
          accuracy: meta.verticalAccuracy ?? null,
          vOffset: meta.vOffset || 0,
          // { from, to, min, max }: the geoid separation added to the reference heights.
          conversion: conversion && Number.isFinite(conversion.min) ? { ...conversion } : null,
        },
      }
    })()
    demRefCache = { key, promise }
    promise.catch(() => {
      if (demRefCache?.promise === promise) demRefCache = null
    })
    return promise
  }

  // The headline tiles for a comparison — the hub section and the export share them.
  function demReferenceTiles(cmp) {
    const s = cmp?.stats
    const u = cmp?.demUnit
    const f = (v) => (v == null ? '—' : Q('n3', { v }))
    const signed = (v) => (v == null ? '—' : Q('signed3', { v }))
    const overlap = cmp?.demCells ? (cmp.compared / cmp.demCells) * 100 : null
    const sigma = cmp?.reference?.accuracy
    // A bias is worth flagging once it stands out of the noise: larger than the
    // spread of the differences and than what the reference itself claims.
    const biasLoud = s && Math.abs(s.median) > Math.max(s.nmad, sigma ?? 0)
    return [
      {
        label: Q('tile.median'),
        value: signed(s?.median),
        unit: u,
        tone: s ? (biasLoud ? 'warn' : undefined) : undefined,
        hint: Q('tile.medianHint'),
      },
      {
        label: 'NMAD',
        value: f(s?.nmad),
        unit: u,
        hint: sigma != null ? Q('tile.nmadSigma', { sigma }) : Q('tile.nmadHint'),
      },
      { label: 'RMSE', value: f(s?.rmse), unit: u, hint: Q('tile.rmseHint') },
      {
        label: Q('tile.meanStd'),
        value: s ? Q('pm', { a: signed(s.mean), b: f(s.std) }) : '—',
        unit: u,
      },
      { label: 'LE90', value: f(s?.le90), unit: u, hint: Q('tile.le90Hint') },
      { label: Q('tile.minMax'), value: s ? Q('slash', { a: signed(s.min), b: signed(s.max) }) : '—', unit: u },
      {
        label: Q('tile.overlap'),
        value: overlap == null ? '—' : Q('n1', { v: overlap }),
        unit: '%',
        tone: overlap != null && overlap < 50 ? 'warn' : undefined,
        hint: Q('tile.overlapHint', { n: cmp?.compared ?? 0, total: cmp?.demCells ?? 0 }),
      },
      // Nuth & Kääb: where the DEM sits against the reference, and its spread once
      // moved there. A large offset with a much smaller NMAD after it is a
      // georeferencing offset (control from another reference), not a noisy surface.
      ...(cmp?.coreg
        ? [
            {
              label: Q('tile.offset'),
              value: Q('en', { e: signed(cmp.coreg.shift[0]), n: signed(cmp.coreg.shift[1]) }),
              unit: u,
              tone: Math.hypot(...cmp.coreg.shift) > Math.max(s?.nmad ?? 0, sigma ?? 0) ? 'warn' : undefined,
              hint: Q('tile.offsetHint'),
            },
            {
              label: Q('tile.nmadAfter'),
              value: f(cmp.coreg.nmadAfter),
              unit: u,
              hint: Q('tile.nmadAfterHint', { before: f(cmp.coreg.nmadBefore), bias: signed(cmp.coreg.bias) }),
            },
          ]
        : []),
      // A DEM with a support layer: the error where points landed against where the
      // gaps were interpolated, which is usually where the large errors are.
      ...(cmp?.bySupport
        ? [
            {
              label: Q('tile.support'),
              value: Q('slash', { a: f(cmp.bySupport.direct?.rmse), b: f(cmp.bySupport.interpolated?.rmse) }),
              unit: u,
              hint: Q('tile.supportHint', {
                direct: cmp.bySupport.direct?.n ?? 0,
                interp: cmp.bySupport.interpolated?.n ?? 0,
              }),
            },
          ]
        : []),
    ]
  }

  // The export's ASPRS section (core/eval/asprsAccuracy.js) from a GCP accuracy report.
  const asprsSection = (gcpReport, lang = 'en') =>
    asprsReportSection(checkpointResiduals(gcpReport ?? [], gcpsStore.gcps), crsUnit.value, lang)

  // Assemble the full export report object (plain) for buildReportHtml — same numbers
  // the hub shows. Async for the GCP report. `lang`: the language it is written in (the
  // caller loads it first; core/i18n/index.js ▸ loadLanguage).
  async function buildExportReport(projectName, lang = 'en') {
    const { rows, gcpReport, poseReport, demCheck } = await computeHealth()
    const { say, num: f2, int } = reportText(lang)
    // A geoid separation's range, signed, in metres ("+1.23 to +1.45 m").
    const withSign = (v) => `${v >= 0 ? '+' : '−'}${f2(Math.abs(v))}`
    const shiftWords = ({ min, max }) =>
      withSign(min) === withSign(max)
        ? `${withSign(min)} m`
        : say(msg('qualityExport.demRef.range', { min: withSign(min), max: withSign(max) }))
    const sections = []

    // Changed internal tuning values (Debug ▸ Flags) first: every figure below may depend on them.
    if (changedFlags.value.length) {
      sections.push({
        title: say(msg('qualityExport.flags.title')),
        columns: [
          { key: 'key', label: say(msg('qualityExport.flags.flag')) },
          { key: 'value', label: say(msg('qualityExport.value')) },
          { key: 'def', label: say(msg('qualityExport.flags.default')) },
        ],
        rows: changedFlags.value.map((f) => ({
          key: f.key,
          value: JSON.stringify(f.value),
          def: JSON.stringify(f.def),
        })),
        note: say(msg('qualityExport.flags.note')),
      })
    }

    // The runs: what each stage ran with and how long it took (core/eval/reportExtras.js).
    const strip = runStripRows(
      {
        detect: detectConfig.value,
        detectRun: imagesStore.detectRun ?? null,
        detected: imagesStore.images.filter((im) => im.kpStatus === 'done').length,
        matchRun: matchesStore.matchRun ?? null,
        summary: recon.summary ?? null,
        depthSummary: recon.depthMapCount ? (recon.depthSummary ?? null) : null,
        denseSummary: recon.denseSummary ?? null,
        dem: recon.dem ?? null,
        ortho: recon.ortho ?? null,
        unit: crsUnit.value,
      },
      lang,
    )
    if (strip.length) {
      sections.push({
        title: say(msg('qualityExport.runs.title')),
        columns: [
          { key: 'stage', label: say(msg('qualityExport.runs.stage')) },
          { key: 'settings', label: say(msg('qualityExport.runs.settings')), small: true },
          { key: 'time', label: say(msg('qualityExport.runs.time')), align: 'right' },
        ],
        rows: strip,
        note: say(msg('qualityExport.runs.note')),
      })
    }

    // Sparse
    const d = reproj.value
    sections.push({
      title: say(msg('qualityExport.sparse.title')),
      tiles: [
        {
          label: say(msg('qualityExport.sparse.registered')),
          value: `${int(cameras.value.size)} / ${int(imagesStore.images.length)}`,
        },
        { label: say(msg('qualityExport.sparse.points')), value: int(points.value.length) },
        { label: say(msg('qualityExport.sparse.median')), value: f2(d.median), unit: 'px' },
        { label: say(msg('qualityExport.sparse.p95')), value: f2(d.p95), unit: 'px' },
        { label: say(msg('qualityExport.sparse.max')), value: f2(d.max), unit: 'px' },
        { label: say(msg('qualityExport.sparse.observations')), value: int(d.n ?? 0) },
      ],
      columns: [
        { key: 'name', label: say(msg('qualityExport.sparse.image')) },
        { key: 'nObs', label: say(msg('qualityExport.sparse.obs')), align: 'right' },
        { key: 'rms', label: say(msg('qualityExport.sparse.rms')), align: 'right' },
      ],
      rows: perImage.value
        .filter((r) => r.rmsPx != null)
        .sort((a, b) => b.rmsPx - a.rmsPx)
        .slice(0, 20)
        .map((r) => ({ name: nameByUuid.value.get(r.uuid) ?? r.uuid, nObs: r.nObs, rms: f2(r.rmsPx) })),
      chart: trackLengthChart(points.value.length ? histogram.value : null, lang),
      note: say(msg('qualityExport.sparse.note')),
    })

    // The main DEM and orthophoto as small pictures (their previews, scaled down).
    const figs = []
    for (const [p, key] of [
      [recon.dem, 'dem'],
      [recon.ortho, 'ortho'],
    ]) {
      const src = p?.previewBlob ? await previewDataUrl(p.previewBlob).catch(() => null) : null
      const kind = say(msg(`qualityExport.products.${key}`))
      if (src) figs.push({ src, caption: say(msg('qualityExport.products.caption', { kind, name: p.name ?? kind })) })
    }
    if (figs.length) sections.push({ title: say(msg('qualityExport.products.title')), figures: figs })

    // Calibration
    if (sensorRows.value.length) {
      sections.push({
        title: say(msg('qualityExport.calibration.title')),
        columns: [
          { key: 'label', label: say(msg('qualityExport.calibration.sensor')) },
          { key: 'cams', label: say(msg('qualityExport.calibration.cams')), align: 'right' },
          { key: 'refined', label: say(msg('qualityExport.calibration.refined')), align: 'right' },
          { key: 'nominal', label: say(msg('qualityExport.calibration.nominal')), align: 'right' },
          { key: 'delta', label: 'Δ%', align: 'right' },
        ],
        rows: sensorRows.value.map((s) => ({
          label: s.label,
          cams: s.nCams,
          refined: f2(s.refinedFx, 1),
          nominal: f2(s.nominalFx, 1),
          delta: f2(s.delta.deltaPct, 1),
        })),
        fields: sensorRows.value
          .map((s) => ({ s, field: residualField(cameras.value, points.value, uuidsOfSensor(s.id)) }))
          .filter(({ field }) => field)
          .map(({ s, field }) => ({
            field,
            caption: say(msg('qualityExport.calibration.field', { sensor: s.label, n: field.nObs, m: field.magnify })),
          })),
      })
    }

    // Accuracy (GCP)
    if (gcpReport?.length) {
      sections.push({
        title: say(msg('qualityExport.gcp.title')),
        columns: [
          { key: 'name', label: say(msg('qualityExport.gcp.point')) },
          { key: 'role', label: say(msg('qualityExport.gcp.role')) },
          { key: 'views', label: say(msg('qualityExport.gcp.views')), align: 'right' },
          { key: 'dx', label: 'ΔX', align: 'right' },
          { key: 'dy', label: 'ΔY', align: 'right' },
          { key: 'dz', label: 'ΔZ', align: 'right' },
          { key: 'dTotal', label: say(msg('qualityExport.gcp.total')), align: 'right' },
          { key: 'reproj', label: say(msg('qualityExport.gcp.imageRms')), align: 'right' },
          { key: 'normalized', label: say(msg('qualityExport.gcp.normalized')), align: 'right' },
          { key: 'loo', label: say(msg('qualityExport.gcp.loo')), align: 'right' },
        ],
        rows: gcpReport.map((g) => {
          const px = (g.observations ?? []).map((o) => o.reprojPx).filter(Number.isFinite)
          return {
            name: g.name,
            role: say(msg(`qualityExport.gcp.roleLabel.${REPORT_ROLES.includes(g.role) ? g.role : 'control'}`)),
            views: g.viewCount,
            dx: f2(g.dx, 3),
            dy: f2(g.dy, 3),
            dz: f2(g.dz, 3),
            dTotal: f2(g.dTotal, 3),
            reproj: px.length ? f2(Math.sqrt(px.reduce((a, v) => a + v * v, 0) / px.length)) : '—',
            normalized: g.normalized == null ? '—' : `${f2(g.normalized)}σ`,
            loo: f2(g.looTotal, 3),
          }
        }),
        note: say(
          msg('qualityExport.gcp.note', {
            crs: projects.currentCrs,
            unit: crsUnit.value,
            datum: verticalDatumLabel(say),
            k: f2(gcpReport.find((g) => g.k)?.k ?? 1, 6),
          }),
        ),
      })
    }

    // Accuracy at the checkpoints after ASPRS Edition 2 (core/eval/asprsAccuracy.js): the
    // figures a surveyor hands on, with the checkpoints' survey error counted in.
    const asprs = asprsSection(gcpReport, lang)
    if (asprs) sections.push(asprs)
    // CE90 / LE90 beside it: at the checkpoints, else the control points left out one at a time.
    const ceLe = circularLinearSection(gcpReport ?? [], gcpsStore.gcps, crsUnit.value, lang)
    if (ceLe) sections.push(ceLe)
    // Heights offset by ±N against each other: ellipsoidal and geoid heights mixed.
    const datumN = await geoidUndulationAt(gcpsStore.gcps, projects.currentCrs)
    const datumFindings = datumMixFindings({
      groups: [
        { kind: 'poses', dz: (poseReport ?? []).map((r) => r.dz) },
        {
          kind: 'checkpoints',
          dz: checkpointResiduals(gcpReport ?? [], gcpsStore.gcps).map((c) => c.dz),
        },
        { kind: 'demGcps', dz: (demCheck ?? []).map((r) => r.dz) },
      ],
      N: datumN,
      metresPerUnit: metresPerCrsUnit(projects.currentCrs) ?? 1,
    })
    if (datumFindings.length)
      sections.push({
        title: say(msg('evalAccuracy.datumMix.title')),
        note: datumFindings.map((f) => say(datumMixMessage(f, (v) => `${f2(v)} ${crsUnit.value}`))).join(' '),
      })
    // The DEM itself at the same checkpoints (NVA): the product, not the adjustment.
    const demNva = demCheck ? asprsDemSection(demCheck, gcpsStore.gcps, crsUnit.value, lang) : null
    if (demNva) sections.push(demNva)

    // Scale bars (D6). Present whenever bars exist — including in a georeferenced
    // project, where they are independent checks against the CRS fit, and
    // including bars excluded from the fit or not measurable, each with its reason.
    // A bar that vanishes from the report takes the user's measurement with it.
    const resolvedFrame = await recon.effectiveFrameSpec()
    const barRows = await recon.scaleBarReport(resolvedFrame.unit !== 'model' ? resolvedFrame.scale : null)
    if (barRows.length) {
      const src = resolvedFrame.source
      sections.push({
        title: say(msg('qualityExport.scale.title')),
        tiles: [
          {
            label: say(msg('qualityExport.scale.source')),
            value: say(
              msg(
                src === 'georef'
                  ? 'qualityExport.scale.georef'
                  : src === 'scalebars'
                    ? 'qualityExport.scale.bars'
                    : 'qualityExport.scale.none',
              ),
            ),
          },
          {
            label: say(msg('qualityExport.scale.metresPerUnit')),
            value: resolvedFrame.unit !== 'model' ? reportText(lang).sig(resolvedFrame.scale, 6) : '—',
          },
          { label: say(msg('qualityExport.scale.count')), value: int(barRows.length) },
        ],
        columns: [
          { key: 'name', label: say(msg('qualityExport.scale.bar')) },
          { key: 'used', label: say(msg('qualityExport.scale.inFit')) },
          { key: 'known', label: say(msg('qualityExport.scale.known')), align: 'right' },
          { key: 'sigma', label: '± 1σ', align: 'right' },
          { key: 'measured', label: say(msg('qualityExport.scale.measured')), align: 'right' },
          { key: 'residual', label: say(msg('qualityExport.scale.residual')), align: 'right' },
          { key: 'normalized', label: say(msg('qualityExport.gcp.normalized')), align: 'right' },
        ],
        rows: scaleBarRows(barRows, lang),
        note: say(msg(src === 'georef' ? 'qualityExport.scale.noteGeoref' : 'qualityExport.scale.noteBars')),
      })
    }

    // DEM vs reference DEM — the one the hub last compared, else the only one. A
    // failed comparison is reported in place rather than failing the export.
    const refId =
      demRefLastRasterId && external.rasterById(demRefLastRasterId) ? demRefLastRasterId : external.defaultDem?.id
    if (recon.dem && refId) {
      try {
        const cmp = await demReferenceComparison(refId)
        if (cmp) {
          sections.push({
            title: say(msg('qualityExport.demRef.title', { name: cmp.reference.name })),
            tiles: demReferenceTiles(cmp).map((tile) => renderTile(tile, lang)),
            note: [
              say(msg('qualityExport.demRef.base')) +
                (cmp.step > 1 ? say(msg('qualityExport.demRef.step', { step: cmp.step })) : '') +
                (cmp.filters.stable ? say(msg('qualityExport.demRef.stable', { name: cmp.filters.stable })) : '') +
                (cmp.filters.area ? say(msg('qualityExport.demRef.area', { name: cmp.filters.area })) : '') +
                say(msg('qualityExport.demRef.datum', { datum: cmp.reference.datum })) +
                (cmp.reference.conversion
                  ? say(
                      msg('qualityExport.demRef.conversion', {
                        to: cmp.reference.conversion.to,
                        range: shiftWords(cmp.reference.conversion),
                      }),
                    )
                  : '') +
                say(msg('qualityExport.demRef.end')),
              ...cmp.warnings.map((w) => render(w, lang)),
            ].join(' '),
          })
        }
      } catch (err) {
        sections.push({
          title: say(msg('qualityExport.demRef.titlePlain')),
          note: say(msg('qualityExport.demRef.notCompared', { error: String(err?.message ?? err) })),
        })
      }
    }

    // Methods and references: what this project's run used, with the papers it follows
    // (core/help/methodsUsed.js) — the part of a methods section a paper would cite.
    const methods = methodsUsed(
      {
        detector: imagesStore.images.find((im) => im.kpStatus === 'done')?.detector ?? null,
        matcher: matchesStore.matchRun?.matcher ?? null,
        pairing: matchesStore.matchRun?.strategy ?? null,
        verifier: matchesStore.matchRun?.settings?.verifier ?? null,
        sparse: cameras.value.size > 0,
        fisheye:
          sensorsStore.sensors.some((x) => isFisheyeModel(x.distortionModel)) ||
          (recon.summary?.selfCalDistortion ?? []).some((d) => d.fisheye),
        georef: !!recon.georef,
        rollingShutter: !!recon.summary?.rollingShutter?.length,
        demHold: !!recon.summary?.demHold,
        dense: recon.clouds.some((c) => c.kind === 'dense' && !c.imported),
        denseViewSelection: recon.depthSummary?.settings?.viewSelection ?? null,
        densePlanarPrior: !!recon.depthSummary?.settings?.planarPrior,
        denseGeomPass: !!recon.depthSummary?.settings?.geomPass,
        mesh: recon.clouds.some((c) => c.kind === 'mesh' && !c.imported),
        textured: recon.clouds.some((c) => c.kind === 'mesh' && !c.imported && c.texture),
        dem: !!recon.dem,
        demFill: recon.dem?.fillMethod ?? null,
        // The main DEM's own co-registration, else the georeference's.
        coregistration:
          recon.dem?.coregistration?.steps ?? (recon.georef?.coregistered ? recon.coregistration?.steps : null) ?? null,
        ortho: recon.ortho ? (recon.ortho.method ?? {}) : null,
        groundClassified: recon.clouds.some((c) => c.classifiedBy?.ground),
        aboveGroundClassified: recon.clouds.some((c) => c.classifiedBy?.vegetation || c.classifiedBy?.buildings),
      },
      lang,
    )
    if (methods.length) {
      const keys = [...new Set(methods.flatMap((m) => m.refs))]
      sections.push({
        title: say(msg('qualityExport.methods.title')),
        columns: [
          { key: 'step', label: say(msg('qualityExport.methods.step')) },
          { key: 'method', label: say(msg('qualityExport.methods.method')) },
          { key: 'refs', label: say(msg('qualityExport.methods.after')) },
        ],
        rows: methods.map((m) => ({ step: m.step, method: m.method, refs: m.refs.map(citeShort).join('; ') })),
      })
      sections.push({
        title: say(msg('qualityExport.methods.references')),
        columns: [{ key: 'ref', label: say(msg('qualityExport.methods.reference')) }],
        rows: keys.map((k) => ({ ref: formatReference(k) })).sort((a, b) => a.ref.localeCompare(b.ref)),
      })
    }

    return buildReportHtml({
      projectName,
      lang,
      date: new Date().toISOString(),
      crsUnit: crsUnit.value,
      colourSafe: colourSafe.value,
      health: renderHealthRows(rows, lang),
      sections,
    })
  }

  // Detection config for the digest's run-config block. The settings ride on each
  // image (`detectSettings`, recorded at detect time), so reduce them to one row plus
  // a `mixed` flag: a batch CAN be heterogeneous (a re-detect of one image at other
  // settings), and presenting the first image's values as the run's would be a claim
  // the data doesn't support. Null when no image carries a record (older projects).
  const detectConfig = computed(() => {
    const withKp = imagesStore.images.filter((im) => im.kpStatus === 'done')
    if (!withKp.length) return null
    const recorded = withKp.filter((im) => im.detectSettings)
    const med = (vals) => {
      const s = vals.filter((v) => v != null).sort((a, b) => a - b)
      return s.length ? s[Math.min(s.length - 1, Math.round(0.5 * (s.length - 1)))] : null
    }
    const first = recorded[0]?.detectSettings ?? null
    const keys = ['maxDim', 'maxDimMode', 'maxKeypoints', 'contrastThreshold', 'tiling', 'maxOrientations', 'capRule']
    const mixed = !!first && recorded.some((im) => keys.some((k) => im.detectSettings[k] !== first[k]))
    // Share of images that hit the keypoint cap. When this is high the cap — not
    // `contrastThreshold` — is what selected the keypoints, by `capRule` (by response
    // before 2026-10, which biased toward fine high-contrast texture). The
    // digest prints medianKeypoints and maxKeypoints side by side, but "they are equal"
    // is the observation that matters and nobody reads two numbers for it. Only
    // computable per-image (each image's own recorded cap), so a mixed batch is still
    // counted correctly.
    const capped = recorded.filter(
      (im) => im.detectSettings.maxKeypoints > 0 && (im.kpCount ?? 0) >= im.detectSettings.maxKeypoints,
    )
    return {
      detector: withKp[0].detector ?? 'sift',
      images: withKp.length,
      ...(first
        ? {
            maxDim: first.maxDim,
            maxDimMode: first.maxDimMode,
            maxKeypoints: first.maxKeypoints,
            contrastThreshold: first.contrastThreshold,
            tiling: first.tiling,
            // Absent on pre-2026-10 detections ⇒ stays undefined ⇒ rendered as unknown.
            ...(first.maxOrientations != null ? { maxOrientations: first.maxOrientations } : {}),
            ...(first.capRule != null ? { capRule: first.capRule } : {}),
          }
        : {}),
      medianKeypoints: med(withKp.map((im) => im.kpCount ?? null)),
      medianDetectScale: med(withKp.map((im) => im.detectScale ?? null)),
      // null (not 0) when no image carries a detect record — "unknown", never "none".
      kpCapHitPct: recorded.length ? (100 * capped.length) / recorded.length : null,
      mixed,
    }
  })

  // The compact copy-pasteable digest (PLAN-debug-summary): the same classified health
  // rows as the hub, plus top offenders + run figures, in ONE structured object the two
  // renderers turn into markdown or JSON. Async for the GCP report (via computeHealth).
  // Feature + match fingerprints (core/eval/runFingerprint.js) over data that is on
  // disk: keypoints read image by image, matches streamed pair by pair, in the
  // fingerprint's own order — never all resident at once.
  async function runFingerprints() {
    const features = featureHasher()
    for (const im of featureRows(imagesStore.images)) features.add(im, await imagesStore.readKeypoints(im))
    const matches = matchHasher()
    await matchesStore.streamPairMatches(matchRows(matchesStore.matchStore.values()), (e, m) => matches.add(e, m))
    return { algorithm: FINGERPRINT_ALGORITHM, features: features.digest(), matches: matches.digest() }
  }

  async function computeDigest(projectName) {
    const { snapshot, rows } = await computeHealth()

    // Top offenders — worst images by reprojection RMS + unregistered-with-reason.
    const residuals = perImage.value
      .filter((r) => r.rmsPx != null)
      .sort((a, b) => b.rmsPx - a.rmsPx)
      .slice(0, 10)
      .map((r) => ({ name: nameByUuid.value.get(r.uuid) ?? r.uuid, nObs: r.nObs, rmsPx: r.rmsPx }))

    const unregistered = leftOutPhotos(imagesStore.images, {
      inModel: cameras.value,
      graph: graph.value,
      otherModel: secondaryModelOf(recon.clouds),
    })
      .map((p) => ({ name: p.name, reason: unregisteredReason(p.facts) ?? 'unregistered' }))
      .slice(0, 20)

    // U6's rule engine over the same snapshot — so the digest states what to DO, not
    // only what happened. Skipped before a sparse run exists (nothing to judge).
    const verdict = recon.summary
      ? buildVerdict({
          imageCount: snapshot.imageCount,
          registeredCount: snapshot.registeredCount,
          nPoints: points.value.length,
          reprojMedianPx: snapshot.reproj?.median ?? null,
          reprojP95px: snapshot.reproj?.p95 ?? null,
          track3ViewPct: recon.summary.pct3plusViewTracks ?? null,
          graphComponents: snapshot.graph?.components ?? null,
          focalDeltaPct: focalDeltas.value.length
            ? focalDeltas.value.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))
            : null,
          depthCoveragePct: snapshot.depth?.coveragePct ?? null,
          selfCalResolved: recon.summary?.selfCal?.resolved ?? null,
          separateSecondaryModels: recon.summary?.secondaryRecovery?.separate?.length ?? 0,
          unregistered,
          // Contributing-cause inputs (see verdict.js): the resolved gates and the
          // detection/matching shape behind them. All optional — an older run that
          // recorded none of these simply skips those rules.
          filterMaxReprojPx: recon.summary?.gates?.filterMaxReprojPx ?? null,
          detectScaleFactor: recon.summary?.gates?.detectScaleFactor ?? null,
          maxDim: detectConfig.value?.maxDim ?? null,
          maxKeypoints: detectConfig.value?.maxKeypoints ?? null,
          kpCapHitPct: detectConfig.value?.kpCapHitPct ?? null,
          guidedSkippedForMemory: !!recon.summary?.guidedExtension?.some?.((g) => g.skipped === 'memory'),
          refusedSolves: recon.summary?.refusedSolves ?? [],
        })
      : null

    const digest = buildProjectDigest({
      projectName,
      date: new Date().toISOString(),
      crsUnit: crsUnit.value,
      // The digest is a bug report: in English.
      rows: renderHealthRows(rows),
      snapshot,
      offenders: { residuals, unregistered },
      summary: recon.summary ?? null,
      denseSummary: recon.denseSummary ?? null,
      // The Stage A record describes a depth-map set; suppress it once that set is
      // gone (a stale-stamp discard clears the maps but not the summary).
      depthSummary: recon.depthMapCount ? (recon.depthSummary ?? null) : null,
      detect: detectConfig.value,
      matchRun: matchesStore.matchRun ?? null,
      // Unreadable feature data leaves the fingerprints absent, never the digest.
      fingerprints: await runFingerprints().catch(() => ({
        algorithm: FINGERPRINT_ALGORITHM,
        features: null,
        matches: null,
      })),
      // Recorded as-is. A fit whose evidence has moved is still what this project
      // last computed, and the digest is the record; the *resolver* is what refuses
      // to hand stale metres to a product.
      scaleFit: recon.scaleFit ?? null,
      verdict,
      // Debug ▸ Flags changed now: the summary is read as a record of what produced it.
      flags: changedFlags.value,
    })
    return { digest, markdown: digestToMarkdown(digest), json: digestToJson(digest) }
  }

  return {
    cameras,
    points,
    imageIds,
    nameByUuid,
    crsUnit,
    reproj,
    histogram,
    perImage,
    coverage,
    overlap,
    graph,
    selfCal,
    sensorRows,
    focalDeltas,
    depth,
    perImageResiduals,
    unregisteredReason,
    detectConfig,
    computeHealth,
    buildExportReport,
    computeDigest,
    demReferenceComparison,
    demReferenceTiles,
  }
}
