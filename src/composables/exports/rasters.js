import { cutFeatures } from '../../core/io/antimeridian.js'
import { crsWkt } from '../../core/crsRegistry.js'
import {
  demToCog,
  demToGeoTiff,
  demSupportToGeoTiff,
  rasterWorldFile,
  rasterAuxXml,
  demToAsciiGridParts,
  orthoToGeoTiff,
} from '../../core/products/exporters.js'
import { downloadBlob } from '../../utils/download.js'
import { showToast } from '../useToasts.js'
import { defaultExportName, exportFileName } from '../../core/exportNames.js'
import { partsToBlob } from '../../utils/blobParts.js'
import {
  exportOrthoFile,
  exportOrthoJpeg,
  exportWebTiles as workerWebTiles,
  demTool as workerDemTool,
  demAscii as workerDemAscii,
  warpRaster as workerWarpRaster,
  exportGeoPackage,
} from '../../workers/computeClient.js'
import { sourceIndexPolygons } from '../../core/products/orthoSourceIndex.js'
import {
  ensureProjection,
  projDefinition,
  isGeographic,
  xTurn,
  transformer,
  metresPerCrsUnit,
  linearCrsUnit,
} from '../../core/crs.js'
import { tilesBox, zoomRange } from '../../core/products/webTiles.js'
import { rasterGroundScale, rasterUnits } from '../../core/products/rasterUnits.js'
import { productDescriptor } from '../../core/io/rasterSource.js'
import { pluralize } from '../../core/textFormat.js'
import { demRef } from '../../core/products/demWindow.js'
import { METRES_PER_DEGREE } from '../../core/constants.js'
import { gridAligned } from '../../core/products/warp.js'
import { heightShifter, datumLabel, shiftRange } from '../../core/verticalDatum.js'
import { msg, userError } from '../../core/i18n/msg.js'
import { deflateBytes } from '../../utils/deflate.js'

