// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Types of websfm-core/gpu.
import type { Features, MatchOptions, PairResult } from './index.js'

export interface GpuMatcher {
  /** The graphics card, as the browser names it. */
  adapter: string
  /** 'cpu' once the GPU failed or disagreed with the CPU. */
  readonly backend: 'gpu' | 'cpu'
  /** As `match` of websfm-core, with the same result. Several calls may run at once. */
  match(a: Features, b: Features, options?: MatchOptions): Promise<PairResult>
  /** Frees the GPU's memory. */
  close(): void
}

/** A matcher on the GPU, or null where there is no WebGPU (Node, some browsers). One at a time per worker. */
export function createGpuMatcher(options?: {
  /** Descriptors kept on the GPU between pairs, in megabytes. Default 1024. */
  cacheMB?: number
  onLog?: (entry: { level: 'debug' | 'info' | 'warn' | 'error'; message: string }) => void
}): Promise<GpuMatcher | null>
