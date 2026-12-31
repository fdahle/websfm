// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Point-cloud / mesh file import: format sniffing, parser dispatch, and the
// user-chosen import transform (unit scale, up-axis, subsample). Pure — bytes
// and flat arrays only; the worker op (workers/ops/io.js) and the import modal
// both call in here. Coordinates import VERBATIM into the current frame — no
// CRS reprojection (polar reprojection of arbitrary clouds is out of scope).

import { parsePly, parsePlySource } from './ply.js'
import { parseLas, parseLasSource } from './las.js'
import { parseLaz } from './laz.js'
import { parseXyzText, parseXyzChunks } from './cloudText.js'
import { prepareCloudForExport } from '../products/exporters.js'
import { absolutePositions } from '../products/flatAxes.js'
import { voxelDownsample } from '../products/cloudEdit.js'

// Cheap binary-magic sniff over the first bytes (no text decode — a 500 MB LAS
// must not be decoded as a string). Falls back to the extension for text-ish
// formats. Returns 'ply' | 'las' | 'text' | null (null = not a cloud file).
export function sniffCloudFormat(bytes, name = '') {
  const head = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (head.length >= 4) {
    const magic = String.fromCharCode(head[0], head[1], head[2], head[3])
    // A .laz carries the same LASF signature; the LASzip high bit on the point
    // format (byte 104) is what separates them. Extension is not evidence — LAZ
    // is regularly shipped named .las.
    if (magic === 'LASF') return head.length > 104 && head[104] & 0x80 ? 'laz' : 'las'
    if (magic.startsWith('ply') && (head[3] === 0x0a || head[3] === 0x0d)) return 'ply'
  }
  const ext = String(name).split('.').pop()?.toLowerCase()
  if (ext === 'ply') return 'ply'
  if (ext === 'laz') return 'laz'
  if (ext === 'las') return 'las'
  if (ext === 'xyz' || ext === 'pts' || ext === 'txt') return 'text'
  return null
}

// True when the leading rows of a text file read as bare numeric x y z [+ rgb /
// intensity+rgb] — the signal that a dropped .txt is a point cloud rather than a
// labelled GCP/pose table. Only 3 or 6–7 column layouts qualify: a 4-column
// all-numeric row is more plausibly "numeric-name x y z" (a GCP/pose list),
// which must keep flowing to the delimited-text detector / user chooser.
export function looksLikeXyzText(text, minRows = 2) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .slice(0, 5)
  if (lines.length < minRows) return false
  return lines.every((l) => {
    const tok = l.split(/[\s,;]+/)
    return (
      (tok.length === 3 || tok.length === 6 || tok.length === 7) &&
      tok.every((t) => t !== '' && Number.isFinite(Number(t)))
    )
  })
}

// Dispatch a cloud/mesh file to its parser. Returns the parser's flat shape
// (cloud { count, pos, col?, nrm? } or mesh { nVerts, count, pos, idx, col? }).
// `lazDecompress` is the injected LASzip codec (crates/lazcodec via the worker);
// without it a LAZ file errors rather than being read as garbage.
/**
 * @param {*} buffer
 * @param {string} [name]
 * @param {{ onLog?: (msg: string, level?: string, source?: string) => void, lazDecompress?: Function | null }} [opts]
 */
export function parseCloudFile(buffer, name = '', { onLog, lazDecompress = null } = {}) {
  const fmt = sniffCloudFormat(buffer, name)
  if (!fmt) throw new Error(`Unrecognized point-cloud format: ${name || '(unnamed file)'}`)
  if (fmt === 'ply') return parsePly(buffer, { onLog })
  if (fmt === 'laz') return parseLaz(buffer, { decompress: lazDecompress, onLog })
  if (fmt === 'las') return parseLas(buffer, { onLog })
  const text = new TextDecoder().decode(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer))
  return parseXyzText(text, { onLog })
}

// parseCloudFile over injected I/O — { name, size, read(start, end), chunks(start) },
// utils/blobParts.js blobSource over a File — so the file is never one buffer or
// one string: XYZ and ASCII PLY are decoded and parsed a chunk at a time, LAS
// point records are read a slice at a time. Binary PLY and LAZ are read whole (the
// codec has no streaming decoder), as bytes outside the JS heap. Same results as
// parseCloudFile on the file's bytes.
/**
 * @param {*} source
 * @param {{ onLog?: (msg: string, level?: string, source?: string) => void, lazDecompress?: Function | null }} [opts]
 */