// The raster exports, split out of useExports: DEM and orthophoto (GeoTIFF / COG,
// ASCII grid, world files) and the Tools ▸ Products ▾ derivatives — contours,
// terrain products and a polygon clip — computed in the worker from the DEM.
//
// Deps are useExports' injected refs and shared helpers.
export function createRasterExports({ addLineSet, crsInfo, dem, images, log, ortho, projectBase }) {
  // The CRS of a `.prj` (ASCII grid) or a PNG/JPEG's `.aux.xml`: OGC WKT1 (a built
  // template, else the EPSG catalog's own, crsRegistry.js crsWkt), else the raw EPSG
  // string, which a .prj reader cannot read (GDAL reads it in an .aux.xml).
  async function prjText(info) {
    const wkt = await crsWkt(info.code)
    if (wkt) return wkt
    log(`.prj: no WKT for ${info.crs} — writing the EPSG string, which GIS software may not read`, 'warn', 'Export')
    return info.crs
  }

  // A DEM / ortho on another grid: in another CRS (`outputCrs`), at another cell size
  // (`cellSize`, in the output CRS's units), or both. Resampled block by block in the
  // export worker (workers/ops/export.js warpRaster) from the stored GeoTIFF, or a DEM's
  // plane when it has none, into a DEFLATE COG; the TIFF formats hand that file out, a
  // DEM's ASCII grid and an orthophoto's PNG / JPEG are written from it in a second pass
  // by the same workers as the product's own. The product stays as built.
  async function exportRegridded(
    kind,
    product,
    {
      format,
      outputCrs = null,
      cellSize = null,
      snapGrid = false,
      heightDatum = null,
      resampling,
      fileName,
      nodata,
      compression,
      jpegQuality,
      orthoAlpha,
      orthoNodata,
    },
  ) {
    const info = crsInfo(product)
    const label = kind === 'dem' ? 'DEM' : 'Ortho'
    if (outputCrs && !info.crs) {
      log(`${label} export: a raster in the local frame has no CRS to reproject from`, 'warn', 'Export')
      return
    }
    const reproject = !!outputCrs && outputCrs !== info.crs
    let from = null,
      to = null
    if (reproject) {
      await ensureProjection(info.crs)
      await ensureProjection(outputCrs)
      const fromDef = projDefinition(info.crs),
        toDef = projDefinition(outputCrs)
      if (!fromDef || !toDef) throw new Error(`no proj4 definition for ${fromDef ? outputCrs : info.crs}`)
      const epsg = Number(/^EPSG:(\d+)$/i.exec(outputCrs)?.[1]) || null
      from = { code: info.crs, def: fromDef }
      to = { code: outputCrs, def: toDef, epsg, geographic: isGeographic(outputCrs) }
    }
    const blockDem = kind === 'dem' && product.cog
    const geo = blockDem
      ? {
          width: product.fullWidth,
          height: product.fullHeight,
          gsd: product.fullGsd,
          originX: product.originX,
          originY: product.originY,
        }
      : {
          width: product.width,
          height: product.height,
          gsd: product.gsd,
          originX: product.originX,
          originY: product.originY,
        }
    let plane = null,
      transfer = []
    if (kind === 'dem' && !product.cog) {
      // The plane's mask can differ from its NaNs (a filled cell): what it masks is nodata.
      const data = Float32Array.from(product.data)
      if (product.mask) for (let i = 0; i < data.length; i++) if (!product.mask[i]) data[i] = NaN
      plane = { data }
      transfer = [data.buffer]
    }
    const onLog = (m, l, c) => log(m, l, c ?? 'Export')
    const fromDatum = product.verticalDatum ?? null
    const shift = heightDatum ? await datumShiftLattice(info, geo, fromDatum, heightDatum) : null
    if (shift)
      log(
        `DEM export: heights from ${datumLabel(fromDatum)} to ${datumLabel(heightDatum)}, ${shiftRange(shift, shift.unit)} ` +
          `(the geoid read every ${shift.step.toLocaleString('en')} cells)`,
        'info',
        'Export',
      )
    const out = await workerWarpRaster(
      {
        kind,
        file: product.cog ?? null,
        plane,
        geo,
        gsd: cellSize > 0 ? cellSize : 0,
        snap: !!snapGrid,
        shift,
        resampling,
        from,
        to,
        tags: { epsg: info.code, geographic: info.geographic },
        // A DEM's heights keep their datum and unit (they are not converted): tag them so.
        vertical:
          kind === 'dem'
            ? {
                datum: heightDatum ?? fromDatum,
                unit: !info.crs ? null : isGeographic(info.crs) ? 'm' : linearCrsUnit(info.crs),
              }
            : null,
      },
      { transfer, onLog },
    )
    const { blob, width, height, gsd } = out
    const crs = reproject ? outputCrs : info.crs
    const outInfo = reproject ? { ...crsInfo({ crs: outputCrs }), geographic: isGeographic(outputCrs) } : info
    const name = exportFileName(
      fileName,
      defaultExportName(kind, { format, base: projectBase(), crs: reproject ? outputCrs : null }),
    )
    const grid = `${width.toLocaleString('en')}×${height.toLocaleString('en')} at ${gsd.toPrecision(4)} per px`
    const where =
      (reproject ? `in ${outputCrs}, reprojected from ${info.crs}` : 'resampled') +
      (snapGrid ? ', snapped to whole cells' : '') +
      (shift ? `, heights in ${datumLabel(heightDatum)}` : '')
    if (kind === 'dem' && format === 'asc') {
      const asc = await workerDemAscii(
        {
          dem: {
            cog: blob,
            originX: out.originX,
            originY: out.originY,
            fullGsd: gsd,
            fullWidth: width,
            fullHeight: height,
          },
          nodata,
        },
        { onLog },
      )
      downloadBlob(`${name}.asc`, asc, 'text/plain;charset=utf-8')
      if (crs) downloadBlob(`${name}.prj`, await prjText(outInfo), 'text/plain;charset=utf-8')
      log(`DEM export: ASCII grid, ${grid}, ${where}`, 'success', 'Export')
      return
    }
    if (kind === 'ortho' && (format === 'png' || format === 'jpeg')) {
      const jpeg = format === 'jpeg'
      const ext = jpeg ? 'jpg' : 'png'
      const { blob: image } = await exportOrthoFile(
        { file: blob, format, quality: jpegQuality ?? 0.9, alpha: !jpeg && orthoAlpha, nodata: orthoNodata },
        { onLog },
      )
      downloadBlob(`${name}.${ext}`, image)
      downloadBlob(`${name}.wld`, rasterWorldFile(out), 'text/plain;charset=utf-8')
      if (crs) downloadBlob(`${name}.${ext}.aux.xml`, rasterAuxXml(await prjText(outInfo)), 'application/xml')
      log(`Ortho export: ${jpeg ? 'JPEG' : 'PNG'} + world file, ${grid}, ${where}`, 'success', 'Export')
      return
    }
    if (kind === 'ortho' && compression === 'jpeg') {
      const { blob: tif } = await exportOrthoJpeg(
        { file: blob, quality: jpegQuality ?? 0.9, crs: { code: outInfo.code, geographic: outInfo.geographic } },
        { onLog },
      )
      downloadBlob(`${name}.tif`, tif, 'image/tiff')
      log(`Ortho export: JPEG GeoTIFF with an internal mask, ${grid}, ${where}`, 'success', 'Export')
      return
    }
    downloadBlob(`${name}.tif`, blob, 'image/tiff')
    log(
      `${label} export: Cloud-Optimized GeoTIFF, ${grid}, ${where}` +
        (kind === 'dem' ? ` (nodata NaN${shift ? '' : '; heights keep their vertical datum'})` : ''),
      'success',
      'Export',
    )
  }

  // The formats written on a grid of their own (exportRegridded); the others (a DEM's
  // hillshade PNG and support layer, an orthophoto's web map tiles) only as built.
  const REGRID_FORMATS = { dem: ['geotiff', 'cog', 'asc'], ortho: ['geotiff', 'cog', 'png', 'jpeg'] }
  // A DEM's height datum change over its grid (level 0, `geo`), as warpRaster adds it:
  // N_from − N_to on a lattice of at most 257 × 257 nodes (core/products/warp.js
  // latticeAt), in the DEM's height unit. The geoid models are 5′ and 15′ grids, so a
  // node every few hundred cells reads them to well under a millimetre.
  async function datumShiftLattice(info, geo, from, to) {
    const shiftAt = info.crs ? await heightShifter(from ?? 'unknown', to) : null
    if (!shiftAt)
      throw new Error(
        info.crs
          ? `heights in ${datumLabel(from)} cannot be converted to ${datumLabel(to)}`
          : 'a DEM in the local frame has no position on the geoid',
      )
    await ensureProjection(info.crs)
    const toLonLat = transformer(info.crs, 'EPSG:4326')
    const perUnit = isGeographic(info.crs) ? 1 : 1 / (metresPerCrsUnit(info.crs) || 1)
    const step = Math.max(1, Math.ceil(Math.max(geo.width, geo.height) / 256))
    const cols = Math.ceil((geo.width - 1) / step) + 1,
      rows = Math.ceil((geo.height - 1) / step) + 1
    const data = new Float32Array(cols * rows)
    let min = Infinity,
      max = -Infinity
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const [lon, lat] = toLonLat(geo.originX + (i * step + 0.5) * geo.gsd, geo.originY - (j * step + 0.5) * geo.gsd)
        const s = shiftAt(lon, lat) * perUnit
        data[j * cols + i] = s
        if (s < min) min = s
        if (s > max) max = s
      }
    // The shift is in the CRS's height unit, as the DEM's heights are.
    const unit = isGeographic(info.crs) ? 'm' : linearCrsUnit(info.crs)
    return { step, cols, rows, data, min, max, unit }
  }

  // Whether an export needs a grid other than the product's: another CRS, another cell
  // size, a height datum, or snapping a corner that is not on whole cells yet.
  function needsRegrid(kind, product, { format, outputCrs, cellSize, snapGrid, heightDatum }) {
    if (!REGRID_FORMATS[kind].includes(format)) return false
    if (outputCrs || cellSize > 0 || (kind === 'dem' && heightDatum)) return true
    if (!snapGrid) return false
    const full = kind === 'dem' && product.cog
    return !gridAligned({
      originX: product.originX,
      originY: product.originY,
      gsd: full ? product.fullGsd : product.gsd,
    })
  }

  // `product`: the DEM to export (Download… on any one), else the main one.
  // DEM → GeoTIFF (optional DEFLATE), ESRI ASCII grid, or hillshade PNG — each
  // with a .prj sidecar carrying the CRS (real WKT where possible).
  async function doExportDem(
    {
      format,
      nodata,
      compression,
      outputCrs = null,
      cellSize = null,
      snapGrid = false,
      heightDatum = null,
      resampling = 'bilinear',
      fileName,
    },
    product = null,
  ) {
    const d = product ?? dem.value
    if (!d) return
    if (needsRegrid('dem', d, { format, outputCrs, cellSize, snapGrid, heightDatum }))
      return exportRegridded('dem', d, {
        format,
        outputCrs,
        cellSize,
        snapGrid,
        heightDatum,
        resampling,
        fileName,
        nodata,
      })
    const info = crsInfo(d)
    // The heights' datum and unit, tagged as the tiled and regridded exports tag them.
    const vertical = {
      datum: d.verticalDatum ?? null,
      unit: !info.crs ? null : isGeographic(info.crs) ? 'm' : linearCrsUnit(info.crs),
    }
    const name = exportFileName(fileName, defaultExportName('dem', { format, base: projectBase() }))
    if (format === 'support') {
      // On the plane grid: a DEM past one plane records support on its overview.
      const tif = await demSupportToGeoTiff(d, {
        crs: info,
        deflate: compression === 'deflate' ? deflateBytes : null,
      })
      downloadBlob(`${name}.tif`, tif, 'image/tiff')
      log(
        `DEM export: support layer, ${d.width}×${d.height}` +
          (d.cog ? ` (the overview of the ${d.fullWidth}×${d.fullHeight} grid)` : ''),
        'success',
        'Export',
      )
      return
    }
    // A DEM past one plane (SAT-3) is its stored COG: both TIFF formats hand that file
    // out as it is (DEFLATE, NaN for nodata), and the other formats are its overview.
    const full = d.cog
    if (full && (format === 'cog' || format === 'geotiff')) {
      downloadBlob(`${name}.tif`, full, 'image/tiff')
      log(
        `DEM export: the full ${d.fullWidth}×${d.fullHeight} grid as its stored Cloud-Optimized ` +
          'GeoTIFF (DEFLATE, nodata NaN)',
        'success',
        'Export',
      )
      return
    }
    if (full && format !== 'png') {
      // The ASCII grid of the full grid, written from the COG in row bands.
      const blob = await workerDemAscii({ dem: demRef(d), nodata }, { onLog: (m, l, c) => log(m, l, c ?? 'Export') })
      downloadBlob(`${name}.asc`, blob, 'text/plain;charset=utf-8')
      if (info.crs) downloadBlob(`${name}.prj`, await prjText(info), 'text/plain;charset=utf-8')
      log(`DEM export: ASCII grid of the full ${d.fullWidth}×${d.fullHeight} grid`, 'success', 'Export')
      return
    }
    if (full) {
      log(
        `DEM export: the hillshade PNG is of the ${d.width}×${d.height} overview, not the full ` +
          `${d.fullWidth}×${d.fullHeight} grid; export a GeoTIFF for that`,
        'warn',
        'Export',
      )
    }
    if (format === 'cog') {
      // COG defaults to DEFLATE: an uncompressed tiled file is strictly larger
      // than the baseline one for no benefit, and the whole point of the format
      // is cheap partial reads.
      const deflate = compression === 'none' ? null : deflateBytes
      const tif = await demToCog(d, { crs: info, nodata, deflate, vertical })
      downloadBlob(`${name}.tif`, tif, 'image/tiff')
      log(`DEM export: Cloud-Optimized GeoTIFF${deflate ? ' (DEFLATE)' : ''}`, 'success', 'Export')
      return
    }
    if (format === 'geotiff') {
      const deflate = compression === 'deflate' ? deflateBytes : null
      const tif = await demToGeoTiff(d, { crs: info, nodata, deflate, vertical })
      downloadBlob(`${name}.tif`, tif, 'image/tiff')
      log(`DEM export: GeoTIFF${deflate ? ' (DEFLATE)' : ''}`, 'success', 'Export')
      return
    }
    if (format === 'png') {
      // Hillshade PNG — the DEM's hillshaded preview canvas + world file + .prj.
      if (!d.previewBlob) {
        log('DEM: no hillshade preview to export', 'warn', 'Export')
        return
      }
      downloadBlob(`${name}.png`, d.previewBlob)
      downloadBlob(`${name}.wld`, rasterWorldFile(d), 'text/plain;charset=utf-8')
      // GDAL reads no .prj beside a PNG: the CRS goes in its .aux.xml (rasterAuxXml).
      if (info.crs) downloadBlob(`${name}.png.aux.xml`, rasterAuxXml(await prjText(info)), 'application/xml')
      log('DEM export: hillshade PNG + world file', 'success', 'Export')
      return
    }
    downloadBlob(`${name}.asc`, partsToBlob(demToAsciiGridParts(d, { nodata }), 'text/plain;charset=utf-8'))
    if (info.crs) downloadBlob(`${name}.prj`, await prjText(info), 'text/plain;charset=utf-8')
  }

  // Ortho → COG, GeoTIFF (optional DEFLATE), or PNG/JPEG + world file (.wld) + .prj.
  // An orthophoto IS a stored Cloud-Optimized GeoTIFF (tiled, DEFLATE, overviews,
  // its CRS tagged): the COG export is that file, and the other forms are streamed
  // out of it in the export worker (workers/ops/export.js exportOrtho), so no export
  // ever holds the ortho as one array. The geotransform is the ORTHO's own.
  // Export ▸ Orthophoto ▸ MBTiles / XYZ tiles (workers/ops/webTiles.js): Web Mercator
  // tiles from the zoom where the whole orthophoto fits 2 × 2 tiles to the first one as
  // fine as its pixels.
  async function exportTiles(o, { format, tileFormat, jpegQuality, fileName }) {
    const info = crsInfo(o)
    if (!info.crs) {
      log('Orthophoto export: an orthophoto in the local frame has no place on a web map', 'warn', 'Export')
      return
    }
    await ensureProjection(info.crs)
    const toLonLat = transformer(info.crs, 'EPSG:4326')
    // The outline's box in degrees, from points along its edges (a projection bends them).
    const outline = []
    const W = o.width * o.gsd,
      H = o.height * o.gsd
    for (let k = 0; k <= 16; k++) {
      for (const [fx, fy] of [
        [k / 16, 0],
        [k / 16, 1],
        [0, k / 16],
        [1, k / 16],
      ])
        outline.push(toLonLat(o.originX + fx * W, o.originY - fy * H))
    }
    const bbox = tilesBox(outline)
    const gsd = o.gsd * (isGeographic(info.crs) ? METRES_PER_DEGREE : metresPerCrsUnit(info.crs) || 1)
    const { minZoom, maxZoom } = zoomRange({ gsd, lat: (bbox[1] + bbox[3]) / 2, bbox })
    const name = exportFileName(fileName, defaultExportName('ortho', { format, base: projectBase() }))
    const { blob, tiles } = await workerWebTiles(
      {
        file: o.cog,
        geo: { width: o.width, height: o.height, gsd: o.gsd, originX: o.originX, originY: o.originY },
        from: { def: projDefinition(info.crs), turn: xTurn(info.crs) },
        bbox,
        minZoom,
        maxZoom,
        tileFormat,
        quality: jpegQuality ?? 0.85,
        container: format,
        name: projectBase(),
      },
      { onLog: (m, l, c) => log(m, l, c ?? 'Export') },
    )
    downloadBlob(`${name}.${format === 'mbtiles' ? 'mbtiles' : 'zip'}`, blob)
    log(
      `Ortho export: ${pluralize(tiles, 'web map tile')} (zoom ${minZoom}–${maxZoom}) as ` +
        `${format === 'mbtiles' ? 'MBTiles' : 'an XYZ zip'}`,
      'success',
      'Export',
    )
  }

  // Export Orthophoto ▸ Seamlines: which photo coloured each part of a mosaic, one
  // polygon per region with the photo's name (core/products/orthoSourceIndex.js), as a
  // GeoPackage in the ortho's CRS. Their shared edges are the seamlines.
  async function exportSeamlines(o, { fileName }) {
    if (!o.sourceLabels || !o.sourceIndex) {
      log(
        `Seamlines export failed: "${o.name}" keeps no source photos (an Average blend, or built by an earlier version); build it again with Mosaic or Best match`,
        'error',
        'Export',
      )
      return
    }
    const t0 = performance.now()
    const { uuids, scale } = o.sourceIndex
    const nameOf = new Map((images?.value ?? []).map((im) => [im.uuid, im.name]))
    const fc = {
      type: 'FeatureCollection',
      features: sourceIndexPolygons({ ...o.sourceIndex, labels: o.sourceLabels }, o, (l) => {
        const uuid = uuids[l]
        return nameOf.get(uuid) ?? uuid ?? String(l)
      }),
    }
    const info = crsInfo(o)
    const wkt = info.code ? await crsWkt(info.code) : null
    if (info.code && !wkt)
      log(`Seamlines: no definition found for ${info.crs}, so the file names no CRS`, 'warn', 'Export')
    const srs = wkt ? { id: info.code, organization: 'EPSG', orgId: info.code, name: info.crs, wkt } : null
    const name = exportFileName(fileName, defaultExportName('ortho', { format: 'seamlines', base: projectBase() }))
    const cut = info.code ? cutFeatures(fc, xTurn(info.crs)) : fc
    const { blob } = await exportGeoPackage({
      fc: cut,
      table: 'seamlines',
      srs,
      description: `${o.name}: source photos`,
    })
    downloadBlob(`${name}.gpkg`, blob)
    const photos = new Set(fc.features.map((f) => f.properties.photo)).size
    log(
      `Seamlines of "${o.name}": ${pluralize(fc.features.length, 'region')} from ${pluralize(photos, 'photo')}, ` +
        `traced every ${(o.gsd * scale).toLocaleString('en', { maximumFractionDigits: 3 })} ${rasterUnits(o).horizontal}, as GeoPackage` +
        `${info.crs ? ` in ${info.crs}` : ''} in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'success',
      'Export',
    )
  }

  async function doExportOrtho(
    {
      format,
      compression,
      jpegQuality,
      orthoAlpha = true,
      orthoNodata = 0,
      tileFormat = 'png',
      outputCrs = null,
      cellSize = null,
      snapGrid = false,
      resampling = 'bilinear',
      fileName,
    },
    product = null,
  ) {
    // `product`: the orthophoto to export (Download… on any one), else the main one.
    const o = product ?? ortho.value
    if (!o?.cog) return
    if (format === 'seamlines') return exportSeamlines(o, { fileName })
    if (format === 'mbtiles' || format === 'xyz') return exportTiles(o, { format, tileFormat, jpegQuality, fileName })
    if (needsRegrid('ortho', o, { format, outputCrs, cellSize, snapGrid }))
      return exportRegridded('ortho', o, {
        format,
        outputCrs,
        cellSize,
        snapGrid,
        resampling,
        fileName,
        compression,
        jpegQuality,
        orthoAlpha,
        orthoNodata,
      })
    const info = crsInfo(o)
    const name = exportFileName(fileName, defaultExportName('ortho', { format, base: projectBase() }))
    const onLog = (m, l, c) => log(m, l, c ?? 'Export')
    if ((format === 'cog' || format === 'geotiff') && compression === 'jpeg') {
      const { blob, tiles } = await exportOrthoJpeg(
        { file: o.cog, quality: jpegQuality ?? 0.9, crs: { code: info.code, geographic: info.geographic } },
        { onLog },
      )
      downloadBlob(`${name}.tif`, blob, 'image/tiff')
      log(
        `Ortho export: JPEG GeoTIFF with an internal mask, ${o.width.toLocaleString('en')}×${o.height.toLocaleString('en')}, ` +
          `${pluralize(tiles, 'tile')} with overviews`,
        'success',
        'Export',
      )
      return
    }
    if (format === 'cog') {
      downloadBlob(`${name}.tif`, o.cog, 'image/tiff')
      log('Orthophoto export: Cloud-Optimized GeoTIFF (the stored file, DEFLATE)', 'success', 'Export')
      return
    }
    if (format === 'geotiff') {
      const deflate = compression === 'deflate'
      const { blob } = await exportOrthoFile(
        {
          file: o.cog,
          format,
          deflate,
          alpha: orthoAlpha,
          nodata: orthoNodata,
          crs: { code: info.code, geographic: info.geographic },
        },
        { onLog },
      )
      downloadBlob(`${name}.tif`, blob, 'image/tiff')
      log(`Ortho export: GeoTIFF${deflate ? ' (DEFLATE)' : ''}`, 'success', 'Export')
      return
    }
    const jpeg = format === 'jpeg'
    const ext = jpeg ? 'jpg' : 'png'
    // Full resolution, so the world file's cell size is the image's (the preview is not).
    const { blob } = await exportOrthoFile(
      {
        file: o.cog,
        format: jpeg ? 'jpeg' : 'png',
        quality: jpegQuality ?? 0.9,
        alpha: !jpeg && orthoAlpha,
        nodata: orthoNodata,
      },
      { onLog },
    )
    downloadBlob(`${name}.${ext}`, blob)
    // World file extension mirrors the image (.wld works for both; .jgw/.pgw are the
    // strict siblings — .wld is universally accepted, so keep it simple).
    downloadBlob(`${name}.wld`, rasterWorldFile(o), 'text/plain;charset=utf-8')
    if (info.crs) downloadBlob(`${name}.${ext}.aux.xml`, rasterAuxXml(await prjText(info)), 'application/xml')
    log(`Ortho export: ${jpeg ? 'JPEG' : 'PNG'} + world file`, 'success', 'Export')
  }

  // ── Tools ▸ Products ▾ — contours, terrain derivatives, polygon clip ────────
  // Derived downloads of the existing DEM/ortho; no stored product changes. The
  // plane goes to the worker as a COPY (transferred), so the product stays intact.

  // Grid E/N in a projected CRS carry the point scale factor k (heights do not):
  // the true horizontal spacing is gsd / k. 1 for local/model frames, and for a
  // geographic grid, which has no linear scale (rasterUnits.js — the same rule as
  // the raster measurement tools).
  async function gridScaleFactor(product) {
    try {
      return (await rasterGroundScale(productDescriptor(product), product?.crs)) ?? 1
    } catch {
      return 1
    }
  }

  const gridCopy = (g) => ({
    width: g.width,
    height: g.height,
    gsd: g.gsd,
    originX: g.originX,
    originY: g.originY,
    data: g.data.slice(),
    mask: g.mask ? g.mask.slice() : null,
    crs: g.crs ?? null,
  })
  // A DEM tool's input: a block-built DEM (SAT-3) goes as its record and is read from
  // its COG in the worker; any other as a copy of its plane (transferred).
  const demToolInput = (g) => {
    if (g.cog) return { input: { dem: demRef(g) }, transfer: [] }
    const grid = gridCopy(g)
    return { input: { grid }, transfer: [grid.data.buffer, ...(grid.mask ? [grid.mask.buffer] : [])] }
  }
  const unitLabelOf = (g) => rasterUnits(g).vertical

  // Contours go on the map as a line layer (listed in Products) when the DEM has a CRS, and
  // are downloaded in `format` unless it is 'none'. A DEM in the local frame has no
  // place on the map's layers, so it is always downloaded (ContoursModal).
  // `product`: the DEM the dialog picked (Source), else the main one; the same below.
  async function exportContours({ interval, indexEvery, smooth, generalize, minCells, format, fileName, product }) {
    const grid = product ?? dem.value
    if (!grid) return
    const { input, transfer } = demToolInput(grid)
    const info = crsInfo(grid)
    const download = info.crs ? format : format === 'none' ? 'geojson' : format
    const { text, paths, lines, levels } = await workerDemTool(
      {
        tool: 'contours',
        ...input,
        settings: { interval, indexEvery, smooth, generalize, minCells },
        format: download,
        crs: info.crs,
      },
      { transfer, onLog: (m, l, c) => log(m, l, c ?? 'Export') },
    )
    // No line: nothing to put on the map or download (an empty file), said as the run's failure.
    if (!paths.length) throw userError(msg('toast.noContoursDetail'))
    const unit = unitLabelOf(grid)
    let layer = null
    if (info.crs && paths.length) layer = await addLineSet(paths, info.crs, `Contours ${interval} ${unit}`)
    const dxf = download === 'dxf'
    const name = exportFileName(fileName, defaultExportName('contours', { base: projectBase() }))
    if (download !== 'none') {
      downloadBlob(`${name}.${dxf ? 'dxf' : 'geojson'}`, text, dxf ? 'application/dxf' : 'application/geo+json')
      if (dxf && info.crs) downloadBlob(`${name}.prj`, await prjText(info), 'text/plain;charset=utf-8')
    }
    const where = [layer && `on the map (${layer.name})`, download !== 'none' && (dxf ? 'DXF' : 'GeoJSON')]
      .filter(Boolean)
      .join(' and ')
    log(
      `Contours: ${lines.toLocaleString('en')} lines over ${levels} levels every ${interval} ${unit} → ${where}`,
      'success',
      'Export',
    )
    if (layer) showToast(msg('toast.contoursAdded'), { detail: msg('toast.contoursWhere', { name: layer.name }) })
  }

  async function exportTerrain({
    products,
    slopeUnits,
    azimuth,
    altitude,
    multidirectional,
    compression,
    fileName,
    product: picked,
  }) {
    const base = exportFileName(fileName, defaultExportName('terrain', { base: projectBase() }))
    const grid = picked ?? dem.value
    if (!grid || !products?.length) return
    const k = await gridScaleFactor(grid)
    if (k !== 1)
      log(
        `Terrain: point scale factor k = ${k.toFixed(6)} at the DEM centre — horizontal spacing is gsd/k`,
        'info',
        'Export',
      )
    const { input, transfer } = demToolInput(grid)
    const { rasters } = await workerDemTool(
      { tool: 'terrain', ...input, settings: { products, units: slopeUnits, azimuth, altitude, multidirectional, k } },
      { transfer, onLog: (m, l, c) => log(m, l, c ?? 'Export') },
    )
    const info = crsInfo(grid)
    const deflate = compression === 'none' ? null : deflateBytes
    for (const name of products) {
      const r = rasters[name]
      if (!r) continue
      // Float32 single band with GDAL nodata, like the DEM itself — hillshade's
      // 0..255 bytes fit exactly, and one writer keeps the georeferencing identical.
      const data = name === 'hillshade' ? Float32Array.from(r.data, (v, i) => (r.mask[i] ? v : NaN)) : r.data
      const tif = await demToGeoTiff({ ...r, data }, { crs: info, nodata: -9999, deflate })
      downloadBlob(`${base}-${name}.tif`, tif, 'image/tiff')
    }
    log(`Terrain: exported ${products.join(', ')} as GeoTIFF`, 'success', 'Export')
  }

  async function exportClipped({ kind, polygons, polygonsCrs = null, compression, fileName, product: picked }) {
    const product = picked ?? (kind === 'ortho' ? ortho.value : dem.value)
    if (!product || !polygons?.length || (kind === 'ortho' && !product.cog)) return
    const geo = product
    // A GeoJSON in another CRS (lon/lat, as RFC 7946 has it) is moved into the raster's.
    const rasterCrs = crsInfo(geo).crs
    // Polygons that already overlap the raster as they are stay as they are (a local CRS
    // whose small numbers only look like lon/lat).
    const overlapsAsIs = () => {
      if (![geo.originX, geo.originY, geo.gsd, geo.width, geo.height].every(Number.isFinite)) return false
      const x0 = geo.originX,
        x1 = geo.originX + geo.width * geo.gsd,
        y1 = geo.originY,
        y0 = geo.originY - geo.height * geo.gsd
      return polygons.some((poly) => poly[0].some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1))
    }
    if (polygonsCrs && rasterCrs && polygonsCrs !== rasterCrs && !overlapsAsIs()) {
      await ensureProjection(polygonsCrs)
      await ensureProjection(rasterCrs)
      const to = transformer(polygonsCrs, rasterCrs)
      polygons = polygons.map((poly) => poly.map((ring) => ring.map(([x, y]) => to(x, y))))
      log(`Clip: the polygons were reprojected from ${polygonsCrs} to ${rasterCrs}`, 'info', 'Export')
    } else if (polygonsCrs && !rasterCrs)
      log(`Clip: the polygons are in ${polygonsCrs} but the raster has no CRS — taken as they are`, 'warn', 'Export')
    // An ortho is clipped from a window of its COG, read in the worker (no plane here).
    const input =
      kind === 'ortho'
        ? {
            tool: 'clip',
            kind,
            polygons,
            cog: product.cog,
            geo: {
              width: product.width,
              height: product.height,
              gsd: product.gsd,
              originX: product.originX,
              originY: product.originY,
            },
          }
        : { tool: 'clip', kind, polygons, ...demToolInput(product).input }
    const buffers =
      kind === 'ortho' || !input.grid
        ? []
        : [input.grid.data.buffer, ...(input.grid.mask ? [input.grid.mask.buffer] : [])]
    const { raster } = await workerDemTool(input, { transfer: buffers, onLog: (m, l, c) => log(m, l, c ?? 'Export') })
    // Nothing to write: a failure the run says, not a filled bar with no file.
    if (!raster) throw userError(msg('clipRaster.noOverlap'))
    const info = crsInfo(geo)
    const deflate = compression === 'none' ? null : deflateBytes
    const tif =
      kind === 'ortho'
        ? await orthoToGeoTiff({ width: raster.width, height: raster.height, rgba: raster.data }, raster, {
            crs: info,
            deflate,
          })
        : await demToGeoTiff(raster, { crs: info, nodata: -9999, deflate })
    const name = exportFileName(fileName, defaultExportName('clip', { base: projectBase(), product: kind }))
    downloadBlob(`${name}.tif`, tif, 'image/tiff')
    log(
      `Clip: ${kind === 'ortho' ? 'orthophoto' : 'DEM'} clipped to ${pluralize(polygons.length, 'polygon')}, ${raster.width}×${raster.height} px`,
      'success',
      'Export',
    )
  }

  return {
    deflateBytes,
    prjText,
    doExportDem,
    doExportOrtho,
    gridScaleFactor,
    exportContours,
    exportTerrain,
    exportClipped,
    gridCopy,
    unitLabelOf,
  }
}
