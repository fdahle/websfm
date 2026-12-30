// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/learned.
import type { Features, MatchOptions, PairResult, Photo } from './index.js'

export type LearnedDetector = 'aliked' | 'disk' | 'superpoint'

type LogEntry = { level: 'debug' | 'info' | 'warn' | 'error'; message: string }

export interface ModelOptions {
  /** The ONNX Runtime module you load: onnxruntime-web, in a browser or Node. One per worker. */
  ort: unknown
  /** The bytes of the ONNX file. WebSfM's exports are in its repository's release models-v1; SuperPoint's are not there, for its license. */
  model: ArrayBuffer | Uint8Array
  /** Run on WebGPU where ONNX Runtime can (Chrome, Edge); the CPU takes over where it fails. Default false. */
  gpu?: boolean
  /** What ONNX Runtime runs on otherwise, for instance ['cuda', 'cpu'] with onnxruntime-node. Default ['cpu']. */
  executionProviders?: unknown[]
  onLog?: (entry: LogEntry) => void
}

export interface LearnedDetectOptions {
  /** The photo is made smaller to this long side first. Default 1024; for SuperPoint 1600. */
  maxDim?: number
  /** The most keypoints to keep. Default 2048. */
  maxKeypoints?: number
  /** Detect in tiles of this many pixels, for photos larger than memory allows at once. Default 0: in one piece. */
  tileSize?: number
  /**
   * Degrees clockwise the photo is turned by before the detector sees it. Learned detectors match photos turned
   * against each other badly: turn them alike. Keypoints stay in the photo's own pixels.
   */
  turn?: 0 | 90 | 180 | 270
  /** One value per pixel of `data`; 1 leaves keypoints there out. */
  mask?: Uint8Array | null
}

/** A learned detector. Its features go to `match`, LightGlue and `reconstruct` as SIFT's do. */
export function createDetector(options: ModelOptions & { /** Default 'aliked'. */ detector?: LearnedDetector }): {
  detector: LearnedDetector
  detect(photo: Photo, options?: LearnedDetectOptions): Promise<Features>
  /** Frees the model's memory. */
  close(): Promise<void>
}

export interface LightGlueOptions extends Omit<MatchOptions, 'ratioThreshold' | 'crossCheck' | 'quickReject'> {
  /** The strongest keypoints of each photo it reads; time grows with the square. Default 2048. */
  maxKeypoints?: number
  /** Match all keypoints in tiles, guided by a first match of the strongest. Default false. */
  tiled?: boolean
}

/** LightGlue with the weights for one detector's features, SIFT's included. Its matches are verified as `match` verifies. */
export function createLightGlue(
  options: ModelOptions & { /** Default 'aliked'. */ detector?: LearnedDetector | 'sift' },
): {
  detector: LearnedDetector | 'sift'
  match(a: Features, b: Features, options?: LightGlueOptions): Promise<PairResult>
  /** Frees the model's memory. */
  close(): Promise<void>
}
