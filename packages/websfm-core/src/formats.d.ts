// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/formats.
import type { Camera, Georeference, Model, Photo } from './index.js'
import type { Cloud, Dem, Mesh, TexturedMesh } from './products.js'

export interface WorldOptions {
  /** Write the coordinates of this survey instead of the model's own. */
  georeference?: Georeference | null
}

/** With colours, normals and point classes where the cloud has them. */
export function cloudToPly(cloud: Cloud, options?: WorldOptions & { /** Default true. */ binary?: boolean }): Blob

/** LAS 1.2. Classes go to `classification`, heights above ground to an extra field. */
export function cloudToLas(
  cloud: Cloud,
  options?: WorldOptions & { /** Default: the survey's. */ epsg?: number | null },
): Blob

export function meshToPly(mesh: Mesh, options?: WorldOptions & { binary?: boolean }): Blob

/** The files by name: the OBJ, and for a textured mesh its MTL and pictures. */
export function meshToObj(
  mesh: Mesh | TexturedMesh,
  options?: WorldOptions & { /** Default 'mesh'. */ name?: string },
): Record<string, Blob>

export interface ShiftedOptions extends WorldOptions {
  /** Written around this point. Default: a round one near the middle where the coordinates are large. */
  origin?: [number, number, number]
}
/** Add `origin` to the file's coordinates to get the mesh's. */
export interface Shifted {
  file: Blob
  origin: [number, number, number]
}

export function meshToStl(mesh: Mesh, options?: ShiftedOptions): Shifted

/** A binary glTF, the texture inside. */
export function meshToGlb(
  mesh: Mesh | TexturedMesh,
  options?: ShiftedOptions & { /** Turn z up into glTF's y up. Default true. */ yUp?: boolean },
): Promise<Shifted>

/** A Cloud-Optimized GeoTIFF. An orthophoto is one already: `orthophoto.geotiff`. */
export function demToGeotiff(dem: Dem): Promise<Blob>

/**
 * The cameras as nerfstudio's transforms.json, in the model's coordinates, the photos as they are.
 * It has no term for the refraction of the air (Camera.refraction) or a rolling shutter
 * (Camera.rollingShutter).
 */
export function transformsJson(model: Model): {
  camera_model: 'OPENCV' | 'OPENCV_FISHEYE'
  frames: ({ file_path: string; transform_matrix: number[][] } & Record<string, number | string | number[][]>)[]
}

/**
 * The photo without its lens, the refraction of the air and the rolling shutter, for programs
 * that read none (colmapFiles with `undistorted`): same size, same K. A film scan comes back laid straight, as large as `camera.film.frame`;
 * colmapFiles and transformsJson describe those pictures, with `keepLens` where they write
 * the lens.
 */
export function undistortPhoto(
  photo: Photo,
  camera: Camera,
  options?: { /** Only lay a film scan straight. Default false. */ keepLens?: boolean },
): { data: Uint8ClampedArray; width: number; height: number }
