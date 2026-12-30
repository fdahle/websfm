// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { RUN_BLOCKS, RUN_STAGES, RUN_STAGE_NAMES, parseRunArgs, runStageHelp } from './consoleRun.js'
import { WORKFLOW_BLOCKS } from '../workflow.js'

describe('consoleRun', () => {
  it('takes every block a workflow runs unattended, and no control or interactive block', () => {
    const want = WORKFLOW_BLOCKS.filter((b) => b.automated && !b.control).map((b) => b.id)
    expect(RUN_BLOCKS.map((b) => b.id)).toEqual(want)
    expect(new Set(Object.values(RUN_STAGES))).toEqual(new Set(want))
    expect(RUN_STAGES.goto).toBeUndefined()
    expect(RUN_STAGES['auto-mask']).toBeUndefined()
    expect(RUN_STAGE_NAMES).toHaveLength(want.length)
  })

  it('types each value as its field says', () => {
    const { stages } = parseRunArgs(['filter', 'methods=sor,voxel', 'texture', 'maxScale=0.5', 'levelColours=off'])
    expect(stages[0].settings.methods).toEqual(['sor', 'voxel'])
    expect(stages[1].settings).toEqual({ maxScale: 0.5, levelColours: false })
  })

  it('runs Classify Points and Section as stages', () => {
    const { stages } = parseRunArgs(['classify', 'rigidness=3', 'buildings=off', 'section', 'ax=10', 'download=csv'])
    expect(stages.map((s) => s.type ?? s.id ?? s.block)).toEqual(['classify-ground', 'cloud-section'])
    expect(stages[0].settings).toEqual({ rigidness: 3, buildings: false })
    expect(stages[1].settings).toEqual({ ax: 10, download: 'csv' })
  })

  it('runs Image quality, Gradual selection and Optimize cameras as stages, in their ranges', () => {
    const { stages } = parseRunArgs([
      'imagequality',
      'minRelative=0.4',
      'group=off',
      'gradual',
      'metric=track',
      'threshold=3',
      'optimize',
      'refine=full',
    ])
    expect(stages.map((s) => s.id)).toEqual(['image-quality', 'gradual-selection', 'optimize-cameras'])
    expect(stages.map((s) => s.settings)).toEqual([
      { minRelative: 0.4, group: false },
      { metric: 'track', threshold: 3 },
      { refine: 'full' },
    ])
    expect(parseRunArgs(['gradual', 'threshold=-1']).error).toMatch(/threshold is at least 0/)
    expect(parseRunArgs(['imagequality', 'minRelative=2']).error).toMatch(/minRelative is at most 1/)
    expect(parseRunArgs(['optimize', 'refine=k1']).error).toMatch(/refine is one of f, f,cxcy, full/)
  })

  it('runs Masks’ rules as a stage', () => {
    const { stages } = parseRunArgs(['masks', 'edges=strip', 'border=30', 'colour=pick', 'colourPick=#00ff00'])
    expect(stages).toEqual([
      { id: 'mask-rules', settings: { edges: 'strip', border: 30, colour: 'pick', colourPick: '#00ff00' } },
    ])
    expect(parseRunArgs(['masks', 'frameInset=12']).error).toMatch(/frameInset is at most 10/)
    expect(parseRunArgs(['masks', 'object=sky']).error).toMatch(/object is one of off, centre, model/)
  })

  it('lists a stage’s settings with their defaults', () => {
    const lines = runStageHelp('dem')
    expect(lines[0]).toMatch(/^run dem — /)
    expect(lines.some((l) => /^ {2}aggregate = median\|max\|mean\|min/.test(l))).toBe(true)
    expect(runStageHelp('nonsense')).toBeNull()
  })
})
