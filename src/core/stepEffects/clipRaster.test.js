// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { clipRasterEffects as effects } from './clipRaster.js'
import { renderAll } from '../i18n/index.js'

const clipRasterEffects = (s, project) => renderAll(effects(s, project))

describe('clipRasterEffects', () => {
  it('words the polygon source and the output', () => {
    expect(clipRasterEffects({}, { measurement: 'Field', polygons: 1 }).polygon).toBe(
      'The area of measurement “Field”.',
    )
    expect(clipRasterEffects({}, { mode: 'file' }).polygon).toMatch(/^Choose a GeoJSON file/)
    expect(clipRasterEffects({}, {}).polygon).toMatch(/^No saved area measurement on this product yet/)
    expect(clipRasterEffects({}, { mode: 'file', polygons: 3 }).polygon).toBe('3 polygons from the file.')
    expect(clipRasterEffects({ compression: 'none' }, { product: 'ortho' }).save).toMatch(/transparent, uncompressed/)
    expect(clipRasterEffects({ compression: 'deflate' }, { product: 'dem' }).save).toMatch(
      /outside it nodata, DEFLATE-compressed\.$/,
    )
  })
})
