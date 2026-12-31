// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/products.
import type { Georeference, Model } from './index.js'
import type { DepthMap, LogEntry, Photos, PointCloud, Region, RunOptions } from './dense.js'

/** The cloud of fuseDepthMaps(), or one of your own. */
export interface Cloud {
  count: number
  /** x, y, z in the model's coordinates. */
  positions: Float32Array | Float64Array
  /** r, g, b. */
  colors?: Uint8Array | null
  normals?: Float32Array | null
  /** The LAS class of every point, from classifyPoints(). */
  classes?: Uint8Array | null
  spacing?: number | null
}

export interface ProductOptions extends Omit<RunOptions, 'scene'> {
  /**
   * The survey the product is made in. Default: the model's `georeference`. Null, or a model
   * without one: the model's own units, turned upright by its cameras.
   */
  georeference?: Georeference | null
}

/** How a raster lies in space: hand it on as it is. */
export type Frame = Readonly<Record<string, unknown>>

/** How cells without a value get one from their neighbours. */
export type Fill = 'none' | 'nearest' | 'idw'

// ── DEM ────────────────────────────────────────────────────────────────────────

/** A height grid, its first row in the north. */
export interface Dem {
  width: number
  height: number
  /** The side of a cell, in the frame's unit. */
  gsd: number
  /** The outer west and north edge of the grid. */
  originX: number
  originY: number
  /** Row by row; NaN where there is none. */
  heights: Float32Array
  /** How many points each cell is made of; 0 where it was filled. */
  support: Uint8Array | Uint16Array | null
  min: number
  max: number
  /** 'EPSG:…', or 'local'. */
  crs: string
  unit: string | null
  frame: Frame
  /**
   * A DEM larger than about 4,096 cells a side is made in blocks: the whole of it is this
   * GeoTIFF, and the fields above are a smaller copy of it.
   */
  full: { geotiff: Blob; width: number; height: number; gsd: number; tileSize: number } | null
}

export interface DemOptions extends ProductOptions {
  /** The side of a cell. Default: from the spacing of the points. */
  gsd?: number
  /** The cells on the longer side, instead of `gsd`. */
  longSide?: number
  /** What a cell takes from its points. */
  aggregate?: string
  fill?: Fill
  /** How far cells are filled, in cells. */
  fillRadius?: number
  /** Close every gap the DEM surrounds, whatever its size. */
  fillHoles?: boolean
  /** 'core' leaves out the thin edges of the cloud. Default 'core'. */
  extent?: 'core' | 'all'
  /** Only points of these LAS classes: [2] makes a terrain model of the ground. */
  classes?: number[] | null
  region?: Region | null
}

export function buildDem(input: { cloud: Cloud; model: Model }, options?: DemOptions): Promise<Dem>

// ── Orthophoto ─────────────────────────────────────────────────────────────────

export interface Orthophoto {
  width: number
  height: number
  gsd: number
  originX: number
  originY: number
  crs: string
  unit: string | null
  frame: Frame
  coveredCells: number
  /** The picture: a Cloud-Optimized GeoTIFF, RGBA, with its place and overviews. */
  geotiff: Blob
  /** Which photo each cell is from, on a coarser grid: an index into `ids`, 65535 for none. */
  sources: { width: number; height: number; scale: number; ids: (string | number)[]; labels: Uint16Array } | null
}

export interface OrthophotoOptions extends ProductOptions {
  /** 'fast' runs the seams halfway between the photos, 'best' where they show least. Default 'best'. */
  quality?: 'fast' | 'best'
  /** The side of a cell. Default: from the photos. */
  gsd?: number
  longSide?: number
  /** One photo for each area, the best photo for each cell, or the mean of all. Default 'mosaic'. */
  blend?: 'mosaic' | 'best' | 'average'
  seamline?: 'graphcut' | 'nadir'
  seamBlend?: 'multiband' | 'feather'
  /** Even out the photos' brightness and colour. Default true. */
  colorBalance?: boolean
  fill?: Fill
  fillRadius?: number
  /** For a mesh or a cloud as the surface. */
  extent?: 'core' | 'all'
  /** The cell the mesh is turned into heights with. */
  surfaceGsd?: number
}

