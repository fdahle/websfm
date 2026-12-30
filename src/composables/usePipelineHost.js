// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What runs a processing step, without the window around it: the runs with their progress
// (usePipeline), the state they read (useWorkspaceState, useRibbonState), the workflow
// runner (useWorkflowWiring) and the console's environment the operation registry acts
// through (useConsoleEnv). App.vue builds it with its tabs, map and dispatch; the bench
// page (tests/bench/bench.js) builds the same with none of them, so a bench run goes
// through the operation registry exactly as a script's or the assistant's does.
import { ref, computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { usePipeline } from './usePipeline.js'
import { useWorkspaceState } from './useWorkspaceState.js'
import { useRibbonState } from './useRibbonState.js'
import { useWorkflowWiring } from './useWorkflowWiring.js'
import { useConsoleEnv } from './useConsoleEnv.js'
import { dialogRunTitle } from './useDialogBusy.js'

// The window's state, as a page without one has it: no tab, no map, no film tools.
const headlessUi = () => ({
  tabs: { activeTab: ref(null), activeView: ref('viewer') },
  filmSensors: computed(() => []),
  sensorForImage: () => null,
  activeImageGcps: computed(() => []),
  mapMode: ref('geo'),
  mapMeasureTargets: ref([]),
})

/**
 * `ui`: the window's state the ribbon guards read (App's tabs, film tools, map), or none
 * for a page without a window. `dispatch(id, value)`: a ribbon command (an interactive
 * workflow block opens its dialog through it); without one, refused.
 */
export function usePipelineHost({ ui = headlessUi(), dispatch = null } = {}) {
  const imagesStore = useImagesStore()
  const { images } = storeToRefs(imagesStore)
  const recon = useReconstructionStore()
  const send =
    dispatch ??
    ((id) => {
      throw new Error(`"${id}" needs the app's window`)
    })

  const pipeline = usePipeline({
    images,
    detectAll: imagesStore.detectAll,
    matchAll: useMatchesStore().matchAll,
    reconstruct: recon.reconstruct,
    computeDepthMaps: recon.computeDepthMaps,
    densify: recon.densify,
    generateDem: recon.generateDem,
    generateOrtho: recon.generateOrtho,
    generateMesh: recon.generateMesh,
    editClouds: recon.editClouds,
    textureMesh: recon.textureMesh,
  })

  // Everything derived from store state alone (workspace readiness, match summaries,
  // counts the dialogs gate on): the ribbon, the console, workflows and dialogs read it.
  const workspace = useWorkspaceState()

  // What the ribbon and the console guard on (core/help/commands.js NEED_CHECKS), and the
  // image tab's overlay state the ribbon's contextual tab shows.
  const ribbon = useRibbonState({
    tabs: ui.tabs,
    workspace: {
      imagesLoading: workspace.imagesLoading,
      selected: workspace.selected,
      kpImageCount: workspace.kpImageCount,
      footprintCount: workspace.footprintCount,
      sparseReady: workspace.sparseReady,
      cloudReady: workspace.cloudReady,
      denseReady: workspace.denseReady,
      editableClouds: workspace.editableClouds,
      demReady: workspace.demReady,
      meshReady: workspace.meshReady,
      orthoReady: workspace.orthoReady,
      productReady: workspace.productReady,
    },
    filmSensors: ui.filmSensors,
    sensorForImage: ui.sensorForImage,
    activeImageGcps: ui.activeImageGcps,
    mapMode: ui.mapMode,
    mapMeasureTargets: ui.mapMeasureTargets,
  })

  // Workflows: the runner and the builder's handlers. Interactive blocks open their
  // command's dialog through the same dispatch as the ribbon.
  const workflow = useWorkflowWiring({
    ready: {
      kpImageCount: workspace.kpImageCount,
      sparseReady: workspace.sparseReady,
      cloudReady: workspace.cloudReady,
      denseReady: workspace.denseReady,
      meshReady: workspace.meshReady,
      demReady: workspace.demReady,
      orthoReady: workspace.orthoReady,
      posedImageCount: workspace.posedImageCount,
    },
    pipeline: {
      runDetect: pipeline.runDetect,
      runMatch: pipeline.runMatch,
      runReconstruct: pipeline.runReconstruct,
      runComputeDepthMaps: pipeline.runComputeDepthMaps,
      runDensify: pipeline.runDensify,
      runGenerateDem: pipeline.runGenerateDem,
      runGenerateOrtho: pipeline.runGenerateOrtho,
      runGenerateMesh: pipeline.runGenerateMesh,
      runEditClouds: pipeline.runEditClouds,
      runTextureMesh: pipeline.runTextureMesh,
      cancelRun: pipeline.cancelRun,
      progress: pipeline.progress,
    },
    openInteractive: (...args) => send(...args),
  })

  // Work in flight (a run's progress modal, a workflow, or a dialog's own run such as Read
  // text): open, switch and delete wait.
  const isComputing = () => pipeline.progressOpen.value || !!dialogRunTitle.value
  const isBusy = () => isComputing() || workflow.workflowRunning.value

  // The console's command line acts through this: the same dispatch and guard state as
  // the ribbon, plus the workflow runner and the stores its verbs read (run, stats, set,
  // pair, select). The operation registry runs through it too (useOperations.js).
  const consoleEnv = useConsoleEnv({
    dispatch: (...args) => send(...args),
    commandState: ribbon.commandState,
    workflowRunner: workflow.workflowRunner,
    matchStats: workspace.matchStats,
    isBusy,
    isComputing,
    workflowState: workflow.workflowState,
  })

  return { pipeline, workspace, ribbon, workflow, isBusy, consoleEnv }
}
