// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pure quality-report HTML assembler (PLAN-eval-quality-hub WS6 / TODO F8). Takes a
// plain report object — assembled by the store from the SAME snapshot + pure eval
// fns the Quality Report hub renders, so the exported document and the hub can't
// drift — and returns ONE self-contained HTML string: inline CSS, no external assets,
// no scripts. The user prints it to PDF from the browser. No Vue/Pinia/DOM.
//
// report: {
//   projectName, date (ISO string), crsUnit,
//   lang?,   // the language it is written in (core/products/reportText.js), default English
//   colourSafe?,   // status dots in blue, orange and vermillion (Settings ▸ Colour-blind-safe colours)
//   health: [{ label, value, unit, status, hint }],   // projectHealth rows
//   sections: [{
//     title,
//     tiles?:   [{ label, value, unit, tone, hint }],
//     columns?: [{ key, label, align, small }],   // small: a long text cell in a smaller type
//     rows?:    [ { <key>: string|number } ],          // pre-formatted cells
//     chart?:   { xLabel, yLabel, caption?, bars: [{ label, value, pct? }] },   // inline SVG bars
//     figures?: [{ src, caption }],   // src a data:image/png|jpeg|webp URL; others are dropped
//     fields?:  [{ field, caption }],   // image-residual fields (core/eval/residualField.js), drawn here
//     note?: string,
//   }],
// }

import { msg } from '../i18n/msg.js'
import { reportText } from './reportText.js'
import { residualFieldSvg } from '../eval/residualField.js'

function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
}

const STATUSES = ['ok', 'warn', 'bad', 'missing']

function healthTable(rows, T) {
  if (!rows?.length) return ''
  const statusLabel = (st) => (STATUSES.includes(st) ? T.say(msg(`qualityExport.statusLabel.${st}`)) : st)
  const body = rows
    .map(
      (r) => `
    <tr class="st-${esc(r.status)}">
      <td><span class="dot"></span>${esc(r.label)}</td>
      <td class="num">${r.value == null ? '—' : esc(r.value)}${r.unit ? ' ' + esc(r.unit) : ''}</td>
      <td class="tag">${esc(statusLabel(r.status))}</td>
      <td class="hint">${esc(r.hint || '')}</td>
    </tr>`,
    )
    .join('')
  return `<table class="health"><thead><tr>
    <th>${esc(T.say(msg('qualityExport.metric')))}</th><th class="num">${esc(T.say(msg('qualityExport.value')))}</th><th>${esc(T.say(msg('qualityExport.status')))}</th><th>${esc(T.say(msg('qualityExport.note')))}</th>
  </tr></thead><tbody>${body}</tbody></table>`
}

function tiles(list) {
  if (!list?.length) return ''
  const cells = list
    .map(
      (t) => `
    <div class="tile tone-${esc(t.tone || 'none')}">
      <div class="tv">${esc(t.value)}${t.unit ? `<span class="tu"> ${esc(t.unit)}</span>` : ''}</div>
      <div class="tl">${esc(t.label)}</div>
      ${t.hint ? `<div class="th">${esc(t.hint)}</div>` : ''}
    </div>`,
    )
    .join('')
  return `<div class="tiles">${cells}</div>`
}

function dataTable(columns, rows) {
  if (!columns?.length || !rows?.length) return ''
  const head = columns.map((c) => `<th class="${c.align === 'right' ? 'num' : ''}">${esc(c.label)}</th>`).join('')
  const body = rows
    .map(
      (row) =>
        `<tr>${columns
          .map(
            (c) => `<td class="${c.align === 'right' ? 'num' : c.small ? 'small' : ''}">${esc(row[c.key] ?? '—')}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('')
  return `<table class="dt"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

// A bar chart as inline SVG (the document has no scripts and loads nothing): one bar
// per bin, its count above it, the bin's label under it.
function barChart(chart, T) {
  const bars = chart?.bars ?? []
  if (!bars.length) return ''
  const max = Math.max(...bars.map((b) => b.value), 0)
  if (!(max > 0)) return ''
  const W = 640,
    H = 200,
    top = 18,
    bottom = 34,
    left = 8
  const slot = (W - 2 * left) / bars.length
  const bw = Math.max(4, slot * 0.7)
  const plotH = H - top - bottom
  const cells = bars
    .map((b, i) => {
      const h = Math.max(b.value > 0 ? 1 : 0, (b.value / max) * plotH)
      const x = left + i * slot + (slot - bw) / 2
      const y = top + plotH - h
      const pct = Number.isFinite(b.pct) ? ` (${T.num(b.pct, 1)} %)` : ''
      return `<g><title>${esc(b.label)}: ${esc(T.int(b.value))}${esc(pct)}</title>
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="#4a7fc1"/>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="bv">${esc(T.int(b.value))}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(top + plotH + 14).toFixed(1)}" text-anchor="middle" class="bl">${esc(b.label)}</text></g>`
    })
    .join('')
  const caption = chart.caption ?? `${chart.yLabel} by ${chart.xLabel.toLowerCase()}`
  return `<figure class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(caption)}">
    <line x1="${left}" x2="${W - left}" y1="${top + plotH}" y2="${top + plotH}" stroke="#bbb"/>
    ${cells}
    <text x="${W / 2}" y="${H - 4}" text-anchor="middle" class="ax">${esc(chart.xLabel)}</text>
  </svg><figcaption>${esc(caption)}</figcaption></figure>`
}

