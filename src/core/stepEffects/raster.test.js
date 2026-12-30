// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  demEffects as demRaw,
  orthoEffects as orthoRaw,
  gridEffect as gridRaw,
  frameText,
  demAutoNote as demNoteRaw,
  orthoAutoNote as orthoNoteRaw,
} from './raster.js'
import { render, renderAll } from '../i18n/index.js'
import { DEM_DEFAULTS, ORTHO_DEFAULTS } from '../defaults.user.js'

// The effects are messages; the tests read them in English.
const demEffects = (...a) => renderAll(demRaw(...a))
const orthoEffects = (...a) => renderAll(orthoRaw(...a))
const gridEffect = (...a) => render(gridRaw(...a))
const demAutoNote = (...a) => render(demNoteRaw(...a))
const orthoAutoNote = (...a) => render(orthoNoteRaw(...a))

const estimate = { width: 2000, height: 1000, gsd: 0.05 }
const frame = frameText('project', { projectCrs: 'EPSG:32632' })

describe('gridEffect', () => {
  it('reads the size estimate, the frame and the extent', () => {
    expect(gridEffect({ estimate, unit: 'm/px', frame, extent: 'core' })).toBe(
      '2,000 × 1,000 px at 0.05 m/px in EPSG:32632, over the dense core.',
    )
    expect(gridEffect({ estimate: 'loading', unit: 'm/px', frame })).toMatch(/^Estimating/)
    expect(render(frameText('local', { hasScale: true }))).toBe('the local frame (metres)')
  })
})

describe('demEffects', () => {
  const source = { kind: 'dense', name: 'Dense cloud', count: 6_000_000, streamed: false }
  it('names the classes of a Classes… DEM, and asks for one when none is chosen', () => {
    const e = demEffects(
      { ...DEM_DEFAULTS, points: 'classes', classes: [5] },
      { source, estimate, unit: 'm/px', frame },
    )
    expect(e.points).toMatch(
      /goes into the grid|go into the grid: only high vegetation: their top surface \(with high vegetation, the canopy/,
    )
    expect(demEffects({ ...DEM_DEFAULTS, points: 'classes', classes: [] }, { source }).points).toBe(
      'Choose at least one class.',
    )
  })
  it('names the points, the points per cell and what the fill does', () => {
    const e = demEffects(DEM_DEFAULTS, { source, estimate, unit: 'm/px', frame })
    expect(e.points).toMatch(/^6,000,000 points of the dense cloud "Dense cloud" go into the grid: every point/)
    expect(e.cell).toMatch(/^About 3 points per cell; each cell takes the median/)
    expect(e.fill).toMatch(/within 2 cells of a measured one are filled by inverse distance/)
    const sparse = demEffects(DEM_DEFAULTS, { source: { ...source, count: 1000 }, estimate, unit: 'm/px', frame })
    expect(sparse.cell).toMatch(/^About one point per 2,000 cells, so most cells are filled in step 4/)
    const even = demEffects(DEM_DEFAULTS, { source: { ...source, count: 1_900_000 }, estimate, unit: 'm/px', frame })
    expect(even.cell).toMatch(/^About 1 point per cell/)
    const ground = demEffects({ ...DEM_DEFAULTS, points: 'ground', fillMethod: 'none', fillHoles: true }, { source })
    expect(ground.points).toMatch(/ground class only/)
    const old = demEffects(DEM_DEFAULTS, { source: { ...source, outdated: true } })
    expect(old.points).toMatch(
      /^6,000,000 points of the dense cloud "Dense cloud", which is outdated, go into the grid/,
    )
    expect(ground.fill).toMatch(/^Off: .*except the enclosed gaps/)
  })
})

describe('orthoEffects', () => {
  const surface = { id: 'dem', label: 'DEM', available: true, detail: '2000×1000 · EPSG:32632' }
  it('describes visibility, the mosaic and a cost limit the depth maps already applied', () => {
    const e = orthoEffects(ORTHO_DEFAULTS, { surface, estimate, unit: 'm/px', frame: null })
    expect(e.surface).toMatch(/^Every orthophoto cell takes its height from the DEM \(2000×1000/)
    expect(e.grid).toMatch(/on the DEM's frame\. Auto: the surface's own cells\.$/)
    expect(e.visibility).toMatch(/within 2 % .*every matched pixel/)
    expect(e.blend).toMatch(/seams where neighbouring photos agree.*blended by frequency/)
    const capped = orthoEffects({ ...ORTHO_DEFAULTS, maxCost: 1 }, { surface, costCeiling: 0.9 })
    expect(capped.visibility).toMatch(/changes nothing: the depth maps already dropped every pixel above 0.9/)
    expect(orthoEffects(ORTHO_DEFAULTS, {}).surface).toMatch(/^No surface yet/)
  })
})

describe('what Auto chose for the grid', () => {
  const auto = { sizeBy: 'gsd', gsd: 0, longSide: 0 }
  it('says a DEM keeps about one point per cell, in blocks past one plane, held at the cap', () => {
    expect(demAutoNote(auto, { width: 4000, height: 3000, gsd: 0.1 })).toBe(' Auto: about one point per cell.')
    expect(demAutoNote(auto, { width: 6305, height: 4403, gsd: 0.1 })).toBe(
      ' Auto: about one point per cell; built in blocks.',
    )
    expect(demAutoNote(auto, { width: 8192, height: 5000, gsd: 0.1, coarsened: true })).toMatch(
      /held to 8,192 px on the long side \(set a cell size for a finer one\); built in blocks\.$/,
    )
    expect(demAutoNote({ ...auto, gsd: 0.05 }, { width: 4000, height: 3000, gsd: 0.05 })).toBe('')
  })
  it('says an ortho takes two photo pixels a cell, or why not', () => {
    const e = { width: 12600, height: 8800, gsd: 0.004, auto: 'photos', photoGsd: 0.002 }
    expect(orthoAutoNote(auto, e, 'm/px')).toBe(' Auto: 2 photo pixels a cell (the photos see 0.002 m/px).')
    expect(orthoAutoNote(auto, { ...e, gsd: 0.006 }, 'm')).toMatch(/3 photo pixels a cell .*held to 16,384 px/)
    expect(orthoAutoNote(auto, { ...e, auto: 'surface' }, 'm')).toBe(" Auto: the surface's own cells.")
    expect(orthoAutoNote({ ...auto, sizeBy: 'px', longSide: 9000 }, e, 'm')).toBe('')
  })
})

describe('in German', () => {
  it('words the effects, the class list and the numbers in German', () => {
    const source = { kind: 'dense', name: 'Dichte Wolke', count: 6_000_000 }
    const e = renderAll(
      demRaw({ ...DEM_DEFAULTS, points: 'classes', classes: [5, 6] }, { source, estimate, unit: 'm/px', frame }),
      'de',
    )
    expect(e.points).toMatch(
      /^6\.000\.000 Punkte der dichten Punktwolke „Dichte Wolke“ gehen in das Raster: nur hohe Vegetation und Gebäude/,
    )
    expect(e.grid).toMatch(
      /^2\.000 × 1\.000 px bei 0,05 m\/px in EPSG:32632, über den dichten Kern\. Auto: etwa ein Punkt je Zelle\.$/,
    )
    const o = renderAll(
      orthoRaw(ORTHO_DEFAULTS, { surface: { available: true }, estimate, unit: 'm/px', frame: null }),
      'de',
    )
    expect(o.surface).toMatch(/^Jede Zelle des Orthofotos nimmt ihre Höhe aus dem DEM,/)
  })
})
