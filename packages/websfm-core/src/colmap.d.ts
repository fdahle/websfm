// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/colmap.
import type { Model } from './index.js'

export interface ColmapOptions {
  /** Write PINHOLE cameras and straightened observations, for undistorted photos. Default false. */
  undistorted?: boolean
}

export interface ColmapModel {
  cameras: { cameraId: number; model: string; width: number; height: number; params: number[] }[]
  images: {
    imageId: number
    /** qw, qx, qy, qz. */
    q: number[]
    t: number[]
    cameraId: number
    name: string
    /** x, y, point3D id. */
    points2D: [number, number, number][]
  }[]
  points3D: {
    point3dId: number
    xyz: number[]
    rgb: number[]
    error: number
    /** Image id, index into its points2D. */
    track: [number, number][]
  }[]
}

/**
 * The model as COLMAP's three tables. COLMAP has no term for a lens's b2: such a model needs
 * `undistorted`. Nor has it one for the refraction of the air (Camera.refraction) or a rolling
 * shutter (Camera.rollingShutter), which only `undistorted` takes out.
 */
export function toColmap(model: Model, options?: ColmapOptions): ColmapModel

/** The model as the files COLMAP reads, by file name. */
export function colmapFiles(model: Model, options?: ColmapOptions & { format?: 'bin' }): Record<string, Uint8Array>
export function colmapFiles(model: Model, options: ColmapOptions & { format: 'txt' }): Record<string, string>