// Embedded images: only data URLs of raster images, so the file stays self-contained
// and nothing in it can load or run anything.
const IMAGE_SRC = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
function figures(list) {
  const ok = (list ?? []).filter((f) => IMAGE_SRC.test(f?.src ?? ''))
  if (!ok.length) return ''
  return `<div class="figs">${ok
    .map(
      (f) => `<figure><img src="${f.src}" alt="${esc(f.caption)}"><figcaption>${esc(f.caption)}</figcaption></figure>`,
    )
    .join('')}</div>`
}

// Image-residual fields as inline SVG: drawn here from the numbers, never passed in
// as markup, so the document stays free of anything it did not make itself.
function vectorFields(list) {
  const ok = (list ?? []).filter((f) => f?.field?.cells?.length)
  if (!ok.length) return ''
  return `<div class="figs">${ok
    .map(
      (f) =>
        `<figure class="field">${residualFieldSvg(f.field, { width: 300 })}<figcaption>${esc(f.caption)}</figcaption></figure>`,
    )
    .join('')}</div>`
}

// The status dots and tags in Okabe & Ito's colour-blind-safe colours.
const COLOUR_SAFE_STYLE = `
  .health .st-ok .dot { background: #0072b2; } .health .st-warn .dot { background: #e69f00; }
  .health .st-bad .dot { background: #d55e00; } .health .st-warn .tag { color: #a86f00; }
  .health .st-bad .tag { color: #b34a00; } .field path, .field circle { stroke: #0072b2; fill: #0072b2; }`

function section(s, T) {
  return `<section>
    <h2>${esc(s.title)}</h2>
    ${tiles(s.tiles)}
    ${barChart(s.chart, T)}
    ${figures(s.figures)}
    ${vectorFields(s.fields)}
    ${dataTable(s.columns, s.rows)}
    ${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}
  </section>`
}

const STYLE = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font: 13px/1.5 -apple-system, Segoe UI, Roboto, sans-serif; color: #1a1a1a;
    background: #fff; margin: 0; padding: 32px; max-width: 900px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 2px; }
  .sub { color: #666; font-size: 12px; margin: 0 0 24px; }
  h2 { font-size: 15px; margin: 28px 0 10px; padding-bottom: 5px; border-bottom: 1px solid #e2e2e2; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0; }
  th, td { text-align: left; padding: 6px 9px; border-bottom: 1px solid #ececec; font-variant-numeric: tabular-nums; }
  th { color: #666; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; }
  .num { text-align: right; }
  .health .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; background: #bbb; vertical-align: middle; }
  .health .st-ok   .dot { background: #2e9e5b; }
  .health .st-warn .dot { background: #e6a01e; }
  .health .st-bad  .dot { background: #e0533d; }
  .health .tag { font-size: 11px; color: #666; }
  .health .st-warn .tag { color: #b9791a; }
  .health .st-bad  .tag { color: #c23a26; }
  .health .hint { color: #888; font-size: 11px; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin: 8px 0; }
  .tile { border: 1px solid #e2e2e2; border-radius: 6px; padding: 9px 11px; }
  .tv { font-size: 18px; font-weight: 600; } .tu { font-size: 12px; font-weight: 400; color: #888; }
  .tl { font-size: 11px; color: #666; margin-top: 2px; } .th { font-size: 10px; color: #999; margin-top: 3px; }
  .tone-ok .tv { color: #2e9e5b; } .tone-warn .tv { color: #b9791a; } .tone-bad .tv { color: #c23a26; }
  .note { color: #777; font-size: 11px; margin: 4px 0 0; }
  figure { margin: 8px 0; } figcaption { color: #666; font-size: 11px; margin-top: 3px; }
  .chart svg { width: 100%; height: auto; display: block; }
  .chart .bv { font-size: 10px; fill: #444; } .chart .bl { font-size: 11px; fill: #444; } .chart .ax { font-size: 11px; fill: #666; }
  .figs { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
  .figs img { width: 100%; height: auto; border: 1px solid #e2e2e2; border-radius: 4px; background: #fafafa; }
  .figs .field svg { width: 100%; height: auto; display: block; }
  .dt td.small { font-size: 11px; color: #444; }
  @media print { body { padding: 0; } h2 { break-after: avoid; } section { break-inside: avoid; } }
`

export function buildReportHtml(report = {}) {
  const T = reportText(report.lang || 'en')
  const name = report.projectName || T.say(msg('qualityExport.untitled'))
  const date = report.date ? new Date(report.date) : new Date()
  const title = T.say(msg('qualityExport.title', { name }))
  const generated = T.say(
    msg('qualityExport.generated', { date: date.toLocaleString(T.lang, { dateStyle: 'medium', timeStyle: 'short' }) }),
  )
  const sections = (report.sections || []).map((s) => section(s, T)).join('\n')
  return `<!doctype html>
<html lang="${esc(T.lang)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${STYLE}${report.colourSafe ? COLOUR_SAFE_STYLE : ''}</style></head>
<body>
  <h1>${esc(title)}</h1>
  <p class="sub">${esc(generated)}</p>
  <section><h2>${esc(T.say(msg('qualityExport.overview')))}</h2>${healthTable(report.health, T)}</section>
  ${sections}
</body></html>`
}
