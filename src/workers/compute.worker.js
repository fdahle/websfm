// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Compute worker: runs the heavy wasm (SIFT detection, descriptor matching,
// geometric verification) off the main thread so the UI stays responsive while
// a batch runs. Driven by computeClient.js via a tiny request/response protocol:
//   in:  { id, op, args }
//   out: { id, ok: true, result } | { id, ok: false, error }
// ArrayBuffers in the result are transferred (see each op's `transfer`).
//
// The op handlers live in ./ops/<domain>.js, each a factory returning
// { opName: handler }; this file keeps the OffscreenCanvas pixel decoder
// (rasterize, injected into the detect + dense ops), the message loop, and the
// merged op registry. Matching reuses the pure (DOM-free) core modules unchanged;
// SIFT needs pixel rasterisation, which on a worker uses OffscreenCanvas +
// createImageBitmap instead of the DOM <canvas>/<img> path — hence rasterize here.

import { installBrowserCoreIo } from '../utils/installCoreIo.js'
import { transferList } from '../core/bigArray.js'
import { makeDetectOps } from './ops/detect.js'
import { makeMatchOps } from './ops/match.js'
import { makeSfmOps } from './ops/sfm.js'
import { makeDenseOps } from './ops/dense.js'
import { makeProductsOps } from './ops/products.js'
import { makeMeshOps } from './ops/mesh.js'
import { makeTextureOps } from './ops/texture.js'
import { makeCloudOps } from './ops/cloud.js'
import { makeTiffOps } from './ops/tiff.js'
import { makeSegmentOps } from './ops/segment.js'
import { makeOcrOps } from './ops/ocr.js'
import { makeMaskOps } from './ops/mask.js'
import { makeIoOps } from './ops/io.js'
import { makeReferenceGcpOps } from './ops/referenceGcps.js'
import { makeUndistortOps } from './ops/undistort.js'
import { makeLazCodec } from './ops/laz.js'
import { resizeScale } from '../core/sfm/geometry.js'
import { makeExportOps } from './ops/export.js'
import { makeLodOps } from './ops/lod.js'
import { makeTiles3dOps } from './ops/tiles3d.js'
import { makeWebTilesOps } from './ops/webTiles.js'
import { makeReflectanceOps } from './ops/reflectance.js'
import { isPyramid, openPyramid, rasterizePyramid } from './rasterSource.js'

// The network and app storage for the core modules that need them (core/coreIo.js).
installBrowserCoreIo()

// Decode an image URL (blob: URLs work in a worker) and draw it into an
// OffscreenCanvas, downscaled so the longest side is ≤ maxDim. Returns RGBA
// pixels, the working dimensions, the nominal scale, the per-axis factors the
// rounded size actually applied (`scaleXY`, for K and sample maps — they differ
// from `scale` by up to ½ px over the image), and the original (natural) dimensions.
// A bare "Failed to fetch" names neither the URL nor the stage it died in, and
// the three plausible causes — a revoked/foreign blob: URL, a blocked request,
// an undecodable payload — are indistinguishable in that message. Keep the URL
// (blob:/http: are short; a data: URL is truncated) attached to every failure.
function describeUrl(url) {
  if (typeof url !== 'string') return String(url)
  return url.length > 120 ? `${url.slice(0, 120)}… (${url.length} chars)` : url
}

