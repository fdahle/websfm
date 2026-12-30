// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pure COLMAP SQLite row/blob adapters, and the database writer. SQLite itself lives in
// a dedicated worker (passed in to the writer); this module owns the on-disk
// conventions so they remain unit-testable.

import { parseDistortionModelName, coeffsForModel } from '../sfm/distortion.js'
import { fromColmapPx, toColmapPx, fundamentalToColmapPx, homographyToColmapPx } from './colmapModel.js'
import { asKeypoints } from '../features/keypoints.js'

export const COLMAP_MAX_IMAGE_ID = 2147483647

// Current COLMAP camera model ids (sensor/models.h). `names` is the parameter
// order in the database's float64 blob.
export const COLMAP_CAMERA_MODELS = {
  0: { model: 'SIMPLE_PINHOLE', names: ['f', 'cx', 'cy'] },
  1: { model: 'PINHOLE', names: ['fx', 'fy', 'cx', 'cy'] },
  2: { model: 'SIMPLE_RADIAL', names: ['f', 'cx', 'cy', 'k1'] },
  3: { model: 'RADIAL', names: ['f', 'cx', 'cy', 'k1', 'k2'] },
  4: { model: 'OPENCV', names: ['fx', 'fy', 'cx', 'cy', 'k1', 'k2', 'p1', 'p2'] },
  5: { model: 'OPENCV_FISHEYE', names: ['fx', 'fy', 'cx', 'cy', 'k1', 'k2', 'k3', 'k4'] },
  6: { model: 'FULL_OPENCV', names: ['fx', 'fy', 'cx', 'cy', 'k1', 'k2', 'p1', 'p2', 'k3', 'k4', 'k5', 'k6'] },
  7: { model: 'FOV', names: ['fx', 'fy', 'cx', 'cy', 'omega'] },
  8: { model: 'SIMPLE_RADIAL_FISHEYE', names: ['f', 'cx', 'cy', 'k1'] },
  9: { model: 'RADIAL_FISHEYE', names: ['f', 'cx', 'cy', 'k1', 'k2'] },
  10: {
    model: 'THIN_PRISM_FISHEYE',
    names: ['fx', 'fy', 'cx', 'cy', 'k1', 'k2', 'p1', 'p2', 'k3', 'k4', 'sx1', 'sy1'],
  },
  11: {
    model: 'RAD_TAN_THIN_PRISM_FISHEYE',
    names: ['fx', 'fy', 'cx', 'cy', 'k0', 'k1', 'k2', 'k3', 'p0', 'p1', 'sx0', 'sy0'],
  },
}

export function imageIdsToPairId(imageId1, imageId2) {
  const a = Number(imageId1),
    b = Number(imageId2)
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    a <= 0 ||
    b <= 0 ||
    a >= COLMAP_MAX_IMAGE_ID ||
    b >= COLMAP_MAX_IMAGE_ID ||
    a === b
  )
    throw new Error('COLMAP pair ids require two distinct positive 31-bit image ids')
  const lo = Math.min(a, b),
    hi = Math.max(a, b)
  const pair = BigInt(COLMAP_MAX_IMAGE_ID) * BigInt(lo) + BigInt(hi)
  return pair <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(pair) : pair
}

export function pairIdToImageIds(pairId) {
  let pair
  try {
    pair = typeof pairId === 'bigint' ? pairId : BigInt(pairId)
  } catch {
    throw new Error('Invalid COLMAP pair_id')
  }
  if (pair <= 0n) throw new Error('Invalid COLMAP pair_id')
  const max = BigInt(COLMAP_MAX_IMAGE_ID),
    imageId2 = pair % max,
    imageId1 = (pair - imageId2) / max
  if (imageId1 <= 0n || imageId2 <= 0n || imageId1 >= imageId2 || imageId2 >= max)
    throw new Error('Invalid COLMAP pair_id')
  return [Number(imageId1), Number(imageId2)]
}

function bytesOf(blob) {
  if (blob instanceof Uint8Array) return blob
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob)
  if (ArrayBuffer.isView(blob)) return new Uint8Array(blob.buffer, blob.byteOffset, blob.byteLength)
  throw new Error('Expected a SQLite blob')
}

function typedBlob(blob, Type, count, label) {
  const bytes = bytesOf(blob)
  const expected = count * Type.BYTES_PER_ELEMENT
  if (bytes.byteLength !== expected) throw new Error(`${label}: expected ${expected} bytes, got ${bytes.byteLength}`)
  // SQLite's returned view may be unaligned. Copy before constructing f32/f64/u32.
  const copy = bytes.slice()
  return new Type(copy.buffer)
}

