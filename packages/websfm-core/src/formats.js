// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/formats: the clouds, meshes and DEMs of the other entries as
// files, written by the app's own writers (core/products/exporters.js, core/io/las.js). Each
// comes as a Blob, or as a record of name → Blob where a format needs several files.
import { makeSampleMap } from '../../../src/core/sfm/displayFrame.js'
import { resampleRgbaMarked } from '../../../src/core/products/undistort.js'
import { solvedCamera } from './camera.js'
import { frameSize } from './filmFrame.js'
import {
  cloudToPlyParts,
  demToCog,
  meshExportShift,
  meshToGlbParts,
  meshToObjParts,
  meshToPlyParts,
  meshToStlParts,
  objMaterialLibrary,
  prepareCloudForExport,
  prepareMeshForExport,
} from '../../../src/core/products/exporters.js'
import { crsTagInfo } from '../../../src/core/products/geotiff.js'
import { cloudToLasParts } from '../../../src/core/io/las.js'
import { buildTransformsJson } from '../../../src/core/io/transforms.js'
import { deflateTile } from '../../../src/workers/deflateTile.js'

const blob = (parts, type = 'application/octet-stream') => new Blob([...parts], { type })

// A cloud as the writers take it, moved to the survey when there is one. The writers' own
// step (prepareCloudForExport) leaves the normals out; they turn with the model.
function worldCloud(cloud, georeference) {
  const { count, positions, colors, normals, classes, heightAboveGround } = cloud ?? {}
  if (!positions) throw new TypeError('This needs a point cloud: { count, positions, colors, normals }')
  const own = {
    count,
    pos: positions,
    col: colors ?? null,
    nrm: normals ?? null,
    attributes: { ...(classes && { classification: classes }), ...(heightAboveGround && { heightAboveGround }) },
  }
  if (!georeference) return own
  const world = prepareCloudForExport({ ...own, nrm: null }, { sim: georeference })
  if (!normals) return world
  const { R } = georeference
  const nrm = new Float32Array(3 * count)
  for (let i = 0; i < 3 * count; i += 3)
    for (let j = 0; j < 3; j++) nrm[i + j] = R[j][0] * normals[i] + R[j][1] * normals[i + 1] + R[j][2] * normals[i + 2]
  return { ...world, nrm }
}

function worldMesh(mesh, georeference) {
  if (!mesh?.positions || !mesh.indices) throw new TypeError('This needs a mesh: { positions, indices, colors }')
  const { positions, indices, colors, uvs } = mesh
  const own = {
    nVerts: positions.length / 3,
    count: indices.length / 3,
    pos: positions,
    idx: indices,
    col: colors ?? null,
    uv: uvs ?? null,
  }
  return prepareMeshForExport(own, { sim: georeference ?? null })
}

/** A cloud as a PLY file. */
export function cloudToPly(cloud, { georeference = null, binary = true } = {}) {
  return blob(cloudToPlyParts(worldCloud(cloud, georeference), { binary }))
}

/** A cloud as a LAS file (1.2), with its coordinate system and classes. */
export function cloudToLas(cloud, { georeference = null, epsg = georeference?.epsg ?? null } = {}) {
  return blob(cloudToLasParts(worldCloud(cloud, georeference), { crsCode: epsg }))
}

/** A mesh as a PLY file, without its texture. */
export function meshToPly(mesh, { georeference = null, binary = true } = {}) {
  return blob(meshToPlyParts(worldMesh(mesh, georeference), { binary }))
}

const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png' }

/** A mesh as the files of an OBJ: with a texture also its material and pictures. */
export function meshToObj(mesh, { georeference = null, name = 'mesh' } = {}) {
  const world = worldMesh(mesh, georeference)
  const { texture } = mesh
  if (!texture) return { [`${name}.obj`]: blob(meshToObjParts(world), 'model/obj') }
  const images = texture.pages.map(({ image }, k) => [`${name}-${k}.${EXTENSION[image.type]}`, image])
  return {
    [`${name}.obj`]: blob(
      meshToObjParts(world, { texture: { mtl: `${name}.mtl`, groups: texture.groups } }),
      'model/obj',
    ),
    [`${name}.mtl`]: blob([objMaterialLibrary(images.map(([file]) => file))], 'model/mtl'),
    ...Object.fromEntries(images),
  }
}

// STL and glTF hold 32-bit numbers, too coarse for a survey's coordinates: there the mesh is
// written around a point of its own, which the caller gets with the file.
const NO_SHIFT = [0, 0, 0]