async function rasterize(url, maxDim, { channel = false } = {}) {
  // An image past the canvas limit is a tiled pyramid (rasterSource.js), read at the
  // level the request needs; same result shape. `channel`: a grey pyramid comes back as
  // its one channel (`channel`, no `data`); a decoded file is always RGBA.
  if (isPyramid(url)) return rasterizePyramid(await openPyramid(url), maxDim, { channel })
  let resp
  try {
    resp = await fetch(url)
  } catch (err) {
    throw new Error(`rasterize: fetch failed for ${describeUrl(url)} — ${err?.message ?? err}`, { cause: err })
  }
  if (!resp.ok) throw new Error(`rasterize: HTTP ${resp.status} for ${describeUrl(url)}`)
  const blob = await resp.blob()
  let bmp
  try {
    bmp = await createImageBitmap(blob)
  } catch (err) {
    throw new Error(
      `rasterize: decode failed for ${describeUrl(url)} ` +
        `(${blob.type || 'no content-type'}, ${blob.size} B) — ${err?.message ?? err}`,
      { cause: err },
    )
  }
  const natW = bmp.width,
    natH = bmp.height
  const scale = Math.min(1, maxDim / Math.max(natW, natH))
  const width = Math.round(natW * scale)
  const height = Math.round(natH * scale)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(bmp, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)
  bmp.close()
  return { data, width, height, scale, scaleXY: resizeScale(width, height, natW, natH), natW, natH }
}

// Merge every domain's op registry. rasterize is the only worker-local helper the
// ops need; the rest of each domain's helpers live in its own module.
// One LAZ codec instance, shared by the import parser and the cloud export op.
const lazCodec = makeLazCodec()

const ops = {
  ...makeDetectOps({ rasterize }),
  ...makeMatchOps({ rasterize }),
  ...makeSfmOps(),
  ...makeDenseOps({ rasterize }),
  ...makeProductsOps({ rasterize }),
  ...makeMeshOps(),
  ...makeTextureOps({ rasterize }),
  ...makeCloudOps(),
  ...makeTiffOps(),
  ...makeSegmentOps({ rasterize }),
  ...makeOcrOps({ rasterize }),
  ...makeMaskOps({ rasterize }),
  ...makeIoOps({ lazCodec }),
  ...makeReferenceGcpOps({ rasterize }),
  ...makeExportOps({ lazCodec }),
  ...makeUndistortOps({ rasterize }),
  ...makeLodOps({ lazCodec }),
  ...makeTiles3dOps({ lazCodec }),
  ...makeWebTilesOps(),
  ...makeReflectanceOps(),
}

// A job that could not be deserialized has no readable id: say so, and the client fails
// this worker's jobs instead of leaving one waiting forever (computeClient.js).
self.onmessageerror = () => self.postMessage({ messageError: true })

self.onmessage = async (e) => {
  const { id, op, args } = e.data
  const handler = ops[op]
  if (!handler) {
    self.postMessage({ id, ok: false, error: `Unknown op: ${op}` })
    return
  }
  // Intermediate events for streaming ops, tagged with the request id. `transfer`
  // hands buffers over without a copy (Stage A streams each finished depth map); a
  // shared one (core/bigArray.js) is left out of the list, as it crosses uncopied anyway.
  const emit = (ev, evArgs, transfer) => self.postMessage({ id, ev, args: evArgs }, transferList(transfer))
  try {
    const started = performance.now()
    const { result, transfer } = await handler(args, { emit })
    self.postMessage({ id, ok: true, result, workerMs: performance.now() - started }, transferList(transfer))
  } catch (err) {
    // A WebAssembly trap (a Rust panic: the crates build with panic = "abort") leaves the
    // instance undefined (stack pointer not restored, borrows held), so the pool must not
    // send this worker anything more: `fatal` has it replaced (computeClient.js).
    // The error names the operation, and the console keeps the stack (the WASM function):
    // a bare "memory access out of bounds" from a job nobody awaited said neither.
    const fatal = err instanceof WebAssembly.RuntimeError
    const message = err?.message ?? String(err)
    if (fatal) console.error(`WebAssembly trap in ${op}:`, err?.stack ?? message)
    // A userError carries its message (err.msg): the client renders it (computeClient.js).
    self.postMessage({
      id,
      ok: false,
      error: fatal ? `${message} (WebAssembly trap in ${op})` : message,
      errorMsg: err?.msg ?? null,
      fatal,
    })
  }
}

// The module loaded: from here on an error of this worker is a crash, not a missing or
// broken script (computeClient.js onWorkerLoadError, which reloads the tab for that).
self.postMessage({ ready: true })
