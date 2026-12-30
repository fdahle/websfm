// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A DEM's or orthophoto's export on another grid (ExportModal.vue ▸ Grid, and the raster
// options that depend on it): another CRS, another cell size, whole cells, another height
// datum. → a reactive object (its refs unwrap in a template, as fields of a prop).
import { computed, reactive, ref, watch } from 'vue'
import { t } from '../../../composables/useI18n.js'
import { MAX_ORTHO_IMAGE_CELLS } from '../../../core/products/exporters.js'
import { MAX_RASTER_SIDE } from '../../../core/products/rasterSize.js'
import { regridGeometry, gridAligned } from '../../../core/products/warp.js'
import { isConvertible } from '../../../core/verticalDatum.js'
import { exportGridEffect } from '../../../core/stepEffects/export.js'

// The formats a DEM / ortho can be written in on another grid (another CRS, another cell
// size): the others (hillshade PNG, support layer, web map tiles) are as built.
const GRID_FORMATS = { dem: ['geotiff', 'cog', 'asc'], ortho: ['geotiff', 'cog', 'png', 'jpeg'] }
// A DEM's heights in another datum: the ones a conversion can reach.
export const HEIGHT_DATUMS = ['ellipsoidal', 'geoid:EGM2008', 'geoid:EGM96']
export const datumName = (id) => t(`gcps.datum.${(id || 'unknown').replace(':', '')}`)

/**
 * @param {object} props  ExportModal's props (kind, rasterGrid, rasterCrs, verticalDatum)
 * @param {import('vue').Ref<object>} settings  the dialog's settings
 */
