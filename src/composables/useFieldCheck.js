// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { useWorkflowsStore } from '../stores/useWorkflowsStore.js'
import { useModalsStore } from '../stores/useModalsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { createWorkflow } from '../core/workflow.js'
import { fieldCheckBlocks, FIELD_CHECK_STEPS } from '../core/fieldCheck.js'
import { useLog } from './useLog.js'

// Reconstruct ▸ Field Check ▸ Open in Workflow Builder (FieldCheckModal.vue): the same
// steps (core/fieldCheck.js) as a workflow in the builder, to change or add a step; the
// dialog's own Run keeps no workflow. The one before it, by the same name, is replaced.
const WORKFLOW_NAME = 'Field check'

export function openFieldCheckWorkflow() {
  const workflows = useWorkflowsStore()
  const { log } = useLog()
  const workflow = { ...createWorkflow(WORKFLOW_NAME), blocks: fieldCheckBlocks() }
  for (const w of workflows.workflows.filter((x) => x.name === WORKFLOW_NAME)) workflows.removeWorkflow(w.id)
  workflows.addWorkflow(workflow)
  useModalsStore().workflowBuilderOpen = true
  log(
    `Field Check: a workflow of ${FIELD_CHECK_STEPS.length.toLocaleString('en')} steps (${FIELD_CHECK_STEPS.join(', ')}) ` +
      `at the Low presets for ${useImagesStore().images.length.toLocaleString('en')} photos is ready in the Workflow Builder`,
    'info',
    'Workflow',
  )
  return workflow
}