export function decodeColmapCamera(row) {
  const spec = COLMAP_CAMERA_MODELS[Number(row.model)]
  if (!spec)
    return {
      cameraId: Number(row.camera_id),
      modelId: Number(row.model),
      model: `UNKNOWN_${row.model}`,
      width: Number(row.width),
      height: Number(row.height),
      params: [],
      named: {},
      supported: false,
      losses: ['unsupported camera model'],
    }
  const params = [...typedBlob(row.params, Float64Array, spec.names.length, `camera ${row.camera_id} params`)]
  const named = Object.fromEntries(spec.names.map((name, i) => [name, params[i]]))
  // Every model with a websfm lens model (distortion.js DISTORTION_MODELS `colmap`)
  // maps losslessly; the rest (FOV, the thin-prism fisheyes) are reported by name.
  const supported = parseDistortionModelName(spec.model) != null
  return {
    cameraId: Number(row.camera_id),
    modelId: Number(row.model),
    model: spec.model,
    width: Number(row.width),
    height: Number(row.height),
    params,
    named,
    supported,
    losses: supported ? [] : [`${spec.model} lens model is not supported`],
  }
}

export function cameraToWebsfmSensor(camera) {
  if (!camera?.supported) return null
  const p = camera.named
  const distortionModel = parseDistortionModelName(camera.model)
  const live = new Set(coeffsForModel(distortionModel))
  const coeff = (k) => (live.has(k) ? (p[k] ?? null) : null)
  return {
    externalId: camera.cameraId,
    label: `COLMAP Camera ${camera.cameraId}`,
    width: camera.width,
    height: camera.height,
    focal: p.fx ?? p.f ?? null,
    focalUnit: 'px',
    fx: p.fx ?? p.f ?? null,
    fy: p.fy ?? p.f ?? null,
    // COLMAP's pixel centres are at +½ (colmapModel.js COLMAP_PX).
    cx: p.cx == null ? null : fromColmapPx(p.cx),
    cy: p.cy == null ? null : fromColmapPx(p.cy),
    k1: coeff('k1'),
    k2: coeff('k2'),
    k3: coeff('k3'),
    k4: coeff('k4'),
    k5: coeff('k5'),
    k6: coeff('k6'),
    p1: coeff('p1'),
    p2: coeff('p2'),
    distortionModel,
    source: 'colmap',
  }
}

export function decodeColmapKeypoints(row) {
  const rows = Number(row.rows),
    cols = Number(row.cols)
  if (![2, 4, 6].includes(cols)) throw new Error(`image ${row.image_id} keypoints: unsupported ${cols}-column layout`)
  const values = typedBlob(row.data, Float32Array, rows * cols, `image ${row.image_id} keypoints`)
  const keypoints = new Array(rows)
  for (let i = 0; i < rows; i++) {
    const o = i * cols
    keypoints[i] = {
      x: fromColmapPx(values[o]),
      y: fromColmapPx(values[o + 1]),
      scale: cols === 4 ? values[o + 2] : 1,
      orientation: cols === 4 ? values[o + 3] : null,
      affine: cols === 6 ? [values[o + 2], values[o + 3], values[o + 4], values[o + 5]] : null,
      response: 0,
    }
  }
  return keypoints
}

export function decodeColmapDescriptors(row) {
  const rows = Number(row.rows),
    bytesPerRow = Number(row.cols)
  const bytes = bytesOf(row.data)
  if (bytes.byteLength !== rows * bytesPerRow) throw new Error(`image ${row.image_id} descriptors: invalid blob length`)
  if (bytesPerRow === 128) {
    // COLMAP's SIFT descriptors are RootSIFT × 512 as uint8: WebSfM's own stored
    // encoding (core/features/siftDescriptors.js), so the bytes are kept as they are.
    return { descriptors: bytes.slice(), descriptorType: 'sift-u8', descDim: 128, compatible: true }
  }
  if (bytesPerRow === 512) {
    const raw = typedBlob(bytes, Float32Array, rows * 128, `image ${row.image_id} ALIKED descriptors`)
    return { descriptors: raw.slice(), descriptorType: 'aliked-f32', descDim: 128, compatible: true }
  }
  return { descriptors: null, descriptorType: `unknown-${bytesPerRow}-bytes`, descDim: null, compatible: false }
}

export function decodeColmapMatches(row) {
  const rows = Number(row.rows),
    cols = Number(row.cols)
  if (cols !== 2) throw new Error(`pair ${row.pair_id}: matches must have two columns`)
  const raw = typedBlob(row.data, Uint32Array, rows * 2, `pair ${row.pair_id} matches`)
  const matches = new Array(rows)
  for (let i = 0; i < rows; i++) matches[i] = [raw[i * 2], raw[i * 2 + 1]]
  return matches
}

export function decodeColmapMatrix(blob, label = 'matrix') {
  if (blob == null) return null
  const a = typedBlob(blob, Float64Array, 9, label)
  return [
    [a[0], a[1], a[2]],
    [a[3], a[4], a[5]],
    [a[6], a[7], a[8]],
  ]
}

// ── writing ───────────────────────────────────────────────────────────────────────

function f64Blob(values) {
  const a = new Float64Array(values)
  return new Uint8Array(a.buffer)
}
function f32Blob(values) {
  const a = values instanceof Float32Array ? values : new Float32Array(values)
  return new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
}
// Matches arrive flat ([a0, b0, a1, b1, …] Uint32Array, the store's shape) or, from
// older callers, as [[a, b], …].
function u32Blob(pairs) {
  if (pairs instanceof Uint32Array) return new Uint8Array(pairs.buffer, pairs.byteOffset, pairs.byteLength)
  const a = new Uint32Array(pairs.length * 2)
  pairs.forEach(([x, y], i) => {
    a[i * 2] = x
    a[i * 2 + 1] = y
  })
  return new Uint8Array(a.buffer)
}
const matchRows = (pairs) => (pairs instanceof Uint32Array ? pairs.length / 2 : pairs.length)

