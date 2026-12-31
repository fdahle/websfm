// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { attributeBuffers } from '../../core/io/cloudAttributes.js'
import { pageBytes } from '../../core/bigArray.js'
import {
  cropCloud,
  filterCloud,
  mergeClouds,
  maskCloud,
  classifySelection,
  cloudCount,
  sorNeighbourMeans,
} from '../../core/products/cloudEdit.js'
import { cleanMesh, taubinSmooth, cropMesh, sampleMesh, meshMeasure } from '../../core/products/meshEdit.js'
import { sectionCloud } from '../../core/products/cloudSection.js'
import { estimateNormals } from '../../core/products/cloudNormals.js'
import { decimateMesh } from '../../core/products/meshDecimate.js'
import { transformCloud } from '../../core/products/rigidTransform.js'
import { icpAlign, alignmentReport } from '../../core/products/icp.js'
import { cloudToCloudDistance, cloudToMeshDistance } from '../../core/products/cloudDistance.js'
import { estimateSpacing, cloudBounds } from '../../core/products/cloudEdit.js'
import { classifyCloudGround } from '../../core/products/groundFilter.js'
import { CLASSIFY_STEPS } from '../../core/products/classifyTiled.js'
import { frameFromSpec } from '../../core/products/frameSpec.js'
import { pointView } from '../../core/products/pointView.ts'
import { msg } from '../../core/i18n/msg.js'
import { paintCaps } from '../../core/products/texture/carry.js'
import { TEXTURE_TUNING } from '../../core/tuning.js'

// Cloud- and mesh-editing ops (the Tools tab's Point Cloud ▾ and Mesh ▾ tools, plus
// the 3D selection). Pure math lives in core/products/*; this file only marshals
// buffers and picks the function by `mode`. No injected worker helpers (nothing
// here rasterises or touches wasm).
//
// The store sends COPIES of the source buffers (transferred, so no second clone),
// and every input is still round-tripped home under `home[]`, keyed by id, for the
// store to re-attach — the contract `meshify` set. Editing is non-destructive: the
// source must still be usable afterwards.
// The tools' names as the ribbon gives them, for the closing log line.
const MODE_NAMES = {
  'mesh-clean': 'Clean Mesh',
  'mesh-crop': 'Crop Mesh',
  'mesh-decimate': 'Decimate Mesh',
  'mesh-sample': 'Sample Mesh to Points',
}