export function buildOrthophoto(
  input: {
    /** A DEM (its frame decides the orthophoto's), a mesh, or a cloud to lay a plane through. */
    surface: Dem | Mesh | Cloud
    maps: DepthMap[]
    model: Model
    /** Without them the colours are the depth maps', which are smaller. */
    photos?: Photos
  },
  options?: OrthophotoOptions,
): Promise<Orthophoto>

// ── Mesh and texture ───────────────────────────────────────────────────────────

export interface Mesh {
  vertexCount: number
  triangleCount: number
  /** x, y, z in the model's coordinates. */
  positions: Float32Array | Float64Array
  /** Three vertices for each triangle. */
  indices: Uint32Array
  /** r, g, b. */
  colors: Uint8Array | null
}

export interface MeshOptions extends Omit<RunOptions, 'scene'> {
  /** How fine the surface is. Default 'medium'. */
  quality?: 'low' | 'medium' | 'high'
  /** The depth of the octree, instead of `quality`. */
  depth?: number
  maxTriangles?: number
  /** Cut off the surface where the cloud has few points. Default 'gentle'. */
  trim?: 'off' | 'gentle' | 'strong'
  fillHoles?: boolean
  removeFloaters?: boolean
  region?: Region | null
}

/** A surface through a cloud with normals (screened Poisson). */
export function buildMesh(cloud: Cloud, options?: MeshOptions): Promise<Mesh>

/** The mesh with fewer triangles, whose shape changes as little as possible. */
export function decimateMesh(
  mesh: Mesh,
  options?: {
    /** How many to keep. */
    triangles?: number
    /** The share to keep, instead of `triangles`. Default 0.25. */
    ratio?: number
    /** Keep the edge of an open mesh where it is. Default true. */
    keepBoundary?: boolean
    onLog?: (entry: LogEntry) => void
  },
): Mesh

/** Its vertices are not the input's: they are doubled where the texture is cut. */
export interface TexturedMesh extends Mesh {
  /** u, v for every vertex, from the picture's upper left corner as in glTF; for OBJ, 1 − v. */
  uvs: Float32Array
  texture: {
    /** JPEG, or PNG in Node. */
    pages: { width: number; height: number; image: Blob }[]
    /** `count` triangles from `start` on have their picture on this page. */
    groups: { page: number; start: number; count: number }[]
  }
}

export interface TextureOptions extends Omit<RunOptions, 'scene'> {
  /** How fine the texture is: up to a quarter, half or all of the photos' detail. Default 'high'. */
  quality?: 'low' | 'medium' | 'high'
  /** The side of a page in pixels. Default 4096. */
  pageSize?: number
  maxPages?: number
  /** The finest texel, as a share of a photo's pixel. */
  maxScale?: number
  /** Even out the photos' brightness and colour. Default true. */
  levelColors?: boolean
  /** Triangles no photo sees: in the colours of the mesh, or removed. Default 'color'. */
  unseen?: 'color' | 'remove'
  /** Leave the masked parts of the photos out. Default true. */
  useMasks?: boolean
  /** Use WebGPU where there is one. Default true. */
  gpu?: boolean
}

export function textureMesh(
  input: { mesh: Mesh; model: Model; photos: Photos },
  options?: TextureOptions,
): Promise<TexturedMesh>

// ── Point classes ──────────────────────────────────────────────────────────────

/**
 * The cloud with `classes` (LAS: 1 unclassified, 2 ground, 3 to 5 low, medium and high
 * vegetation, 6 building; 0 outside the dense part) and each point's height above the
 * ground in metres. It needs real sizes: a model with a georeference.
 */
export function classifyPoints<C extends Cloud>(
  input: { cloud: C; model: Model },
  options?: ProductOptions & {
    /** Find the ground alone. */
    groundOnly?: boolean
  },
): C & { classes: Uint8Array; heightAboveGround: Float32Array }
