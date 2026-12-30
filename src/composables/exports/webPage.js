// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Export ▸ Web Page: the orthophoto, the DEM, an optional comparison raster (with a swipe
// bar and DEM of difference), visible vector layers and 3D models as one .zip with a small
// viewer, to unpack on any static web host (core/products/sharePage.js says what is in it).
import { exportWebTiles as workerWebTiles, cancelRun } from '../../workers/computeClient.js'
import { downloadBlob } from '../../utils/download.js'
import { joinZips, zipParts } from '../../utils/zip.js'
import { deflateBytes } from '../../utils/deflate.js'
import { ensureProjection, heightUnitFactor, isGeographic, linearCrsUnit, transform, xTurn } from '../../core/crs.js'
import { cutFeatures } from '../../core/io/antimeridian.js'
import { polygonSetToGeoJson } from '../../core/io/geojson.js'
import { demToCog } from '../../core/products/exporters.js'
import { demRenderOptions } from '../../core/products/productStyle.js'
import { shareConfig, sharePageHtml, shareTiles } from '../../core/products/sharePage.js'
import { rasterUnits } from '../../core/products/rasterUnits.js'
import { vectorKind } from '../../core/products/vectorLayers.js'
import { datumLabel } from '../../core/verticalDatum.js'
import { defaultExportName, exportFileName } from '../../core/exportNames.js'
import { SHARE_PAGE_TUNING } from '../../core/tuning.js'
import { WEB_PAGE_DEFAULTS } from '../../core/defaults.user.js'
import { formatBytes } from '../../core/formatBytes.js'
import { pluralize } from '../../core/textFormat.js'
import { msg, userError } from '../../core/i18n/msg.js'
import { metresPerCell, rasterFootprint, tileSourceCrs } from './rasterFootprint.js'

/** The viewer's files, { path: text }, from the running app. */
async function viewerFiles() {
  const res = await fetch(`${import.meta.env.BASE_URL}share-viewer.json`)
  if (!res.ok) throw userError(msg('webPage.error.viewer', { status: res.status }))
  return (await res.json()).files
}

/** The box around both; over the 180° meridian the second is counted on the first's side. */
export function joinBoxes(a, b) {
  if (!a || !b) return a ?? b
  const turn = 360 * Math.round((a[0] + a[2] - b[0] - b[2]) / 720)
  return [Math.min(a[0], b[0] + turn), Math.min(a[1], b[1]), Math.max(a[2], b[2] + turn), Math.max(a[3], b[3])]
}

/**
 * Overlap of two degree boxes (`b` shifted by ±360° next to `a`), or null when disjoint.
 */
export function overlapBox(a, b) {
  if (!a || !b) return null
  const turn = 360 * Math.round((a[0] + a[2] - b[0] - b[2]) / 720)
  const w = Math.max(a[0], b[0] + turn),
    s = Math.max(a[1], b[1]),
    e = Math.min(a[2], b[2] + turn),
    n = Math.min(a[3], b[3])
  return w < e && s < n ? [w, s, e, n] : null
}

/**
 * Bound an external reference raster's tiled area to the primary site (+ 25 % margin) when
 * they overlap, so a regional reference tile does not write tens of thousands of tiles far
 * from the project. Disjoint areas keep `compareBbox` whole.
 */
export function clipCompareBox(primaryBbox, compareBbox, pad = 0.25) {
  if (!primaryBbox || !compareBbox) return compareBbox ?? primaryBbox
  const dx = (primaryBbox[2] - primaryBbox[0]) * pad
  const dy = (primaryBbox[3] - primaryBbox[1]) * pad
  const padded = [
    primaryBbox[0] - dx,
    Math.max(-85.051128, primaryBbox[1] - dy),
    primaryBbox[2] + dx,
    Math.min(85.051128, primaryBbox[3] + dy),
  ]
  return overlapBox(padded, compareBbox) ?? compareBbox
}

