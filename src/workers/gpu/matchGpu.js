// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// WebGPU brute-force descriptor matcher — drop-in for core/features/bruteforce.js
// `matchDescriptors` (same `{ matches, count }` result). The GPU computes only the
// per-row/per-column top-2 (match.wgsl); the ratio test + mutual filter are
// core/features/nnSelect.js `selectMatches`, the same rule the WASM crate applies.
//
// Descriptor buffers are cached on the GPU per matching run, keyed by image uuid:
// exhaustive matching touches each image N−1 times, and re-uploading (and, before
// that, structured-cloning to the worker) ~4 MB per side per pair would dominate a
// ~10 ms kernel. The cache is an LRU under a byte budget; a miss is reported back
// as `{ needs: [ids] }` so the caller resends — eviction can never corrupt a match.
// Subset-gate calls pass `id: null` and use throw-away buffers.
//
// Concurrency: several calls may be in flight on this worker at once. Cached calls
// (and small subset-gate uploads within GPU_UPLOAD_CHUNK_BYTES) enter the synchronous
// resolve → encode → submit section without awaiting so they pipeline onto the GPU
// queue together; a call whose uncached descriptor upload would push live BAR1 staging
// past GPU_UPLOAD_CHUNK_BYTES drains the queue first and uploads in 4 MiB slices
// (upload.js). Every per-call scratch buffer is private to that call.
//
// Stored uint8 RootSIFT is matched as bytes where the browser has WGSL's packed integer dot
// product: a quarter of the upload and of the kernel's memory reads. A dot product of two
// rows is an integer below 2²⁴, so as f32 it is the very number the widened floats give,
// and both kernels return the same bits. Floats (learned descriptors, an older project's
// SIFT), a browser without it and a pair of one of each take the float kernel; the bytes of
// a mixed pair are widened on the GPU, once per image.
//
// Worker-only (touches navigator.gpu) — never import from core/*.

import { ensureDevice, lossDetailSoon } from './device.js'
import { GPU_UPLOAD_CHUNK_BYTES, writeBufferChunked } from './upload.js'
import shaderSrc from './match.wgsl?raw'
import { descriptorNorms, selectMatches } from '../../core/features/nnSelect.js'
import { SIFT_U8_SCALE, descriptorsAsFloat } from '../../core/features/siftDescriptors.js'

// Kernel geometry — must agree with the constants in match.wgsl.
export const MATCH_GPU_GEOMETRY = Object.freeze({
  tileA: 64,
  tileB: 64,
  workgroup: '16×16',
  microTile: '4×4',
  kChunk: 16,
})
// Upper bound on multiply-adds per dispatch. A pair is split into row-block chunks
// so no single dispatch approaches the OS GPU watchdog (Windows TDR ≈ 2 s): 2³³
// MAC is ~9 GMAC — one 8.4k×8.4k×128 pair — i.e. ~0.1 s at a modest 200 GFLOP/s.
const MAC_PER_DISPATCH = 2 ** 33
const KCHUNK = 16
const RECORD = 16 // bytes per vec4<u32> top-2 record
const UNIFORM_STRIDE = 256 // minUniformBufferOffsetAlignment upper bound

// The element types match.wgsl is compiled with (its header says what they define).
const ELEM_F32 = `
alias Vec = vec4<f32>;
alias Acc = f32;
fn enc(v: Vec) -> vec4<u32> { return bitcast<vec4<u32>>(v); }
fn dec(v: vec4<u32>) -> Vec { return bitcast<vec4<f32>>(v); }
fn dotv(a: Vec, b: Vec) -> Acc { return dot(a, b); }
fn dots(acc: vec4<Acc>) -> vec4<f32> { return acc; }
`
const U8_DOT_SCALE = 1 / SIFT_U8_SCALE ** 2
const ELEM_U8 = `
alias Vec = vec4<u32>; // 16 bytes
alias Acc = u32;
fn enc(v: Vec) -> vec4<u32> { return v; }
fn dec(v: vec4<u32>) -> Vec { return v; }
fn dotv(a: Vec, b: Vec) -> Acc {
  return dot4U8Packed(a.x, b.x) + dot4U8Packed(a.y, b.y) + dot4U8Packed(a.z, b.z) + dot4U8Packed(a.w, b.w);
}
fn dots(acc: vec4<Acc>) -> vec4<f32> { return vec4<f32>(acc) * ${U8_DOT_SCALE}; }
`
// Bytes to the floats of descriptorsAsFloat, for a pair whose other side is float.
const WIDEN_WGSL = `
@group(0) @binding(0) var<storage, read> src: array<u32>;
@group(0) @binding(1) var<storage, read_write> dst: array<vec4<f32>>;
@compute @workgroup_size(256)
fn widen(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x < arrayLength(&src)) { dst[gid.x] = vec4<f32>(unpack4xU8(src[gid.x])) * ${1 / SIFT_U8_SCALE}; }
}
`
const U8_KCHUNK = 64 // bytes per k-chunk of the byte kernel
const U8_MAX_DIM = 256 // 256 × 255² < 2²⁴: the dot product is exact in f32