/** A mesh as a binary STL. */
export function meshToStl(mesh, { georeference = null, origin } = {}) {
  const world = worldMesh(mesh, georeference)
  const shift = origin ?? meshExportShift(world)
  return { file: blob(meshToStlParts(world, { shift }), 'model/stl'), origin: shift ?? NO_SHIFT }
}

/** A mesh as a binary glTF, with its texture inside. */
export async function meshToGlb(mesh, { georeference = null, origin, yUp = true } = {}) {
  const world = worldMesh(mesh, georeference)
  const shift = origin ?? meshExportShift(world)
  const texture = mesh.texture && {
    pages: await Promise.all(
      mesh.texture.pages.map(async ({ image }) => ({
        bytes: new Uint8Array(await image.arrayBuffer()),
        type: image.type,
      })),
    ),
    groups: mesh.texture.groups,
  }
  return {
    file: blob(meshToGlbParts(world, { texture, origin: shift, yUp }), 'model/gltf-binary'),
    origin: shift ?? NO_SHIFT,
  }
}

/** A DEM as a Cloud-Optimized GeoTIFF. One built in blocks has its file already. */
export async function demToGeotiff(dem) {
  if (!dem?.heights) throw new TypeError('This needs a DEM: buildDem() makes one')
  if (dem.full) return dem.full.geotiff
  const parts = await demToCog(
    { ...dem, data: dem.heights },
    {
      crs: crsTagInfo(dem),
      deflate: async (bytes) => new Uint8Array(await (await deflateTile(bytes)).part.arrayBuffer()),
    },
  )
  return new Blob([parts], { type: 'image/tiff' })
}

// The lens as nerfstudio names its terms; its cameras have no others.
function transformsLens({ id, lens }) {
  const { model, b1: _b1, b2 = 0, ...terms } = lens ?? {}
  const allowed = model === 'fisheye' ? ['k1', 'k2', 'k3', 'k4'] : ['k1', 'k2', 'k3', 'p1', 'p2']
  const other = Object.keys(terms).find((k) => terms[k] && !allowed.includes(k))
  if (other || b2) throw new Error(`transforms.json has no lens like that of the camera "${id}" (${other ?? 'b2'})`)
  return Object.fromEntries(allowed.map((k) => [k, terms[k] ?? 0]))
}

/** The cameras as transforms.json, for the photos as they are (nerfstudio, 3D Gaussian Splatting). */
export function transformsJson(model) {
  const { cameras } = model
  const fisheye = cameras.filter((c) => c.lens?.model === 'fisheye').length
  if (fisheye && fisheye < cameras.length)
    throw new Error('transforms.json has one kind of lens: these are fisheye and other cameras together')
  const images = cameras.map((c) => ({ ...c, ...frameSize(c), K: { ...c.K, fx: c.K.fx + (c.lens?.b1 ?? 0) } }))
  const { frames } = buildTransformsJson({ images })
  return {
    camera_model: fisheye ? 'OPENCV_FISHEYE' : 'OPENCV',
    frames: frames.map((f, i) => {
      const { K, width, height } = images[i]
      // As core/io/transforms.js: a pixel's centre is at a half there.
      const pinhole = { fl_x: K.fx, fl_y: K.fy, cx: K.cx + 0.5, cy: K.cy + 0.5, w: width, h: height }
      return { file_path: f.file_path, transform_matrix: f.transform_matrix, ...pinhole, ...transformsLens(images[i]) }
    }),
  }
}

/**
 * A photo with the camera's lens taken out, the same size and with the same K; a film scan
 * laid straight in its film's frame, the size `frame` gives. What is off the photo is black.
 */
export function undistortPhoto(photo, camera, { keepLens = false } = {}) {
  const { data, width, height } = photo ?? {}
  if (!(width > 0 && height > 0) || !ArrayBuffer.isView(data) || data.byteLength !== 4 * width * height)
    throw new TypeError('undistortPhoto needs { data, width, height }: RGBA pixels, as ImageData holds them')
  if (width !== camera.width || height !== camera.height)
    throw new RangeError(`The photo is ${width} × ${height}, its camera ${camera.width} × ${camera.height}`)
  const size = frameSize(camera)
  const { K, dist, fiducial, refraction, rs } = solvedCamera(camera)
  const map = makeSampleMap({ K, fiducial, ...(keepLens ? {} : { dist, refraction, rs }) })
  if (!map) return { data: Uint8ClampedArray.from(data), width, height }
  const out = resampleRgbaMarked({ data, width, height }, map, size.width, size.height)
  for (let i = 0; i < (out.outside?.length ?? 0); i++) if (out.outside[i]) out.data.fill(0, 4 * i, 4 * i + 3)
  return { data: out.data, ...size }
}
