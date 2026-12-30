// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fileSafe, exportFileName, defaultExportName } from './exportNames.js'

describe('fileSafe', () => {
  it('keeps letters of any script, replaces the rest and drops an extension', () => {
    expect(fileSafe('Imported (south.laz)')).toBe('Imported_south')
    expect(fileSafe('  Gletscher Süd 2026 ')).toBe('Gletscher_Süd_2026')
    expect(fileSafe('site.tif')).toBe('site')
    expect(fileSafe('')).toBe('')
  })

  it('keeps a date or a number at the end: only an extension goes', () => {
    expect(fileSafe('Flight 12.05.2026')).toBe('Flight_12.05.2026')
    expect(fileSafe('Block 3.25')).toBe('Block_3.25')
    expect(fileSafe('Ortho 0.25m')).toBe('Ortho_0.25m')
    expect(fileSafe('Flight 12.05.2026.tif')).toBe('Flight_12.05.2026')
    expect(fileSafe('scan.3ds')).toBe('scan')
    expect(fileSafe('site.mp4')).toBe('site')
  })
})

describe('exportFileName', () => {
  it('takes the typed name, else the default', () => {
    expect(exportFileName('My ortho', 'proj-ortho')).toBe('My_ortho')
    expect(exportFileName('   ', 'proj-ortho')).toBe('proj-ortho')
    expect(exportFileName(undefined, 'proj-ortho')).toBe('proj-ortho')
  })
})

describe('defaultExportName', () => {
  const base = 'proj'
  it('names rasters by product, format and reprojection', () => {
    expect(defaultExportName('dem', { format: 'geotiff', base })).toBe('proj-dem')
    expect(defaultExportName('dem', { format: 'cog', base })).toBe('proj-dem-cog')
    expect(defaultExportName('dem', { format: 'png', base })).toBe('proj-dem-hillshade')
    expect(defaultExportName('dem', { format: 'support', base })).toBe('proj-dem-support')
    expect(defaultExportName('ortho', { format: 'png', base })).toBe('proj-ortho')
    expect(defaultExportName('ortho', { format: 'cog', base, crs: 'EPSG:3031' })).toBe('proj-ortho-EPSG3031')
    expect(defaultExportName('clip', { base, product: 'ortho' })).toBe('proj-ortho-clipped')
  })

  it('names interchange exports by format', () => {
    expect(defaultExportName('colmap', { format: 'nvm', base })).toBe('proj')
    expect(defaultExportName('colmap', { format: 'bin', base })).toBe('proj-colmap-bin')
    expect(defaultExportName('model', { format: 'transforms', base })).toBe('proj-transforms')
    expect(defaultExportName('cloud', { format: 'las', base: 'proj-Dense_cloud' })).toBe('proj-Dense_cloud')
  })

  it('names camera and feature tables by what they hold, never by the time', () => {
    expect(defaultExportName('poses', { base, source: 'imported' })).toBe('proj-poses')
    expect(defaultExportName('poses', { base, source: 'estimated' })).toBe('proj-poses-estimated')
    expect(defaultExportName('sensors', { base, source: 'entered' })).toBe('proj-calibration')
    expect(defaultExportName('sensors', { base, source: 'estimatedPerImage' })).toBe('proj-calibration-estimated')
    expect(defaultExportName('keypoints', { base })).toBe('proj-keypoints')
    expect(defaultExportName('matches', { base, content: 'pairs' })).toBe('proj-pairs')
    expect(defaultExportName('matches', { base, content: 'matches' })).toBe('proj-matches')
  })
})