const hasPackedDot = () => !!globalThis.navigator?.gpu?.wgslLanguageFeatures?.has?.('packed_4x8_integer_dot_product')

const pipelineCache = new WeakMap()

function getPipelines(device) {
  let cached = pipelineCache.get(device)
  if (cached) return cached
  const pipeline = (code, entryPoint) =>
    device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }), entryPoint },
    })
  cached = {
    nn2: pipeline(ELEM_F32 + shaderSrc, 'nn2Tile'),
    reduce: pipeline(ELEM_F32 + shaderSrc, 'colReduce'),
    nn2U8: null, // set by compileU8 where the browser takes it
    widen: null,
    compileU8: () => ({ nn2U8: pipeline(ELEM_U8 + shaderSrc, 'nn2Tile'), widen: pipeline(WIDEN_WGSL, 'widen') }),
  }
  pipelineCache.set(device, cached)
  return cached
}

// ── Per-run state (one run at a time per worker) ────────────────────────────

let run = null

function freshStats() {
  return { calls: 0, uploads: 0, uploadBytes: 0, hits: 0, misses: 0, evictions: 0, peakBytes: 0, gpuMs: 0, selectMs: 0 }
}

function adapterLabel(state) {
  const info = state.info ?? {}
  const id = [...new Set([info.vendor, info.architecture || info.description].filter(Boolean))].join(' ')
  return `${id || 'unknown adapter'}${state.isFallback ? ' [software adapter]' : ''}`
}

// Compile the byte kernel, once per device. A browser that lacks it, or refuses the shader,
// matches on the float kernel: slower, same result.
async function prepareU8(device) {
  const pipes = getPipelines(device)
  if (pipes.nn2U8) return true
  if (!hasPackedDot()) return false
  device.pushErrorScope('validation')
  const u8 = pipes.compileU8()
  const err = await device.popErrorScope()
  if (err) {
    console.warn?.('WebGPU byte matching kernel refused; matching on floats', err.message)
    return false
  }
  Object.assign(pipes, u8)
  return true
}

/**
 * Start a run: acquire the device, compile the pipelines (so a shader error
 * surfaces here, before any pair depends on it) and reset the cache.
 * @returns {Promise<{ok:true, adapter, bytesDirect, budgetBytes, geometry, macPerDispatch, limits} | {ok:false, reason}>}
 */
export async function beginGpuMatchRun({ runId, cacheBudgetBytes }) {
  const state = await ensureDevice()
  if (!state) return { ok: false, reason: 'no WebGPU adapter' }
  const { device } = state
  device.pushErrorScope('validation')
  getPipelines(device)
  const err = await device.popErrorScope()
  if (err) return { ok: false, reason: `shader/pipeline: ${err.message}` }
  const bytesDirect = await prepareU8(device)
  if (run) releaseEntries(run)
  const lim = device.limits
  const budgetBytes = Math.max(16 * 2 ** 20, Math.min(cacheBudgetBytes, lim.maxBufferSize ?? Infinity))
  run = {
    runId,
    device,
    entries: new Map(),
    bytes: 0,
    budgetBytes,
    bytesDirect,
    stats: freshStats(),
    seq: 0,
    settledSeq: 0,
    stagedBytes: 0,
    gate: null,
  }
  return {
    ok: true,
    adapter: adapterLabel(state),
    bytesDirect,
    budgetBytes,
    geometry: MATCH_GPU_GEOMETRY,
    macPerDispatch: MAC_PER_DISPATCH,
    limits: {
      maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize,
      maxComputeWorkgroupStorageSize: lim.maxComputeWorkgroupStorageSize,
    },
  }
}

