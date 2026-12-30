// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// WebGPU depth-map backend. Drop-in alternative to core/sfm/reconstruction.js's
// `computeDepthMap` (same args; returns { depth, cost, width, height, normals }),
// so the worker can pick GPU vs WASM per run with zero changes elsewhere.
//
// PHASE 2b: full multi-source PatchMatch (init → red-black sweeps → refine) with
// best-K cost aggregation, via patchmatch.wgsl. Sources are packed into one
// texture_2d_array (each in its own layer; valid (w,h) ≤ the common maxW×maxH) plus
// a per-source pose storage buffer. `normals` is returned so depthMapForImage can
// A/B the final cost against the CPU reference at the GPU's own (depth, normal).

import { ensureDevice, lossDetail, lossDetailSoon } from './device.js'
import { writeBufferChunked, writeR8TextureLayerChunked } from './upload.js'
import { refineScale } from '../../core/dense/refineSchedule.js'
import { DENSE_TUNING } from '../../core/tuning.js'

// Learned GPU speed per device and kind of pass, in ms per workgroup (8×8 pixels) per
// source view: a row's cost grows with the image's width and its sources, so the unit
// carries over from a coarse pyramid level to the full one, and from map to map.
const workCost = new WeakMap() // GPUDevice → Map(mode → ms per workgroup per source)
import shaderSrc from './patchmatch.wgsl?raw'
import { maskTexels } from './maskTexels.js'

const pipelineCache = new WeakMap() // GPUDevice → Promise<{ pipeline, sampler }>
const needsDrain = new WeakSet() // GPUDevice whose previous map threw before settling its queue

// The shader is compiled once per device, asynchronously, and awaited before the first
// map, so its compile never counts as map time in the band timing below. With it, the
// browser's fixed wait for finished GPU work (`waitMs`) is measured: Chrome answers in
// a fraction of a millisecond, Firefox on its 100 ms polling timer.
function getPipeline(device) {
  let cached = pipelineCache.get(device)
  if (cached) return cached
  const module = device.createShaderModule({ code: shaderSrc })
  const desc = { layout: 'auto', compute: { module, entryPoint: 'main' } }
  cached = (
    device.createComputePipelineAsync
      ? device.createComputePipelineAsync(desc)
      : Promise.resolve(device.createComputePipeline(desc))
  )
    // The queue answers after the GPU process has handled the pipeline, so the first wait
    // also covers a compile the promise above did not wait for; the median of the next
    // three is the browser's fixed wait.
    .then(async (pipeline) => {
      await device.queue.onSubmittedWorkDone()
      const waits = []
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now()
        await device.queue.onSubmittedWorkDone()
        waits.push(performance.now() - t0)
      }
      waits.sort((a, b) => a - b)
      const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
      return { pipeline, sampler, waitMs: waits[1] }
    })
  // A failed compile is not cached: the run falls back to the CPU, and the next may retry.
  cached.catch(() => pipelineCache.delete(device))
  pipelineCache.set(device, cached)
  return cached
}

/**
 * Compile the depth-map shader on this worker's GPU before the first map.
 * @returns {Promise<{ waitMs: number } | null>} the browser's fixed wait for finished GPU
 *   work, in ms, or null without a GPU. Rejects when the shader does not compile.
 */
export async function prepareDepthMapGPU() {
  const state = await ensureDevice()
  if (!state) return null
  const { waitMs } = await getPipeline(state.device)
  return { waitMs }
}

