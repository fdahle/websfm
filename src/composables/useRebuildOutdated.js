// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useWorkflowsStore } from '../stores/useWorkflowsStore.js'
import { useModalsStore } from '../stores/useModalsStore.js'
import { projectRestoring } from '../stores/projectStores.js'
import { createWorkflow, createWorkflowBlock } from '../core/workflow.js'
import { BLOCK_OF, rebuildPlan, REBUILD_DIALOG } from '../core/rebuildPlan.js'
import { REBUILD_DEFAULTS } from '../core/defaults.user.js'
import { lastDialogSettings } from './useDialogSettings.js'
import { showToast } from './useToasts.js'
import { useLog } from './useLog.js'
import { t } from './useI18n.js'

// Reconstruct ▸ Rebuild Outdated: after a step outdated the products (Optimize Cameras,
// gradual selection, Adjust with GCPs, a refit), the steps that build the main ones again
// in order (core/rebuildPlan.js), each with its dialog's last settings in this project.
// Its dialog (components/modals/pipeline/RebuildModal.vue) shows them and runs them
// (useWorkflowWiring.js runRebuild), or puts them in the Workflow Builder. Nothing runs by
// itself: the rebuild can take hours, and the residuals may want a look first.

// The main products that are outdated: [{ id, kind, name, reason, basedOn, georeferenced }].
export function outdatedMainProducts(recon = useReconstructionStore()) {
  const out = []
  for (const [kind, record] of [
    ['dense', recon.mainDenseCloud],
    ['mesh', recon.mainMeshCloud],
    ['dem', recon.dem],
    ['ortho', recon.ortho],
  ]) {
    if (!record) continue
    const { outdated, reason } = recon.productStatus(record)
    if (!outdated) continue
    out.push({
      id: record.id,
      kind,
      name: record.name,
      reason,
      basedOn: (record.basedOn ?? []).map((b) => b.id),
      georeferenced: record.frameStamp?.source === 'georef',
    })
  }
  return out
}

// The steps that rebuild the outdated products of `kinds` (null: all of them), as block types.
export function rebuildSteps(kinds = null, recon = useReconstructionStore()) {
  return rebuildPlan({
    outdated: outdatedMainProducts(recon).filter((p) => !kinds || kinds.includes(p.kind)),
    depthMaps: recon.depthMapCount,
    georeferenced: !!recon.validGeoref,
  })
}

const WORKFLOW_NAME = 'Rebuild outdated'
const PRODUCT_BLOCKS = new Set(Object.values(BLOCK_OF))

// Those steps as workflow blocks, each with its dialog's last settings. `replace`: the
// new products take the place of the outdated ones.
export async function rebuildBlocks(types, { replace = REBUILD_DEFAULTS.replace } = {}) {
  const blocks = []
  for (const type of types) {
    const block = createWorkflowBlock(type)
    const op = REBUILD_DIALOG[type]
    if (op) block.settings = await lastDialogSettings(op, block.settings)
    if (PRODUCT_BLOCKS.has(type)) block.settings = { ...block.settings, replaceMain: replace }
    // The outdated outputs exist: a run that reuses valid outputs would skip them.
    block.reusePolicy = 'rerun'
    blocks.push(block)
  }
  return blocks
}

// The workflow the dialog's Run hands to the runner, never stored. A warning is logged
// and the run goes on, since no builder is open to answer it.
export async function rebuildWorkflow({ kinds = null, replace } = {}) {
  const workflow = createWorkflow(WORKFLOW_NAME)
  workflow.defaults = { ...workflow.defaults, warningPolicy: 'continue' }
  workflow.blocks = await rebuildBlocks(rebuildSteps(kinds), { replace })
  return workflow
}

// Open in Workflow Builder: the same steps as a workflow to change; the one before it, by
// the same name, is replaced. → the block types, [] when nothing is outdated.
export async function openRebuildWorkflow({ kinds = null, replace } = {}) {
  const workflows = useWorkflowsStore()
  const { log } = useLog()
  const outdated = outdatedMainProducts().filter((p) => !kinds || kinds.includes(p.kind))
  const types = rebuildSteps(kinds)
  if (!types.length) {
    log('Rebuild Outdated: nothing is outdated', 'info', 'Workflow')
    return []
  }
  const workflow = { ...createWorkflow(WORKFLOW_NAME), blocks: await rebuildBlocks(types, { replace }) }
  for (const w of workflows.workflows.filter((x) => x.name === WORKFLOW_NAME)) workflows.removeWorkflow(w.id)
  workflows.addWorkflow(workflow)
  useModalsStore().workflowBuilderOpen = true
  log(
    `Rebuild Outdated: ${outdated.map((p) => `"${p.name}"`).join(', ')} outdated; a workflow of ` +
      `${types.length.toLocaleString('en')} steps (${types.join(', ')}) is ready in the Workflow Builder`,
    'info',
    'Workflow',
  )
  return types
}

// The offer: when main products become outdated, once, a toast with Rebuild…. Not while
// a run or workflow is busy (a rebuild outdates a DEM on its way), and not for what was
// outdated when the project opened.
export function useRebuildOffer({ busy }) {
  const recon = useReconstructionStore()
  const { rebuildOpen, workflowBuilderOpen } = storeToRefs(useModalsStore())
  let seen = new Set()
  let wasRestoring = false
  const current = () => new Set(outdatedMainProducts(recon).map((p) => p.id))
  watch(
    [() => [...current()].sort().join('|'), busy, () => projectRestoring.value],
    () => {
      if (projectRestoring.value) {
        wasRestoring = true
        return
      }
      // What was outdated when the project finished opening is known, not news.
      if (wasRestoring) {
        wasRestoring = false
        seen = current()
        return
      }
      if (busy()) return
      const now = current()
      const fresh = [...now].filter((id) => !seen.has(id))
      seen = now
      if (!fresh.length || workflowBuilderOpen.value || rebuildOpen.value) return
      const names = outdatedMainProducts(recon).map((p) => p.name)
      showToast(t('rebuild.toast', { n: names.length }), {
        detail: names.join(', '),
        action: t('rebuild.action'),
        ms: 15000,
        onClick: () => (rebuildOpen.value = true),
      })
    },
    { flush: 'post' },
  )
}
