// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { crsWkt } from '../../core/crsRegistry.js'
import { toRaw } from 'vue'
import { isStreamed } from '../../core/lod/streamed.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import {
  exportCloudFile,
  exportMeshFile,
  exportPointTiles as workerExportPointTiles,
  exportMeshTiles as workerExportMeshTiles,
} from '../../workers/computeClient.js'
import { downloadBlob, pickSaveTarget } from '../../utils/download.js'
import { buildTransformsJson } from '../../core/io/transforms.js'
import {
  reconstructionToJson,
  prepareCloudForExport,
  prepareMeshForExport,
  meshToGlbParts,
} from '../../core/products/exporters.js'
import { partsToBlob } from '../../utils/blobParts.js'
import {
  cloudCentroid,
  ecefTransformFromProbes,
  cloudToGlbPoints,
  localBounds,
  buildTileset,
  boundingBox,
  tilesSubject,
  defaultTiling,
  singleTileFits,
} from '../../core/products/tiles3d.js'
import { exportOrigin, lasEpsg, dropForCurvature } from '../../core/lod/tiles3d.js'
import { gaussianRadius } from '../../core/products/localFrame.js'
import { heightShifter } from '../../core/verticalDatum.js'
import { EXPORT_DEFAULTS } from '../../core/defaults.user.js'
import { EXPORT_TUNING } from '../../core/tuning.js'
import { estimateExportBytes } from '../../core/io/exportSize.js'
import { ensureProjection, isGeographic, transformAsync, metresPerCrsUnit, linearCrsUnit } from '../../core/crs.js'
import { zipParts } from '../../utils/zip.js'
import { makeFrameModelResolver } from '../../core/sfm/displayFrame.js'
import { hasDistortion } from '../../core/sfm/distortion.js'
import { MAX_FLOAT64_XYZ_POINTS, tooManyPointsMessage } from '../../core/bufferLimit.js'
import { pluralize } from '../../core/textFormat.js'
import { defaultExportName, exportFileName } from '../../core/exportNames.js'
import { exportKeepMask } from '../../core/products/exportFilter.js'
import { selectPoints } from '../../core/products/cloudEdit.js'
import { e57CrsProblem } from '../../core/io/e57Crs.js'
import { msg, userError } from '../../core/i18n/msg.js'

// Above this, a dense cloud's export is written from its octree (doExportCloud).
const OCTREE_EXPORT_MIN_BYTES = 1 << 30

