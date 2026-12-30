// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What the app's worker operations (src/workers/ops/) are run with here.

const DEFAULT_MEMORY_MB = 4096

/** The facts Settings ▸ Compute gives a run in the app (core/runSettings.js). */
export function runtimeOf({ memoryMB = DEFAULT_MEMORY_MB, gpu = false } = {}) {
  if (!(memoryMB > 0)) throw new RangeError('memoryMB must be positive')
  return { useGpu: gpu, memBudgetBytes: memoryMB * 2 ** 20 }
}

/** An operation's context: its log lines, progress and other events to the caller's own. */
export function opContext({ onLog, onProgress, onEvent } = {}) {
  return {
    emit(event, args) {
      if (event === 'log') onLog?.({ level: args[1] ?? 'info', message: args[0] })
      else if (event === 'progress') onProgress?.(...args)
      else onEvent?.(event, args)
    },
  }
}
