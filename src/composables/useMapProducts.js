import { computed, ref, shallowRef, watch } from 'vue'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { usePosesStore } from '../stores/usePosesStore.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { placeProductLayer, productLabel } from '../core/products/productLayers.js'
import { MODEL_MAP_CRS, modelMapCameras, modelMapExtent } from '../core/products/modelMap.js'
import { frameFromSpec, georefFrameOf } from '../core/products/frameSpec.js'
import { createProductRasterSource } from '../core/io/rasterSource.js'
import { transform } from '../core/crs.js'
import { demRef } from '../core/products/demWindow.js'
import { readDemWindow } from '../workers/computeClient.js'
import { stackMapLayers } from '../core/products/mapOrder.js'
import { vectorMapLayers } from '../core/products/vectorLayers.js'
import { IMAGE_LAYER_ID, imageOverlayItems } from '../core/products/imageOverlay.js'
import { photoGridBuilder } from '../core/products/photoGrid.js'
import { MAP_TARGET_ID, mapMeasureRecord } from '../core/products/measurementRecord.js'

// What the 2D map shows, in which frame (CLAUDE.md ▸ map raster layers).
//
// Two frames. The CRS map is the project CRS: basemap, GPS, GCPs, footprints,
// reference rasters, CRS products and the vector layers (contours, polygon files). The MODEL map is a top-down view of the
// sparse model's local frame — the same frame local products are built in — for
// a project with no CRS position: camera centres and local products, nothing else.
// The user picks with View ▸ Map ▸ Model Frame; until they do, the map uses the
// model frame only when a sparse model exists and nothing could be placed in a CRS.
//
// Layer list order is draw order, bottom first: by default the reference rasters,
// then the computed products, then the vector layers, until the Layers panel
// restacks them (core/products/mapOrder.js).

// The user's explicit choice ('crs' | 'model'), null = automatic. Session-scoped
// and shared by every caller, like the other map view toggles.
const frameChoice = ref(null)
// The layer the map's Measure tools run against (a layer id), null = automatic.
const measureChoice = ref(null)