/** End a run: free every cached buffer, return the run's counters. */
export function endGpuMatchRun({ runId }) {
  if (!run || run.runId !== runId) return null
  const stats = { ...run.stats, cachedAtEnd: run.entries.size }
  releaseEntries(run)
  run = null
  return stats
}

function releaseEntries(r) {
  for (const e of r.entries.values()) destroyEntry(e)
  r.entries.clear()
  r.bytes = 0
}

function destroyEntry(e) {
  e.buf.destroy()
  e.normBuf.destroy()
  e.wide?.destroy()
}

// Whether a side goes to the GPU as its stored bytes.
function staysBytes(r, stored, dim) {
  return r.bytesDirect && stored instanceof Uint8Array && dim % U8_KCHUNK === 0 && dim <= U8_MAX_DIM
}

// The descriptor bytes a side uploads.
function uploadBytes(r, stored, dim) {
  return Math.floor(stored.length / dim) * dim * (staysBytes(r, stored, dim) ? 1 : 4)
}

// ‖row‖² of byte rows in the floats' scale: the integer sum is exact, so this is
// descriptorNorms of the widened rows.
function byteNorms(bytes, dim) {
  const out = new Float32Array(Math.floor(bytes.length / dim))
  for (let i = 0, o = 0; i < out.length; i++) {
    let s = 0
    for (const end = o + dim; o < end; o++) s += bytes[o] * bytes[o]
    out[i] = s * U8_DOT_SCALE
  }
  return out
}

// Bytes the byte kernel cannot take are widened here, once per image per run (the bytes
// travel from the page, a quarter of the floats): the kernel then sees the same floats as
// the WASM matcher, whose dot products on them are exact (core/features/siftDescriptors.js).
function createEntry(r, stored, dim) {
  const { device } = r
  const u8 = staysBytes(r, stored, dim)
  const desc = u8 ? stored : descriptorsAsFloat(stored)
  const n = Math.floor(desc.length / dim)
  const dataBytes = uploadBytes(r, stored, dim)
  const descBytes = Math.max(RECORD, dataBytes)
  const buf = device.createBuffer({ size: descBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  if (n) {
    r.seq += writeBufferChunked(device, buf, desc.subarray(0, n * dim))
    r.stagedBytes += dataBytes
  }
  const norms = u8 ? byteNorms(desc, dim) : descriptorNorms(desc, dim)
  const normBytes = Math.max(RECORD, n * 4)
  const normBuf = device.createBuffer({
    size: normBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  if (n) {
    r.seq += writeBufferChunked(device, normBuf, norms)
    r.stagedBytes += norms.byteLength
  }
  return { buf, normBuf, norms, n, dim, u8, wide: null, bytes: descBytes + normBytes }
}

// An entry's descriptors as floats on the GPU: its own buffer, or its bytes widened there
// the first time a float side needs them. Submits, so it runs inside the call's error scopes.
function floatBuffer(r, e, cached) {
  if (!e.u8) return e.buf
  if (e.wide) return e.wide
  const { device } = r
  const { widen } = getPipelines(device)
  const size = e.n * e.dim * 4
  e.wide = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE })
  e.bytes += size
  if (cached) {
    r.bytes += size
    r.stats.peakBytes = Math.max(r.stats.peakBytes, r.bytes)
  }
  const enc = device.createCommandEncoder()
  const pass = enc.beginComputePass()
  pass.setPipeline(widen)
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: widen.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: e.buf } },
        { binding: 1, resource: { buffer: e.wide } },
      ],
    }),
  )
  pass.dispatchWorkgroups(Math.ceil((e.n * e.dim) / 4 / 256))
  pass.end()
  device.queue.submit([enc.finish()])
  r.seq++
  return e.wide
}

function isCached(r, id, dim) {
  return id != null && r.entries.get(id)?.dim === dim
}

function willMiss(r, id, desc, dim) {
  return !isCached(r, id, dim) && !desc
}

function neededUploadBytes(r, idA, descA, idB, descB, dim) {
  if (willMiss(r, idA, descA, dim) || willMiss(r, idB, descB, dim)) return 0
  let bytes = 0
  if (!isCached(r, idA, dim) && descA) {
    bytes += uploadBytes(r, descA, dim) + Math.floor(descA.length / dim) * 4
  }
  if (!(idA != null && idB === idA && descA) && !isCached(r, idB, dim) && descB) {
    bytes += uploadBytes(r, descB, dim) + Math.floor(descB.length / dim) * 4
  }
  return bytes
}

