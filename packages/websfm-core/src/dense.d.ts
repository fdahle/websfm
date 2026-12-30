// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/dense.
import type { Model, Photo } from './index.js'

/** A photo for a camera of the model. It may be smaller than the size its features were found at. */
export interface ModelPhoto extends Photo {
  id: string | number
  /** One value per pixel of `data`; 1 leaves it out of the depth maps. */
  mask?: Uint8Array | null
}

/** The photos as a list, or a function that decodes one when it is needed. */
export type Photos =
  | Iterable<ModelPhoto>
  | ((camera: {
      id: string | number
      name: string
      width: number
      height: number
    }) => Omit<ModelPhoto, 'id'> | Promise<Omit<ModelPhoto, 'id'>>)

/**
 * One photo's depth map: plain data, its planes as Blobs, which cost nothing to post between
 * workers. Write them to files and pass the Files back if you want to keep them.
 */
export interface DepthMap {
  id: string | number
  name: string
  width: number
  height: number
  /** The camera of the map's own pixels: a pinhole, the lens already taken out. */
  K: { fx: number; fy: number; cx: number; cy: number }
  R: number[][]
  t: number[]
  validPixels: number
  /** The nearest and farthest depth, in units of the model. */
  depthRange: [number, number] | null
  medianDepth: number | null
  files: { depth: Blob; cost: Blob; normals: Blob | null; colors: Blob }
}

/** Part of the model, in its own coordinates. */
export interface Region {
  min: [number, number, number]
  max: [number, number, number]
}

export interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error'
  message: string
}

export interface RunOptions {
  /** 'aerial' (the default) when the photos look down on the ground, 'object' for anything closer. */
  scene?: 'aerial' | 'object' | null
  /** What a run may hold in memory, in megabytes. Default 4096. */
  memoryMB?: number
  onProgress?: (progress: { /** 0 to 1. */ fraction: number; phase: string }) => void
  onLog?: (entry: LogEntry) => void
  /** WebSfM's own settings by their internal names. They may change in any version. */
  settings?: Record<string, unknown>
}

export interface DepthMapOptions extends RunOptions {
  /** The size of the maps: an eighth, a quarter, half or all of the photos'. Default 'medium'. */
  quality?: 'low' | 'medium' | 'high' | 'ultra'
  /** The long side in pixels, instead of `quality`. */
  maxSize?: number
  /** 'full' is more complete and takes two to three times as long. Default 'auto': full on the GPU, fast without. */
  method?: 'auto' | 'full' | 'fast'
  /** The most photos each one is compared with. Default 10. */
  maxSources?: number
  /** How many other maps must agree with a depth. Default 1 for an object, 2 for aerial photos; 0: no check. */
  minConsistent?: number
  /** Use WebGPU where there is one. Default true. */
  gpu?: boolean
  /** Compute only what lies in this box. */
  region?: Region | null
  /**
   * Compute only these photos' maps, to share the work between workers (method 'fast'). The
   * check between the maps is then yours to run, with filterDepthMaps on all of them.
   */
  only?: (string | number)[] | null
}

/** A depth map for every photo of the model that shares enough with others. */
export function depthMaps(input: { model: Model; photos: Photos }, options?: DepthMapOptions): Promise<DepthMap[]>

/** Drops from each map what the other maps contradict. depthMaps does it itself, except with `only`. */
export function filterDepthMaps(
  maps: DepthMap[],
  options?: RunOptions & { minConsistent?: number },
): Promise<DepthMap[]>

/** A map's values as arrays, row by row. */
export function readDepthMap(map: DepthMap): Promise<{
  width: number
  height: number
  /** Along the camera's z, in units of the model; 0 where there is none. */
  depth: Float32Array
  /** How badly the photos agree there: 0 best, 2 worst. */
  cost: Float32Array
  /** r, g, b. */
  colors: Uint8Array
  /** The surface's direction in the camera's axes: x, y, z. */
  normals: Float32Array | null
}>

export interface PointCloud {
  count: number
  /** x, y, z in the model's coordinates; `toWorld` of websfm-core moves them to the survey's. */
  positions: Float32Array
  /** r, g, b. */
  colors: Uint8Array
  normals: Float32Array
  /** About how far apart the points are, in units of the model. */
  spacing: number | null
}

export interface FuseOptions extends RunOptions {
  /** Use every n-th pixel of the maps. Default 1. */
  step?: number
  /** How many other maps must see a point too. Default 2. */
  minViews?: number
  /** Leave out depths with a higher matching cost. Default 0.8. */
  maxCost?: number
  /** How much two maps may differ and still agree, as a share of the depth. Default 0.01. */
  depthTolerance?: number
  /** A point at its own map's depth, or at the mean of the maps that agree. Default 'auto', by `scene`. */
  position?: 'auto' | 'own' | 'mean'
  /** Drop points without neighbours. Default true. */
  removeIsolated?: boolean
  region?: Region | null
}

/** Merges the depth maps into one point cloud. */
export function fuseDepthMaps(maps: DepthMap[], options?: FuseOptions): Promise<PointCloud>