export function useMapProducts() {
  const recon = useReconstructionStore()
  const external = useExternalStore()
  const projects = useProjectsStore()
  const imagesStore = useImagesStore()
  const posesStore = usePosesStore()
  const gcpsStore = useGcpsStore()
  const footprintsStore = useFootprintsStore()

  const productById = (id) => recon.rasterProducts.find((p) => p.id === id) ?? null
  const hasModel = computed(() => !!recon.mainSparseCloud?.cameras?.size)

  // Anything with a CRS position: a georeference, GPS, imported poses, GCPs with
  // coordinates, or an on-map reference raster.
  const hasCrsContent = computed(
    () =>
      recon.currentFrameSignature?.source === 'georef' ||
      imagesStore.images.some((img) => img.meta?.gpsLat != null) ||
      posesStore.poses.some((p) => p.enabled !== false) ||
      gcpsStore.gcps.some((g) => Number.isFinite(g.x) && Number.isFinite(g.y)) ||
      external.mapRasters.length > 0,
  )

  const mode = computed(() => {
    if (!hasModel.value) return 'crs'
    if (frameChoice.value) return frameChoice.value
    return hasCrsContent.value ? 'crs' : 'model'
  })
  function toggleModelFrame() {
    frameChoice.value = mode.value === 'model' ? 'crs' : 'model'
  }

  // The map's local frame, resolved through THE resolver (effectiveFrameSpec, as
  // every product is) and rebuilt exactly as the products worker would build it
  // (frameSpec.js). Async because the resolver is; a token drops stale answers.
  const modelFrame = shallowRef(null) // { frame, unit } | null
  let token = 0
  watch(
    [() => recon.mainSparseCloud, () => recon.currentFrameSignature, () => recon.orientation],
    async () => {
      const t = ++token
      const cloud = recon.mainSparseCloud
      if (!cloud?.cameras?.size) {
        modelFrame.value = null
        return
      }
      try {
        const resolved = await recon.effectiveFrameSpec({ crs: 'local' })
        if (t !== token) return
        const frame = frameFromSpec(resolved.frameSpec, [...cloud.cameras.values()], cloud.points ?? [])
        modelFrame.value = { frame, unit: resolved.unit === 'm' ? 'm' : 'model units' }
      } catch {
        if (t === token) modelFrame.value = null
      }
    },
    { immediate: true },
  )

  // The georeferenced model in the project CRS, for the Photos layer's ground grids:
  // the georeference already fitted for the current CRS, as the frame signature
  // carries it (nothing is fitted for this), else null.
  const crsFrame = computed(() => georefFrameOf(recon.currentFrameSignature))

  // Each aligned photo's ground grid in a map frame (core/products/photoGrid.js
  // photoGridBuilder), made when the Photos layer first draws it and kept per frame,
  // cloud and lens. On the main thread, measured: ~0.3 ms a photo and ~70 ms for the
  // surface of 300,000 tie points, and only the photos drawn are cast.
  const gridCaches = new WeakMap() // frame → { cloud, frameModel, gridFor }
  let gridSerial = 0
  function photoGridsIn(frame) {
    const cloud = recon.mainSparseCloud
    if (!frame || !cloud?.cameras?.size) return null
    const frameModel = recon.frameModelFor
    let cache = gridCaches.get(frame)
    if (!cache || cache.cloud !== cloud || cache.frameModel !== frameModel) {
      const build = photoGridBuilder({
        cameras: cloud.cameras,
        pos: cloud.points?.pos,
        toMap: frame.fromSfm,
        frameModel,
      })
      // A key per grid, so the layer knows when a photo's mesh changed.
      const gridFor = (img) => {
        const grid = build(img)
        if (grid && !grid.key) grid.key = `grid${++gridSerial}`
        return grid
      }
      cache = { cloud, frameModel, gridFor }
      gridCaches.set(frame, cache)
    }
    return cache.gridFor
  }

  // Registered camera centres in the model frame (the model map's only vectors).
  const modelCameras = computed(() => {
    const f = modelFrame.value?.frame
    const cloud = recon.mainSparseCloud
    if (!f || !cloud?.cameras) return []
    const byUuid = new Map(imagesStore.images.map((img) => [img.uuid, img]))
    const cams = []
    for (const [uuid, cam] of cloud.cameras) {
      const img = byUuid.get(uuid)
      cams.push({ imageId: img?.id ?? null, imageName: img?.name ?? uuid.slice(0, 8), R: cam.R, t: cam.t })
    }
    return modelMapCameras(cams, f)
  })

  // The model map's viewer frame: its projection code, unit label and extent.
  // The extent comes from the cameras only, so toggling a layer never rebuilds the
  // map; its generous padding covers every product of the same model. `key`
  // changes exactly when the map must be rebuilt.
  const mapFrame = computed(() => {
    if (mode.value !== 'model' || !modelFrame.value) return null
    const extent = modelMapExtent(modelCameras.value)
    const unit = modelFrame.value.unit
    return { code: MODEL_MAP_CRS, unit, extent, key: `${MODEL_MAP_CRS}|${unit}|${extent.join(',')}` }
  })

  const view = computed(() => {
    if (mode.value === 'crs') return { mode: 'crs' }
    if (!modelFrame.value) return null
    const stale = new Set(recon.rasterProducts.filter((p) => recon.productFrameStatus(p)?.stale).map((p) => p.id))
    return { mode: 'model', frame: modelFrame.value.frame, stale }
  })

  // Every DEM and orthophoto, main or not, DEMs first (the default stack).
  const placements = computed(() =>
    view.value
      ? ['dem', 'ortho'].flatMap((kind) =>
          recon.rasterProducts
            .filter((p) => p.kind === kind)
            .map((product) => ({
              kind,
              product,
              placed: placeProductLayer(kind, product, recon.productLayers[product.id], view.value),
            })),
        )
      : [],
  )

  // A layer unticked in View ▸ Map ▸ Layers stays listed there but is not drawn,
  // probed or measured.
  const hidden = computed(() => new Set(recon.mapHidden))
  const shown = (l) => !hidden.value.has(l.id)

  const productMapLayers = computed(() =>
    placements.value
      .map((p) => p.placed?.layer)
      .filter(Boolean)
      .filter(shown),
  )

  // View ▸ Map ▸ Photos: the source images drawn on their ground grids from the aligned
  // model, or into their footprints (core/products/imageOverlay.js), as one entry of
  // the stack. The CRS map places them through the georeference, the model map in its
  // own frame (footprints, being CRS data, only on the CRS map). `items` is a function
  // so the map's deep watch never walks the meshes; `rev` changes with what is drawn.
  const photosLayer = computed(() => {
    const state = recon.imageLayer
    if (!state?.visible || hidden.value.has(IMAGE_LAYER_ID)) return null
    const crs = mode.value === 'crs'
    const items = imageOverlayItems(crs ? footprintsStore.footprintPolygons : [], imagesStore.images, {
      mode: state.mode,
      selectedId: imagesStore.selectedId,
      gridFor: photoGridsIn(crs ? crsFrame.value : modelFrame.value?.frame),
    })
    return {
      id: IMAGE_LAYER_ID,
      images: true,
      name: 'Photos',
      opacity: state.opacity ?? 1,
      rev: items.map((i) => `${i.imageId}:${i.url}:${i.key}`).join('|'),
      items: () => items,
      request: (id) => {
        const img = imagesStore.images.find((i) => i.id === id)
        if (img) imagesStore.requestThumbnail(img)
      },
    }
  })

  // Bottom first, in the order View ▸ Map ▸ Layers sets (core/products/mapOrder.js).
  // Vector layers and photos are in the project CRS, so only the CRS map has them.
  const mapLayers = computed(() =>
    stackMapLayers(
      mode.value === 'crs'
        ? [
            ...external.mapRasters.filter(shown),
            ...productMapLayers.value,
            ...(photosLayer.value ? [photosLayer.value] : []),
            ...vectorMapLayers(footprintsStore.sets).filter(shown),
          ]
        : [...productMapLayers.value, ...(photosLayer.value ? [photosLayer.value] : [])],
      recon.mapOrder,
    ),
  )
  const rasterMapLayers = computed(() => mapLayers.value.filter((l) => !l.vector && !l.images))

  // One line per thing the user asked for that this frame cannot show, so an
  // layer put "In Layers" never silently fails to appear.
  const notes = computed(() => {
    const out = placements.value
      .filter((p) => p.placed?.reason)
      .map((p) => `${productLabel(p.kind, p.product)} is not shown: ${p.placed.reason}.`)
    if (mode.value === 'model') {
      out.unshift(
        `Model frame (${modelFrame.value?.unit ?? 'model units'}, no CRS): GCPs, footprints, GPS positions, ` +
          'reference rasters and vector layers are hidden.',
      )
    }
    // Photos on the CRS map from a model with no georeference: the aligned cameras cannot
    // place them, so they fall back to footprints (flat, turned as the poses say, north
    // up when the poses have no angles), or are not drawn at all.
    if (mode.value === 'crs' && photosLayer.value && hasModel.value && !crsFrame.value) {
      out.push(
        footprintsStore.footprintPolygons.length
          ? 'Photos: the sparse model is not georeferenced, so the photos are stretched into their footprints, ' +
              'flat and turned only as far as the camera poses give angles. Reconstruct ▸ Georeference places ' +
              'them by their aligned cameras.'
          : 'Photos: the sparse model is not georeferenced, so its photos cannot be placed on this map. ' +
              'Run Reconstruct ▸ Georeference, or show them in Model Frame.',
      )
    }
    return out
  })

  // Geometry/value sources for the status-bar probe (it runs per mouse move), so
  // each is rebuilt only when its product record changes (a new object on every change).
  const sourceCache = new WeakMap()
  function sourceOf(product) {
    if (!product) return null
    if (!sourceCache.has(product)) sourceCache.set(product, createProductRasterSource(product.kind, product))
    return sourceCache.get(product)
  }

  // A block-built DEM (SAT-3) answers the probe from its COG: the full-resolution cell
  // under the cursor, read as a one-cell window in the worker. The probe stays sync —
  // until the read lands it shows the overview's value, and `fullCell` (reactive) makes
  // the status bar re-probe when it does. One read in flight; the newest cell next.
  const fullCell = shallowRef(null) // { key, value }
  let cellBusy = false,
    cellWanted = null
  function fullResolutionProbe(hit, dem, x, y) {
    const col = Math.floor((x - dem.originX) / dem.fullGsd),
      row = Math.floor((dem.originY - y) / dem.fullGsd)
    const key = `${dem.createdAt}:${col}:${row}`
    if (fullCell.value?.key === key) return { ...hit, value: fullCell.value.value }
    cellWanted = { key, dem, x: dem.originX + (col + 0.5) * dem.fullGsd, y: dem.originY - (row + 0.5) * dem.fullGsd }
    if (!cellBusy) queueMicrotask(pumpCell)
    return { ...hit, pending: true }
  }
  async function pumpCell() {
    if (cellBusy) return
    cellBusy = true
    while (cellWanted) {
      const { key, dem, x, y } = cellWanted
      cellWanted = null
      let value = null
      try {
        const w = await readDemWindow({ dem: demRef(dem), rect: { minX: x, maxX: x, minY: y, maxY: y }, maxCells: 1 })
        value = w && Number.isFinite(w.data[0]) ? w.data[0] : null
      } catch {
        value = null
      }
      fullCell.value = { key, value }
    }
    cellBusy = false
  }

  // Sync probe for the map status bar at a point in the MAP's coordinates: the
  // topmost layer whose extent covers it, in the order View ▸ Map ▸ Layers stacks them
  // (a reference raster may sit above the DEM) — same contract as
  // useExternalStore.probeRasterAt, which reads a reference raster. A computed
  // product's planes are always in memory.
  function probeAt(x, y) {
    const layers = rasterMapLayers.value
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i]
      if (!layer.productId) {
        const hit = external.probeRasterAt(x, y, hidden.value, layer.id)
        if (hit) return hit
        continue
      }
      let rx = x,
        ry = y
      if (layer.offset) {
        rx = x - layer.offset[0]
        ry = y - layer.offset[1]
      } else if (layer.crs !== projects.currentCrs) {
        try {
          ;[rx, ry] = transform([x, y], projects.currentCrs, layer.crs)
        } catch {
          continue
        }
      }
      const product = productById(layer.productId)
      const src = sourceOf(product)
      const px = src?.worldToPixel(rx, ry)
      if (!px || px.col < 0 || px.row < 0 || px.col >= layer.width || px.row >= layer.height) continue
      const hit = {
        id: layer.id,
        name: layer.name,
        kind: layer.kind,
        loaded: true,
        value: layer.kind === 'dem' ? src.cellValueAt(rx, ry) : null,
      }
      if (layer.kind === 'dem' && product.cog) return fullResolutionProbe(hit, product, rx, ry)
      return hit
    }
    return null
  }

  // ── Measuring on the map ─────────────────────────────────────────────
  // Targets are the map's raster layers and, on the CRS map, the map itself (Ruler
  // and Area on the WGS84 ellipsoid, measurementRecord.js mapMeasureRecord). The
  // model frame has no ellipsoid, so there only its rasters measure. Automatic
  // choice: the first DEM, since only a DEM serves every tool (profile, volume) —
  // else the top raster, else the map.
  // One record per CRS: the measuring window starts afresh when its record changes.
  const mapRecord = computed(() => (mode.value === 'crs' ? mapMeasureRecord(projects.currentCrs) : null))
  const measureTargets = computed(() => [
    ...rasterMapLayers.value.map((l) => ({
      id: l.id,
      name: l.name,
      kind: l.kind === 'dem' ? 'dem' : 'ortho',
    })),
    ...(mapRecord.value ? [{ id: MAP_TARGET_ID, name: 'Map', kind: 'map' }] : []),
  ])
  const measureTargetId = computed(() => {
    const ts = measureTargets.value
    if (!ts.length) return null
    if (measureChoice.value && ts.some((t) => t.id === measureChoice.value)) return measureChoice.value
    const rasters = ts.filter((t) => t.kind !== 'map')
    return (rasters.find((t) => t.kind === 'dem') ?? rasters[rasters.length - 1] ?? ts[0]).id
  })
  function setMeasureTarget(id) {
    measureChoice.value = id
  }
  // What RasterMeasurements needs for the target: the record it stamps and labels
  // measurements with, its RasterSource (computed or imported alike — an imported
  // one only once hydrated), and a computed product's frame status.
  const measureTarget = computed(() => {
    if (measureTargetId.value === MAP_TARGET_ID && mapRecord.value) {
      const product = mapRecord.value
      return { layer: { id: MAP_TARGET_ID, crs: product.crs }, product, source: null, kind: 'map', frameStatus: null }
    }
    const layer = rasterMapLayers.value.find((l) => l.id === measureTargetId.value)
    if (!layer) return null
    const kind = layer.kind === 'dem' ? 'dem' : 'ortho'
    if (layer.product) {
      const product = productById(layer.productId)
      return { layer, product, source: sourceOf(product), kind, frameStatus: recon.productFrameStatus(product) }
    }
    return { layer, product: layer, source: external.sources.get(layer.id) ?? null, kind, frameStatus: null }
  })

  // ── Markers on the model map ────────────────────────────────────────────────
  // Triangulated from their marks (the scale-bar endpoint path) and taken into
  // the map frame. Only computed while the model map is showing.
  const modelMarkers = shallowRef([])
  let markerToken = 0
  watch(
    [() => mode.value, () => modelFrame.value, () => gcpsStore.gcps],
    async () => {
      const t = ++markerToken
      const f = modelFrame.value?.frame
      if (mode.value !== 'model' || !f) {
        modelMarkers.value = []
        return
      }
      try {
        const list = await recon.markerPositions()
        if (t !== markerToken) return
        modelMarkers.value = list.map((m) => {
          const [x, y] = f.fromSfm(m.pos)
          return { id: m.id, name: m.name, x, y }
        })
      } catch {
        if (t === markerToken) modelMarkers.value = []
      }
    },
    { deep: true, immediate: true },
  )

  return {
    mapMode: mode,
    toggleModelFrame,
    mapFrame,
    modelCameras,
    modelMarkers,
    mapNotes: notes,
    productMapLayers,
    mapLayers,
    probeAt,
    measureTargets,
    measureTargetId,
    setMeasureTarget,
    measureTarget,
  }
}