// Resolve one side to a GPU entry: cached (LRU touch), uploaded now (cached when it
// has an id), or a miss the caller must resend. Synchronous.
function resolveSide(r, id, desc, dim, keep) {
  if (id != null && r.entries.has(id)) {
    const e = r.entries.get(id)
    if (e.dim === dim) {
      r.entries.delete(id)
      r.entries.set(id, e) // LRU touch
      r.stats.hits++
      return { entry: e, ephemeral: false }
    }
    r.entries.delete(id)
    r.bytes -= e.bytes
    destroyEntry(e) // re-detected at another width
  }
  if (!desc) {
    r.stats.misses++
    return { miss: true }
  }
  const e = createEntry(r, desc, dim)
  r.stats.uploads++
  r.stats.uploadBytes += e.bytes
  if (id == null) return { entry: e, ephemeral: true }
  // Evict least-recently-used entries (never the other side of this pair).
  for (const [oid, oe] of r.entries) {
    if (r.bytes + e.bytes <= r.budgetBytes) break
    if (keep.has(oid)) continue
    r.entries.delete(oid)
    r.bytes -= oe.bytes
    destroyEntry(oe)
    r.stats.evictions++
  }
  r.entries.set(id, e)
  r.bytes += e.bytes
  r.stats.peakBytes = Math.max(r.stats.peakBytes, r.bytes)
  return { entry: e, ephemeral: false }
}

function evict(r, id) {
  const e = id != null ? r.entries.get(id) : null
  if (!e) return
  r.entries.delete(id)
  r.bytes -= e.bytes
  destroyEntry(e)
}

/**
 * Match one pair on the GPU.
 * @param {object} a
 * @param {string} a.runId
 * @param {string|null} a.idA, a.idB  cache keys (image uuids); null ⇒ throw-away buffers
 * @param {Float32Array|Uint8Array|null} a.descA, a.descB  required on a cache miss (uint8:
 *   stored RootSIFT)
 * @param {number} a.dim  descriptor width (128 SIFT / 256 SuperPoint)
 * @returns {Promise<{needs:string[]} | {matches, count, nA, nB, gpuMs, selectMs, chunks}>}
 */
