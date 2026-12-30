// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { render } from './i18n/index.js'
import {
  SPARSE_STEPS,
  autoMaskSteps,
  demSteps,
  depthMapSteps,
  matchSteps,
  meshSteps,
  orthoSteps,
  phaseUnit,
  progressShare,
  sharedSteps,
  stepStates,
} from './runSteps.js'
import { SFM_PHASES } from './sfm/progressPlan.js'

describe('run steps', () => {
  it('lists the depth-map steps the method runs', () => {
    expect(depthMapSteps({ geomPass: true }).map((s) => s.id)).toEqual(['pass1', 'pass2', 'filter'])
    expect(depthMapSteps({ geomPass: false, filter: false }).map((s) => render(s.label))).toEqual(['PatchMatch'])
  })

  it('lists the Auto Mask steps the settings run', () => {
    expect(autoMaskSteps({ edges: 'frame', text: true }).map((s) => s.id)).toEqual(['edges', 'read', 'mask'])
    expect(autoMaskSteps({ edges: 'strip' }).map((s) => render(s.label))).toEqual(['Masking the edge strips'])
    expect(autoMaskSteps({ edges: 'off', text: true }).map((s) => s.id)).toEqual(['read', 'mask'])
    expect(autoMaskSteps({ edges: 'frame', content: true }).map((s) => s.id)).toEqual(['edges', 'content'])
  })

  it('lists the Build Mesh steps: the surface or its tiles, then the texture', () => {
    expect(meshSteps({ textured: true }).map((s) => s.id)).toEqual(['surface', 'texture'])
    expect(meshSteps({ tiled: true }).map((s) => s.id)).toEqual(['prepare', 'tiles', 'join'])
    expect(meshSteps({ tiled: true, textured: true }).map((s) => s.id)).toEqual(['prepare', 'tiles', 'join', 'texture'])
    // One step is no list.
    expect(meshSteps({})).toEqual([])
    // A planned tiling made in one piece: its tile steps show as skipped once the texture runs.
    const states = stepStates(meshSteps({ tiled: true, textured: true }), 'texture', ['prepare'])
    expect(states.map((s) => s.state)).toEqual(['done', 'skipped', 'skipped', 'running'])
  })

  it('lists the DEM and orthophoto steps', () => {
    expect(demSteps({ read: true }).map((s) => s.id)).toEqual(['read', 'grid'])
    expect(demSteps({})).toEqual([])
    expect(orthoSteps({ surface: true }).map((s) => s.id)).toEqual(['surface', 'orthorectify', 'write'])
    expect(orthoSteps({}).map((s) => s.id)).toEqual(['orthorectify', 'write'])
    expect(orthoSteps({ split: true, surface: true }).map((s) => s.id)).toEqual(['orthoPlan', 'orthorectify', 'write'])
    expect(orthoSteps({ split: true }).map((s) => render(s.label))).toEqual([
      'Surveying the photos and planning the blocks',
      'Orthorectifying the photos',
      'Writing the GeoTIFF',
    ])
  })

  it('maps a part of a run into its share of the bar, so a second part does not start full', () => {
    const calls = []
    const sink = (...a) => calls.push(a)
    const read = progressShare(sink, 0, 0.3, 'read')
    const grid = progressShare(sink, 0.3, 0.7, 'grid')
    read(5, 10, 'r') // done / total when no fraction
    read(10, 10, 'r', 1)
    grid(0, 1, 'g')
    grid(1, 4, 'g', 0.5, 'blocks') // a part's own phase wins
    grid(1, 1, 'g', 2) // clamped
    expect(calls.map((c) => [Math.round(c[3] * 1e9) / 1e9, c[4]])).toEqual([
      [0.15, 'read'],
      [0.3, 'read'],
      [0.3, 'grid'],
      [0.65, 'blocks'],
      [1, 'grid'],
    ])
    expect(calls[0].slice(0, 3)).toEqual([5, 10, 'r'])
  })

  it('follows the sparse run phases', () => {
    expect(SPARSE_STEPS.map((s) => s.id)).toEqual(SFM_PHASES.map((p) => p.key))
  })

  it('marks steps done, running, to come or skipped', () => {
    const steps = depthMapSteps({ geomPass: true })
    expect(stepStates(steps, 'pass2', ['pass1', 'pass2']).map((s) => s.state)).toEqual(['done', 'running', 'todo'])
    // A step before the current one that never reported was left out.
    expect(stepStates(steps, 'filter', ['filter']).map((s) => s.state)).toEqual(['skipped', 'skipped', 'running'])
    expect(stepStates(steps, 'unknown')).toEqual([])
    expect(stepStates(steps, '')).toEqual([])
  })

  it('lists the matching passes that can run, the later ones optional', () => {
    expect(matchSteps().map((s) => s.id)).toEqual(['pairs'])
    const all = matchSteps({ retrieval: true, rescue: true, bridge: true, gap: true, turn: true })
    expect(all.map((s) => s.id)).toEqual(['retrieval', 'pairs', 'rescue', 'bridge', 'gap', 'turn'])
    expect(all.filter((s) => s.optional).map((s) => s.id)).toEqual(['rescue', 'bridge', 'gap', 'turn'])
  })

  it('lets a step own its sub-phases', () => {
    const steps = matchSteps({ bridge: true, turn: true })
    // Bridge repair's rounds and the turn search's three parts are one step each.
    expect(stepStates(steps, 'bridge-2', ['pairs', 'bridge-1']).map((s) => s.state)).toEqual([
      'done',
      'running',
      'todo',
    ])
    expect(stepStates(steps, 'turn-detect', ['pairs', 'turn-probe']).map((s) => s.state)).toEqual([
      'done',
      'skipped',
      'running',
    ])
    // A phase that only shares the start of an id is not the step's.
    expect(stepStates([{ id: 'turn', label: '' }], 'turnover')).toEqual([])
  })

  it('counts a phase in its own unit', () => {
    const steps = matchSteps({ gap: true, turn: true })
    expect(phaseUnit(steps, 'turn-detect', 'pairs')).toBe('images')
    expect(phaseUnit(steps, 'turn-probe', 'pairs')).toBe('')
    expect(phaseUnit(steps, 'turn-match', 'pairs')).toBe('pairs')
    expect(phaseUnit(steps, 'pairs', 'pairs')).toBe('pairs')
  })
})

describe('sharedSteps', () => {
  // Masks with the text (read 1, mask 3 by weight): each rule counts its photos from 0,
  // and the bar must rise through both without standing full in the first.
  it("maps each step's count into its share, in order", () => {
    const got = []
    const report = sharedSteps(
      (d, t, l, f, p) => got.push([f, p]),
      [{ id: 'read' }, { id: 'mask' }],
      (s) => (s.id === 'read' ? 1 : 3),
    )
    report(5, 10, '', null, 'read')
    report(10, 10, '', null, 'read')
    report(0, 10, '', null, 'mask')
    report(10, 10, '', null, 'mask')
    expect(got.map(([f]) => f)).toEqual([0.125, 0.25, 0.25, 1])
    expect(got.map(([, p]) => p)).toEqual(['read', 'read', 'mask', 'mask'])
  })

  it('passes a phase no step owns through unchanged', () => {
    const got = []
    sharedSteps((d, t, l, f) => got.push(f), [{ id: 'a' }])(1, 2, '', 0.7, 'other')
    expect(got).toEqual([0.7])
  })
})