// Geometry descriptor for both computed products and external reference rasters.
export function shareRasterGeo(raster) {
  if (raster.geoTransform) {
    const gt = raster.geoTransform
    const gsd = Math.min(Math.abs(gt.scaleX), Math.abs(gt.scaleY))
    return {
      width: raster.width,
      height: raster.height,
      gsd,
      originX: gt.originX,
      originY: gt.originY,
      scaleX: gt.scaleX,
      scaleY: gt.scaleY,
    }
  }
  const full = raster.kind === 'dem' && raster.cog && raster.fullWidth
  return {
    width: full ? raster.fullWidth : raster.width,
    height: full ? raster.fullHeight : raster.height,
    gsd: full ? raster.fullGsd : raster.gsd,
    originX: raster.originX,
    originY: raster.originY,
  }
}

// Deps are useExports' injected refs and helpers, and the parts other exports make.
export function createWebPageExport({
  cloudTiles,
  crsInfo,
  effectiveFrameSpec,
  estimatedPoses,
  exportSimilarity,
  externalRaster = null,
  log,
  meshTiles,
  progress,
  projectBase,
  projectCrs = () => null,
}) {
  const onLog = (m, l, c) => log(m, l, c ?? 'Export')

  // Prepare file / plane and metadata for either a computed product or an external raster.
  async function resolveRasterInput(raster) {
    const info = crsInfo(raster)
    const dem = raster.kind === 'dem'
    const geo = shareRasterGeo(raster)
    if (raster.external) {
      if (!externalRaster) throw userError(msg('webPage.error.nothing'))
      const ext = await externalRaster(raster)
      if (!ext?.file && !ext?.plane) throw userError(msg('webPage.error.compare', { name: raster.name }))
      const vScale = dem ? heightUnitFactor(raster.heightUnit, info.crs) : 1
      const vOffset = dem && Number.isFinite(raster.vOffset) ? raster.vOffset : 0
      const zMin = Number.isFinite(raster.zMin) ? raster.zMin * vScale + vOffset : 0
      const zMax = Number.isFinite(raster.zMax) ? raster.zMax * vScale + vOffset : 1
      return {
        info,
        dem,
        geo: ext.geo ?? geo,
        file: ext.file ?? null,
        plane: ext.plane ?? null,
        nodata: raster.nodata ?? null,
        vScale,
        vOffset,
        zMin,
        zMax,
        style: dem ? demRenderOptions(raster.style, { zMin, zMax }) : null,
        unit: 'm',
      }
    }
    const full = dem && raster.cog
    let plane = null
    if (dem && !full && raster.data) {
      plane = Float32Array.from(raster.data)
      if (raster.mask) for (let i = 0; i < plane.length; i++) if (!raster.mask[i]) plane[i] = NaN
    }
    const unit = isGeographic(info.crs) ? 'm' : rasterUnits(raster).vertical
    return {
      info,
      dem,
      geo,
      file: raster.cog ?? null,
      plane,
      nodata: null,
      vScale: 1,
      vOffset: 0,
      zMin: raster.zMin,
      zMax: raster.zMax,
      style: dem ? demRenderOptions(raster.style, raster) : null,
      unit,
    }
  }

  // A product's or comparison raster's tiles under `<prefix>/`.
  async function rasterPart(prefix, raster, { zoomsLess, clipTo = null, onProgress }) {
    const src = await resolveRasterInput(raster)
    const rawBox = await rasterFootprint(src.geo, src.info.crs)
    const bbox = clipTo ? clipCompareBox(clipTo, rawBox.bbox) : rawBox.bbox
    const zooms = shareTiles({ bbox, gsd: rawBox.gsd }, zoomsLess)
    log(
      `Web page: ${src.dem ? 'DEM' : 'orthophoto'} "${raster.name}" as map tiles (${prefix}), zoom ${zooms.minZoom}–${zooms.maxZoom} ` +
        `(${zooms.cell.toPrecision(2)} m per pixel; source ${rawBox.gsd.toPrecision(2)} m)`,
      'info',
      'Export',
    )
    const res = await workerWebTiles(
      {
        file: src.file,
        geo: src.geo,
        from: tileSourceCrs(src.info.crs),
        bbox,
        minZoom: zooms.minZoom,
        maxZoom: zooms.maxZoom,
        renderZoom: zooms.renderZoom,
        tileFormat: 'auto',
        quality: SHARE_PAGE_TUNING.tileQuality,
        container: 'xyz',
        prefix: `${prefix}/`,
        dem: src.dem
          ? {
              style: src.style,
              zMin: src.zMin,
              zMax: src.zMax,
              gsd: isGeographic(src.info.crs) ? src.geo.gsd * metresPerCell(src.info.crs) : src.geo.gsd,
              plane: src.plane,
              nodata: src.nodata,
              vScale: src.vScale,
              vOffset: src.vOffset,
              side: SHARE_PAGE_TUNING.heightGridSide,
            }
          : null,
      },
      { onLog, onProgress, transfer: src.plane ? [src.plane.buffer] : [] },
    )
    const layer = {
      name: raster.name,
      kind: src.dem ? 'dem' : 'ortho',
      bbox,
      url: `${prefix}/{z}/{x}/{y}.${res.ext}`,
      minZoom: res.minZoom,
      maxZoom: res.maxZoom,
      cell: zooms.cell,
    }
    if (src.dem) {
      const datum = raster.verticalDatum
      Object.assign(layer, {
        unit: src.unit,
        min: src.style.min,
        max: src.style.max,
        ramp: src.style.ramp,
        ...(datum && datum !== 'unknown' ? { datum: datum === 'ellipsoidal' ? datum : datumLabel(datum) } : {}),
      })
    }
    return { blob: res.blob, bbox, gsd: rawBox.gsd, layer, heights: res.heights, files: res.tiles }
  }

  // DEM of difference tiles (`primaryDem − compareDem`) under `dod/`.
  async function dodPart(primaryDem, compareDem, { zoomsLess, onProgress }) {
    const [srcA, srcB] = await Promise.all([resolveRasterInput(primaryDem), resolveRasterInput(compareDem)])
    const [boxA, boxB] = await Promise.all([
      rasterFootprint(srcA.geo, srcA.info.crs),
      rasterFootprint(srcB.geo, srcB.info.crs),
    ])
    const bbox = overlapBox(boxA.bbox, boxB.bbox)
    if (!bbox) {
      log('Web page: DEM of difference left out — the two DEMs do not overlap', 'warn', 'Export')
      return null
    }
    const gsd = Math.max(boxA.gsd, boxB.gsd)
    const zooms = shareTiles({ bbox, gsd }, zoomsLess)
    // Scale both DEMs to metres when possible so the difference is in one unit.
    const toM = (info) => (isGeographic(info.crs) ? 1 : heightUnitFactor('crs', info.crs))
    const scaleA = srcA.vScale * toM(srcA.info)
    const scaleB = srcB.vScale * toM(srcB.info)
    const transfers = [srcA.plane?.buffer, srcB.plane?.buffer].filter(Boolean)
    const res = await workerWebTiles(
      {
        file: srcA.file,
        geo: srcA.geo,
        from: tileSourceCrs(srcA.info.crs),
        bbox,
        minZoom: zooms.minZoom,
        maxZoom: zooms.maxZoom,
        renderZoom: zooms.renderZoom,
        tileFormat: 'auto',
        quality: SHARE_PAGE_TUNING.tileQuality,
        container: 'xyz',
        prefix: 'dod/',
        dem: {
          style: { ramp: 'rdbu', min: -1, max: 1 },
          zMin: 0,
          zMax: 0,
          gsd,
          plane: srcA.plane,
          nodata: srcA.nodata,
          vScale: scaleA,
          vOffset: srcA.vOffset * toM(srcA.info),
          side: SHARE_PAGE_TUNING.heightGridSide,
          diff: {
            file: srcB.file,
            plane: srcB.plane,
            geo: srcB.geo,
            from: tileSourceCrs(srcB.info.crs),
            nodata: srcB.nodata,
            vScale: scaleB,
            vOffset: srcB.vOffset * toM(srcB.info),
          },
        },
      },
      { onLog, onProgress, transfer: transfers },
    )
    const limit = res.range ?? 1
    log(
      `Web page: DEM of difference ("${primaryDem.name}" − "${compareDem.name}"), ±${limit} m, zoom ${res.minZoom}–${res.maxZoom}`,
      'info',
      'Export',
    )
    return {
      blob: res.blob,
      bbox,
      layer: {
        bbox,
        url: `dod/{z}/{x}/{y}.${res.ext}`,
        minZoom: res.minZoom,
        maxZoom: res.maxZoom,
        cell: zooms.cell,
        unit: 'm',
        min: -limit,
        max: limit,
        ramp: 'rdbu',
        ...(res.heights ? { heights: { url: 'dod/heights.bin', ...res.heights } } : {}),
      },
    }
  }

  // Visible map vector layers reprojected to WGS 84 degrees for the shared map.
  async function buildVectorData(vectorSets) {
    const crs = projectCrs()
    if (!crs || crs === 'local' || !vectorSets?.length) return null
    await ensureProjection(crs)
    const toLonLat = crs === 'EPSG:4326' ? null : (c) => transform([c[0], c[1]], crs, 'EPSG:4326')
    const turn = xTurn('EPSG:4326')
    const sets = []
    for (const set of vectorSets) {
      const fc = cutFeatures(polygonSetToGeoJson(set, { crs: null, reproject: toLonLat }), turn)
      if (fc.features?.length)
        sets.push({
          id: set.id,
          name: set.name,
          kind: vectorKind(set),
          features: fc.features,
        })
    }
    return sets.length ? { sets } : null
  }

  // Where the photos were taken, [lon, lat], from the georeferenced sparse model.
  async function cameraPositions() {
    const { poses, frame } = await estimatedPoses(true)
    if (frame.source !== 'georef' || !frame.crs || frame.crs === 'local') return null
    await ensureProjection(frame.crs)
    return poses.map((p) => transform([p.x, p.y], frame.crs, 'EPSG:4326'))
  }

  // The GeoTIFF of a product as a visitor downloads it: the stored one, or a DEM's plane.
  async function rasterFile(kind, product) {
    if (product.cog) return product.cog
    const info = crsInfo(product)
    const vertical = {
      datum: product.verticalDatum ?? null,
      unit: isGeographic(info.crs) ? 'm' : linearCrsUnit(info.crs),
    }
    const tif = await demToCog(product, { crs: info, nodata: -9999, deflate: deflateBytes, vertical })
    return tif instanceof Blob ? tif : new Blob([tif], { type: 'image/tiff' })
  }

  // settings: the dialog's (WEB_PAGE_DEFAULTS and its texts); what: { ortho, dem, compare,
  // vectorSets, mesh, cloud }, each the product to show or null.
  async function doExportWebPage(
    settings,
    { ortho = null, dem = null, compare = null, vectorSets = [], mesh = null, cloud = null },
  ) {
    const s = { ...WEB_PAGE_DEFAULTS, ...settings }
    const onMap = (p) => (p && crsInfo(p).crs ? p : null)
    const primaryOrtho = onMap(ortho)
    const primaryDem = onMap(dem)
    const compareMap = onMap(compare)
    const wantDod = !!(s.dod && primaryDem && compareMap?.kind === 'dem')
    const jobs = []
    const t0 = performance.now()
    const title = msg('progress.title.webPage')
    // Cancel ends the workers' jobs, which reject below.
    if (progress.open(title, 0, () => cancelRun(), { source: 'Export' }) === false) return
    let ok = false
    try {
      const shares = []
      // Each part runs on a worker of its own, all at once; the bar shows their mean.
      const part = (run) => {
        const k = shares.push(0) - 1
        jobs.push(
          run((done, total, label, fraction) => {
            shares[k] = fraction ?? done / Math.max(1, total)
            const mean = shares.reduce((a, b) => a + b, 0) / shares.length
            progress.report(Math.round(mean * 100), 100, label, mean)
          }),
        )
      }

      // Compute primary bbox first when clipping an external comparison raster to the site.
      let primaryClip = null
      if (compareMap?.external && (primaryOrtho || primaryDem)) {
        const boxes = await Promise.all(
          [primaryOrtho, primaryDem].filter(Boolean).map((p) => rasterFootprint(shareRasterGeo(p), crsInfo(p).crs)),
        )
        primaryClip = boxes.reduce((acc, b) => joinBoxes(acc, b.bbox), null)
      }

      const parts = {}
      for (const [kind, product] of [
        ['ortho', primaryOrtho],
        ['dem', primaryDem],
      ])
        if (product)
          part(async (onProgress) => {
            parts[kind] = await rasterPart(kind, product, { zoomsLess: s.zoomsLess, onProgress })
          })
      if (compareMap)
        part(async (onProgress) => {
          parts.compare = await rasterPart('compare', compareMap, {
            zoomsLess: s.zoomsLess,
            clipTo: primaryClip,
            onProgress,
          })
        })
      if (wantDod)
        part(async (onProgress) => {
          parts.dod = await dodPart(primaryDem, compareMap, { zoomsLess: s.zoomsLess, onProgress })
        })

      const resolved = await effectiveFrameSpec?.()
      const local = resolved?.source === 'georef' ? null : await exportSimilarity()
      const g = local
        ? { sim: local.sim, crs: null }
        : { sim: resolved.frameSpec, crs: resolved.crs, verticalDatum: resolved.verticalDatum ?? 'unknown' }
      const models = {}
      for (const [kind, item, make] of [
        ['mesh', mesh, (o) => meshTiles(mesh, g, { ...o, maxTexture: s.textureSide })],
        ['cloud', cloud, (o) => cloudTiles(cloud, g, o)],
      ])
        if (item)
          part(async (onProgress) => {
            const made = await make({ prefix: `${kind}/`, globe: false, onProgress })
            if (!made) throw userError(msg('webPage.error.cloud', { name: item.name }))
            models[kind] = {
              blob: made.res.blob,
              // On the globe a tileset is in metres, whatever the CRS's unit.
              entry: { kind, url: `${kind}/tileset.json`, metric: made.placed || local?.unit === 'm' },
            }
          })
      if (!jobs.length) throw userError(msg('webPage.error.nothing'))
      log(
        `Web page: ${pluralize(jobs.length, 'part')} on ${pluralize(jobs.length, 'worker')} ` +
          `(finest zooms left out: ${s.zoomsLess}; textures up to ${s.textureSide || 'their own'} px; ` +
          `compare ${compareMap ? `"${compareMap.name}"${wantDod ? ' + DoD' : ''}` : 'off'}, ` +
          `vectors ${s.vectors ? 'on' : 'off'}, downloads ${s.downloads ? 'on' : 'off'}, ` +
          `camera positions ${s.cameras ? 'on' : 'off'}, background map ${s.background ? 'on' : 'off'})`,
        'info',
        'Export',
      )
      // One part's failure ends the others: their result has no use.
      await Promise.all(jobs).catch((err) => {
        cancelRun()
        throw err
      })

      const hasAnyMap = !!(parts.ortho || parts.dem || parts.compare)
      const cameras = s.cameras && hasAnyMap ? await cameraPositions() : null
      if (s.cameras && !cameras?.length)
        log('Web page: camera positions left out, the sparse model has no georeference', 'warn', 'Export')
      const vectorData = s.vectors && hasAnyMap ? await buildVectorData(vectorSets) : null
      const files = await viewerFiles()
      const downloads = []
      if (s.downloads)
        for (const [kind, product] of [
          ['ortho', parts.ortho && ortho],
          ['dem', parts.dem && dem],
        ])
          if (product && !product.external)
            downloads.push({ kind, url: `downloads/${kind}.tif`, blob: await rasterFile(kind, product) })
      const heights = parts.dem?.heights
      const compareHeights = parts.compare?.heights
      const mapBbox = [parts.ortho?.bbox, parts.dem?.bbox, parts.compare?.bbox].reduce(
        (acc, b) => joinBoxes(acc, b),
        null,
      )
      const stripLayer = ({ name: _n, kind: _k, bbox: _b, ...rest }) => rest
      const config = shareConfig({
        ...s,
        crs: crsInfo(ortho ?? dem ?? compare ?? {}).crs ?? g.crs,
        map: hasAnyMap
          ? {
              bbox: mapBbox,
              ...(parts.ortho ? { ortho: stripLayer(parts.ortho.layer) } : {}),
              ...(parts.dem
                ? { dem: stripLayer(parts.dem.layer), heights: { url: 'dem/heights.bin', ...heights } }
                : {}),
              ...(parts.compare
                ? {
                    compare: {
                      ...parts.compare.layer,
                      ...(compareHeights ? { heights: { url: 'compare/heights.bin', ...compareHeights } } : {}),
                    },
                  }
                : {}),
              ...(parts.dod ? { dod: parts.dod.layer } : {}),
              ...(vectorData
                ? {
                    vectors: {
                      url: 'vectors.json',
                      layers: vectorData.sets.map(({ id, name, kind }) => ({ id, name, kind })),
                    },
                  }
                : {}),
            }
          : null,
        models: ['mesh', 'cloud'].flatMap((k) => (models[k] ? [models[k].entry] : [])),
        cameras,
        downloads: downloads.map(({ kind, url, blob }) => ({ kind, url, bytes: blob.size })),
      })
      const page = new Blob(
        await zipParts([
          { name: 'index.html', data: sharePageHtml(files['index.html'], config) },
          { name: 'share.json', data: JSON.stringify(config) },
          ...(vectorData ? [{ name: 'vectors.json', data: JSON.stringify(vectorData) }] : []),
          ...Object.entries(files)
            .filter(([name]) => name !== 'index.html')
            .map(([name, data]) => ({ name, data })),
          ...downloads.map(({ url, blob }) => ({ name: url, data: blob })),
        ]),
      )
      const blob = await joinZips([
        page,
        ...[parts.ortho, parts.dem, parts.compare, parts.dod, models.mesh, models.cloud]
          .filter(Boolean)
          .map((p) => p.blob),
      ])
      if (progress.aborted.value) throw new Error('cancelled')
      const name = exportFileName(s.fileName, defaultExportName('webPage', { base: projectBase() }))
      downloadBlob(`${name}.zip`, blob)
      ok = true
      const holds = [
        parts.ortho && 'orthophoto',
        parts.dem && 'DEM',
        parts.compare && `comparison "${compareMap.name}"`,
        parts.dod && 'DEM of difference',
        vectorData && pluralize(vectorData.sets.length, 'vector layer'),
        models.mesh && `mesh "${mesh.name}"`,
        models.cloud && `cloud "${cloud.name}"`,
      ].filter(Boolean)
      log(
        `Web page "${name}.zip": ${holds.join(', ')}, ${formatBytes(blob.size)} in ` +
          `${((performance.now() - t0) / 1000).toFixed(1)} s. Unpack it on a web host to share it`,
        'success',
        'Export',
      )
    } catch (err) {
      if (!progress.aborted.value) throw err
      log('Web page export cancelled', 'info', 'Export')
    } finally {
      await Promise.allSettled(jobs)
      await progress.close(ok)
    }
  }

  return { doExportWebPage }
}
