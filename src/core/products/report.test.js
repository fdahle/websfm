// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeAll } from 'vitest'
import { buildReportHtml } from './report.js'
import { loadLanguage } from '../i18n/index.js'

describe('buildReportHtml', () => {
  beforeAll(() => loadLanguage('de'))

  it('writes its own words, numbers and date in the language it is exported in', () => {
    const report = {
      projectName: 'P',
      date: '2026-07-17T10:00:00Z',
      health: [{ label: 'x', value: 1, status: 'warn' }],
      sections: [{ title: 's', chart: { xLabel: 'a', yLabel: 'b', bars: [{ label: '2', value: 12345, pct: 12.5 }] } }],
    }
    const de = buildReportHtml({ ...report, lang: 'de' })
    expect(de).toContain('<html lang="de">')
    expect(de).toContain('P — Qualitätsbericht')
    expect(de).toContain('Übersicht')
    expect(de).toContain('>Warnung<')
    expect(de).toContain('12.345') // German thousands separator
    expect(de).toContain('(12,5 %)') // and decimal comma
    expect(de).toContain('17.07.2026')
    expect(de).not.toContain('Quality Report')
    const en = buildReportHtml(report)
    expect(en).toContain('<html lang="en">')
    expect(en).toContain('>Warn<')
    expect(en).toContain('12,345')
    expect(en).toContain('(12.5 %)')
  })

  it('produces a self-contained document with no external assets', () => {
    const html = buildReportHtml({
      projectName: 'Antarctica-72',
      date: '2026-07-17T10:00:00Z',
      health: [
        { label: 'Registered images', value: 100, unit: '%', status: 'ok', hint: '60 / 60' },
        { label: 'GCP RMSE', value: null, unit: 'm', status: 'missing', hint: 'need ≥3 GCPs' },
      ],
      sections: [
        {
          title: 'Sparse',
          tiles: [{ label: 'Points', value: '10,000', tone: 'none' }],
          columns: [
            { key: 'name', label: 'Image' },
            { key: 'rms', label: 'RMS', align: 'right' },
          ],
          rows: [{ name: 'IMG_1', rms: '0.42' }],
          note: 'worst first',
        },
      ],
    })
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('Antarctica-72 — Quality Report')
    expect(html).toContain('Registered images')
    expect(html).toContain('IMG_1')
    // No external resource references.
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).not.toMatch(/src=|href=/)
  })

  it('escapes HTML in user-supplied strings', () => {
    const html = buildReportHtml({ projectName: '<img onerror=x>', health: [] })
    expect(html).not.toContain('<img onerror=x>')
    expect(html).toContain('&lt;img onerror=x&gt;')
  })

  it('draws a chart as inline SVG, one bar per bin, the tallest bar for the largest count', () => {
    const html = buildReportHtml({
      sections: [
        {
          title: 'Sparse',
          chart: {
            xLabel: 'Photos per tie point',
            yLabel: 'Tie points',
            bars: [
              { label: '2', value: 300, pct: 75 },
              { label: '3', value: 100, pct: 25 },
              { label: '4', value: 0, pct: 0 },
            ],
          },
        },
      ],
    })
    const heights = [...html.matchAll(/<rect [^>]*height="([\d.]+)"/g)].map((m) => Number(m[1]))
    expect(heights).toHaveLength(3)
    expect(heights[0]).toBeCloseTo(3 * heights[1], 0)
    expect(heights[2]).toBe(0)
    expect(html).toContain('2: 300 (75.0 %)')
    expect(html).not.toMatch(/<script/i)
    expect(
      buildReportHtml({ sections: [{ title: 'x', chart: { xLabel: 'a', yLabel: 'b', bars: [] } }] }),
    ).not.toContain('<svg')
  })

  it('embeds only data-URL raster images', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const html = buildReportHtml({
      sections: [
        {
          title: 'Products',
          figures: [
            { src: png, caption: 'DEM "a<b"' },
            { src: 'https://example.com/x.png', caption: 'remote' },
            { src: 'data:image/svg+xml;base64,PHN2Zz4=', caption: 'svg' },
            { src: 'javascript:alert(1)', caption: 'script' },
          ],
        },
      ],
    })
    expect(html).toContain(`<img src="${png}"`)
    expect(html).toContain('DEM &quot;a&lt;b&quot;')
    expect(html.match(/<img /g)).toHaveLength(1)
    expect(html).not.toMatch(/https?:\/\/|javascript:|svg\+xml/)
  })

  it('draws image-residual fields from their numbers, never from markup passed in', () => {
    const field = {
      x0: 0,
      y0: 0,
      w: 100,
      h: 50,
      cols: 2,
      rows: 1,
      magnify: 10,
      nObs: 20,
      cells: [{ i: 0, j: 0, du: 1, dv: 0, n: 10 }],
    }
    const html = buildReportHtml({
      sections: [{ title: 'Calibration', fields: [{ field, caption: 'Cam <1>' }, { svg: '<script>x</script>' }] }],
    })
    expect(html.match(/<figure class="field"><svg /g)).toHaveLength(1)
    expect(html).toContain('Cam &lt;1&gt;')
    expect(html).not.toContain('<script')
  })

  it('tolerates an empty report', () => {
    const html = buildReportHtml({})
    expect(html).toContain('Quality Report')
  })
})