export function makeCloudOps() {
  // Rebuild the home payload + transfer list for the inputs. Called once, at the
  // end, so a throw mid-edit leaves the buffers un-transferred.
  function homeward(clouds, transfer) {
    return clouds.map((c) => {
      for (const key of ['pos', 'col', 'nrm', 'idx']) if (c[key]?.buffer) transfer.push(c[key].buffer)
      return { id: c.id, pos: c.pos, col: c.col || null, nrm: c.nrm || null, idx: c.idx || null }
    })
  }

  // Push the result's own buffers onto the transfer list. A result may share a
  // buffer with an input (e.g. colour passed through unchanged), so de-duplicate.
  function outward(out, transfer) {
    for (const key of ['pos', 'col', 'nrm', 'idx', 'uv', 'page']) if (out[key]?.buffer) transfer.push(out[key].buffer)
    transfer.push(...attributeBuffers(out))
  }

  // A texture's JPEG pages ({ data, pages }) → [{ width, height, data: RGBA }].
  async function decodePages(texture) {
    return Promise.all(
      texture.pages.map(async (p) => {
        const bmp = await createImageBitmap(new Blob([pageBytes(texture.data, p)], { type: p.type }))
        const canvas = new OffscreenCanvas(bmp.width, bmp.height)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(bmp, 0, 0)
        bmp.close()
        return {
          width: canvas.width,
          height: canvas.height,
          data: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
        }
      }),
    )
  }

  // An RGBA page → its JPEG bytes, at the texture's quality.
  async function encodePage(p) {
    const canvas = new OffscreenCanvas(p.width, p.height)
    canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(p.data, p.width, p.height), 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: TEXTURE_TUNING.jpegQuality })
    return new Uint8Array(await blob.arrayBuffer())
  }

  // One entry per mode: (clouds, settings, log, progress) → { out, extra? }.
  // `extra` carries small non-buffer results (a report) back to the store.
  const MODES = {
    'crop': ([c], s, log) => ({ out: cropCloud(c, s, log) }),
    'filter': ([c], s, log) => ({ out: filterCloud(c, s, log) }),
    'merge': (cs, s, log) => ({ out: mergeClouds(cs, s, log) }),
    'mask': ([c], s, log) => ({ out: maskCloud(c, s, log) }),
    'classify': ([c], s, log) => ({ out: classifySelection(c, s, log) }),
    // The same points with (re-)estimated normals; colour and attributes pass through.
    'normals': ([c], s, log, progress) => {
      const { nrm } = estimateNormals(c, s, log, (f) => progress(f, msg('progress.label.normals')))
      return { out: { count: c.count, pos: c.pos, col: c.col, nrm, attributes: c.attributes } }
    },
    // Classify Points: the same points with a LAS `classification` attribute (2 ground,
    // 6 building, 3/4/5 vegetation, 1 other above ground, 7 low, 0 outside the extent),
    // replacing any earlier one. One worker: the cloth is one simulation over the whole
    // cloud, and the class rules after it add 4.7 s per 16 M points (UseGeo, 2026-10-30).
    // A larger cloud runs on the pool, with the same result (classifyStep below); a
    // streamed one tile by tile on every worker (cloudLod.js).
    // `frame` is the product frame spec the store resolved (null: the cloud's own
    // z is up, an imported survey cloud); `cameras` lets a local spec derive up.
    'classify-ground': ([c], s, log, progress) => {
      const frame = s.frame
        ? frameFromSpec(
            s.frame,
            (s.cameras ?? []).map((cam) => ({ R: cam.R, t: cam.t })),
            pointView(c),
          )
        : null
      if (c.attributes?.classification)
        log("Ground filter: replacing the cloud's existing classification", 'warn', 'Products')
      const result = classifyCloudGround(c, frame, {
        ...s,
        budgetBytes: s.memBudgetBytes > 0 ? s.memBudgetBytes : Infinity,
        onLog: (m, l = 'info') => log(m, l, 'Products'),
        onProgress: (f) => progress(f, msg('progress.label.cloth')),
      })
      if (!result) throw new Error('no point lies inside the classified extent')
      return {
        out: {
          count: c.count,
          pos: c.pos,
          col: c.col,
          nrm: c.nrm ?? null,
          attributes: {
            ...(c.attributes || {}),
            classification: result.classes,
            heightAboveGround: result.heightAboveGround,
          },
        },
        extra: result.counts,
      }
    },
    // Move/rotate/scale by a transform ({ scale, R, t }) or a 4×4 `matrix`. The
    // only keys kept are the cloud's own buffers (transformCloud copies every field).
    'transform': ([c], s) => {
      const t = transformCloud(c, s.matrix ?? s.transform)
      return { out: { count: c.count, pos: t.pos, col: c.col, nrm: t.nrm ?? null, attributes: c.attributes } }
    },
    // ICP: [source, reference]. The source moves; the reference is only read.
    'icp': ([src, ref], s, log, progress) => {
      const maxDistance = s.maxDistance > 0 ? s.maxDistance : 10 * (estimateSpacing(cloudBounds(src), src.count) || 1)
      if (!(s.maxDistance > 0))
        log(
          `ICP: correspondence radius auto = ${maxDistance.toPrecision(3)} (10× the source spacing)`,
          'info',
          'Products',
        )
      const reference = ref.kind === 'mesh' ? { ...ref, count: ref.count } : ref
      const result = icpAlign(src, reference, { ...s, maxDistance }, log, (f) =>
        progress(f, msg('progress.label.aligning')),
      )
      // The log's unit: the caller's word, else from where the cloud came from (fileUnits).
      const unit = s.unitLabel || (s.fileUnits == null ? 'units' : s.fileUnits ? 'file units' : 'model units')
      for (const line of alignmentReport(result, { unit })) log(`ICP: ${line}`, 'info', 'Products')
      if (!result.converged) log('ICP: did not converge — the result may be only partly aligned', 'warn', 'Products')
      const t = transformCloud(src, result.transform)
      return {
        out: { count: src.count, pos: t.pos, col: src.col, nrm: t.nrm ?? null, attributes: src.attributes },
        extra: {
          rms: result.rms,
          inlierFraction: result.inlierFraction,
          iterations: result.iterations,
          converged: result.converged,
          transform: result.transform,
        },
      }
    },
    // Distance: [source, reference] → the source with a per-point `distance`
    // attribute (NaN beyond the cutoff), coloured by it in the viewer.
    'distance': ([src, ref], s, log, progress) => {
      const opts = {
        maxDistance: s.maxDistance > 0 ? s.maxDistance : Infinity,
        signed: s.signed ? (ref.kind === 'mesh' ? true : 'auto') : false,
      }
      const { distance, stats } =
        ref.kind === 'mesh'
          ? cloudToMeshDistance(src, ref, opts, log, (f) => progress(f, msg('progress.label.measuring')))
          : cloudToCloudDistance(src, ref, opts, log, (f) => progress(f, msg('progress.label.measuring')))
      const fmt = (v) => (Number.isFinite(v) ? v.toPrecision(4) : '—')
      log(
        `Distance: mean ${fmt(stats.mean)}, median ${fmt(stats.median)}, RMS ${fmt(stats.rms)}, ` +
          `95% |d| ≤ ${fmt(stats.p95Abs)} (${stats.validCount.toLocaleString('en')} of ${src.count.toLocaleString('en')} points)`,
        'info',
        'Products',
      )
      return {
        out: {
          count: src.count,
          pos: src.pos,
          col: src.col,
          nrm: src.nrm ?? null,
          attributes: { ...(src.attributes || {}), distance },
        },
        extra: stats,
      }
    },
    // One slab of a split run (core/products/cloudSlabs.js; the store joins the slabs):
    // the outlier filter's neighbour means, and normals. The results ride home as
    // attributes so their buffers are transferred.
    'part-sor': ([c], s) => {
      const { mean, lonely } = sorNeighbourMeans(c, { k: s.k, reach: s.reach })
      return { out: { count: c.count, pos: c.pos, attributes: { mean, lonely } } }
    },
    'part-normals': ([c], s, log, progress) => {
      const { nrm } = estimateNormals(c, s, null, (f) => progress(f, msg('progress.label.normals')))
      return { out: { count: c.count, pos: c.pos, nrm } }
    },
    // `frame` is a resolved frame descriptor (describeFrame): the line is in the project
    // CRS or the model's local frame; null for an imported cloud (its own coordinates).
    'section': ([c], s, log) => {
      const { cloud } = sectionCloud(c, { ...s, frame: s.frame ? frameFromSpec(s.frame) : null }, log)
      return { out: cloud }
    },
    // A textured mesh keeps its texture: the patches that close holes get a flat colour
    // each, on one more atlas page (core/products/texture/carry.js paintCaps).
    'mesh-clean': async ([m], s, log) => {
      const out = cleanMesh(m, s, log).mesh
      if (!m.texture || !out.page) return { out }
      const painted = paintCaps(out, await decodePages(m.texture))
      if (!painted) return { out }
      const jpeg = await encodePage(painted.page)
      const old = m.texture.data
      const data = new Uint8Array(old.byteLength + jpeg.byteLength)
      data.set(old)
      data.set(jpeg, old.byteLength)
      const page = {
        width: painted.page.width,
        height: painted.page.height,
        offset: old.byteLength,
        length: jpeg.byteLength,
        type: 'image/jpeg',
      }
      log(
        `Mesh clean: ${painted.patches.toLocaleString('en')} closed ${painted.patches === 1 ? 'patch takes' : 'patches take'} ` +
          `the colour of the texture around ${painted.patches === 1 ? 'it' : 'each'}, on one more texture page`,
        'info',
        'Products',
      )
      return { out: { ...painted.mesh, texture: { data, pages: [...m.texture.pages, page] } } }
    },
    'mesh-smooth': ([m], s, log) => ({ out: taubinSmooth(m, s, log) }),
    'mesh-crop': ([m], s, log) => ({ out: cropMesh(m, s, log) }),
    'mesh-decimate': ([m], s, log) => {
      const { mesh, stats } = decimateMesh(m, s, log)
      return { out: mesh, extra: stats }
    },
    // A split Decimate (core/products/meshBlocks.js): one block, its shared vertices
    // locked (`extra.vertex`: each output vertex's index in the whole mesh), or, without
    // `vertex`, the last pass over the joined blocks.
    'part-decimate': ([m], s) => {
      const { mesh, sourceVertex, stats } = decimateMesh(m, s)
      if (!s.vertex) return { out: mesh, extra: stats }
      const vertex = new Uint32Array(sourceVertex.length)
      for (let i = 0; i < vertex.length; i++) vertex[i] = s.vertex[sourceVertex[i]]
      return { out: mesh, extra: { vertex } }
    },
    // A textured mesh samples its colour from the atlas: decode the JPEG pages first.
    'mesh-sample': async ([m], s, log) => ({
      out: sampleMesh(m, { ...s, texture: m.texture ? { pages: await decodePages(m.texture) } : null }, log),
    }),
  }

  // input: { mode, clouds: [{ id, kind, count, pos, col, nrm?, idx?, nVerts?, attributes? }],
  //          settings }. Resolves to { cloud, error, home, extra }.
  //
  // This op NEVER throws. The source buffers are already detached on the caller's
  // side by the time we run, so a thrown error would reject the call with no way to
  // carry a transfer list. Failures come back as `{ cloud: null, error }` alongside
  // the round-tripped `home` buffers, and the store raises them.
  async function editCloud([input], { emit }) {
    const { mode, clouds = [], settings = {} } = input
    const log = (m, l, c) => emit('log', [m, l, c])
    const progress = (f, label) => emit('progress', [f, 1, label, f])
    const transfer = []
    let out,
      error = null,
      extra = null
    try {
      if (!clouds.length) throw new Error('no source cloud')
      const run = MODES[mode]
      if (!run) throw new Error(`unknown mode "${mode}"`)
      const t0 = performance.now()
      emit('progress', [0, 1, msg('progress.label.working')])
      ;({ out, extra = null } = await run(clouds, settings, log, progress))
      const isMesh = !!out?.idx
      const unit = isMesh ? 'triangles' : 'points'
      const size = isMesh ? out.count : cloudCount(out)
      const before = clouds[0].kind === 'mesh' ? clouds[0].count : clouds.reduce((s, c) => s + cloudCount(c), 0)
      // A slab of a split run reports through the store, once for the whole run; a
      // smoothing keeps every triangle, and its own line says how far the surface moved.
      if (!mode.startsWith('part-') && mode !== 'mesh-smooth')
        log(
          `${MODE_NAMES[mode] ?? `${mode[0].toUpperCase()}${mode.slice(1)}`}: ${size.toLocaleString('en')} ${unit} ` +
            `from ${before.toLocaleString('en')} in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
          size ? 'info' : 'warn',
          'Products',
        )
      emit('progress', [1, 1, msg('progress.label.done')])
      outward(out, transfer)
      if (extra?.vertex?.buffer) transfer.push(extra.vertex.buffer)
    } catch (err) {
      out = null
      error = err?.message ?? String(err)
    }
    const home = homeward(clouds, transfer)
    return { result: { cloud: out, error, home, extra }, transfer: [...new Set(transfer)] }
  }

  // One step of Classify Points over the pool (core/products/classifyTiled.js): the
  // cloud's arrays are shared, so a step writes into them and returns small results.
  function classifyStep([{ step, input }], { emit }) {
    const result = CLASSIFY_STEPS[step](input, {
      onLog: (m, l = 'info') => emit('log', [m, l, 'Products']),
      onProgress: (f) => emit('progress', [f, 1, null, f]),
    })
    // A tile's shapes (5 bytes a voxel) go to the page and back for its later passes.
    return { result, transfer: Object.values(result?.shapes ?? {}) }
  }

  // Mesh area & volume (Tools ▸ Mesh ▾): read-only, but the weld and the topology take
  // seconds on a mesh of millions of triangles, so off the main thread. `mesh` is a copy
  // of { pos, idx, count, nVerts } (structured clone; nothing transferred, the store keeps its own).
  function measureMesh([mesh]) {
    return { result: meshMeasure(mesh), transfer: [] }
  }

  return { editCloud, classifyStep, measureMesh }
}
