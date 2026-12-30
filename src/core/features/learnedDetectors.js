// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The learned (ONNX) keypoint detectors and what each one implies downstream.
//
// SIFT is the built-in WASM detector; every other detector id is a learned one
// listed here. Code that used to ask `detector === 'superpoint'` asks
// `isLearnedDetector(detector)` and reads the spec, so adding a detector is one
// entry here plus its weights in core/models/registry.js.
//
// Each detector pairs with ONE LightGlue: LightGlue is trained per descriptor, so
// its weights are chosen by the images' detector (`matcherModelId`), never by a
// setting. Two images detected by different detectors cannot be matched at all.
// SIFT has its own LightGlue too (SIFT_LIGHTGLUE), which also reads each
// keypoint's scale and orientation.
import { SUPERPOINT_TILE_ALIGN } from './tiling.js'

export const LEARNED_DETECTORS = {
  superpoint: {
    id: 'superpoint',
    label: 'SuperPoint',
    modelId: 'superpoint',
    matcherModelId: 'lightglue',
    // Input [1,1,H,W] luma in [0,1]; output cell 8 px.
    descDim: 256,
    channels: 1,
    tileAlign: SUPERPOINT_TILE_ALIGN,
  },
  disk: {
    id: 'disk',
    label: 'DISK',
    modelId: 'disk',
    matcherModelId: 'lightglue_disk',
    // Input [1,3,H,W] RGB in [0,1]. Its U-Net pads to a multiple of 16
    // internally; tile origins sit on that grid so a tile matches the untiled run.
    descDim: 128,
    channels: 3,
    tileAlign: 16,
    // CPU only: its NMS reads MaxPool's Indices output, which ORT's WebGPU EP
    // (1.27) cannot produce ("The Indices output is not supported yet"), so a
    // WebGPU session fails on its first run every time.
    webgpu: false,
  },
  aliked: {
    id: 'aliked',
    label: 'ALIKED',
    modelId: 'aliked',
    matcherModelId: 'lightglue_aliked',
    // Input [1,3,H,W] RGB in [0,1]; float (x, y) keypoints. It pads to a multiple of
    // 32 internally, so tile origins sit on that grid. (The padding is split over
    // both sides, so a tile whose size is not a multiple of 32 is still offset.)
    descDim: 128,
    channels: 3,
    tileAlign: 32,
  },
}

/** SIFT's LightGlue: cvg's sift_lightglue, RootSIFT descriptors plus each keypoint's
 * scale and orientation (core/features/lightglue.js ▸ normalizeKpts). */
export const SIFT_LIGHTGLUE = { modelId: 'lightglue_sift', descDim: 128, scaleOri: true }

/** The LightGlue model id for images of `detector` ('sift' or a learned id). */
export function lightGlueModelIdFor(detector) {
  return learnedDetector(detector)?.matcherModelId ?? SIFT_LIGHTGLUE.modelId
}

/** Every detector id, built-in first. */
export const DETECTOR_IDS = ['sift', ...Object.keys(LEARNED_DETECTORS)]

/** The learned-detector spec for `id`, or null for SIFT / unknown. */
export function learnedDetector(id) {
  return LEARNED_DETECTORS[id] ?? null
}

export function isLearnedDetector(id) {
  return !!LEARNED_DETECTORS[id]
}

/** Message-text label: 'SIFT', 'SuperPoint', 'DISK', 'ALIKED'. */
export function detectorLabel(id) {
  return LEARNED_DETECTORS[id]?.label ?? 'SIFT'
}

/**
 * Which LightGlue model matches a set of images, or why none can. LightGlue needs
 * every image detected by the same detector (SIFT or one learned detector) at that
 * detector's descriptor width.
 * @param {{name?:string, detector?:string, descDim?:number}[]} images
 * @returns {{ ok:true, detector:string, modelId:string, scaleOri:boolean } | { ok:false, reason:string, bad:object[] }}
 */
export function lightGlueModelFor(images) {
  const det = (im) => im.detector ?? 'sift'
  const detectors = new Set(images.map(det))
  if (detectors.size <= 1) {
    const id = [...detectors][0] ?? 'sift'
    const spec = learnedDetector(id)
    const descDim = spec ? spec.descDim : SIFT_LIGHTGLUE.descDim
    const bad = images.filter((im) => (im.descDim ?? 128) !== descDim)
    if (!bad.length) return { ok: true, detector: id, modelId: lightGlueModelIdFor(id), scaleOri: !spec }
    return { ok: false, bad, reason: `${detectorLabel(id)} images must carry ${descDim}-d descriptors` }
  }
  // The most common detector is the one the user most likely meant.
  const counts = {}
  for (const im of images) counts[det(im)] = (counts[det(im)] ?? 0) + 1
  const target = [...detectors].sort((a, b) => counts[b] - counts[a])[0]
  return {
    ok: false,
    bad: images.filter((im) => det(im) !== target),
    reason: `LightGlue needs every image detected with one detector (${detectorLabel(target)})`,
  }
}
