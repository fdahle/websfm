// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { dropSummary } from './dropSummary.js'
import { render } from '../core/i18n/index.js'

const file = (type) => ({ kind: 'file', type })
const say = (items, lang) => render(dropSummary(items), lang)

describe('dropSummary', () => {
  it('counts the photos of a drag', () => {
    expect(say(Array.from({ length: 212 }, () => file('image/jpeg')))).toBe('Drop 212 photos')
    expect(say([file('image/tiff')])).toBe('Drop 1 photo')
    expect(say([file('image/jpeg'), file('image/jpeg')], 'de')).toBe('2 Fotos ablegen')
  })
  it('names a video, and photos that come with a data file', () => {
    expect(say([file('video/mp4')])).toBe('Drop a video')
    expect(say([file('image/jpeg'), file('image/jpeg'), file('text/csv')])).toBe('Drop 2 photos and 1 data file')
  })
  it('counts anything else as files (a folder, a shapefile with its parts)', () => {
    expect(say([file(''), file('application/octet-stream')])).toBe('Drop 2 files')
    expect(say([file('video/mp4'), file('image/png')])).toBe('Drop 2 files')
  })
  it('falls back to the general hint when the browser tells nothing', () => {
    expect(say([])).toBe('Drop images, a video or data files to import')
    expect(say([{ kind: 'string', type: 'text/plain' }])).toBe('Drop images, a video or data files to import')
  })
})