function uploadGray(device, gray, w, h) {
  const tex = device.createTexture({
    size: [w, h],
    format: 'r8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  writeR8TextureLayerChunked(device, tex, gray, w, h, 0)
  return tex
}

// A source mask as the kernel reads it (maskTexels.js, ~50 ms for a 1.2 MP mask), kept
// with the mask: a source serves the maps of several photos, and each map's passes.
const maskTexelCache = new WeakMap()

// A source without a mask: every tap inside its clear rectangle.
const NO_MASK = [0, 0, 0xffff, 0xffff]

// Pack one Src struct (96 bytes, std430) at byte offset `o` of DataView `dv`; `clear`
// is the source's mask-free rectangle [x0, y0, x1, y1], 16 bits each (maskTexels.js).
function writeSrc(dv, o, s, clear = NO_MASK) {
  dv.setUint32(o + 0, s.w, true)
  dv.setUint32(o + 4, s.h, true)
  dv.setUint32(o + 8, (clear[0] & 0xffff) | ((clear[2] & 0xffff) << 16), true)
  dv.setUint32(o + 12, (clear[1] & 0xffff) | ((clear[3] & 0xffff) << 16), true)
  dv.setFloat32(o + 16, s.K.fx, true)
  dv.setFloat32(o + 20, s.K.fy, true)
  dv.setFloat32(o + 24, s.K.cx, true)
  dv.setFloat32(o + 28, s.K.cy, true)
  const R = s.R,
    t = s.t
  dv.setFloat32(o + 32, R[0][0], true)
  dv.setFloat32(o + 36, R[0][1], true)
  dv.setFloat32(o + 40, R[0][2], true)
  dv.setFloat32(o + 48, R[1][0], true)
  dv.setFloat32(o + 52, R[1][1], true)
  dv.setFloat32(o + 56, R[1][2], true)
  dv.setFloat32(o + 64, R[2][0], true)
  dv.setFloat32(o + 68, R[2][1], true)
  dv.setFloat32(o + 72, R[2][2], true)
  dv.setFloat32(o + 80, t[0], true)
  dv.setFloat32(o + 84, t[1], true)
  dv.setFloat32(o + 88, t[2], true)
}

export async function computeDepthMapGPU(refGray, refW, refH, refK, sources, opts = {}) {
  const state = await ensureDevice()
  // This backend runs only once a device was found, so none now means it was lost and
  // not acquired again. A throw, not null: null reads as "no depth range" and the map
  // would be skipped; an error computes it on the CPU (workers/ops/depthBackend.js).
  if (!state) throw new Error(`the WebGPU device was lost and could not be acquired again${lossDetail()}`)
  // Every buffer and texture the map makes is destroyed however the run ends: a failed
  // GPU run falls back to the CPU (workers/ops/dense.js), and its state and cost buffers
  // (20 bytes a pixel) would otherwise hold GPU memory until a garbage collection. An
  // error scope a pre-flight throw left open is popped too.
  const owned = []
  const scopes = { open: 0 }
  try {
    if (needsDrain.has(state.device)) {
      needsDrain.delete(state.device)
      await state.device.queue.onSubmittedWorkDone().catch(() => {})
    }
    return await depthMapOnDevice(state, (r) => (owned.push(r), r), scopes, refGray, refW, refH, refK, sources, opts)
  } catch (err) {
    needsDrain.add(state.device)
    // Name why the browser dropped the device, when it did, in the error the log shows.
    const lost = await lossDetailSoon()
    if (lost && err instanceof Error && !err.message.includes('device lost')) err.message += lost
    throw err
  } finally {
    for (const r of owned) r.destroy()
    for (; scopes.open > 0; scopes.open--) state.device.popErrorScope().catch(() => {})
  }
}

async function depthMapOnDevice(state, own, scopes, refGray, refW, refH, refK, sources, opts) {
  const { device } = state
  const npix = refW * refH
  if (npix === 0 || !sources.length) return null

  const {
    depthMin = 0,
    depthMax = 0,
    seedDepth = null,
    window = 3,
    iterations = 3,
    bestK = 3,
    seed = 1,
    perturbStart = 1,
    // Bilateral-weighted NCC (mvs.rs Bilateral): σs px, σc grey levels; σc ≤ 0 = off.
    sigmaSpatial = 0,
    sigmaColor = 0,
    // 'acmh': adaptive checkerboard sampling + multi-hypothesis joint view selection
    // (patchmatch.wgsl acmhSweep); else best-K. PROTOTYPE, GPU only.
    viewSelection = 'bestk',
    // Step between window samples (mvs.rs Patch): 1 = every pixel, 2 = every other one.
    windowStep = 1,
    // A prior-assisted pass (mvs.rs prior_cost): the previous pass's normals and the ACMP
    // planar prior (4 per pixel: depth, normal) with its α, γ, σ_d, σ_n (radians).
    seedNormals = null,
    prior = null,
    priorAlpha = 0.18,
    priorGamma = 0.5,
    priorSigD = 1,
    priorSigN = 0.087,
    // The geometric pass (mvs.rs Geom): per source its first-pass depth plane (srcDepth[k],
    // its w×h), the term's weight and cap (px).
    srcDepth = null,
    geomWeight = 0,
    geomMax = 5,
  } = opts
  const acmh = viewSelection === 'acmh'
  // Mirror mvs.rs's depth-range guards (dmin ≥ 1e-4, dmax ≥ dmin·1.001) so the GPU
  // and WASM backends init PatchMatch over the same interval — a zero/degenerate
  // range would otherwise make the two diverge (and trip the A/B validation).
  const dMin = Math.max(1e-4, depthMin)
  const dMax = Math.max(depthMax, dMin * 1.001)
  const radius = Math.min(5, Math.max(1, window)) // match mvs.rs radius cap (≤11×11)
  const iters = Math.max(1, iterations)
  const hasSeed = seedDepth && seedDepth.length >= npix
  const MAX_SRC = 16
  const srcList = sources.slice(0, MAX_SRC)
  const nSrc = srcList.length
  const maxW = Math.max(...srcList.map((s) => s.w))
  const maxH = Math.max(...srcList.map((s) => s.h))

  // Pre-flight the texture dimensions (device.js raised this to the adapter max).
  // The ref and every source upload as an r8unorm texture, so any side exceeding
  // maxTextureDimension2D fails opaquely in createTexture; a clear "lower maxDim"
  // message here lets the worker fall back to WASM knowingly.
  const texCap = device.limits.maxTextureDimension2D ?? Infinity
  const maxSide = Math.max(refW, refH, maxW, maxH)
  if (maxSide > texCap) {
    throw new Error(`image ${maxSide}px exceeds GPU texture limit ${texCap}px — lower maxDim (working resolution)`)
  }
  const { pipeline, sampler, waitMs: measuredWaitMs } = await getPipeline(device)
  // The band timing allows for a wait of a millisecond or more (Firefox's 100 ms); a
  // shorter one (Chrome's 0.2 ms) is left out, and the bands run exactly as before.
  const waitMs = measuredWaitMs >= DENSE_TUNING.gpuWaitMinMs ? measuredWaitMs : 0

  // Capture allocation/validation failures over the whole setup + first dispatch.
  // WebGPU surfaces these asynchronously (an oversized or invalid resource doesn't
  // throw at creation — it silently invalidates and later fails the readback with an
  // opaque "mapAsync was not successful"). Scoping them turns that into a specific
  // reason the worker can log before falling back to WASM. LIFO: validation pops first.
  device.pushErrorScope('out-of-memory')
  device.pushErrorScope('validation')
  scopes.open = 2

  const refTex = own(uploadGray(device, refGray, refW, refH))

  // ── Sources as a texture_2d_array: each in its own maxW×maxH layer ─────────
  const srcArrTex = own(
    device.createTexture({
      size: [maxW, maxH, nSrc],
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    }),
  )
  srcList.forEach((s, layer) => {
    writeR8TextureLayerChunked(device, srcArrTex, s.gray, s.w, s.h, layer)
  })

  // ── Source exclusion masks (frame/fiducials), same layer layout ────────────
  // Always created (the shader binding is mandatory); layers for unmasked sources
  // stay zero. The 0/1 LUT is scaled to 0/255 so the shader's `> 0.5` test works
  // against the r8unorm-normalised texel.
  const srcMaskTex = own(
    device.createTexture({
      size: [maxW, maxH, nSrc],
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    }),
  )
  // Each layer holds the mask as the kernel reads it, one texel for the four a bilinear
  // sample weighs, and the source's mask-free rectangle goes in its Src (maskTexels.js).
  const clear = srcList.map(() => NO_MASK)
  srcList.forEach((s, layer) => {
    if (!s.mask) return
    let mt = maskTexelCache.get(s.mask)
    if (!mt) maskTexelCache.set(s.mask, (mt = maskTexels(s.mask, s.w, s.h)))
    const { texels, clear: rect } = mt
    clear[layer] = rect
    writeR8TextureLayerChunked(device, srcMaskTex, texels, s.w, s.h, layer)
  })

  const bilOn = sigmaColor > 0 && sigmaSpatial > 0
  // ── Params uniform (80 bytes) ──────────────────────────────────────────────
  const hasSeedN = !!(seedNormals && seedNormals.length >= npix * 3)
  const hasPrior = !!(prior && prior.length >= npix * 4)
  const geomOn = geomWeight > 0 && Array.isArray(srcDepth) && srcDepth.length >= nSrc
  const pbuf = new ArrayBuffer(128)
  const pv = new DataView(pbuf)
  pv.setUint32(0, refW, true)
  pv.setUint32(4, refH, true)
  pv.setInt32(8, radius, true)
  pv.setUint32(12, hasSeed ? 1 : 0, true)
  pv.setFloat32(16, refK.fx, true)
  pv.setFloat32(20, refK.fy, true)
  pv.setFloat32(24, refK.cx, true)
  pv.setFloat32(28, refK.cy, true)
  pv.setFloat32(32, dMin, true)
  pv.setFloat32(36, dMax, true)
  pv.setUint32(40, seed >>> 0, true)
  pv.setUint32(44, iters, true)
  pv.setUint32(48, nSrc, true)
  pv.setUint32(52, Math.max(1, bestK), true)
  pv.setUint32(56, maxW, true)
  pv.setUint32(60, maxH, true)
  pv.setFloat32(64, bilOn ? 0.5 / (sigmaSpatial * sigmaSpatial) : 0, true)
  pv.setFloat32(68, bilOn ? 0.5 / (sigmaColor * sigmaColor) : 0, true)
  pv.setUint32(72, bilOn ? 1 : 0, true)
  pv.setUint32(76, acmh ? 1 : 0, true)
  pv.setInt32(80, Math.max(1, windowStep | 0), true)
  pv.setUint32(84, hasSeedN ? 1 : 0, true)
  pv.setUint32(88, hasPrior ? 1 : 0, true)
  pv.setUint32(92, srcList.some((s) => s.mask) ? 1 : 0, true)
  pv.setFloat32(96, priorAlpha, true)
  pv.setFloat32(100, priorGamma, true)
  pv.setFloat32(104, 0.5 / Math.max(1e-30, priorSigD * priorSigD), true)
  pv.setFloat32(108, 0.5 / Math.max(1e-30, priorSigN * priorSigN), true)
  pv.setFloat32(112, geomOn ? geomWeight : 0, true)
  pv.setFloat32(116, geomMax, true)
  const paramsBuf = own(device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }))
  const storageOf = (arr) => {
    const b = own(
      device.createBuffer({
        size: Math.max(16, arr.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    )
    writeBufferChunked(device, b, arr)
    return b
  }
  const seedNBuf = storageOf(hasSeedN ? seedNormals : new Float32Array(4))
  const priorBuf = storageOf(hasPrior ? prior : new Float32Array(4))
  // The sources' first-pass depths, one maxW×maxH layer each (the srcArrTex layout).
  let srcDepthArr = new Float32Array(4)
  if (geomOn) {
    const layer = maxW * maxH
    srcDepthArr = new Float32Array(layer * nSrc)
    srcList.forEach((s, l) => {
      const d = srcDepth[l]
      if (d) for (let y = 0; y < s.h; y++) srcDepthArr.set(d.subarray(y * s.w, (y + 1) * s.w), l * layer + y * maxW)
    })
    const cap = Math.min(device.limits.maxStorageBufferBindingSize ?? Infinity, device.limits.maxBufferSize ?? Infinity)
    if (srcDepthArr.byteLength > cap) {
      throw new Error(
        `source depth planes ${Math.round(srcDepthArr.byteLength / 2 ** 20)} MB exceed the GPU limit ` +
          `${Math.round(cap / 2 ** 20)} MB — lower maxDim or the source count`,
      )
    }
  }
  const srcDepthBuf = storageOf(srcDepthArr)
  device.queue.writeBuffer(paramsBuf, 0, pbuf)

  // ── Per-source pose storage buffer (array<Src>, 96 bytes each) ─────────────
  const sbuf = new ArrayBuffer(96 * nSrc)
  const sv = new DataView(sbuf)
  srcList.forEach((s, idx) => writeSrc(sv, idx * 96, s, clear[idx]))
  const srcBuf = own(device.createBuffer({ size: 96 * nSrc, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }))
  device.queue.writeBuffer(srcBuf, 0, sbuf)

  // ── Control uniform (32 bytes), rewritten before each dispatch ─────────────
  const ctrlBuf = own(device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }))
  // `scale` = the sweep's refinement scale (refineSchedule.js), the value mvs.rs
  // derives from the same perturbStart and iteration; `rowOffset` the band's first row.
  const writeCtrl = (mode, parity, iter, rowOffset = 0) => {
    const b = new ArrayBuffer(32)
    const d = new DataView(b)
    d.setUint32(0, mode, true)
    d.setUint32(4, parity, true)
    d.setUint32(8, iter, true)
    d.setFloat32(12, refineScale(perturbStart, iter), true)
    d.setUint32(16, rowOffset, true)
    device.queue.writeBuffer(ctrlBuf, 0, b)
  }

  // ── Seed (storage, read-only); dummy when absent ───────────────────────────
  const seedArr = hasSeed ? seedDepth : new Float32Array(1)
  const seedBuf = own(
    device.createBuffer({
      size: Math.max(4, seedArr.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    }),
  )
  writeBufferChunked(device, seedBuf, seedArr)

  // ── Persistent state (depth+normal as vec4) + cost ─────────────────────────
  const stateBytes = npix * 16
  const costBytes = npix * 4

  // Pre-flight the largest allocation against the device limits. The state buffer
  // (npix×16) is bound as storage AND copied for readback, so it must fit both
  // maxStorageBufferBindingSize and maxBufferSize. Failing here with a clear
  // message beats a cryptic "map async was not successful" once the oversized
  // buffer turns invalid — the worker catches this and falls back to WASM.
  const lim = device.limits
  const cap = Math.min(lim.maxStorageBufferBindingSize ?? Infinity, lim.maxBufferSize ?? Infinity)
  if (stateBytes > cap) {
    const mb = (n) => Math.round(n / (1024 * 1024))
    throw new Error(
      `depth buffer ${mb(stateBytes)} MB (${refW}×${refH}) exceeds GPU limit ${mb(cap)} MB — lower maxDim`,
    )
  }

  const stateBuf = own(
    device.createBuffer({ size: stateBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }),
  )
  // ACMH's per-pixel temporal view prior (patchmatch.wgsl selView); a dummy otherwise.
  const selViewBuf = own(device.createBuffer({ size: acmh ? npix * 4 : 4, usage: GPUBufferUsage.STORAGE }))
  const costBuf = own(device.createBuffer({ size: costBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }))

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: paramsBuf } },
      { binding: 1, resource: refTex.createView() },
      { binding: 2, resource: sampler },
      { binding: 3, resource: { buffer: seedBuf } },
      { binding: 4, resource: { buffer: stateBuf } },
      { binding: 5, resource: { buffer: costBuf } },
      { binding: 6, resource: { buffer: srcBuf } },
      { binding: 7, resource: srcArrTex.createView({ dimension: '2d-array' }) },
      { binding: 8, resource: { buffer: ctrlBuf } },
      { binding: 9, resource: srcMaskTex.createView({ dimension: '2d-array' }) },
      { binding: 10, resource: { buffer: selViewBuf } },
      { binding: 11, resource: { buffer: seedNBuf } },
      { binding: 12, resource: { buffer: priorBuf } },
      { binding: 13, resource: { buffer: srcDepthBuf } },
    ],
  })

  const gx = Math.ceil(refW / 8),
    gxSweep = Math.ceil(Math.ceil(refW / 2) / 8),
    gy = Math.ceil(refH / 8)
  // A pass goes out in bands of workgroup rows, timed: the next band is sized to take
  // DENSE_TUNING.gpuBandMs, and the queue is waited on once that much work is in it. A
  // dedicated GPU soon runs whole passes, several before a wait; a slow integrated one
  // gets short commands, and the screen (which it also draws) and the OS's GPU watchdog
  // get their turn between them. The speed is learned per device and pass kind.
  const costs = workCost.get(device) ?? new Map()
  workCost.set(device, costs)
  // One workgroup row's work in the cost unit: its workgroups times the sources it reads.
  const rowUnits = gx * Math.max(1, nSrc)
  const targetMs = DENSE_TUNING.gpuBandMs
  // Work queued before a wait: a band's worth, or four times the browser's fixed wait
  // where that is longer (Firefox's 100 ms), in bands of targetMs each, so the wait is
  // paid once per 400 ms of work instead of once per band.
  const queueMs = Math.max(targetMs, DENSE_TUNING.gpuWaitsPerQueue * waitMs)
  // The work submitted since the last wait: its rows per kind of pass, and its start.
  let batch = new Map(),
    batchRows = 0,
    batchStart = 0,
    queuedMs = 0
  // Learn the speeds from a batch that took `elapsed` ms to finish. The GPU's own time
  // is the elapsed time less the browser's fixed wait, which a batch pays however small
  // it is. Counted as work, it made Firefox's bands ever shorter (one row, a 100 ms wait
  // each: about 1,100 waits and 2 minutes a map). At least a tenth of the elapsed time,
  // so a batch lost in the wait's jitter cannot read as free.
  const learn = (elapsed) => {
    const gpuMs = Math.max(elapsed - waitMs, 0.1 * elapsed)
    // A moving estimate: one slow batch (a busy screen) does not halve the next band.
    const blend = (mode, perUnit) => {
      const known = costs.get(mode)
      costs.set(mode, known ? 0.5 * known + 0.5 * perUnit : perUnit)
    }
    if (batch.size === 1) {
      const [[mode, rows]] = batch
      blend(mode, gpuMs / (rows * rowUnits))
    } else {
      // Several kinds of pass, each of known speed (a kind of unknown speed is waited on
      // alone): every one is scaled by what the batch took against what it predicted.
      let predicted = 0
      for (const [mode, rows] of batch) predicted += costs.get(mode) * rows * rowUnits
      const ratio = gpuMs / predicted
      for (const mode of batch.keys()) blend(mode, costs.get(mode) * ratio)
    }
    batch = new Map()
    batchRows = 0
    queuedMs = 0
  }
  const settle = async () => {
    if (!batchRows) return
    await device.queue.onSubmittedWorkDone()
    learn(performance.now() - batchStart)
  }
  const runPass = async (mode, parity, iter) => {
    // A kind of pass of unknown speed is timed alone; a known one joins the batch, so a
    // map pays the browser's wait once per queue of work, not once per kind of pass
    // (each a 100 ms timer in Firefox).
    if (!costs.has(mode)) await settle()
    for (let row = 0; row < gy;) {
      const known = costs.get(mode)
      const perRow = known ? known * rowUnits : null
      // Unknown speed: an eighth of the image first, so even the first command is short.
      const rows = Math.max(1, Math.min(gy - row, perRow ? Math.floor(targetMs / perRow) : Math.ceil(gy / 8)))
      writeCtrl(mode, parity, iter, row * 8)
      const enc = device.createCommandEncoder()
      const pass = enc.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindGroup)
      // A sweep runs one checkerboard colour: half the columns (patchmatch.wgsl main).
      pass.dispatchWorkgroups(mode === 1 ? gxSweep : gx, rows)
      pass.end()
      if (!batchRows) batchStart = performance.now()
      device.queue.submit([enc.finish()])
      batchRows += rows
      batch.set(mode, (batch.get(mode) ?? 0) + rows)
      queuedMs += perRow ? perRow * rows : Infinity
      if (queuedMs >= queueMs) await settle()
      row += rows
    }
  }

  // Init, then iterations × {parity 0, parity 1}. Each writeCtrl is ordered before
  // its dispatch's submit, so the GPU runs them in sequence on the queue.
  await runPass(0, 0, 0)

  // Resolve the error scopes now that every resource exists and the init pass has
  // been submitted. Throwing here (worker → WASM fallback) beats an opaque readback
  // failure later, and names the actual cause.
  let valErr, oomErr
  try {
    scopes.open--
    valErr = await device.popErrorScope()
    scopes.open--
    oomErr = await device.popErrorScope()
  } catch (err) {
    const lost = state.lossInfo
    const detail = lost
      ? `device lost (${lost.reason || 'unknown'}${lost.message ? `: ${lost.message}` : ''})`
      : 'device state unavailable (the browser dropped the WebGPU instance while resolving an error scope)'
    throw new Error(`GPU depth-map setup failed: ${err?.message || err}; ${detail}`, { cause: err })
  }
  const gpuErr = valErr || oomErr
  if (gpuErr) {
    const lost = state.lossInfo
    const suffix = lost ? `; device lost (${lost.reason || 'unknown'}${lost.message ? `: ${lost.message}` : ''})` : ''
    throw new Error(`GPU depth-map setup failed: ${gpuErr.message}${suffix}`)
  }

  for (let it = 0; it < iters; it++) {
    await runPass(1, 0, it)
    await runPass(1, 1, it)
  }

  if (acmh || hasPrior || geomOn) await runPass(2, 0, 0)

  // ── Readback ───────────────────────────────────────────────────────────────
  // Its map waits for the queue, so the last batch is timed by it rather than by one
  // more wait of its own.
  const stateRead = own(
    device.createBuffer({ size: stateBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
  )
  const costRead = own(
    device.createBuffer({ size: costBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
  )
  const enc = device.createCommandEncoder()
  enc.copyBufferToBuffer(stateBuf, 0, stateRead, 0, stateBytes)
  enc.copyBufferToBuffer(costBuf, 0, costRead, 0, costBytes)
  device.queue.submit([enc.finish()])

  await Promise.all([stateRead.mapAsync(GPUMapMode.READ), costRead.mapAsync(GPUMapMode.READ)])
  if (batchRows) learn(performance.now() - batchStart)
  // Unpacked straight from the mapped state ([d,nx,ny,nz]×npix), without a copy of it
  // (16 bytes a pixel more at the peak), then unmapped.
  const stateArr = new Float32Array(stateRead.getMappedRange())
  const cost = new Float32Array(costRead.getMappedRange().slice(0))
  const depth = new Float32Array(npix)
  const normals = new Float32Array(npix * 3)
  for (let i = 0; i < npix; i++) {
    depth[i] = stateArr[i * 4]
    normals[i * 3] = stateArr[i * 4 + 1]
    normals[i * 3 + 1] = stateArr[i * 4 + 2]
    normals[i * 3 + 2] = stateArr[i * 4 + 3]
  }
  stateRead.unmap()
  costRead.unmap()

  return { depth, cost, width: refW, height: refH, normals }
}
