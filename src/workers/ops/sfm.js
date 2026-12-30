// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { reconstruct as sfmReconstruct } from '../../core/sfm/sfm.js'
import { packReconstructionResult, packSparseCloud, unpackReconstructionResult } from '../../core/sfm/resultCodec.js'
import {
  sparsePointMetrics,
  refineSparseSelection,
  optimizeCameras,
  anchorSparseModel,
} from '../../core/sfm/gradualSelection.js'
import { bundleAdjust } from '../../core/sfm/reconstruction.js'
import { wrapPackedMatches } from '../../core/sfm/matchCodec.js'

// Sparse incremental-SfM op.
export function makeSfmOps() {
  // Long-running incremental SfM. Streams the algorithm's log + progress back to
  // the main thread as intermediate `ev` messages (see emit), then returns the
  // final model.
  async function reconstruct([input], { emit }) {
    wrapPackedMatches(input.pairs)
    // Adding images to a saved model: the model arrives packed (packSparseCloud).
    if (input.base) {
      const model = unpackReconstructionResult(input.base.packed)
      input.base = {
        cameras: model.cameras,
        points: model.points,
        summary: input.base.summary,
        calibration: input.base.calibration ?? null,
      }
    }
    const result = await sfmReconstruct(input, {
      onLog: (message, level, category) => emit('log', [message, level, category]),
      // `fraction` is the phase-weighted 0..1 bar value (core/sfm/progressPlan.js);
      // done/total ride along as the numeric readout only.
      onProgress: (done, total, label, fraction, phase) => emit('progress', [done, total, label, fraction, phase]),
      // The model so far, for the live 3D view; its positions are transferred.
      ...(input.liveSnapshots
        ? {
            onSnapshot: (snap) =>
              emit('snapshot', [snap], snap.col ? [snap.pos.buffer, snap.col.buffer] : [snap.pos.buffer]),
          }
        : {}),
    })
    // Do not structured-clone the object-per-point/object-per-observation result.
    // Large surveys contain millions of those tuples; cloning them while the worker
    // still owns the original can kill the tab at 100%. Transfer compact buffers.
    const packed = packReconstructionResult(result)
    // Packing is a consuming boundary: make the tuple graph collectible before
    // postMessage hands the buffers to the browser process.
    result.points = []
    for (const model of result.secondaryModels || []) model.points = []
    // This is the worker's structured-cloned input, never the store's source data.
    // Release keypoints and pair matches before the final cross-process message too.
    input.images = []
    input.pairs = []
    input.gcps = []
    input.cameraPriors = []
    input.demHold = null
    const bytes = packed.transfer.reduce((sum, buffer) => sum + buffer.byteLength, 0)
    emit('log', [`Compact result ready for transfer (${(bytes / 1024 ** 2).toFixed(1)} MiB)`, 'info', 'Sparse'])
    return packed
  }

  async function sparseMetrics([packed]) {
    const model = unpackReconstructionResult(packed)
    const metrics = sparsePointMetrics(model.cameras, model.points)
    return { result: metrics, transfer: [metrics.error.buffer, metrics.track.buffer, metrics.angle.buffer] }
  }
  // constraints: { gcps, cameraPriors, detectScaleFactor } — the survey evidence the model was solved
  // under (store surveyConstraintInput), so the refinement is held to it too.
  async function refineSparse([packed, settings, constraints = {}]) {
    const model = unpackReconstructionResult(packed)
    const refined = await refineSparseSelection(model.cameras, model.points, settings, bundleAdjust, constraints)
    const packedResult = packSparseCloud(refined)
    Object.assign(packedResult.result, {
      removed: refined.removed,
      costBefore: refined.costBefore,
      costAfter: refined.costAfter,
      constraints: refined.constraints,
    })
    return packedResult
  }
  // Tools ▸ Model ▾ ▸ Optimize cameras: same disposable copy and survey constraints
  // as refineSparse, with focal (+ principal point, or the whole lens) free per sensor.
  async function optimizeSparse([packed, settings, constraints = {}]) {
    const model = unpackReconstructionResult(packed)
    const refined = await optimizeCameras(model.cameras, model.points, settings, bundleAdjust, constraints)
    const packedResult = packSparseCloud(refined)
    Object.assign(packedResult.result, {
      removed: refined.dropped,
      costBefore: refined.costBefore,
      costAfter: refined.costAfter,
      constraints: refined.constraints,
      focalChange: refined.focalChange,
      // 'full': the solved lens per camera, for the model's calibration.
      ...(refined.lenses ? { lenses: refined.lenses } : {}),
      // 'best': the lens variants compared and the one kept (chooseLensModel).
      ...(refined.lensChoice ? { lensChoice: refined.lensChoice } : {}),
    })
    return packedResult
  }
  // A model merged from pieces, held to its GCPs and camera positions in one solve
  // (gradualSelection.js anchorSparseModel).
  async function anchorSparse([packed, constraints = {}]) {
    const model = unpackReconstructionResult(packed)
    const refined = await anchorSparseModel(model.cameras, model.points, bundleAdjust, constraints)
    const packedResult = packSparseCloud(refined)
    Object.assign(packedResult.result, {
      removed: refined.removed,
      costBefore: refined.costBefore,
      costAfter: refined.costAfter,
      constraints: refined.constraints,
    })
    return packedResult
  }
  return { reconstruct, sparseMetrics, refineSparse, optimizeSparse, anchorSparse }
}
