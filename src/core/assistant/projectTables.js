// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The project's data as tables the assistant reads (its read_project_data tool): one row
// per photo, sensor or GCP, with the figures the Quality Report shows for it,
// filtered, sorted and cut to fit a request. The summary (project_summary) gives the
// whole; a table answers "which photos", "which sensor", "which point". Pure: the rows
// come in as plain data, gathered by composables/assistantProjectData.js from the stores.
import { unregisteredReason } from '../eval/imageStats.js'

export const TABLES = ['photos', 'sensors', 'gcps']
export const PHOTO_FILTERS = ['all', 'registered', 'unregistered']
export const PHOTO_SORTS = ['name', 'residual', 'observations', 'keypoints', 'pairs']
export const DEFAULT_ROWS = 50
export const MAX_ROWS = 500
export const MAX_TABLE_CHARS = 24000

const num = (v, digits = 0) =>
  v == null || !Number.isFinite(v)
    ? '—'
    : v.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const cell = (v) => String(v ?? '—').replace(/[\t\n]+/g, ' ')

// Rows as tab-separated text under a header, cut at `maxChars` (whole rows).
function tsv(header, rows, maxChars) {
  const lines = [header.join('\t')]
  let size = lines[0].length
  let cut = 0
  for (const r of rows) {
    const line = r.map(cell).join('\t')
    if (size + line.length + 1 > maxChars) {
      cut = rows.length - (lines.length - 1)
      break
    }
    lines.push(line)
    size += line.length + 1
  }
  return { text: lines.join('\n'), shown: lines.length - 1, cut }
}

const contains = (needle, ...hay) =>
  !needle ||
  hay.some((h) =>
    String(h ?? '')
      .toLowerCase()
      .includes(needle),
  )

/**
 * One table as text. `data`: { photos, sensors, gcps, georeferenced, crsUnit }
 * (see each block below for a row's fields); `opts`: { filter, sort, contains, limit,
 * offset }. → { text, rows: the rows shown }
 */