export function useExportRaster(props, settings) {
  // The compression selector applies to both TIFF flavours. A COG is never left
  // uncompressed: an uncompressed tiled file is larger than the baseline one and gains
  // nothing, since the format exists to make partial reads cheap. Switching to COG lifts
  // "none" to DEFLATE, and switching back gives "none" back; any other choice stays.
  const isTiff = computed(() => settings.value.format === 'geotiff' || settings.value.format === 'cog')
  const isCog = computed(() => settings.value.format === 'cog')
  const isWebTiles = computed(
    () => props.kind === 'ortho' && (settings.value.format === 'mbtiles' || settings.value.format === 'xyz'),
  )
  let liftedForCog = false
  watch(isCog, (cog) => {
    if (cog && settings.value.compression === 'none') {
      settings.value.compression = 'deflate'
      liftedForCog = true
    } else if (!cog && liftedForCog && settings.value.compression === 'deflate') {
      settings.value.compression = 'none'
      liftedForCog = false
    } else liftedForCog = false
  })
  // An orthophoto GeoTIFF / COG in JPEG (core/products/jpegTiff.js): empty pixels in an
  // internal mask, so the alpha and NODATA fields don't apply.
  const orthoJpegTiff = computed(() => props.kind === 'ortho' && isTiff.value && settings.value.compression === 'jpeg')

  // The CRS a reprojected DEM / ortho is written in (the picker resolves its definition).
  const outputCrs = ref(props.rasterCrs || 'EPSG:4326')
  watch(
    () => props.rasterCrs,
    (crs) => {
      outputCrs.value = crs || 'EPSG:4326'
      if (!crs) settings.value.rasterCrs = 'product'
    },
  )
  const gridShown = computed(() => (GRID_FORMATS[props.kind] ?? []).includes(settings.value.format))
  const reprojecting = computed(() => gridShown.value && !!props.rasterCrs && settings.value.rasterCrs === 'other')
  // A cell size other than as built (0 is as built; so is the built one typed in).
  const cellChanged = computed(() => {
    const c = settings.value.cellSize,
      g = props.rasterGrid?.gsd
    if (!gridShown.value || !(typeof c === 'number' && c > 0)) return false
    return reprojecting.value || !(g > 0) || Math.abs(c - g) > 1e-9 * g
  })
  // Why no other height datum can be chosen ('' when one can).
  const datumBlocked = computed(() => {
    if (!props.rasterCrs) return t('export.raster.datumNoCrs')
    if (!props.verticalDatum || props.verticalDatum === 'unknown') return t('export.raster.datumUnknown')
    if (!isConvertible(props.verticalDatum))
      return t('export.raster.datumFixed', { datum: datumName(props.verticalDatum) })
    return ''
  })
  // Another DEM in the Source select may already be in the chosen datum, or have none that
  // converts: the choice goes back to As built rather than sit on an option the list no
  // longer has.
  watch([() => props.verticalDatum, datumBlocked], ([datum, blocked]) => {
    const h = settings.value.heightDatum
    if (h !== 'product' && (blocked || h === datum)) settings.value.heightDatum = 'product'
  })
  const datumChanged = computed(
    () =>
      props.kind === 'dem' &&
      gridShown.value &&
      !datumBlocked.value &&
      settings.value.heightDatum !== 'product' &&
      settings.value.heightDatum !== props.verticalDatum,
  )
  // Snapping moves the grid when it is resampled anyway, or its corner is not on whole cells.
  const snapMoves = computed(() => {
    if (!gridShown.value || !settings.value.snapGrid) return false
    if (reprojecting.value || cellChanged.value || !props.rasterGrid) return true
    return !gridAligned(props.rasterGrid)
  })
  const regridding = computed(() => reprojecting.value || cellChanged.value || snapMoves.value || datumChanged.value)
  // A copy on another grid is resampled into a COG: a TIFF of it is always a DEFLATE COG
  // with NaN nodata (or an alpha band), so those fields don't apply.
  const regriddedTiff = computed(() => isTiff.value && regridding.value)
  // An orthophoto on another grid is a COG: no uncompressed form, DEFLATE in its place,
  // given back when the grid is the raster's own again (as for the COG above).
  let liftedForGrid = false
  watch(regriddedTiff, (on) => {
    if (props.kind !== 'ortho') return
    if (on && settings.value.compression === 'none') {
      settings.value.compression = 'deflate'
      liftedForGrid = true
    } else if (!on && liftedForGrid && settings.value.compression === 'deflate' && !isCog.value) {
      settings.value.compression = 'none'
      liftedForGrid = false
    } else liftedForGrid = false
  })
  // The size the file will have, when the dialog can tell: in the raster's own CRS. A
  // reprojected copy's is known only in the worker (at the same ground cell size, about
  // the size it has now).
  const outGrid = computed(() => {
    const g = props.rasterGrid
    if (!g || reprojecting.value) return null
    return regridGeometry(g, cellChanged.value ? settings.value.cellSize : 0, { snap: snapMoves.value })
  })
  // Why the grid cannot be written ('' when it can): resampled past the longest side a raster
  // may have (one written as built is copied, whatever its size), or an orthophoto image past
  // what a canvas holds.
  const gridProblem = computed(() => {
    const o = outGrid.value ?? (cellChanged.value ? null : props.rasterGrid)
    if (!gridShown.value || !o) return ''
    if (regridding.value && Math.max(o.width, o.height) > MAX_RASTER_SIDE)
      return t('export.raster.tooManyCells', { w: o.width, h: o.height, side: MAX_RASTER_SIDE })
    const image = props.kind === 'ortho' && (settings.value.format === 'png' || settings.value.format === 'jpeg')
    if (image && o.width * o.height > MAX_ORTHO_IMAGE_CELLS) {
      // The cell size that brings the image down to the canvas's limit.
      const g = props.rasterGrid
      const min = g.gsd * Math.sqrt((g.width * g.height) / MAX_ORTHO_IMAGE_CELLS)
      return t('export.raster.imageTooLarge', { w: o.width, h: o.height, cell: min, unit: g.unit })
    }
    return ''
  })
  // The Grid step's line: the size the file will have.
  const gridEffect = computed(() => (gridShown.value ? exportGridEffect(outGrid.value, props.rasterGrid.unit) : ''))
  const rasterOp = computed(() => (props.kind === 'dem' ? 'dem' : 'orthophoto'))
  // The ortho's empty pixels: a GeoTIFF or PNG may keep the alpha band; a JPEG has none.
  // The COG (the stored file) and a reprojected copy always keep it.
  const orthoAlphaApplies = computed(
    () =>
      props.kind === 'ortho' &&
      (settings.value.format === 'png' ||
        (settings.value.format === 'geotiff' && !regriddedTiff.value && !orthoJpegTiff.value)),
  )
  const orthoNodataApplies = computed(
    () =>
      (orthoAlphaApplies.value && !settings.value.orthoAlpha) ||
      (props.kind === 'ortho' && settings.value.format === 'jpeg'),
  )

  return reactive({
    isTiff,
    isCog,
    isWebTiles,
    orthoJpegTiff,
    outputCrs,
    gridShown,
    reprojecting,
    cellChanged,
    datumBlocked,
    datumChanged,
    regridding,
    regriddedTiff,
    gridProblem,
    gridEffect,
    rasterOp,
    orthoAlphaApplies,
    orthoNodataApplies,
  })
}
