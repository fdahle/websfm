// Reconstruct ▸ Field Check (composables/useFieldCheck.js): a quick alignment on site,
// before leaving, to see that the photos align and cover the area: Image Quality, then
// detection, matching and the sparse model at their Low presets, then the Coverage
// map. Pure: the Workflow Builder blocks, from the workflow's own block table.

import { createWorkflowBlock, updateWorkflowSetting } from './workflow.js'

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
