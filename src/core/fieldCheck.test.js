// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fieldCheckBlocks, FIELD_CHECK_STEPS } from './fieldCheck.js'
import { resolveWorkflowSettings, workflowPreflight, createWorkflow } from './workflow.js'
import { DETECT_SIFT_PRESETS, RECONSTRUCT_PRESETS, MATCH_PRESETS } from './defaults.user.js'

describe('fieldCheckBlocks', () => {
  const blocks = fieldCheckBlocks()
  const of = (type) => blocks.find((b) => b.type === type)

  it('scores, aligns at Low and ends on the Coverage map', () => {
    expect(blocks.map((b) => b.type)).toEqual(FIELD_CHECK_STEPS)
    expect(blocks.at(-1).type).toBe('eval-coverage')
  })

  it('runs detection, matching and the sparse model with the Low presets’ values', () => {
    const detect = resolveWorkflowSettings('detect-features', of('detect-features').settings)
    expect(detect.maxDim).toBe(DETECT_SIFT_PRESETS.low.maxDim)
    expect(detect.maxKeypoints).toBe(DETECT_SIFT_PRESETS.low.maxKeypoints)
    expect(of('match-features').settings).toMatchObject({ preset: 'low', ...MATCH_PRESETS.low })
    expect(of('reconstruct').settings).toMatchObject({ preset: 'low', ...RECONSTRUCT_PRESETS.low })
  })

  it('is a workflow the preflight accepts on a project with photos', () => {
    const wf = { ...createWorkflow('Field check'), blocks }
    const items = workflowPreflight(wf, { images: true })
    expect(items.filter((i) => i.level === 'error')).toEqual([])
  })
})
