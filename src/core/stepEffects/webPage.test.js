// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { webPageEffects as effects } from './webPage.js'
import { WEB_PAGE_DEFAULTS } from '../defaults.user.js'
import { renderAll } from '../i18n/index.js'

const webPageEffects = (s, what) => renderAll(effects({ ...WEB_PAGE_DEFAULTS, ...s }, what))
const all = { ortho: true, dem: true, mesh: true, cloud: true }

describe('webPageEffects', () => {
  it('names what the page shows', () => {
    expect(webPageEffects({}, all).contents).toBe(
      'A map with the orthophoto and the DEM’s heights, and a 3D view with the mesh and the point cloud.',
    )
    expect(webPageEffects({}, { ...all, compare: true, dod: true }).contents).toBe(
      'A map with the orthophoto and the DEM’s heights (with swipe comparison and DEM of difference), and a 3D view with the mesh and the point cloud.',
    )
    expect(webPageEffects({}, { dem: true }).contents).toBe('A map with the DEM’s heights, no 3D view.')
    expect(webPageEffects({}, { cloud: true }).contents).toBe('No map, and a 3D view with the point cloud.')
    expect(webPageEffects({}, {}).contents).toBe('Nothing chosen yet.')
  })
  it('says how fine and how large it gets, once that is known', () => {
    const estimate = { files: 1234, size: '56 MB' }
    expect(webPageEffects({}, { ...all, cell: '2 cm' }).detail).toBe('Working out the size…')
    expect(webPageEffects({}, { ...all, cell: '2 cm', estimate }).detail).toBe(
      'The map down to 2 cm per pixel. About 1,234 files, 56 MB.',
    )
    expect(webPageEffects({}, { mesh: true, estimate }).detail).toBe('About 1,234 files, 56 MB.')
  })
  it('gives nothing away by default, and says so when it does', () => {
    expect(webPageEffects({}, all).extras).toBe(
      'The photos themselves are never on the page. It does not say where they were taken. It loads nothing from other sites.',
    )
    const shown = webPageEffects({ cameras: true, background: true }, all).extras
    expect(shown).toMatch(/It shows where they were taken\. OpenStreetMap’s servers see who opens the map\.$/)
    // Without a map neither is on the page, whatever is ticked.
    expect(webPageEffects({ cameras: true, background: true }, { mesh: true }).extras).toMatch(
      /does not say where they were taken\. It loads nothing/,
    )
  })
})
