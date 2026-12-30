// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pieces of the exported Quality Report (core/products/report.js) built from the run
// records the store keeps: the run strip (each stage's settings and wall time) and the
// track-length chart. Pure: plain records in, plain rows out, in the language the report
// is exported in (`lang`, English by default; core/products/reportText.js). The settings
// stay `key=value`, as the run recorded them.
import { msg } from '../i18n/msg.js'
import { reportText } from '../products/reportText.js'

// `key=value · …` of a settings record, nulls and nested objects left out (a nested
// record is a sub-step's own detail, shown in the digest), numbers without trailing zeros.
export function settingsText(obj, { skip = [] } = {}) {
  return Object.entries(obj || {})
    .filter(([k, v]) => !skip.includes(k) && v != null && v !== '' && (typeof v !== 'object' || Array.isArray(v)))
    .map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(4) : Array.isArray(v) ? v.join(',') : v}`)
    .join(' · ')
}

// A wall time in ms → "12.3 s", "4 min 05 s", "1 h 02 min"; '—' when unknown.
export function formatDuration(ms, lang = 'en') {
  if (!(ms >= 0) || !Number.isFinite(ms)) return '—'
  const s = ms / 1000
  if (s < 60) return `${reportText(lang).num(s, 1)} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ${String(Math.round(s - 60 * m)).padStart(2, '0')} s`
  const h = Math.floor(m / 60)
  return `${h} h ${String(m - 60 * h).padStart(2, '0')} min`
}

/**
 * One row per stage the project has run: what it ran with and how long it took, from
 * the records each run keeps. A stage with no record is left out; a time the run did
 * not record is '—'.
 * @param {object} r
 * @param {object|null} r.detect       the Quality Report's detection config (one row of the images' records)
 * @param {object|null} [r.detectRun]  the last finished Detect run: { wallMs, images }
 * @param {number} [r.detected]        how many photos have keypoints (a last run over fewer says so)
 * @param {object|null} r.matchRun     the matches store's run record
 * @param {object|null} r.summary      Sparse Model's run summary
 * @param {object|null} r.depthSummary Depth Maps' summary (null once its maps are gone)
 * @param {object|null} r.denseSummary Dense Cloud's summary
 * @param {object|null} r.dem          the main DEM record
 * @param {object|null} r.ortho        the main orthophoto record
 * @param {string} [r.unit]            the products' length unit
 * @param {string} [lang]              the report's language
 * @returns {{ stage: string, settings: string, time: string }[]}
 */
export function runStripRows(
  { detect, detectRun = null, detected = 0, matchRun, summary, depthSummary, denseSummary, dem, ortho, unit = '' } = {},
  lang = 'en',
) {
  const { say, sig } = reportText(lang)
  const stage = (key) => say(msg(`qualityExport.runs.${key}`))
  const dur = (ms) => formatDuration(ms, lang)
  const rows = []
  if (detect) {
    rows.push({
      stage: stage('detect'),
      settings:
        settingsText(detect, { skip: ['mixed', 'kpCapHitPct', 'medianKeypoints', 'medianDetectScale'] }) +
        (detect.mixed ? ' ' + say(msg('qualityExport.runs.mixed')) : ''),
      // A last run over only some of the photos (new photos added later) says how many.
      time:
        dur(detectRun?.wallMs) +
        (detectRun?.wallMs > 0 && detectRun.images < detected
          ? ' ' + say(msg('qualityExport.runs.lastRun', { n: detectRun.images }))
          : ''),
    })
  }
  if (matchRun) {
    rows.push({
      stage: stage('match'),
      settings: settingsText({
        strategy: matchRun.strategy,
        matcher: matchRun.matcher,
        backend: matchRun.backend?.backend ?? null,
        pairs: matchRun.nPairs,
        ...(matchRun.settings || {}),
      }),
      time: dur(matchRun.timings?.wallMs),
    })
  }
  if (summary) {
    rows.push({
      stage: stage('sparse'),
      settings: settingsText(summary.config),
      time: dur(summary.timings?.totalMs),
    })
  }
  if (depthSummary) {
    rows.push({
      stage: stage('depth'),
      settings: settingsText({ ...(depthSummary.settings || {}), backend: depthSummary.backend ?? null }),
      time: dur(depthSummary.totalMs),
    })
  }
  if (denseSummary) {
    rows.push({
      stage: stage('dense'),
      settings: settingsText({ mergeCell: denseSummary.mergeCell ?? null, ...(denseSummary.settings || {}) }),
      time: dur(denseSummary.wallMs),
    })
  }
  const raster = (key, p) =>
    p && {
      stage: stage(key),
      settings: settingsText({
        size: p.width && p.height ? `${p.width}×${p.height} px` : null,
        gsd: p.gsd > 0 ? `${sig(p.gsd, 3, true)}${unit ? ' ' + unit : ''}` : null,
        crs: p.crs ?? null,
      }),
      time: dur(p.buildMs),
    }
  for (const row of [raster('dem', dem), raster('ortho', ortho)]) if (row) rows.push(row)
  return rows
}

/**
 * The track-length histogram as the report's bar chart: tie points by how many photos
 * see them. Null when there are no tie points.
 * @param {{ views: number|string, count: number, pct: number }[]|null} histogram
 * @param {string} [lang] the report's language
 */
export function trackLengthChart(histogram, lang = 'en') {
  if (!histogram?.length || !histogram.some((b) => b.count > 0)) return null
  const { say } = reportText(lang)
  return {
    xLabel: say(msg('qualityExport.sparse.chartX')),
    yLabel: say(msg('qualityExport.sparse.chartY')),
    caption: say(msg('qualityExport.sparse.chartCaption')),
    bars: histogram.map((b) => ({ label: String(b.views), value: b.count, pct: b.pct })),
  }
}
