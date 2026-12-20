// Positional accuracy at checkpoints after the ASPRS Positional Accuracy Standards for
// Digital Geospatial Data, Edition 2 (2023): the statistics and the accuracy class a
// surveyor reports, from the checkpoints' residuals and their declared survey accuracy.
// Pure.
//
// - Per axis: mean error, standard deviation (n − 1) and RMSE (n) of the residuals
//   (product − checkpoint).
// - RMSE_H = √(RMSE_X² + RMSE_Y²); RMSE_3D = √(RMSE_H² + RMSE_V²).
// - Edition 2 counts the checkpoints' own survey error into the product's accuracy:
//   RMSE = √(RMSE₁² + RMSE₂²), RMSE₁ the fit to the checkpoints, RMSE₂ the checkpoint
//   survey's. RMSE₂ comes from each checkpoint's declared 1σ per axis
//   (RMSE_X₂ = √(mean σx²), likewise Y and Z; RMSE_H₂ = √(RMSE_X₂² + RMSE_Y₂²)).
// - A data set meets an accuracy class of X when its RMSE ≤ X; the class is the
//   project's, so the smallest one met is the RMSE itself.
// - The standard asks for at least 30 checkpoints, recommends a mean error under 25 % of
//   the target RMSE, and treats a residual over 3 × the target RMSE in any axis as a
//   blunder. Without a target, the measured RMSE stands in for it here (said so in the
//   report); for the blunder screen, the RMSE of the OTHER checkpoints on that axis
//   (leave one out), as the RMSE with the blunder in can never be exceeded three times
//   by one residual among nine or fewer (|vᵢ| ≤ √n · RMSE).
//
// The report sections are worded in the language the report is exported in.
import { msg } from '../i18n/msg.js'
import { reportText } from '../products/reportText.js'

export const ASPRS_MIN_CHECKPOINTS = 30
export const ASPRS_MEAN_ERROR_SHARE = 0.25
export const ASPRS_BLUNDER_FACTOR = 3

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

// Mean, standard deviation (n − 1) and RMSE of a list of residuals; nulls without data.
export function axisStats(values) {
  const v = values.filter(finite)
  const n = v.length
  if (!n) return { n: 0, mean: null, sd: null, rmse: null }
  const mean = v.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null
  const rmse = Math.sqrt(v.reduce((a, b) => a + b * b, 0) / n)
  return { n, mean, sd, rmse }
}

// √(mean σ²) over declared accuracies; null when any is missing.
function surveyRmse(sigmas) {
  if (!sigmas.length || !sigmas.every((s) => finite(s) && s > 0)) return null
  return Math.sqrt(sigmas.reduce((a, s) => a + s * s, 0) / sigmas.length)
}

const combine = (a, b) => (a == null ? null : b == null ? a : Math.hypot(a, b))

