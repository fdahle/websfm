// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Export ▸ Web Page: the orthophoto, the DEM and 3D models as one .zip with a small viewer,
// to unpack on any static web host (core/products/sharePage.js says what is in it). The parts
// are the app's own tile exports, each written by its worker under its own folder of the zip
// and joined here without being read again; the viewer comes from the running app
// (scripts/share-viewer/), so the page needs neither websfm.app nor any other site.
import { exportWebTiles as workerWebTiles, cancelRun } from '../../workers/computeClient.js'
import { downloadBlob } from '../../utils/download.js'
import { joinZips, zipParts } from '../../utils/zip.js'
import { deflateBytes } from '../../utils/deflate.js'
import { ensureProjection, isGeographic, linearCrsUnit, transform } from '../../core/crs.js'
import { demToCog } from '../../core/products/exporters.js'
import { demRenderOptions } from '../../core/products/productStyle.js'
import { shareConfig, sharePageHtml, shareTiles } from '../../core/products/sharePage.js'
import { rasterUnits } from '../../core/products/rasterUnits.js'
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

// Deps are useExports' injected refs and helpers, and the parts other exports make.
export function createWebPageExport({
  cloudTiles,
  crsInfo,
  effectiveFrameSpec,
  estimatedPoses,
  exportSimilarity,
  log,
  meshTiles,
  progress,
  projectBase,
}) {
  const onLog = (m, l, c) => log(m, l, c ?? 'Export')

  // A product's tiles under `prefix`. → { blob, layer } with the layer's share.json entry
  async function rasterPart(kind, product, { zoomsLess, onProgress }) {
    const info = crsInfo(product)
    const dem = kind === 'dem'
    // A DEM past one plane is read at its full grid, from its COG.
    const full = dem && product.cog
    const geo = {
      width: full ? product.fullWidth : product.width,
      height: full ? product.fullHeight : product.height,
      gsd: full ? product.fullGsd : product.gsd,
      originX: product.originX,
      originY: product.originY,
    }
    const box = await rasterFootprint(geo, info.crs)
    const zooms = shareTiles(box, zoomsLess)
    log(
      `Web page: ${dem ? 'DEM' : 'orthophoto'} "${product.name}" as map tiles, zoom ${zooms.minZoom}–${zooms.maxZoom} ` +
        `(${zooms.cell.toPrecision(2)} m per pixel; the ${dem ? 'DEM' : 'orthophoto'} has ${box.gsd.toPrecision(2)} m)`,
      'info',
      'Export',
    )
    const style = dem ? demRenderOptions(product.style, product) : null
    let plane = null
    if (dem && !full) {
      // The plane's mask can differ from its NaNs (a filled cell): what it masks is nodata.
      plane = Float32Array.from(product.data)
      if (product.mask) for (let i = 0; i < plane.length; i++) if (!product.mask[i]) plane[i] = NaN
    }
    const res = await workerWebTiles(
      {
        file: product.cog ?? null,
        geo,
        from: tileSourceCrs(info.crs),
        bbox: box.bbox,
        minZoom: zooms.minZoom,
        maxZoom: zooms.maxZoom,
        renderZoom: zooms.renderZoom,
        tileFormat: 'auto',
        quality: SHARE_PAGE_TUNING.tileQuality,
        container: 'xyz',
        prefix: `${kind}/`,
        dem: dem
          ? {
              style,
              zMin: product.zMin,
              zMax: product.zMax,
              // The slope needs the cell in the heights' unit.
              gsd: isGeographic(info.crs) ? geo.gsd * metresPerCell(info.crs) : geo.gsd,
              plane,
              side: SHARE_PAGE_TUNING.heightGridSide,
            }
          : null,
      },
      { onLog, onProgress, transfer: plane ? [plane.buffer] : [] },
    )
    const layer = {
      url: `${kind}/{z}/{x}/{y}.${res.ext}`,
      minZoom: res.minZoom,
      maxZoom: res.maxZoom,
      cell: zooms.cell,
    }
    if (dem) {
      const datum = product.verticalDatum
      Object.assign(layer, {
        unit: isGeographic(info.crs) ? 'm' : rasterUnits(product).vertical,
        min: style.min,
        max: style.max,
        ramp: style.ramp,
        ...(datum && datum !== 'unknown' ? { datum: datum === 'ellipsoidal' ? datum : datumLabel(datum) } : {}),
      })
    }
    return { blob: res.blob, bbox: box.bbox, layer, heights: res.heights, files: res.tiles }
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

  // settings: the dialog's (WEB_PAGE_DEFAULTS and its texts); what: { ortho, dem, mesh, cloud },
  // each the product to show or null.
  async function doExportWebPage(settings, { ortho = null, dem = null, mesh = null, cloud = null }) {
    const s = { ...WEB_PAGE_DEFAULTS, ...settings }
    const onMap = (p) => (p && crsInfo(p).crs ? p : null)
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
      const parts = {}
      for (const [kind, product] of [
        ['ortho', onMap(ortho)],
        ['dem', onMap(dem)],
      ])
        if (product)
          part(async (onProgress) => {
            parts[kind] = await rasterPart(kind, product, { zoomsLess: s.zoomsLess, onProgress })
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
          `downloads ${s.downloads ? 'on' : 'off'}, camera positions ${s.cameras ? 'on' : 'off'}, ` +
          `background map ${s.background ? 'on' : 'off'})`,
        'info',
        'Export',
      )
      // One part's failure ends the others: their result has no use.
      await Promise.all(jobs).catch((err) => {
        cancelRun()
        throw err
      })

      const cameras = s.cameras ? await cameraPositions() : null
      if (s.cameras && !cameras?.length)
        log('Web page: camera positions left out, the sparse model has no georeference', 'warn', 'Export')
      const files = await viewerFiles()
      const downloads = []
      if (s.downloads)
        for (const [kind, product] of [
          ['ortho', parts.ortho && ortho],
          ['dem', parts.dem && dem],
        ])
          if (product) downloads.push({ kind, url: `downloads/${kind}.tif`, blob: await rasterFile(kind, product) })
      const heights = parts.dem?.heights
      const config = shareConfig({
        ...s,
        crs: crsInfo(ortho ?? dem ?? {}).crs ?? g.crs,
        map:
          parts.ortho || parts.dem
            ? {
                bbox: joinBoxes(parts.ortho?.bbox, parts.dem?.bbox),
                ...(parts.ortho ? { ortho: parts.ortho.layer } : {}),
                ...(parts.dem ? { dem: parts.dem.layer, heights: { url: 'dem/heights.bin', ...heights } } : {}),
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
          ...Object.entries(files)
            .filter(([name]) => name !== 'index.html')
            .map(([name, data]) => ({ name, data })),
          ...downloads.map(({ url, blob }) => ({ name: url, data: blob })),
        ]),
      )
      const blob = await joinZips([
        page,
        ...[parts.ortho, parts.dem, models.mesh, models.cloud].filter(Boolean).map((p) => p.blob),
      ])
      if (progress.aborted.value) throw new Error('cancelled')
      const name = exportFileName(s.fileName, defaultExportName('webPage', { base: projectBase() }))
      downloadBlob(`${name}.zip`, blob)
      ok = true
      const holds = [
        parts.ortho && 'orthophoto',
        parts.dem && 'DEM',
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
