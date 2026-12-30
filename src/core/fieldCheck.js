// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Reconstruct ▸ Field Check (FieldCheckModal.vue): a quick alignment on site, before
// leaving, to see that the photos align and cover the area: Image Quality, then
// detection, matching and the sparse model at their Low presets, then the Coverage
// map. Pure: the steps as workflow blocks, from the workflow's own block table.

import { createWorkflow, createWorkflowBlock, updateWorkflowSetting } from './workflow.js'

export const FIELD_CHECK_STEPS = ['image-quality', 'detect-features', 'match-features', 'reconstruct', 'eval-coverage']

// → workflow blocks: the steps with a preset at Low (its values written in, as the
// builder writes a chosen preset), the rest at their defaults.
export function fieldCheckBlocks() {
  return FIELD_CHECK_STEPS.map((type) => {
    const block = createWorkflowBlock(type)
    if ('preset' in block.settings) block.settings = updateWorkflowSetting(block.settings, 'preset', 'low', type)
    return block
  })
}

// → the workflow the dialog's Run hands to the runner, never stored: the automated
// steps alone (the dialog opens the Coverage map itself when they finish), Image
// Quality only when asked. A warning is logged and the run goes on, since no builder is
// open to answer it, and a valid output (keypoints, matches, a model) is kept.
export function fieldCheckWorkflow({ imageQuality = true } = {}) {
  const workflow = createWorkflow('Field check')
  workflow.defaults = { ...workflow.defaults, warningPolicy: 'continue', reusePolicy: 'valid' }
  workflow.blocks = fieldCheckBlocks().filter(
    (b) => b.type !== 'eval-coverage' && (imageQuality || b.type !== 'image-quality'),
  )
  return workflow
}