// checks: [{ name, dx, dy, dz, sx, sy, sz }] — residuals (product − checkpoint) and the
// checkpoint's declared 1σ per axis, all in the CRS's linear unit; a missing dz (a 2-D
// checkpoint) leaves it out of the vertical figures.
// → { n, nH, nV, x, y, z (axisStats), h, v, d3: { fit, survey, product },
//     surveyDeclared, enoughPoints, meanErrorFlags: ['x'|'y'|'z'], blunders: [{ name, axis, value }] }
export function asprsAccuracy(checks = []) {
  const pts = checks.filter((c) => finite(c.dx) && finite(c.dy))
  const vpts = checks.filter((c) => finite(c.dz))
  const x = axisStats(pts.map((c) => c.dx))
  const y = axisStats(pts.map((c) => c.dy))
  const z = axisStats(vpts.map((c) => c.dz))

  const hFit = x.rmse == null ? null : Math.hypot(x.rmse, y.rmse)
  const sx = surveyRmse(pts.map((c) => c.sx))
  const sy = surveyRmse(pts.map((c) => c.sy))
  const hSurvey = sx == null || sy == null ? null : Math.hypot(sx, sy)
  const vSurvey = surveyRmse(vpts.map((c) => c.sz))
  const h = { fit: hFit, survey: hSurvey, product: combine(hFit, hSurvey) }
  const v = { fit: z.rmse, survey: vSurvey, product: combine(z.rmse, vSurvey) }
  const d3 =
    h.product != null && v.product != null
      ? { fit: Math.hypot(h.fit, v.fit), survey: null, product: Math.hypot(h.product, v.product) }
      : { fit: null, survey: null, product: null }

  // The standard's two screens, with the measured RMSE standing in for the target.
  const meanErrorFlags = []
  for (const [axis, s] of [
    ['x', x],
    ['y', y],
    ['z', z],
  ]) {
    if (s.n > 1 && s.rmse > 0 && Math.abs(s.mean) > ASPRS_MEAN_ERROR_SHARE * s.rmse) meanErrorFlags.push(axis)
  }
  const blunders = []
  for (const c of checks) {
    for (const [axis, value, s] of [
      ['x', c.dx, x],
      ['y', c.dy, y],
      ['z', c.dz, z],
    ]) {
      if (!finite(value) || !(s.rmse > 0) || s.n <= 2) continue
      const others = Math.sqrt(Math.max(0, (s.n * s.rmse * s.rmse - value * value) / (s.n - 1)))
      if (Math.abs(value) > ASPRS_BLUNDER_FACTOR * others) blunders.push({ name: c.name, axis, value })
    }
  }

  return {
    n: checks.length,
    nH: pts.length,
    nV: vpts.length,
    x,
    y,
    z,
    h,
    v,
    d3,
    surveyDeclared: { h: hSurvey != null, v: vSurvey != null },
    enoughPoints: { h: pts.length >= ASPRS_MIN_CHECKPOINTS, v: vpts.length >= ASPRS_MIN_CHECKPOINTS },
    meanErrorFlags,
    blunders,
  }
}

// The accuracy statement for the report, worded only as strongly as the test allows:
// the standard's "tested to meet" sentence needs ≥ 30 checkpoints and their declared
// survey accuracy; otherwise the figures are reported as measured. `fmt(v)` formats a
// length in the report's unit ("5.4 cm"), `lang` the report's language, `nva` names the
// vertical figure as the DEM's NVA. → string[] (one sentence per component).
export function asprsStatement(a, fmt, lang = 'en', { nva = false } = {}) {
  const { say } = reportText(lang)
  const out = []
  const part = (label, cls, ok, n, declared) => {
    if (cls == null) return
    if (ok && declared) {
      out.push(say(msg('qualityExport.asprs.meets', { value: fmt(cls), label })))
    } else {
      const why = [
        !ok ? say(msg('qualityExport.asprs.fewPoints', { n, min: ASPRS_MIN_CHECKPOINTS })) : null,
        !declared ? say(msg('qualityExport.asprs.noSurvey')) : null,
      ].filter(Boolean)
      out.push(say(msg('qualityExport.asprs.notCompliant', { label, value: fmt(cls), why: why.join('; ') })))
    }
  }
  part(say(msg('qualityExport.asprs.labelH')), a.h.product, a.enoughPoints.h, a.nH, a.surveyDeclared.h)
  part(
    say(msg(nva ? 'qualityExport.asprs.labelVNva' : 'qualityExport.asprs.labelV')),
    a.v.product,
    a.enoughPoints.v,
    a.nV,
    a.surveyDeclared.v,
  )
  return out
}

