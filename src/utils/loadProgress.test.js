// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { loadProgressView } from './loadProgress.js'
import { render, renderAll } from '../core/i18n/index.js'

describe('loadProgressView', () => {
  it('shows the image count while images load', () => {
    const v = renderAll(
      loadProgressView({ done: 3, total: 10, label: 'a.jpg' }, new Map([['matches', { label: 'x' }]])),
    )
    expect(v).toEqual({ label: 'Loading images — a.jpg', done: 3, total: 10, detail: '' })
  })

  it('names the remaining step after the images, instead of going blank', () => {
    const stores = new Map([
      ['reconstruction', { label: 'Decoding "Dense"', done: 1, total: 2 }],
      ['matches', { label: null }],
      ['gcps', null],
    ])
    expect(renderAll(loadProgressView(null, stores))).toEqual({
      label: 'Reconstruction: Decoding "Dense"',
      done: 1,
      total: 2,
      detail: 'Also restoring: Matches',
    })
  })

  it('prefers a counted step and lists silent stores by name', () => {
    const stores = new Map([
      ['reconstruction', { label: 'Preparing the 3D view' }],
      ['matches', { label: 'Reading image pairs', done: 5, total: 50 }],
    ])
    expect(render(loadProgressView(null, stores).label)).toBe('Matches: Reading image pairs')
    expect(render(loadProgressView(null, new Map([['matches', { label: null }]])).label)).toBe('Restoring Matches…')
    const two = new Map([
      ['matches', { label: null }],
      ['gcps', { label: null }],
    ])
    expect(render(loadProgressView(null, two).label, 'de')).toBe('Wird wiederhergestellt: Matches und GCPs…')
  })

  it('is null once everything is done', () => {
    expect(loadProgressView(null, new Map([['matches', null]]))).toBeNull()
  })
})
