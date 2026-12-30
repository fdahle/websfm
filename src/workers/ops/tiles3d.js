// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { openWorkerCloudSource } from './lod.js'
import { lodToTiles, memoryLodReader, dropForCurvature } from '../../core/lod/tiles3d.js'
import { meshToTiles } from '../../core/products/tiles3dMesh.js'
import { prepareMeshForExport } from '../../core/products/exporters.js'
import { zipStream } from '../../utils/zip.js'
import { msg } from '../../core/i18n/msg.js'

// Hierarchical 3D Tiles exports (core/lod/tiles3d.js, core/products/tiles3dMesh.js):
// every tile goes into the zip as soon as it is made, and the zip into a Blob a batch
// at a time, so neither the tiles nor the archive are ever held whole. The placement
// (origin, ECEF transform) comes from the page, which has the CRS registry.
// `prefix`: a folder every entry goes under, for an export that joins this one with others
// (Export ▸ Web Page).
function zipBlob(prefix = '') {
  const zip = zipStream()
  let blob = null,
    batch = [],
    size = 0
  const add = (parts) => {
    for (const p of parts) {
      batch.push(p)
      size += p.length
    }
    if (size >= 64 << 20) {
      blob = new Blob(blob ? [blob, ...batch] : batch)
      batch = []
      size = 0
    }
  }
  return {
    emit: (name, bytes) => add(zip.add(prefix + name, bytes)),
    // tileset.json and the external tilesets, then the central directory.
    finish(tileset, external) {
      add(zip.add(`${prefix}tileset.json`, JSON.stringify(tileset)))
      for (const e of external) add(zip.add(prefix + e.name, JSON.stringify(e.json)))
      add(zip.finish())
      return new Blob(blob ? [blob, ...batch] : batch, { type: 'application/zip' })
    },
  }
}

// Texture pages scaled down to `maxSide` px on their longest side (0 or none: as they
// are). A page is unpacked in the viewer's memory at 4 bytes a pixel, whatever its file
// size, so a phone cannot hold many at full size.
async function fitPages(pages, maxSide, emit) {
  if (!(maxSide > 0)) return pages
  let scaled = 0
  const out = []
  for (const page of pages) {
    const type = page.type ?? 'image/jpeg'
    const bmp = await createImageBitmap(new Blob([page.bytes], { type }))
    const f = maxSide / Math.max(bmp.width, bmp.height)
    if (f >= 1) {
      bmp.close()
      out.push(page)
      continue
    }
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * f)), Math.max(1, Math.round(bmp.height * f)))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const blob = await canvas.convertToBlob({ type, quality: 0.9 })
    out.push({ ...page, bytes: new Uint8Array(await blob.arrayBuffer()) })
    scaled++
  }
  if (scaled)
    emit('log', [
      `3D Tiles: ${scaled.toLocaleString('en')} of ${pages.length.toLocaleString('en')} texture pages scaled down to ` +
        `${maxSide.toLocaleString('en')} px`,
      'info',
      'Export',
    ])
  return out
}

export function makeTiles3dOps({ lazCodec = null } = {}) {
  // A point cloud from its octree (`lod`, `data`, `hierarchy`: a streamed cloud, a
  // resident one with an octree, or a COPC file read in place) or from its points (`cloud`, an octree built here).
  // input { lod?, data?, hierarchy?, cloud?, sim, origin, transform, color, prefix? }
  // → { blob, tiles, contentTiles, points, levels }
  async function exportPointTiles([input], { emit }) {
    const { sim = null, origin, transform = null, color = true, curvatureR = 0, prefix } = input
    const t0 = performance.now()
    let reader, lod
    if (input.lod) {
      lod = input.lod
      reader = await openWorkerCloudSource(lod, { data: input.data, hierarchy: input.hierarchy ?? null }, lazCodec)
    } else {
      ;({ reader, lod } = memoryLodReader(input.cloud))
    }
    const out = zipBlob(prefix)
    let res
    try {
      res = await lodToTiles(reader, lod, {
        sim,
        origin,
        color,
        transform,
        curvatureR,
        emit: out.emit,
        onProgress: (done, total) =>
          emit('progress', [done, total, msg('progress.label.writingTiles'), done / Math.max(1, total)]),
      })
    } finally {
      // A streamed source holds a LASzip decoder (WASM memory) until closed.
      reader.close?.()
    }
    const blob = out.finish(res.tileset, res.external)
    let levels = 0
    for (const n of reader.nodes.values()) levels = Math.max(levels, n.key[0] + 1)
    emit('log', [
      `3D Tiles: ${res.points.toLocaleString('en')} points in ${res.contentTiles.toLocaleString('en')} tiles over ${levels} levels` +
        `${res.external.length ? ` (${res.external.length} external tilesets)` : ''}, ${(blob.size / 1024 ** 2).toFixed(1)} MB in ` +
        `${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'info',
      'Export',
    ])
    return { result: { blob, tiles: res.tiles, contentTiles: res.contentTiles, points: res.points, levels } }
  }

  // A mesh, split and decimated per level. input { mesh: { nVerts, count, pos, idx,
  // col?, uv? }, texture?: { data, pages, groups }, sim, origin, transform, color,
  // tileTriangles, maxTexture? (the longest side of a texture page, px), prefix? } → { blob, tiles, levels, textured }
  async function exportMeshTiles([input], { emit }) {
    const { mesh, texture = null, sim = null, origin, transform = null, color = true, tileTriangles } = input
    const t0 = performance.now()
    const src = prepareMeshForExport(mesh, { sim })
    // The earth's curvature the tile transform's one affine leaves out (tiles3d.js).
    if (input.curvatureR > 0) src.pos = dropForCurvature(Float64Array.from(src.pos), origin, input.curvatureR)
    const tex =
      texture && mesh.uv
        ? {
            pages: await fitPages(
              texture.pages.map((p) => ({
                type: p.type,
                bytes: texture.data.subarray(p.offset, p.offset + p.length),
              })),
              input.maxTexture,
              emit,
            ),
            groups: texture.groups,
          }
        : null
    const out = zipBlob(input.prefix)
    const res = await meshToTiles(src, tex, {
      origin,
      color,
      transform,
      tileTriangles,
      emit: out.emit,
      onLog: (m, l, c) => emit('log', [m, l, c]),
      onProgress: (done, total) =>
        emit('progress', [done, total, msg('progress.label.writingTiles'), done / Math.max(1, total)]),
    })
    const blob = out.finish(res.tileset, res.external)
    emit('log', [
      `3D Tiles: ${(mesh.count ?? mesh.idx.length / 3).toLocaleString('en')} triangles in ${res.tiles.toLocaleString('en')} tiles ` +
        `over ${res.levels} levels${res.textured ? ' (textured leaves)' : ''}, ${(blob.size / 1024 ** 2).toFixed(1)} MB in ` +
        `${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'info',
      'Export',
    ])
    return { result: { blob, tiles: res.tiles, levels: res.levels, textured: res.textured } }
  }

  return { exportPointTiles, exportMeshTiles }
}
