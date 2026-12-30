// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { CATALOGS } from './i18n/index.js'
import { EXPORT_FORMATS, SCRIPT_EXPORTS, scriptExportSettings } from './exportFormats.js'

describe('export formats', () => {
  it('has words for every format', () => {
    for (const [kind, formats] of Object.entries(EXPORT_FORMATS))
      for (const f of formats) expect(CATALOGS.en, `${kind} ${f}`).toHaveProperty([`export.format.${kind}.${f}.label`])
  })

  it('gives a script every format of its kinds, the first one unless it names another', () => {
    for (const kind of SCRIPT_EXPORTS) {
      expect(scriptExportSettings(kind).settings.format).toBe(EXPORT_FORMATS[kind][0])
      for (const f of EXPORT_FORMATS[kind]) expect(scriptExportSettings(kind, f).settings.format).toBe(f)
    }
  })

  it('writes a raster on the grid it was built on', () => {
    // The dialog's defaults say 'product' and 0; its exporter takes null for "as built".
    expect(scriptExportSettings('dem').settings).toMatchObject({ outputCrs: null, cellSize: null, heightDatum: null })
  })

  it('says what there is when a kind or format is not known', () => {
    expect(scriptExportSettings('movie').error).toMatch(/Unknown export "movie".*cloud/)
    expect(scriptExportSettings('dem', 'laz').error).toMatch(/dem has no format "laz".*geotiff/)
  })
})
