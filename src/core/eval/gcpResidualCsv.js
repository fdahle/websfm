// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Control & Markers ▸ Residuals CSV: every control point and checkpoint with its
// residuals against the georeference, as the GCP table and the Quality Report show
// them (stores/reconstruction/georeferencing.js gcpAccuracyReport). Pure.
//   rows  the report's rows (dx, dy on the ground, `k` the grid scale factor taken out)
//   gcps  the GCP records (positions, declared σ, role)
//   meta  { crs, unit, verticalDatum }
// → CSV text, '#' comment lines first.

const num = (v, d = 4) => (Number.isFinite(v) ? Number(v).toFixed(d) : '')
const cell = (v) => {
  const s = String(v ?? '')
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function gcpResidualCsv(rows = [], gcps = [], { crs = '', unit = '', verticalDatum = 'unknown' } = {}) {
  const byId = new Map(gcps.map((g) => [g.id, g]))
  const k = rows.find((r) => r.k > 0)?.k ?? 1
  const lines = [
    `# GCP residuals against the georeference, in ${crs || 'the project frame'}${unit ? ` (${unit})` : ''}`,
    `# heights: ${verticalDatum}; dX, dY on the ground (grid / scale factor k = ${k.toFixed(8)}); dZ as heights`,
    '# normalized: the residual over its own uncertainty; loo: predicted from the other control points',
    [
      'name',
      'role',
      'x',
      'y',
      'z',
      'sigma_x',
      'sigma_y',
      'sigma_z',
      'views',
      'dX',
      'dY',
      'dZ',
      'd_total',
      'image_rms_px',
      'normalized',
      'loo_dX',
      'loo_dY',
      'loo_dZ',
      'loo_total',
    ].join(','),
  ]
  for (const r of rows) {
    const g = byId.get(r.gcpId) ?? {}
    if ((r.role ?? g.role) === 'marker') continue
    const px = (r.observations ?? []).map((o) => o.reprojPx).filter(Number.isFinite)
    const rms = px.length ? Math.sqrt(px.reduce((a, v) => a + v * v, 0) / px.length) : null
    lines.push(
      [
        cell(r.name ?? g.name),
        r.role ?? g.role ?? 'control',
        num(g.x),
        num(g.y),
        num(g.z),
        num(g.accuracyX),
        num(g.accuracyY),
        num(g.accuracyZ),
        r.viewCount ?? '',
        num(r.dx),
        num(r.dy),
        num(r.dz),
        num(r.dTotal),
        num(rms, 3),
        num(r.normalized, 3),
        num(r.looDx),
        num(r.looDy),
        num(r.looDz),
        num(r.looTotal),
      ].join(','),
    )
  }
  return lines.join('\n') + '\n'
}