// The checkpoints of a GCP accuracy report as asprsAccuracy takes them: the enabled
// GCPs whose role is 'check' and that have a residual, with their declared 1σ.
// rows: [{ gcpId | id, name, role, dx, dy, dz, k? }] (horizontal residuals on the
// ground, `k` the grid scale factor they were divided by); gcps: the GCP records
// (accuracyX/Y/Z in grid units, enabled).
export function checkpointResiduals(rows = [], gcps = []) {
  const byId = new Map(gcps.map((g) => [g.id, g]))
  return rows
    .map((r) => ({ r, g: byId.get(r.gcpId ?? r.id) }))
    .filter(({ r, g }) => g && g.enabled !== false && (r.role ?? g.role) === 'check' && finite(r.dx))
    .map(({ r, g }) => ({
      name: r.name ?? g.name,
      dx: r.dx,
      dy: r.dy,
      dz: r.dz,
      // The residuals are on the ground (÷ the grid's point scale factor `r.k`); the
      // declared σ are grid units, so they get the same factor.
      sx: g.accuracyX / (r.k > 0 ? r.k : 1),
      sy: g.accuracyY / (r.k > 0 ? r.k : 1),
      sz: g.accuracyZ,
    }))
}

// Whether a CRS unit is a length the standard's figures can be stated in.
export const asprsUnitOk = (unit) => unit === 'm' || unit === 'ft' || unit === 'US-ft'

// A length in the report's unit: centimetres for a metre CRS, else the CRS's foot, with
// the decimal sign of `lang`.
export function asprsLength(v, unit, lang = 'en') {
  if (v == null) return '—'
  const { num } = reportText(lang)
  return unit === 'm' ? `${num(v * 100, 1)} cm` : `${num(v, 3)} ${unit}`
}

// The Quality Report export's section (core/products/report.js shape) for checkpoints
// `checks` (checkpointResiduals) in CRS unit `unit`; null without checkpoints or without a
// linear unit (the standard's figures are lengths). `lang`: the report's language.
export function asprsReportSection(checks, unit, lang = 'en') {
  if (!checks.length || !asprsUnitOk(unit)) return null
  const a = asprsAccuracy(checks)
  const { say } = reportText(lang)
  const S = (key, p) => say(msg(`qualityExport.asprs.${key}`, p))
  const len = (v) => asprsLength(v, unit, lang)
  const row = (component, n, st, fit, survey, product) => ({
    component,
    n,
    mean: st ? len(st.mean) : '—',
    sd: st ? len(st.sd) : '—',
    fit: len(fit),
    survey: len(survey),
    rmse: len(product),
  })
  const notes = [...asprsStatement(a, len, lang), S('residuals')]
  const axisName = { x: 'X', y: 'Y', z: 'Z' }
  if (a.meanErrorFlags.length) notes.push(S('meanShift', { axes: a.meanErrorFlags.map((k) => axisName[k]).join(', ') }))
  if (a.blunders.length)
    notes.push(
      S('blunders', { list: a.blunders.map((b) => `${b.name} ${axisName[b.axis]} ${len(b.value)}`).join(', ') }),
    )
  return {
    title: S('title'),
    tiles: [
      { label: 'RMSE_H', value: len(a.h.product) },
      { label: 'RMSE_V', value: len(a.v.product) },
      { label: 'RMSE_3D', value: len(a.d3.product) },
      {
        label: S('checkpoints'),
        value: String(a.nH),
        tone: a.enoughPoints.h ? undefined : 'warn',
        hint: a.enoughPoints.h ? undefined : S('fewHint', { n: ASPRS_MIN_CHECKPOINTS }),
      },
    ],
    columns: [
      { key: 'component', label: S('component') },
      { key: 'n', label: 'n', align: 'right' },
      { key: 'mean', label: S('mean'), align: 'right' },
      { key: 'sd', label: S('sd'), align: 'right' },
      { key: 'fit', label: S('fit'), align: 'right' },
      { key: 'survey', label: S('survey'), align: 'right' },
      { key: 'rmse', label: 'RMSE', align: 'right' },
    ],
    rows: [
      row(S('x'), a.nH, a.x, a.x.rmse, null, null),
      row(S('y'), a.nH, a.y, a.y.rmse, null, null),
      row(S('horizontal'), a.nH, null, a.h.fit, a.h.survey, a.h.product),
      row(S('vertical'), a.nV, a.z, a.v.fit, a.v.survey, a.v.product),
      row('3D', Math.min(a.nH, a.nV), null, a.d3.fit, null, a.d3.product),
    ],
    note: notes.join(' '),
  }
}