export async function parseCloudSource(source, { onLog, lazDecompress = null } = {}) {
  const fmt = sniffCloudFormat(await source.read(0, Math.min(source.size, 256)), source.name)
  if (!fmt) throw new Error(`Unrecognized point-cloud format: ${source.name || '(unnamed file)'}`)
  if (fmt === 'ply') return parsePlySource(source, { onLog })
  if (fmt === 'laz') return parseLaz(await source.read(0, source.size), { decompress: lazDecompress, onLog })
  if (fmt === 'las') return parseLasSource(source, { onLog })
  return parseXyzChunks(source.chunks(0), { onLog })
}

// Basic stats for the import modal: point/face counts, bbox, carried attributes.
export function cloudStats(parsed) {
  const n = parsed.nVerts ?? parsed.count ?? 0
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity
  const pos = parsed.pos
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  if (!Number.isFinite(minX)) {
    minX = minY = minZ = 0
    maxX = maxY = maxZ = 0
  }
  return {
    points: parsed.idx ? parsed.nVerts : parsed.count,
    faces: parsed.idx ? parsed.count : 0,
    hasColor: !!parsed.col,
    hasNormals: !!parsed.nrm,
    bbox: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
  }
}

// Past one plane the merged positions come relative to `origin` (exporters.js); a cloud
// holds them absolute.
const withAbsolutePositions = ({ origin, ...cloud }) =>
  origin ? { ...cloud, pos: absolutePositions({ pos: cloud.pos, origin }, cloud.count) } : cloud

// Apply the modal's import settings to a parsed cloud/mesh. `unitScale`
// multiplies coordinates; `swapYZ` converts a Y-up source to Z-up via a proper
// +90° rotation about X — (x, y, z) → (x, −z, y) — which preserves handedness
// (a plain axis swap would mirror the model). Normals get the same rotation;
// `subsampleCell` (world units, after scaling) voxel-merges clouds — it is
// ignored for meshes (faces index vertices) and drops normals when applied.
/**
 * @param {*} parsed
 * @param {{ unitScale?: number, swapYZ?: boolean, subsampleCell?: number, onLog?: (msg: string, level?: string, source?: string) => void }} [opts]
 */
export function applyImportTransform(parsed, { unitScale = 1, swapYZ = false, subsampleCell = 0, onLog } = {}) {
  let out = parsed
  const n = parsed.nVerts ?? parsed.count ?? 0
  if ((unitScale !== 1 && unitScale > 0) || swapYZ) {
    const pos = new Float64Array(n * 3)
    const s = unitScale > 0 ? unitScale : 1
    for (let i = 0; i < n; i++) {
      const x = parsed.pos[i * 3] * s,
        y = parsed.pos[i * 3 + 1] * s,
        z = parsed.pos[i * 3 + 2] * s
      if (swapYZ) {
        pos[i * 3] = x
        pos[i * 3 + 1] = -z
        pos[i * 3 + 2] = y
      } else {
        pos[i * 3] = x
        pos[i * 3 + 1] = y
        pos[i * 3 + 2] = z
      }
    }
    let nrm = parsed.nrm
    if (nrm && swapYZ) {
      const rn = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        rn[i * 3] = nrm[i * 3]
        rn[i * 3 + 1] = -nrm[i * 3 + 2]
        rn[i * 3 + 2] = nrm[i * 3 + 1]
      }
      nrm = rn
    }
    out = { ...parsed, pos, ...(nrm ? { nrm } : {}) }
    onLog?.(`Import transform: ×${s}${swapYZ ? ', Y-up → Z-up' : ''}`, 'info', 'Import')
  }
  if (subsampleCell > 0 && !parsed.idx) {
    out = Object.keys(out.attributes || {}).length
      ? voxelDownsample(out, { cell: subsampleCell }, onLog)
      : withAbsolutePositions(prepareCloudForExport(out, { cell: subsampleCell, onLog }))
  }
  return out
}