export function projectTable(table, data = {}, opts = {}) {
  const needle = opts.contains ? String(opts.contains).toLowerCase() : null
  const limit = Math.max(1, Math.min(Math.floor(opts.limit) || DEFAULT_ROWS, MAX_ROWS))
  const offset = Math.max(0, Math.floor(opts.offset) || 0)
  const maxChars = opts.maxChars ?? MAX_TABLE_CHARS
  // `what(n)`: the rows' noun for a count of n.
  const page = (all, header, toRow, what, note = '') => {
    const slice = all.slice(offset, offset + limit)
    const t = tsv(header, slice.map(toRow), maxChars)
    const last = offset + t.shown
    const more = last < all.length ? ` Rows ${offset + 1}–${last}; ask with offset ${last} for the next.` : ''
    const head = all.length
      ? `${all.length.toLocaleString('en')} ${what(all.length)}.${more}${note ? ` ${note}` : ''}`
      : `No ${what(0)}.${note ? ` ${note}` : ''}`
    return { text: all.length ? `${head}\n${t.text}` : head, rows: t.shown }
  }

  if (table === 'photos') {
    // { name, sensor, enabled, width, height, kpCount, degree (accepted pairs),
    //   componentIndex, masked, otherModel, inModel, nObs, rmsPx, maxPx, gps }
    const filter = opts.filter ?? 'all'
    let rows = (data.photos ?? []).filter(
      (p) =>
        contains(needle, p.name, p.sensor) && (filter === 'all' || (filter === 'registered' ? p.inModel : !p.inModel)),
    )
    const by = {
      name: (a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true }),
      residual: (a, b) => (b.rmsPx ?? -1) - (a.rmsPx ?? -1),
      observations: (a, b) => (b.nObs ?? -1) - (a.nObs ?? -1),
      keypoints: (a, b) => (b.kpCount ?? -1) - (a.kpCount ?? -1),
      pairs: (a, b) => (b.degree ?? -1) - (a.degree ?? -1),
    }[opts.sort ?? 'name']
    rows = [...rows].sort(by)
    const total = data.photos?.length ?? 0
    const registered = (data.photos ?? []).filter((p) => p.inModel).length
    return page(
      rows,
      [
        'photo',
        'sensor',
        'size px',
        'GPS',
        'keypoints',
        'accepted pairs',
        'in sparse model',
        'observations',
        'RMS px',
        'max px',
      ],
      (p) => [
        p.name,
        p.sensor,
        p.width && p.height ? `${p.width}×${p.height}` : '—',
        p.gps ? 'yes' : 'no',
        num(p.kpCount),
        num(p.degree),
        p.inModel
          ? 'yes'
          : `no: ${
              unregisteredReason({
                disabled: p.enabled === false,
                kpCount: p.kpCount,
                degree: p.degree,
                componentIndex: p.componentIndex,
                masked: p.masked,
                otherModel: p.otherModel,
              }) ?? 'not placed'
            }`,
        p.inModel ? num(p.nObs) : '—',
        p.inModel ? num(p.rmsPx, 2) : '—',
        p.inModel ? num(p.maxPx, 1) : '—',
      ],
      (n) =>
        `${n === 1 ? 'photo' : 'photos'}${filter !== 'all' ? ` ${filter}` : ''}${needle ? ` matching "${opts.contains}"` : ''} (of ${total.toLocaleString('en')}; ${registered.toLocaleString('en')} in the sparse model)`,
      'RMS and max: reprojection error of the photo’s observations in the sparse model.',
    )
  }

  if (table === 'sensors') {
    // { label, width, height, photos, registered, distortionModel, pixelSize (mm),
    //   nominalFx, refinedFx, deltaPct, source }
    const rows = (data.sensors ?? []).filter((s) => contains(needle, s.label))
    return page(
      rows,
      [
        'sensor',
        'size px',
        'photos',
        'in sparse model',
        'distortion model',
        'pixel size mm',
        'focal px (start)',
        'focal px (refined)',
        'Δ focal %',
      ],
      (s) => [
        s.label,
        s.width && s.height ? `${s.width}×${s.height}` : '—',
        num(s.photos),
        num(s.registered),
        s.distortionModel ?? '—',
        s.pixelSize ? String(s.pixelSize) : '—',
        num(s.nominalFx, 1),
        num(s.refinedFx, 1),
        num(s.deltaPct, 2),
      ],
      (n) => (n === 1 ? 'sensor' : 'sensors'),
      'Start: the focal length calibration began from; refined: the mean the sparse model solved.',
    )
  }

  if (table === 'gcps') {
    // { name, role, enabled, marks, views, dx, dy, dz, dTotal, reprojPx, normalized, looTotal }
    const unit = data.crsUnit ?? 'm'
    const rows = (data.gcps ?? []).filter((g) => contains(needle, g.name, g.role))
    const note = data.georeferenced
      ? `Δ: the GCP's position in the model minus its surveyed one, in ${unit}; LOO: the same with the GCP left out of the georeference; normalized: Δ over the GCP's stated accuracy.`
      : 'The model is not georeferenced yet, so there are no residuals.'
    return page(
      rows,
      ['GCP', 'role', 'enabled', 'marks', 'views', 'ΔX', 'ΔY', 'ΔZ', 'Δ total', 'image RMS px', 'normalized', 'LOO Δ'],
      (g) => [
        g.name,
        g.role,
        g.enabled === false ? 'no' : 'yes',
        num(g.marks),
        num(g.views),
        num(g.dx, 3),
        num(g.dy, 3),
        num(g.dz, 3),
        num(g.dTotal, 3),
        num(g.reprojPx, 2),
        g.normalized == null ? '—' : `${num(g.normalized, 2)}σ`,
        num(g.looTotal, 3),
      ],
      (n) => (n === 1 ? 'GCP' : 'GCPs'),
      note,
    )
  }
  return { text: `Unknown table "${table}". Tables: ${TABLES.join(', ')}.`, rows: 0, error: true }
}
