// Pieces of the exported Quality Report (core/products/report.js) built from the run
// records the store keeps: the run strip (each stage's settings and wall time) and the
// track-length chart. Pure: plain records in, plain rows out. Text is English, as the
// report is (a record, like the log).

// `key=value · …` of a settings record, nulls and nested objects left out (a nested
// record is a sub-step's own detail, shown in the digest), numbers without trailing zeros.
export function settingsText(obj, { skip = [] } = {}) {
  return Object.entries(obj || {})
    .filter(([k, v]) => !skip.includes(k) && v != null && v !== '' && (typeof v !== 'object' || Array.isArray(v)))
    .map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(4) : Array.isArray(v) ? v.join(',') : v}`)
    .join(' · ')
}

// A wall time in ms → "12.3 s", "4 min 05 s", "1 h 02 min"; '—' when unknown.
export function formatDuration(ms) {
  if (!(ms >= 0) || !Number.isFinite(ms)) return '—'
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)} s`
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
 * @returns {{ stage: string, settings: string, time: string }[]}
 */
export function runStripRows({
  detect,
  detectRun = null,
  detected = 0,
  matchRun,
  summary,
  depthSummary,
  denseSummary,
  dem,
  ortho,
  unit = '',
} = {}) {
  const rows = []
  if (detect) {
    rows.push({
      stage: 'Detect Features',
      settings:
        settingsText(detect, { skip: ['mixed', 'kpCapHitPct', 'medianKeypoints', 'medianDetectScale'] }) +
        (detect.mixed ? ' (photos detected with different settings)' : ''),
      // A last run over only some of the photos (new photos added later) says how many.
      time:
        formatDuration(detectRun?.wallMs) +
        (detectRun?.wallMs > 0 && detectRun.images < detected ? ` (last run: ${detectRun.images} photos)` : ''),
    })
  }
  if (matchRun) {
    rows.push({
      stage: 'Match Features',
      settings: settingsText({
        strategy: matchRun.strategy,
        matcher: matchRun.matcher,
        backend: matchRun.backend?.backend ?? null,
        pairs: matchRun.nPairs,
        ...(matchRun.settings || {}),
      }),
      time: formatDuration(matchRun.timings?.wallMs),
    })
  }
  if (summary) {
    rows.push({
      stage: 'Sparse Model',
      settings: settingsText(summary.config),
      time: formatDuration(summary.timings?.totalMs),
    })
  }
  if (depthSummary) {
    rows.push({
      stage: 'Depth Maps',
      settings: settingsText({ ...(depthSummary.settings || {}), backend: depthSummary.backend ?? null }),
      time: formatDuration(depthSummary.totalMs),
    })
  }
  if (denseSummary) {
    rows.push({
      stage: 'Dense Cloud',
      settings: settingsText({ mergeCell: denseSummary.mergeCell ?? null, ...(denseSummary.settings || {}) }),
      time: formatDuration(denseSummary.wallMs),
    })
  }
  const raster = (stage, p) =>
    p && {
      stage,
      settings: settingsText({
        size: p.width && p.height ? `${p.width}×${p.height} px` : null,
        gsd: p.gsd > 0 ? `${+p.gsd.toPrecision(3)}${unit ? ' ' + unit : ''}` : null,
        crs: p.crs ?? null,
      }),
      time: formatDuration(p.buildMs),
    }
  for (const row of [raster('DEM', dem), raster('Orthophoto', ortho)]) if (row) rows.push(row)
  return rows
}

/**
 * The track-length histogram as the report's bar chart: tie points by how many photos
 * see them. Null when there are no tie points.
 * @param {{ views: number|string, count: number, pct: number }[]|null} histogram
 */
export function trackLengthChart(histogram) {
  if (!histogram?.length || !histogram.some((b) => b.count > 0)) return null
  return {
    xLabel: 'Photos per tie point',
    yLabel: 'Tie points',
    bars: histogram.map((b) => ({ label: String(b.views), value: b.count, pct: b.pct })),
  }
}