// Point cloud, mesh, model JSON and 3D Tiles exports, split out of useExports. A
// cloud is written in the frame THE resolver gives it (exportSimilarity): the CRS
// with a georeference, metric with scale bars only, raw SfM coordinates otherwise.
//
// Deps are useExports' injected refs and shared helpers.
export function createCloudExports({
  cloudFileBase,
  clouds,
  currentCrs,
  effectiveFrameSpec,
  exportSimilarity,
  images,
  log,
  mainSparseCloud,
  projectBase,
  saveJson,
  selectedCloud,
  sensors = null,
  summary = null,
}) {
  // The main sparse cloud (what downstream stages consume — MC), or the selected
  // cloud if it carries cameras. Shared by the two model exporters.
  function sparseCloud() {
    return mainSparseCloud.value ?? (selectedCloud.value?.cameras?.size ? selectedCloud.value : null)
  }

  // Point cloud (selected, else the first non-empty) → PLY / LAS / LAZ / XYZ, with an
  // optional georeference transform (the stored Horn fit → project CRS) and an
  // optional voxel downsample (cell in target-frame units, applied after georef).
  const cloudHasPoints = (c) => c && (c.kind === 'dense' ? c.count > 0 : c.points?.length > 0)
  // Normalize either cloud shape to flat Float64 positions + colours (the 3D Tiles
  // export's input; its glb is built on this thread).
  function toFlatCloud(src) {
    if (src && src.pos) {
      const count = src.count ?? src.pos.length / 3
      // One copy per attribute: a restored cloud's attributes are views into ONE
      // shared sidecar buffer, and a transfer list may not name a buffer twice.
      const attributes =
        src.attributes && Object.keys(src.attributes).length
          ? Object.fromEntries(Object.entries(src.attributes).map(([k, v]) => [k, v.slice(0, count)]))
          : null
      // The result is one Float64 xyz plane, so it holds at most the buffer wall's
      // worth of points (core/bufferLimit.js): refuse a larger cloud with the reason
      // rather than fail on the allocation.
      if (count > MAX_FLOAT64_XYZ_POINTS) throw new Error(tooManyPointsMessage('This cloud', count))
      // A cloud prepared relative to `origin` (flatAxes.js) is made absolute again.
      const pos = new Float64Array(src.pos.subarray(0, count * 3))
      if (src.origin) for (let i = 0; i < pos.length; i++) pos[i] += src.origin[i % 3]
      return {
        count,
        pos,
        col: src.col ? new Uint8Array(src.col.subarray(0, count * 3)) : null,
        ...(attributes ? { attributes } : {}),
      }
    }
    // A sparse cloud (SparsePoints): colourless points at the writers' 200 grey.
    const flat = src.flatCopy()
    return { ...flat, col: flat.col ?? new Uint8Array(flat.count * 3).fill(200) }
  }

  // A cloud as the flat shape the export worker takes, every array a COPY (the
  // worker call transfers them, and a detached store cloud would be far worse than
  // one extra buffer during an export the user asked for). Unlike toFlatCloud this
  // keeps everything a writer could emit — normals, attributes, the source array
  // types — so the file is byte-identical to writing the store cloud directly. A
  // sparse cloud gets a colour plane when it has colour (colourless points at the
  // writers' 200 grey); it has no normals.
  // Bytes a dense cloud's copy takes per point: positions, colours, normals, attributes.
  function denseBytesPerPoint(cloud) {
    let b = cloud.pos?.BYTES_PER_ELEMENT * 3 || 12
    if (cloud.col) b += cloud.col.BYTES_PER_ELEMENT * 3
    if (cloud.nrm) b += cloud.nrm.BYTES_PER_ELEMENT * 3
    for (const v of Object.values(cloud.attributes ?? {})) b += v.BYTES_PER_ELEMENT ?? 4
    return b
  }

  function exportCloudCopy(cloud) {
    if (cloud.kind === 'dense') {
      const n = cloud.count
      const attributes =
        cloud.attributes && Object.keys(cloud.attributes).length
          ? Object.fromEntries(Object.entries(cloud.attributes).map(([k, v]) => [k, v.slice(0, n)]))
          : null
      return {
        count: n,
        pos: cloud.pos.slice(0, n * 3),
        ...(cloud.col ? { col: cloud.col.slice(0, n * 3) } : {}),
        ...(cloud.nrm ? { nrm: cloud.nrm.slice(0, n * 3) } : {}),
        ...(attributes ? { attributes } : {}),
      }
    }
    return cloud.points.flatCopy()
  }

  function logExportFrame(what, frame) {
    if (frame.source === 'georef') log(`${what} export: georeferenced to ${frame.crs}`, 'info', 'Export')
    else if (frame.source === 'scalebars') {
      log(
        `${what} export: scaled to metres (×${frame.sim.scale.toPrecision(6)}) ` +
          'from the scale bars — metric coordinates, no CRS',
        'info',
        'Export',
      )
    } else if (frame.source === 'orientation') {
      log(`${what} export: in the oriented local frame (Orient model) — model units, no CRS`, 'info', 'Export')
    }
  }

  // Serialization (and the georeference / downsample before it) runs in the export
  // worker, which streams the file into a Blob — see workers/ops/export.js.
  // The cloud a cloud export writes: the sidebar's target, else the selected cloud,
  // else the first with points.
  const exportCloudOf = (target) =>
    target ?? (cloudHasPoints(selectedCloud.value) ? selectedCloud.value : clouds.value.find(cloudHasPoints))
  // The mesh a mesh export writes: the target, else the selected mesh, else the first.
  const exportMeshOf = (target) =>
    target ??
    (selectedCloud.value?.kind === 'mesh'
      ? selectedCloud.value
      : clouds.value.find((c) => c.kind === 'mesh' && c.count > 0))
  // The default name of a cloud or mesh export (its File name field shows it).
  function cloudExportBase(kind, target = null) {
    if (kind === 'mesh') {
      const mesh = exportMeshOf(target)
      return target && mesh ? cloudFileBase(mesh, target) : `${projectBase()}-mesh`
    }
    const cloud = exportCloudOf(target)
    return cloud ? cloudFileBase(cloud, target) : projectBase()
  }

  // Where the export goes: a large one asks for its file first (pickSaveTarget, before
  // any await), and a small one, or a browser without the dialog, downloads.
  // → { save(blob) } or null when the user cancelled.
  async function saveTarget(filename, estimate, mime) {
    const small = estimateExportBytes(estimate) < EXPORT_TUNING.savePickerMinMiB * 1024 ** 2
    const ext = filename.slice(filename.lastIndexOf('.'))
    const target = small
      ? { save: (blob) => downloadBlob(filename, blob) }
      : await pickSaveTarget(filename, [
          { description: `${ext.slice(1).toUpperCase()} file`, accept: { [mime]: [ext] } },
        ])
    if (!target) {
      log(`Export of ${filename} cancelled`, 'info', 'Export')
      return null
    }
    const t0 = performance.now()
    return {
      // The closing line of every cloud and mesh export.
      async save(blob) {
        await target.save(blob)
        const seconds = ((performance.now() - t0) / 1000).toFixed(1)
        log(`Exported "${filename}": ${(blob.size / 1e6).toFixed(1)} MB in ${seconds} s`, 'success', 'Export')
      },
    }
  }

  async function doExportCloud(
    { format, includeColor, applyGeoref, downsampleCell, fileName, excludeClasses = [], insideRegion = false },
    target = null,
  ) {
    const cloud = exportCloudOf(target)
    if (!cloud) return
    // Points: the classes left out, and the Region (in the model frame, so not for an
    // imported cloud, which keeps its own coordinates).
    const region = insideRegion && !cloud.imported ? useReconstructionStore().activeRegion() : null
    const filtering = excludeClasses.length > 0 || !!region
    const name = exportFileName(fileName, cloudFileBase(cloud, target))
    const ext =
      format === 'copc'
        ? 'copc.laz'
        : format === 'las14'
          ? 'las'
          : ['las', 'laz', 'xyz', 'e57'].includes(format)
            ? format
            : 'ply'
    const out = await saveTarget(
      `${name}.${ext}`,
      { kind: 'cloud', format, points: cloud.count },
      format === 'xyz' || format === 'ply-ascii' ? 'text/plain' : 'application/octet-stream',
    )
    if (!out) return
    // A streamed cloud (core/lod/streamed.js) is written from its octree, node by node,
    // in its own coordinates (an imported LAS's own quantisation and projection).
    // The Points filters apply node by node.
    const filter = filtering ? { excludeClasses: [...excludeClasses], region } : null
    if (isStreamed(cloud)) {
      if (applyGeoref || downsampleCell > 0) {
        log(
          `"${cloud.name}" is streamed, so it is written in its own coordinates` +
            `${downsampleCell > 0 ? ', without a downsample' : ''}`,
          'info',
          'Export',
        )
      }
      const { blob } = await useReconstructionStore().exportCloudLod(cloud, { format, color: includeColor, filter })
      await out.save(blob)
      return
    }
    // Attributes (a computed distance, imported intensity/classification) ride along:
    // PLY and LAS write them, LAZ its standard LAS fields only (see core/io/laz.js).
    const frame = applyGeoref ? await exportSimilarity() : { sim: null, unit: 'model', crs: null, source: null }
    logExportFrame('Cloud', frame)
    // NEVER attach a CRS merely because the coordinates are metric: only a real
    // georeference names one.
    const m = frame.source === 'georef' && frame.crs ? /EPSG:(\d+)/i.exec(frame.crs) : null
    const crsCode = m ? Number(m[1]) : null
    // The heights' datum, which LAS, LAZ, COPC and LAS 1.4 name beside the CRS.
    const vertical = crsCode
      ? { datum: frame.verticalDatum ?? null, unit: crsCode === 4326 ? 'm' : linearCrsUnit(frame.crs) }
      : null
    // The dialog refuses this already (Export ▸ E57 holds metres); a console or workflow run
    // is refused here.
    if (format === 'e57' && e57CrsProblem(crsCode)) throw userError(msg('export.cloud.e57Units'))
    const cell = downsampleCell > 0 ? downsampleCell : 0
    // The points the filters keep, found on the store's own arrays (a dense cloud) or on
    // the sparse model's small copy; the export then copies only those.
    const sparseCopy = cloud.kind === 'dense' ? null : exportCloudCopy(cloud)
    // A dense cloud that goes through its octree even whole (below) is filtered there,
    // node by node in the worker: no pass over every point here first.
    const octreeCapable = cloud.kind === 'dense' && ['las', 'las14', 'laz', 'e57'].includes(format) && !cell
    const octreeWhole = octreeCapable && cloud.count * denseBytesPerPoint(cloud) > OCTREE_EXPORT_MIN_BYTES
    // The points the filters keep, checked and logged (null without filters).
    const keepMask = () => {
      const m = exportKeepMask(
        sparseCopy ?? {
          count: cloud.count,
          pos: toRaw(cloud.pos),
          attributes: cloud.attributes ? toRaw(cloud.attributes) : undefined,
        },
        { excludeClasses, region },
      )
      const parts = []
      if (m.byClass) parts.push(`${m.byClass.toLocaleString('en')} by class (${excludeClasses.join(', ')})`)
      if (m.byRegion) parts.push(`${m.byRegion.toLocaleString('en')} outside the Region`)
      log(
        `"${cloud.name}": writing ${m.kept.toLocaleString('en')} of ${m.keep.length.toLocaleString('en')} points` +
          (parts.length ? `; left out ${parts.join(' and ')}` : ''),
        'info',
        'Export',
      )
      if (!m.kept) throw userError(msg('error.exportNoPoints'))
      return m
    }
    let mask = filtering && !octreeWhole ? keepMask() : null
    const written = mask ? mask.kept : cloud.count
    // A dense cloud too large to copy into one buffer for the export worker (a browser
    // refuses to post one over about 2 GB) is written from its octree, node by node, the
    // georeference applied as it goes, and the Points filters node by node. LAS, LAZ and
    // E57, without a downsample. Right after
    // Dense Cloud the octree is still being built in the background: the export waits for
    // that build (or starts it), since the copy below would fail.
    const octreeExport = octreeWhole || (octreeCapable && written * denseBytesPerPoint(cloud) > OCTREE_EXPORT_MIN_BYTES)
    if (octreeExport && !cloud.lod) {
      log(`"${cloud.name}": waiting for its octree, to write the file from it`, 'info', 'Export')
      await useReconstructionStore().buildCloudLod(cloud.id)
    }
    if (octreeExport && cloud.lod) {
      log(
        `"${cloud.name}": ${written.toLocaleString('en')} points are too many to copy at once, so they are ` +
          "written from the cloud's octree",
        'info',
        'Export',
      )
      const { blob, count } = await useReconstructionStore().exportCloudLod(cloud, {
        format,
        color: includeColor,
        sim: frame.sim,
        crsCode,
        geographic: crsCode === 4326,
        vertical,
        crsWkt: (format === 'e57' || format === 'las14') && crsCode ? await crsWkt(crsCode) : null,
        filter,
      })
      if (filter) {
        // Filtered in the octree: its count is what the filters kept.
        log(
          `"${cloud.name}": wrote ${count.toLocaleString('en')} of ${cloud.count.toLocaleString('en')} points ` +
            'after the Points filters',
          'info',
          'Export',
        )
        if (!count) throw userError(msg('error.exportNoPoints'))
      } else if (count !== written)
        log(
          `"${cloud.name}": the octree holds ${count.toLocaleString('en')} of the ` +
            `${written.toLocaleString('en')} points to write; the file has the octree's`,
          'warn',
          'Export',
        )
      await out.save(blob)
      return
    }
    // Meant for the octree but it is not there: the filters are applied to the copy.
    if (filtering && !mask) mask = keepMask()
    const copy = mask
      ? selectPoints(
          sparseCopy ?? {
            count: cloud.count,
            pos: toRaw(cloud.pos),
            ...(cloud.col ? { col: toRaw(cloud.col) } : {}),
            ...(cloud.nrm ? { nrm: toRaw(cloud.nrm) } : {}),
            ...(cloud.attributes && Object.keys(cloud.attributes).length
              ? { attributes: toRaw(cloud.attributes) }
              : {}),
          },
          mask.keep,
          mask.kept,
        )
      : (sparseCopy ?? exportCloudCopy(cloud))
    let color = includeColor
    // A sparse cloud whose FIRST point has no colour: the writers decide "has colour"
    // from that point in two places (XYZ, and the georeference / downsample pass)
    // and per point everywhere else. Keep both rules.
    if (cloud.kind !== 'dense' && copy.col && !cloud.points.hasColorAt(mask ? mask.keep.indexOf(1) : 0)) {
      if (frame.sim || cell) delete copy.col
      else if (format === 'xyz') color = false
    }
    const { blob } = await exportCloudFile(
      {
        cloud: copy,
        format,
        color,
        sim: frame.sim,
        cell,
        crsCode,
        vertical,
        // COPC, E57 and LAS 1.4 name their CRS in WKT: the EPSG catalog's where no template exists.
        crsWkt: ['copc', 'e57', 'las14'].includes(format) && crsCode ? await crsWkt(crsCode) : null,
        name: cloud.name,
        geographic: crsCode === 4326,
      },
      { onLog: (msg, l, c) => log(msg, l, c ?? 'Export') },
    )
    await out.save(blob)
  }

  // Mesh (screened Poisson) → PLY (faces) / GLB / OBJ / STL, in the export worker.
  // Uses the selected mesh cloud, else the first mesh cloud.
  async function doExportMesh(
    { format, includeColor, includeTexture = true, applyGeoref, fileName, meshTriangles = 0 },
    target = null,
  ) {
    const cloud = exportMeshOf(target)
    if (!cloud) return
    // Triangles: a mesh reduced for the file (core/products/meshDecimate.js), not in the
    // project. Its triangles are merged, so a texture cannot follow.
    const reduce = meshTriangles > 0 && meshTriangles < cloud.count ? Math.round(meshTriangles) : 0
    const textured = !reduce && includeTexture && !!(cloud.uv && cloud.texture)
    if (reduce && includeTexture && cloud.uv && cloud.texture)
      log(`"${cloud.name}": the reduced mesh is written without its texture, which cannot follow`, 'info', 'Export')
    // The worker's extension rule (workers/ops/export.js exportMesh): a textured OBJ is a
    // zip of the .obj, its .mtl and the atlas pages.
    const ext =
      format === 'obj' && textured && cloud.texture.pages?.length
        ? 'zip'
        : ['glb', 'obj', 'stl'].includes(format)
          ? format
          : 'ply'
    const base = exportFileName(fileName, cloudExportBase('mesh', target))
    const out = await saveTarget(
      `${base}.${ext}`,
      reduce
        ? { kind: 'mesh', format, vertices: Math.ceil(reduce / 2), triangles: reduce }
        : { kind: 'mesh', format, vertices: cloud.nVerts, triangles: cloud.count },
      { zip: 'application/zip', glb: 'model/gltf-binary', stl: 'model/stl' }[ext] ??
        (format === 'obj' || format === 'ply-ascii' ? 'text/plain' : 'application/octet-stream'),
    )
    if (!out) return
    const frame = applyGeoref ? await exportSimilarity() : { sim: null, unit: 'model', crs: null, source: null }
    logExportFrame('Mesh', frame)
    let mesh
    if (reduce) {
      const reduced = await useReconstructionStore().decimatedMesh(cloud, reduce)
      if (!reduced) throw new Error(`reducing "${cloud.name}" to ${reduce.toLocaleString('en')} triangles left none`)
      mesh = {
        nVerts: reduced.nVerts,
        count: reduced.count,
        pos: reduced.pos,
        idx: reduced.idx,
        ...(reduced.col ? { col: reduced.col } : {}),
      }
    } else
      mesh = {
        nVerts: cloud.nVerts,
        count: cloud.count,
        pos: cloud.pos.slice(),
        idx: cloud.idx.slice(),
        ...(cloud.col ? { col: cloud.col.slice() } : {}),
        ...(textured ? { uv: cloud.uv.slice() } : {}),
      }
    const texture = textured
      ? {
          data: cloud.texture.data.slice(),
          pages: cloud.texture.pages.map((p) => ({ ...p })),
          groups: cloud.texture.groups.map((g) => ({ ...g })),
        }
      : null
    const { blob } = await exportMeshFile(
      { mesh, format, color: includeColor, sim: frame.sim, texture, name: base },
      { onLog: (msg, l, c) => log(msg, l, c ?? 'Export') },
    )
    await out.save(blob)
  }

  // SfM cameras → websfm JSON (cameras + optional tracks), or a NeRF/3DGS
  // transforms.json (camera-to-world OpenGL poses + intrinsics). Both use the
  // sparse cloud; transforms.json needs each camera's loaded image (width/height).
  function doExportModel({ format, includeTracks, fileName }) {
    const cloud = sparseCloud()
    if (!cloud) return
    const name = exportFileName(fileName, defaultExportName('model', { format, base: projectBase() }))
    if (format === 'transforms') {
      const imgByUuid = new Map(images.value.map((im) => [im.uuid, im]))
      // transforms.json pairs each photo with a pinhole K. A lens with distortion, a
      // self-calibrated radial term or a film scan's fiducial frame means the photos
      // are NOT that pinhole image: the poses would be right and every pixel wrong.
      // Those projects get transforms.json from Export ▸ Undistorted images instead.
      const frameModel = makeFrameModelResolver({
        calibration: cloud.calibration ? toRaw(cloud.calibration) : null,
        summary: toRaw(summary?.value ?? null),
        sensors: sensors?.value ?? [],
      })
      let warped = 0
      const transformImages = [...cloud.cameras.entries()]
        .map(([uuid, cam]) => {
          const im = imgByUuid.get(uuid)
          if (!im || !cam.K || !im.meta?.width || !im.meta?.height) return null
          const f = frameModel(im)
          if (hasDistortion(f.dist) || f.selfCal || f.fiducial || f.filmMissing || f.refraction) warped++
          return { name: im.name, R: cam.R, t: cam.t, K: cam.K, width: im.meta.width, height: im.meta.height }
        })
        .filter(Boolean)
      if (!transformImages.length) return
      if (warped) {
        log(
          `transforms.json export: ${warped} of ${pluralize(transformImages.length, 'image')} ${warped === 1 ? 'is not a pinhole image' : 'are not pinhole images'} (lens ` +
            'distortion, self-calibrated radial terms, atmospheric refraction or a film scan), so their pixels would not ' +
            'match the cameras. ' +
            'Use Export ▸ Undistorted images, which writes the undistorted images with their own transforms.json.',
          'error',
          'Export',
        )
        return
      }
      saveJson(buildTransformsJson({ images: transformImages }), `${name}.json`)
      log(`transforms.json export: ${pluralize(transformImages.length, 'camera')}`, 'success', 'Export')
      return
    }
    const cams = [...cloud.cameras.entries()].map(([uuid, c]) => ({ uuid, R: c.R, t: c.t, K: c.K }))
    // The points are written one at a time from the cloud itself (a lazyArray), never
    // copied into a second per-point structure first.
    saveJson(reconstructionToJson(cams, cloud.points, currentCrs.value, { tracks: !!includeTracks }), `${name}.json`)
  }

  // Sparse model → COLMAP text model (cameras/images/points3D.txt) zipped into
  // one download. One PINHOLE camera per image. The exported K/R/t are in the
  // BA (pinhole) frame, so the 2D observations MUST be too: prefer the cloud's
  // view pixels (the BA-frame pixels the SfM run baked in — undistorted /
  // fiducial-canonical / self-cal-folded), and fall back to the store keypoints
  // only when they're absent (pure pinhole with no self-cal, where the two frames are
  // identical, or a legacy cloud persisted before they existed — which we warn
  // about, since a distorted/film/self-cal project would export inconsistently).
  // Only cameras with a matching loaded image + resolved K are exported (COLMAP
  // needs width/height/name). Output is in the local SfM frame.

  // ── Cesium 3D Tiles ─────────────────────────────────────────────────────────
  //
  // tileset.json + one .glb, or a hierarchy of tiles (level of detail): a cloud's
  // octree node by node (core/lod/tiles3d.js), a mesh split and decimated per level
  // (core/products/tiles3dMesh.js), both written in the compute worker. The placement
  // is shared: the tile transform maps local metres to ECEF, and it is *measured*
  // from probe points rather than assuming the project's grid axes are east/north.
  // That assumption is the usual shortcut and it fails precisely here — near the
  // poles a projected CRS's convergence approaches the longitude difference itself.
  //
  // The tile transform for a tile-local origin in the project CRS, or null (logged)
  // when the project has no georeference.
  // `datum`: the heights' vertical datum (the georeference's). A 3D tileset is in ECEF,
  // so its heights are ellipsoidal: a geoid height (EGM96, EGM2008) is converted with
  // the geoid separation at the origin, the same over a tileset's few kilometres to a
  // centimetre or so; a datum that does not convert is written as it is, with a warning.
  // `globe`: false for a viewer that places the tiles itself, so what would only shift them
  // on a globe goes unsaid.
  async function tileTransform(origin, crs, datum = 'unknown', globe = true) {
    if (!crs || crs === 'local') {
      if (globe)
        log(
          '3D Tiles: no georeference — the tileset has no place on the globe. ' +
            'Georeference the model first for a viewer to position it.',
          'warn',
          'Export',
        )
      return null
    }
    await ensureProjection(crs)
    const shift = datum !== 'ellipsoidal' ? await heightShifter(datum, 'ellipsoidal').catch(() => null) : null
    if (datum !== 'ellipsoidal' && !shift && globe)
      log(
        `3D Tiles: heights written as they are (${datum === 'unknown' ? 'an undeclared datum' : datum}), not converted ` +
          'to ellipsoidal: a globe viewer may show the tileset off by the geoid height (tens of metres)',
        'warn',
        'Export',
      )
    const [lon0, lat0] = await transformAsync([origin[0], origin[1]], crs, 'EPSG:4326')
    const n0 = shift ? shift(lon0, lat0) : 0
    // One project-CRS unit east and north of the origin. Both round-trip through
    // proj4, so the resulting basis carries the local rotation AND scale factor.
    const geo = async ([x, y, z]) => {
      const [lon, lat] = await transformAsync([x, y], crs, 'EPSG:4326')
      return { lon, lat, h: z * (metresPerCrsUnit(crs) ?? 1) + n0 }
    }
    return ecefTransformFromProbes({
      origin: await geo(origin),
      east: await geo([origin[0] + 1, origin[1], origin[2]]),
      north: await geo([origin[0], origin[1] + 1, origin[2]]),
      verticalMetresPerUnit: metresPerCrsUnit(crs) ?? 1,
    })
  }

  // The Gaussian radius at a tileset's origin, in CRS units, for the curvature drop the
  // tile transform's one affine leaves out (core/lod/tiles3d.js dropForCurvature); 0
  // without a CRS.
  async function tileCurvatureR(origin, crs) {
    if (!crs || crs === 'local') return 0
    try {
      await ensureProjection(crs)
      const [, lat] = await transformAsync([origin[0], origin[1]], crs, 'EPSG:4326')
      return gaussianRadius(lat) / (metresPerCrsUnit(crs) ?? 1)
    } catch {
      return 0
    }
  }

  // settings { includeColor, tiling: 'lod' | 'single' | null (by size, defaultTiling),
  // tileTriangles }. The subject is the dialog's Source (`target`), else tilesSubject's:
  // the selected mesh, else a cloud.
  async function doExportTiles3d(
    { includeColor = true, tiling = null, tileTriangles = EXPORT_DEFAULTS.tileTriangles, fileName } = {},
    target = null,
  ) {
    const subject = tilesSubject(target ?? selectedCloud.value, clouds.value)
    if (!subject) return
    const name = exportFileName(fileName, defaultExportName('tiles3d', { base: projectBase() }))
    const resolved = await effectiveFrameSpec?.()
    const g =
      resolved?.source === 'georef'
        ? { sim: resolved.frameSpec, crs: resolved.crs, verticalDatum: resolved.verticalDatum ?? 'unknown' }
        : null
    let mode = tiling ?? defaultTiling(subject)
    if (mode === 'single' && !singleTileFits(subject)) {
      log(
        `3D Tiles export: "${subject.cloud.name}" is ${
          subject.streamed ? 'streamed' : 'too large for one tile'
        } — writing a hierarchy of tiles (level of detail) instead`,
        'info',
        'Export',
      )
      mode = 'lod'
    }
    if (subject.kind === 'mesh') {
      // A mesh is the tile (with its photo texture when it has one), or a tree of them.
      return mode === 'lod'
        ? exportMeshTiles(subject.cloud, g, includeColor, tileTriangles, name)
        : exportMeshTile(subject.cloud, g, includeColor, name)
    }
    const cloud = subject.cloud
    if (mode === 'lod') return exportCloudTiles(cloud, g, includeColor, name)
    // One tile: its positions are one Float64 plane and one GLB buffer, so past the
    // browser's buffer wall it cannot be built (core/bufferLimit.js; singleTileFits).
    const points = subject.count
    if (points > MAX_FLOAT64_XYZ_POINTS) {
      log(
        `3D Tiles export: ${tooManyPointsMessage(`"${cloud.name}"`, points)} Export it with Tiling ▸ Level of detail.`,
        'error',
        'Export',
      )
      return
    }

    const raw =
      cloud.kind === 'dense' ? { count: cloud.count, pos: cloud.pos, col: cloud.col } : cloud.points.flatCopy()
    // Georeference first: a tileset is only placeable in the project CRS.
    const src = toFlatCloud(prepareCloudForExport(raw, { sim: g?.sim ?? null, cell: 0, onLog: log }))

    const origin = cloudCentroid(src)
    const crs = g?.crs ?? null
    const transform = await tileTransform(origin, crs, g?.verticalDatum)
    if (transform) dropForCurvature(src.pos, origin, await tileCurvatureR(origin, crs))

    const glb = cloudToGlbPoints(src, { origin, color: includeColor })
    const { min, max } = localBounds(src, origin)
    const tileset = buildTileset({
      transform,
      box: boundingBox(min, max),
      contentUri: 'content.glb',
    })
    const entries = [
      { name: 'tileset.json', data: JSON.stringify(tileset, null, 2) },
      { name: 'content.glb', data: glb },
    ]
    downloadBlob(`${name}.zip`, new Blob(await zipParts(entries), { type: 'application/zip' }))
    log(
      `3D Tiles export: ${src.count.toLocaleString('en')} points, ` +
        `${transform ? `placed in ${crs}` : 'local frame (unplaced)'}`,
      'success',
      'Export',
    )
  }

  // A cloud as a hierarchy of tiles, one per node of its level-of-detail octree. A
  // cloud with an octree (a streamed cloud, a big dense one) is read from its files,
  // node by node; any other is copied to the worker, which builds the octree there.
  // A streamed cloud is in its own coordinates, as its LAS/LAZ export: placed in the
  // CRS its file names, else the project's.
  async function exportCloudTiles(cloud, g, includeColor, name) {
    const made = await cloudTiles(cloud, g, { includeColor })
    if (!made) return
    const { res, where } = made
    downloadBlob(`${name}.zip`, res.blob)
    log(
      `3D Tiles export: "${cloud.name}", ${res.points.toLocaleString('en')} points in ${res.contentTiles.toLocaleString('en')} tiles ` +
        `(${res.levels} levels), ${where}`,
      'success',
      'Export',
    )
  }

  // → { res: the worker's answer, where: its place in words, metric }, or null (logged).
  // `prefix`: the folder of the zip its files go under (Export ▸ Web Page).
  async function cloudTiles(cloud, g, { includeColor = true, prefix = '', globe = true, onProgress } = {}) {
    const store = useReconstructionStore()
    const streamed = isStreamed(cloud)
    let sim = g?.sim ?? null,
      crs = g?.crs ?? null
    if (streamed) {
      const epsg = lasEpsg(cloud.lod)
      sim = null
      crs = epsg ? `EPSG:${epsg}` : currentCrs.value && currentCrs.value !== 'local' ? currentCrs.value : null
      const b = cloud.lod?.bounds
      const outOfDegrees =
        b &&
        (Math.abs(b.min[0]) > 360 || Math.abs(b.max[0]) > 360 || Math.abs(b.min[1]) > 90 || Math.abs(b.max[1]) > 90)
      if (!epsg && crs && isGeographic(crs) && outOfDegrees) {
        log(
          `3D Tiles export: "${cloud.name}" carries no CRS and its coordinates are not geographic degrees — writing in its own frame`,
          'info',
          'Export',
        )
        crs = null
      } else {
        log(
          `3D Tiles export: "${cloud.name}" is streamed, so it is written in its own coordinates` +
            `${crs ? `, placed as ${crs}${epsg ? ' (from the file)' : ' (the project CRS)'}` : ''}`,
          'info',
          'Export',
        )
      }
    }
    const plain = (s) => (s ? JSON.parse(JSON.stringify(s)) : null)
    let input
    if (cloud.lod && (streamed || cloud.lod.points === cloud.count)) {
      input = { bounds: cloud.lod.bounds }
    } else {
      const raw =
        cloud.kind === 'dense'
          ? { count: cloud.count, pos: cloud.pos, col: cloud.col, attributes: cloud.attributes }
          : cloud.points.flatCopy()
      if ((raw.count ?? raw.pos.length / 3) > MAX_FLOAT64_XYZ_POINTS) {
        log(
          `3D Tiles export: ${tooManyPointsMessage(`"${cloud.name}"`, raw.count)} Its level-of-detail octree is not built yet: ` +
            'save the project and wait for it, then export again.',
          'error',
          'Export',
        )
        return null
      }
      const flat = toFlatCloud(raw)
      input = { cloud: flat, bounds: localBounds(flat) }
    }
    const origin = exportOrigin(input.bounds, sim)
    const transform = await placement(origin, crs, streamed ? 'unknown' : g?.verticalDatum, globe)
    const curvatureR = transform ? await tileCurvatureR(origin, crs) : 0
    const opts = { sim: plain(sim), origin, transform, curvatureR, color: includeColor, prefix }
    const res = input.cloud
      ? await workerExportPointTiles(
          { cloud: input.cloud, ...opts },
          {
            onLog: (m, l, c) => log(m, l, c ?? 'Export'),
            onProgress,
            transfer: [
              input.cloud.pos.buffer,
              ...(input.cloud.col ? [input.cloud.col.buffer] : []),
              ...Object.values(input.cloud.attributes ?? {}).map((a) => a.buffer),
            ],
          },
        )
      : await store.exportCloudTiles(cloud, opts, onProgress)
    return { res, where: transform ? `placed in ${crs}` : 'local frame (unplaced)', placed: !!transform }
  }

  // A mesh as a hierarchy of tiles: split in space, decimated per level, the leaves
  // the mesh itself (textured: with its texture).
  async function exportMeshTiles(cloud, g, includeColor, tileTriangles, name) {
    const { res, where } = await meshTiles(cloud, g, { includeColor, tileTriangles })
    downloadBlob(`${name}.zip`, res.blob)
    log(
      `3D Tiles export: mesh "${cloud.name}", ${cloud.count.toLocaleString('en')} triangles in ${res.tiles.toLocaleString('en')} tiles ` +
        `(${res.levels} levels${res.textured ? ', textured leaves' : ''}), ${where}`,
      'success',
      'Export',
    )
  }

  // As cloudTiles, of a mesh. `maxTexture`: the longest side of a texture page, px (0: as
  // it is).
  async function meshTiles(
    cloud,
    g,
    {
      includeColor = true,
      tileTriangles = EXPORT_DEFAULTS.tileTriangles,
      maxTexture = 0,
      prefix = '',
      globe = true,
      onProgress,
    } = {},
  ) {
    const textured = !!(cloud.uv && cloud.texture)
    const crs = g?.crs ?? null
    const vertices = { count: cloud.nVerts, pos: cloud.pos }
    const origin = exportOrigin(localBounds(vertices), g?.sim ?? null)
    const transform = await placement(origin, crs, g?.verticalDatum, globe)
    const curvatureR = transform ? await tileCurvatureR(origin, crs) : 0
    const mesh = {
      nVerts: cloud.nVerts,
      count: cloud.count,
      pos: Float64Array.from(cloud.pos.subarray(0, 3 * cloud.nVerts)),
      idx: cloud.idx.slice(),
      ...(cloud.col ? { col: cloud.col.slice() } : {}),
      ...(textured ? { uv: cloud.uv.slice() } : {}),
    }
    const texture = textured
      ? {
          data: cloud.texture.data.slice(),
          pages: cloud.texture.pages.map((p) => ({ ...p })),
          groups: cloud.texture.groups.map((x) => ({ ...x })),
        }
      : null
    const res = await workerExportMeshTiles(
      {
        mesh,
        texture,
        sim: g?.sim ? JSON.parse(JSON.stringify(g.sim)) : null,
        origin,
        transform,
        curvatureR,
        color: includeColor,
        tileTriangles,
        maxTexture,
        prefix,
      },
      {
        onLog: (m, l, c) => log(m, l, c ?? 'Export'),
        onProgress,
        transfer: [
          mesh.pos.buffer,
          mesh.idx.buffer,
          ...(mesh.col ? [mesh.col.buffer] : []),
          ...(mesh.uv ? [mesh.uv.buffer] : []),
          ...(texture ? [texture.data.buffer] : []),
        ],
      },
    )
    return { res, where: transform ? `placed in ${crs}` : 'local frame (unplaced)', placed: !!transform }
  }

  // The tile transform, or null when there is no CRS or it cannot be loaded (logged).
  async function placement(origin, crs, datum, globe) {
    try {
      return await tileTransform(origin, crs, datum, globe)
    } catch (err) {
      log(
        `3D Tiles: ${crs} could not be loaded (${err?.message ?? err}) — the tileset has no place on the globe`,
        'warn',
        'Export',
      )
      return null
    }
  }

  // A mesh as the tile: tile-local, Y-up GLB triangles (textured: its atlas pages
  // embedded, unlit), placed like a cloud tile.
  async function exportMeshTile(cloud, g, includeColor, name) {
    const textured = !!(cloud.uv && cloud.texture)
    const mesh = prepareMeshForExport(
      {
        nVerts: cloud.nVerts,
        count: cloud.count,
        pos: cloud.pos,
        idx: cloud.idx,
        col: cloud.col ?? null,
        uv: cloud.uv ?? null,
      },
      { sim: g?.sim ?? null },
    )
    const origin = cloudCentroid({ count: mesh.nVerts, pos: mesh.pos })
    const crs = g?.crs ?? null
    const transform = await tileTransform(origin, crs, g?.verticalDatum)
    // A copy: without a georeference the prepared mesh may share the live one's positions.
    if (transform) mesh.pos = dropForCurvature(Float64Array.from(mesh.pos), origin, await tileCurvatureR(origin, crs))
    const vertices = { count: mesh.nVerts, pos: mesh.pos }
    const texture = textured
      ? {
          pages: cloud.texture.pages.map((p) => ({
            type: p.type,
            bytes: cloud.texture.data.subarray(p.offset, p.offset + p.length),
          })),
          groups: cloud.texture.groups,
        }
      : null
    const glb = partsToBlob(
      meshToGlbParts(mesh, { color: includeColor, texture, origin, yUp: true }),
      'model/gltf-binary',
    )
    const { min, max } = localBounds(vertices, origin)
    const tileset = buildTileset({ transform, box: boundingBox(min, max), contentUri: 'content.glb' })
    const entries = [
      { name: 'tileset.json', data: JSON.stringify(tileset, null, 2) },
      { name: 'content.glb', data: glb },
    ]
    downloadBlob(`${name}.zip`, new Blob(await zipParts(entries), { type: 'application/zip' }))
    log(
      `3D Tiles export: mesh "${cloud.name}", ${cloud.count.toLocaleString('en')} triangles` +
        `${textured ? `, ${texture.pages.length} texture page${texture.pages.length === 1 ? '' : 's'}` : ''}, ` +
        `${transform ? `placed in ${crs}` : 'local frame (unplaced)'}`,
      'success',
      'Export',
    )
  }

  return {
    sparseCloud,
    toFlatCloud,
    exportCloudCopy,
    logExportFrame,
    doExportCloud,
    doExportMesh,
    doExportModel,
    doExportTiles3d,
    cloudTiles,
    meshTiles,
    cloudExportBase,
    cloudHasPoints,
  }
}