/**
 * A COLMAP database.db from WebSfM's cameras, images, features and match pairs (Export ▸
 * SfM Project ▸ COLMAP database). `sqlite3` is the initialised `@sqlite.org/sqlite-wasm`
 * module, passed in so this stays pure: the worker passes its own, the interop check
 * Node's. Keypoints go in COLMAP's pixel convention, F and H converted to it; every pair
 * is a calibrated two-view geometry (config 2) with its matches as the inliers.
 * @param {object} sqlite3
 * @param {{ cameras: object[], images: object[], features: object[], pairs: object[] }} bundle
 * @returns {Uint8Array} the database file's bytes
 */
export function writeColmapDatabase(sqlite3, bundle) {
  const s = sqlite3
  const outDb = new s.oo1.DB(':memory:', 'c')
  try {
    outDb.exec(`
      PRAGMA foreign_keys=OFF;
      CREATE TABLE cameras(camera_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, model INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, params BLOB, prior_focal_length INTEGER NOT NULL);
      CREATE TABLE images(image_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL UNIQUE, camera_id INTEGER NOT NULL, prior_qw REAL, prior_qx REAL, prior_qy REAL, prior_qz REAL, prior_tx REAL, prior_ty REAL, prior_tz REAL);
      CREATE TABLE keypoints(image_id INTEGER PRIMARY KEY NOT NULL, rows INTEGER NOT NULL, cols INTEGER NOT NULL, data BLOB);
      CREATE TABLE descriptors(image_id INTEGER PRIMARY KEY NOT NULL, rows INTEGER NOT NULL, cols INTEGER NOT NULL, data BLOB);
      CREATE TABLE matches(pair_id INTEGER PRIMARY KEY NOT NULL, rows INTEGER NOT NULL, cols INTEGER NOT NULL, data BLOB);
      CREATE TABLE two_view_geometries(pair_id INTEGER PRIMARY KEY NOT NULL, rows INTEGER NOT NULL, cols INTEGER NOT NULL, data BLOB, config INTEGER NOT NULL, F BLOB, E BLOB, H BLOB, qvec BLOB, tvec BLOB);
    `)
    outDb.exec('BEGIN')
    for (const c of bundle.cameras)
      outDb.exec({
        sql: 'INSERT INTO cameras(camera_id,model,width,height,params,prior_focal_length) VALUES(?,?,?,?,?,1)',
        bind: [c.cameraId, 1, c.width, c.height, f64Blob(c.params)],
      })
    for (const im of bundle.images)
      outDb.exec({
        sql: 'INSERT INTO images(image_id,name,camera_id) VALUES(?,?,?)',
        bind: [im.imageId, im.name, im.cameraId],
      })
    for (const f of bundle.features) {
      // Typed keypoints arrive structured-cloned ({ data, rgb }); rewrap to read them.
      const kps = asKeypoints(f.keypoints)
      const xy = new Float32Array(kps.length * 2)
      for (let i = 0; i < kps.length; i++) {
        xy[i * 2] = toColmapPx(kps.x(i))
        xy[i * 2 + 1] = toColmapPx(kps.y(i))
      }
      outDb.exec({
        sql: 'INSERT INTO keypoints(image_id,rows,cols,data) VALUES(?,?,2,?)',
        bind: [f.imageId, kps.length, f32Blob(xy)],
      })
      if (f.descriptors)
        outDb.exec({
          sql: 'INSERT INTO descriptors(image_id,rows,cols,data) VALUES(?,?,128,?)',
          bind: [f.imageId, kps.length, f.descriptors],
        })
    }
    for (const p of bundle.pairs) {
      const pairId = p.pairId
      const data = u32Blob(p.matches)
      outDb.exec({
        sql: 'INSERT INTO matches(pair_id,rows,cols,data) VALUES(?,?,2,?)',
        bind: [pairId, matchRows(p.matches), data],
      })
      outDb.exec({
        sql: 'INSERT INTO two_view_geometries(pair_id,rows,cols,data,config,F,E,H) VALUES(?,?,2,?,2,?,?,?)',
        bind: [
          pairId,
          matchRows(p.matches),
          data,
          p.F ? f64Blob(fundamentalToColmapPx(p.F).flat()) : null,
          p.E ? f64Blob(p.E.flat()) : null,
          p.H ? f64Blob(homographyToColmapPx(p.H).flat()) : null,
        ],
      })
    }
    outDb.exec('COMMIT')
    return s.capi.sqlite3_js_db_export(outDb)
  } catch (err) {
    try {
      outDb.exec('ROLLBACK')
    } catch {
      /* no active transaction */
    }
    throw err
  } finally {
    outDb.close()
  }
}