export async function matchDescriptorsGpu({ runId, idA, idB, descA, descB, dim, ratioThreshold, crossCheck }) {
  // Capture the run: a later begin/end must not redirect this call's bookkeeping.
  const r = run
  if (!r || r.runId !== runId) throw new Error('GPU match run not started (call beginGpuMatchRun)')
  if (!(dim > 0) || dim % KCHUNK !== 0) {
    throw new Error(`descriptor width ${dim} is not a multiple of ${KCHUNK} — GPU kernel needs it`)
  }
  const { device } = r
  const lim = device.limits
  const bindCap = Math.min(lim.maxStorageBufferBindingSize ?? Infinity, lim.maxBufferSize ?? Infinity)
  const pre = [descA, descB].map((d) => (d ? uploadBytes(r, d, dim) : 0))
  if (Math.max(...pre) > bindCap) {
    throw new Error(
      `descriptor buffer ${Math.round(Math.max(...pre) / 2 ** 20)} MB exceeds GPU binding limit ` +
        `${Math.round(bindCap / 2 ** 20)} MB`,
    )
  }

  // Wait behind any active upload drain, and drain the GPU queue ourselves before
  // uploading descriptors that would push live BAR1 staging past GPU_UPLOAD_CHUNK_BYTES
  // (upload.js): copies queued behind a running compute dispatch cannot release their
  // staging blocks until that dispatch finishes. Cached pairs (needed === 0) skip this.
  let needed = neededUploadBytes(r, idA, descA, idB, descB, dim)
  while (r.gate || (needed > 0 && needed + r.stagedBytes > GPU_UPLOAD_CHUNK_BYTES)) {
    if (r.gate) {
      await r.gate
      if (run !== r) throw new Error('GPU match run ended (call beginGpuMatchRun)')
      needed = neededUploadBytes(r, idA, descA, idB, descB, dim)
      continue
    }
    let releaseGate
    r.gate = new Promise((res) => (releaseGate = res))
    try {
      if (r.seq > r.settledSeq || r.stagedBytes > 0) {
        const targetSeq = r.seq
        await device.queue.onSubmittedWorkDone().catch(() => {})
        if (targetSeq > r.settledSeq) r.settledSeq = targetSeq
        if (r.settledSeq === r.seq) r.stagedBytes = 0
      }
    } finally {
      r.gate = null
      releaseGate()
    }
    if (run !== r) throw new Error('GPU match run ended (call beginGpuMatchRun)')
    break
  }

  // ── Synchronous section: resolve → allocate → encode → submit ─────────────
  if (willMiss(r, idA, descA, dim) || willMiss(r, idB, descB, dim)) {
    const missA = willMiss(r, idA, descA, dim)
    const missB = willMiss(r, idB, descB, dim)
    for (const [miss, id] of [
      [missA, idA],
      [missB, idB],
    ]) {
      if (miss) r.stats.misses++
      else if (isCached(r, id, dim)) {
        const e = r.entries.get(id)
        r.entries.delete(id)
        r.entries.set(id, e)
        r.stats.hits++
      }
    }
    return { needs: [missA ? idA : null, missB ? idB : null].filter((x) => x != null) }
  }
  const keep = new Set([idA, idB].filter((x) => x != null))
  const sa = resolveSide(r, idA, descA, dim, keep)
  const sb = resolveSide(r, idB, descB, dim, keep)
  const A = sa.entry
  const B = sb.entry
  const nA = A.n
  const nB = B.n
  const cleanupInputs = () => {
    for (const s of [sa, sb]) if (s.ephemeral) destroyEntry(s.entry)
  }
  if (!nA || !nB) {
    cleanupInputs()
    return { matches: [], count: 0, nA, nB, gpuMs: 0, selectMs: 0, chunks: 0 }
  }

  const doCols = !!crossCheck
  const asBytes = A.u8 && B.u8
  const vecs = dim / (asBytes ? 16 : 4)
  const totalBlocks = Math.ceil(nA / 64)
  const macPerBlock = 64 * nB * dim
  let blocksPerChunk = Math.max(
    1,
    Math.min(totalBlocks, Math.floor(MAC_PER_DISPATCH / macPerBlock), lim.maxComputeWorkgroupsPerDimension ?? 65535),
  )
  // The column partials buffer is blocksPerChunk × nB records — keep it bindable.
  if (doCols) blocksPerChunk = Math.max(1, Math.min(blocksPerChunk, Math.floor(bindCap / (nB * RECORD))))
  const nChunks = Math.ceil(totalBlocks / blocksPerChunk)

  const rowBytes = nA * RECORD
  const colBytes = doCols ? nB * RECORD : RECORD
  const partBytes = doCols ? blocksPerChunk * nB * RECORD : RECORD
  if (rowBytes > bindCap || partBytes > bindCap) {
    cleanupInputs()
    throw new Error(`top-2 buffers exceed GPU binding limit (${nA}×${nB} kp)`)
  }

  const pipes = getPipelines(device)
  const nn2 = asBytes ? pipes.nn2U8 : pipes.nn2
  const { reduce } = pipes
  device.pushErrorScope('out-of-memory')
  device.pushErrorScope('validation')

  const bufA = asBytes ? A.buf : floatBuffer(r, A, !sa.ephemeral)
  const bufB = asBytes ? B.buf : floatBuffer(r, B, !sb.ephemeral)
  const S = GPUBufferUsage
  const rowOut = device.createBuffer({ size: rowBytes, usage: S.STORAGE | S.COPY_SRC })
  const colPart = device.createBuffer({ size: partBytes, usage: S.STORAGE })
  const colOut = device.createBuffer({ size: colBytes, usage: S.STORAGE | S.COPY_SRC })
  const readBytes = rowBytes + (doCols ? colBytes : 0)
  const readBuf = device.createBuffer({ size: readBytes, usage: S.COPY_DST | S.MAP_READ })

  // One Params record per chunk, each at its own 256-byte uniform offset.
  const params = new ArrayBuffer(nChunks * UNIFORM_STRIDE)
  const pv = new DataView(params)
  for (let c = 0; c < nChunks; c++) {
    const o = c * UNIFORM_STRIDE
    const rowBlock0 = c * blocksPerChunk
    pv.setUint32(o + 0, nA, true)
    pv.setUint32(o + 4, nB, true)
    pv.setUint32(o + 8, vecs, true)
    pv.setUint32(o + 12, rowBlock0, true)
    pv.setUint32(o + 16, Math.min(blocksPerChunk, totalBlocks - rowBlock0), true)
    pv.setUint32(o + 20, doCols ? 1 : 0, true)
    pv.setUint32(o + 24, c === 0 ? 1 : 0, true)
  }
  const paramBuf = device.createBuffer({ size: params.byteLength, usage: S.UNIFORM | S.COPY_DST })
  device.queue.writeBuffer(paramBuf, 0, params)
  r.stagedBytes += params.byteLength

  const t0 = performance.now()
  for (let c = 0; c < nChunks; c++) {
    const nBlocks = Math.min(blocksPerChunk, totalBlocks - c * blocksPerChunk)
    const p = { buffer: paramBuf, offset: c * UNIFORM_STRIDE, size: 32 }
    const bgTile = device.createBindGroup({
      layout: nn2.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: p },
        { binding: 1, resource: { buffer: bufA } },
        { binding: 2, resource: { buffer: bufB } },
        { binding: 3, resource: { buffer: A.normBuf } },
        { binding: 4, resource: { buffer: B.normBuf } },
        { binding: 5, resource: { buffer: rowOut } },
        { binding: 6, resource: { buffer: colPart } },
      ],
    })
    const enc = device.createCommandEncoder()
    const pass = enc.beginComputePass()
    pass.setPipeline(nn2)
    pass.setBindGroup(0, bgTile)
    pass.dispatchWorkgroups(nBlocks)
    if (doCols) {
      const bgReduce = device.createBindGroup({
        layout: reduce.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: p },
          { binding: 6, resource: { buffer: colPart } },
          { binding: 7, resource: { buffer: colOut } },
        ],
      })
      pass.setPipeline(reduce)
      pass.setBindGroup(0, bgReduce)
      pass.dispatchWorkgroups(Math.ceil(nB / 64))
    }
    pass.end()
    if (c === nChunks - 1) {
      enc.copyBufferToBuffer(rowOut, 0, readBuf, 0, rowBytes)
      if (doCols) enc.copyBufferToBuffer(colOut, 0, readBuf, rowBytes, colBytes)
    }
    // One submit per chunk: the watchdog bound is per submission on some drivers.
    device.queue.submit([enc.finish()])
    r.seq++
  }
  const callSeq = r.seq
  const valP = device.popErrorScope()
  const oomP = device.popErrorScope()
  // ── End of synchronous section ─────────────────────────────────────────────

  const destroyScratch = () => {
    for (const b of [rowOut, colPart, colOut, paramBuf, readBuf]) b.destroy()
    cleanupInputs()
  }
  let gpuErr
  try {
    const [valErr, oomErr] = await Promise.all([valP, oomP])
    gpuErr = valErr || oomErr
  } catch (err) {
    gpuErr = err
  }
  if (gpuErr) {
    destroyScratch()
    // A failed upload may have left an invalid cached buffer — drop both sides so a
    // later pair re-uploads rather than failing on the same broken entry forever.
    evict(r, idA)
    evict(r, idB)
    throw new Error(`GPU match failed: ${gpuErr.message ?? gpuErr}${await lossDetailSoon()}`)
  }
  try {
    await readBuf.mapAsync(GPUMapMode.READ)
  } catch (err) {
    destroyScratch()
    evict(r, idA)
    evict(r, idB)
    throw new Error(`GPU match readback failed: ${err?.message ?? err}${await lossDetailSoon()}`, { cause: err })
  }
  if (callSeq > r.settledSeq) r.settledSeq = callSeq
  if (r.settledSeq === r.seq) r.stagedBytes = 0
  const gpuMs = performance.now() - t0
  const raw = readBuf.getMappedRange().slice(0)
  readBuf.unmap()
  const normsA = A.norms
  const normsB = B.norms
  destroyScratch()

  const t1 = performance.now()
  const u = new Uint32Array(raw)
  const fl = new Float32Array(raw)
  const top2 = (n, rec0) => {
    const t = { best: new Uint32Array(n), s1: new Float32Array(n), s2: new Float32Array(n) }
    for (let i = 0; i < n; i++) {
      const o = (rec0 + i) * 4
      t.best[i] = u[o]
      t.s1[i] = fl[o + 1]
      t.s2[i] = fl[o + 2]
    }
    return t
  }
  const rows = top2(nA, 0)
  const cols = doCols ? top2(nB, nA) : null
  const res = selectMatches({ rows, cols, normsA, normsB, ratioThreshold, crossCheck: doCols })
  const selectMs = performance.now() - t1

  r.stats.calls++
  r.stats.gpuMs += gpuMs
  r.stats.selectMs += selectMs
  return { ...res, nA, nB, gpuMs, selectMs, chunks: nChunks }
}
