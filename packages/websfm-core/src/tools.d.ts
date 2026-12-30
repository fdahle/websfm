// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/tools.
import type { Georeference, Model } from './index.js'
import type { LogEntry, Region } from './dense.js'
import type { Cloud, Dem, Mesh } from './products.js'

export interface ToolOptions {
  onProgress?: (progress: { fraction: number; phase: string }) => void
  onLog?: (entry: LogEntry) => void
}

// ── Clouds ─────────────────────────────────────────────────────────────────────

/** The cloud without its outliers. */
export function filterCloud(
  cloud: Cloud,
  options?: ToolOptions & {
    /** How readily a point counts as an outlier. Default 'medium'. */
    strength?: 'light' | 'medium' | 'strong'
    /** Also thin the cloud to one point in a cell of this size. */
    spacing?: number
  },
): Promise<Cloud>

/** A box whose sides may be left open with null. */
export interface Box {
  min?: (number | null)[]
  max?: (number | null)[]
}

export function cropCloud(
  cloud: Cloud,
  region: Region | Box,
  options?: ToolOptions & { /** Keep what is outside instead. */ outside?: boolean },
): Promise<Cloud>

/** Clouds in the same coordinates as one. */
export function mergeClouds(
  clouds: Cloud[],
  options?: ToolOptions & {
    /** Where they overlap, keep only the first cloud's points in each cell of this size. Default 0: keep all. */
    cell?: number
  },
): Promise<Cloud>

export function estimateNormals(
  cloud: Cloud,
  options?: ToolOptions & {
    /** How many points around it a normal is fitted to. Default 16. */
    neighbors?: number
    /** Turn the normals to its cameras. Without it they point up. */
    model?: Model
  },
): Promise<Cloud>

/** Moves a cloud onto a reference it already lies near, by ICP. */
export function alignCloud(
  cloud: Cloud,
  reference: Cloud | Mesh,
  options?: ToolOptions & {
    /** How far apart points may be and still count as the same. Default: ten times their spacing. */
    maxDistance?: number
    /** Also fit the size. Default false. */
    scale?: boolean
    /** WebSfM's own settings by their internal names. They may change in any version. */
    settings?: Record<string, unknown>
  },
): Promise<{
  cloud: Cloud
  /** From the cloud's old place to its new one, as toWorld() takes it. */
  transform: Pick<Georeference, 'scale' | 'R' | 't'>
  rms: number
  /** The share of the points with a partner. */
  inlierFraction: number
  iterations: number
  converged: boolean
}>

export function measureDistances(
  cloud: Cloud,
  reference: Cloud | Mesh,
  options?: ToolOptions & {
    /** Points farther away get NaN. Default 0: no limit. */
    maxDistance?: number
    /** Negative behind the reference's surface, where it has normals. Default true. */
    signed?: boolean
  },
): Promise<{
  /** For every point of the cloud. */
  distances: Float32Array
  /** How many of them are not NaN. */
  count: number
  mean: number
  median: number
  rms: number
  /** 95 % of the points are nearer than this, whatever the sign. */
  p95: number
}>

// ── Meshes ─────────────────────────────────────────────────────────────────────

/** Drops small pieces and stretched triangles and closes small holes. */
export function cleanMesh(
  mesh: Mesh,
  options?: ToolOptions & {
    /** The largest hole closed, in edges; 0 closes all, the rim of a terrain too. Default 64. */
    maxHoleEdges?: number
    /** Drop pieces smaller than this share of the largest. Default 0.01. */
    minFraction?: number
    settings?: Record<string, unknown>
  },
): Promise<Mesh>

export function smoothMesh(
  mesh: Mesh,
  options?: ToolOptions & { /** Default 10. */ iterations?: number },
): Promise<Mesh>

export function cropMesh(mesh: Mesh, region: Region | Box, options?: ToolOptions & { outside?: boolean }): Promise<Mesh>

/** Points spread evenly over the mesh. */
export function sampleMesh(
  mesh: Mesh,
  options?: ToolOptions & { /** Default 100 000. */ count?: number },
): Promise<Cloud>

export function measureMesh(mesh: Mesh): {
  area: number
  /** Null for a mesh that is not closed. */
  volume: number | null
  watertight: boolean
  boundaryEdges: number
  nonManifoldEdges: number
  components: number
}

// ── Contours ───────────────────────────────────────────────────────────────────

export interface Contours {
  levels: number[]
  /** `points` is x, y, … in the DEM's coordinates; `index` marks every fifth level. */
  lines: { level: number; index: boolean; closed: boolean; points: Float64Array }[]
}

export function traceContourLines(
  dem: Dem,
  options: {
    /** The height between two lines. */
    interval: number
    onLog?: (entry: LogEntry) => void
    settings?: Record<string, unknown>
  },
): Contours
export function contoursToGeoJson(contours: Contours, options?: { crs?: string | null }): object
/** The text of a DXF file. */
export function contoursToDxf(contours: Contours): string
