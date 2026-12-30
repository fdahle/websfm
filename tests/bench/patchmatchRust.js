// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import initRecon from '../../src/wasm/reconstruction/reconstruction.js'
import { computeDepthMap } from '../../src/core/sfm/reconstruction.js'
import { runPatchmatchCase } from './patchmatchCases.js'

// Shared by the PatchMatch quality unit tests (src/core/dense/patchmatchQuality*.test.js),
// in Node only. They are three files so the test workers run them side by side: each case
// takes seconds on one thread.

/** Load the Rust kernel's WebAssembly from its bytes (Node has no fetch of a file URL). */
export async function loadRustKernel() {
  const wasmUrl = new URL('../../src/wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(wasmUrl)) })
}

// A case with the finest level cut into tiles (depthTiles.js), each its own
// small reference image with its sources cropped to what can match it, seeded from the
// whole coarser level, the planar prior drawn from the whole map's support. The bounds are
// the untiled ones: tiling must not cost the search its quality, seams included. A tile
// must be wider than a textureless area it cuts (the strip here is 36 px; at 48 px tiles
// the prior pass loses it), which the 4,096 px tiles of a real run are.
/** Run case `c` tiled at `tilePx` with `tileOverlap`: its score and the run's log lines. */
export async function runTiled(c, tilePx, tileOverlap) {
  const logs = []
  const { score } = await runPatchmatchCase(
    { ...c, settings: { ...c.settings, tilePx, tileOverlap } },
    computeDepthMap,
    { onLog: (m) => logs.push(m) },
  )
  if (process.env.PM_PRINT) process.stderr.write(`tiled ${tilePx} ${c.id} ${JSON.stringify(score)}\n`)
  return { score, logs }
}