// The DEM at the checkpoints, as asprsAccuracy takes them: the enabled checkpoints the DEM
// covers, its height (bilinear) minus the surveyed one, with the declared σz.
// demRows: core/eval/demCheck.js sampleDemAtGcps ([{ gcpId, name, dz }], dz null off the
// DEM or on nodata); gcps: the GCP records. → { checks, off } (`off`: checkpoints the DEM
// does not cover, left out).
export function demCheckpointResiduals(demRows = [], gcps = []) {
  const byId = new Map(gcps.map((g) => [g.id, g]))
  const rows = demRows
    .map((r) => ({ r, g: byId.get(r.gcpId) }))
    .filter(({ g }) => g && g.enabled !== false && g.role === 'check')
  return {
    checks: rows
      .filter(({ r }) => finite(r.dz))
      .map(({ r, g }) => ({ name: r.name ?? g.name, dx: null, dy: null, dz: r.dz, sz: g.accuracyZ })),
    off: rows.filter(({ r }) => !finite(r.dz)).length,
  }
}

// The Quality Report export's section for the DEM's vertical accuracy at the checkpoints:
// the standard's non-vegetated vertical accuracy (NVA), which Edition 2 tests on
// checkpoints in open ground. Unlike the adjustment's section, this checks the product: the
// DEM a user exports. null without a checkpoint on the DEM or without a linear unit.
// `lang`: the report's language.
export function asprsDemSection(demRows, gcps, unit, lang = 'en') {
  const { checks, off } = demCheckpointResiduals(demRows, gcps)
  if (!checks.length || !asprsUnitOk(unit)) return null
  const a = asprsAccuracy(checks)
  const { say } = reportText(lang)
  const S = (key, p) => say(msg(`qualityExport.asprs.${key}`, p))
  const len = (v) => asprsLength(v, unit, lang)
  const notes = [...asprsStatement(a, len, lang, { nva: true }), S('demResiduals')]
  if (off) notes.push(S('off', { n: off }))
  if (a.meanErrorFlags.includes('z')) notes.push(S('demMeanShift'))
  const bl = a.blunders.filter((b) => b.axis === 'z')
  if (bl.length) notes.push(S('blunders', { list: bl.map((b) => `${b.name} ${len(b.value)}`).join(', ') }))
  return {
    title: S('demTitle'),
    tiles: [
      { label: 'RMSE_V (NVA)', value: len(a.v.product) },
      { label: S('mean'), value: len(a.z.mean), tone: a.meanErrorFlags.includes('z') ? 'warn' : undefined },
      {
        label: S('checkpoints'),
        value: String(a.nV),
        tone: a.enoughPoints.v ? undefined : 'warn',
        hint: a.enoughPoints.v ? undefined : S('fewHint', { n: ASPRS_MIN_CHECKPOINTS }),
      },
    ],
    columns: [
      { key: 'component', label: S('component') },
      { key: 'n', label: 'n', align: 'right' },
      { key: 'mean', label: S('mean'), align: 'right' },
      { key: 'sd', label: S('sd'), align: 'right' },
      { key: 'fit', label: S('fitDem'), align: 'right' },
      { key: 'survey', label: S('survey'), align: 'right' },
      { key: 'rmse', label: 'RMSE', align: 'right' },
    ],
    rows: [
      {
        component: S('verticalNva'),
        n: a.nV,
        mean: len(a.z.mean),
        sd: len(a.z.sd),
        fit: len(a.v.fit),
        survey: len(a.v.survey),
        rmse: len(a.v.product),
      },
    ],
    note: notes.join(' '),
  }
}
