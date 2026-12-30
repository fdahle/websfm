// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The 2D map's layer stack: imported DEMs/orthos, computed products and the vector
// layers (contours, imported polygon files), drawn in one list under the project's
// own markers (ViewerMap.vue). Two things make the rasters cheap enough to be a
// toggle rather than a heavyweight mode:
//
//  1. **The fallback renders `previewDataUrl`, never the pixel plane.** The ≤1024 px
//     PNG is already in the index from restore, so showing a REMA tile costs no
//     decode and no memory — `ensureRasterLoaded` is deliberately NOT called here.
//     On a basemap-zoom view the tile is a few hundred screen pixels wide anyway;
//     the full plane exists for *sampling*, and that's a different question.
//  2. **The raster keeps its native CRS** (store invariant 2). We hand OpenLayers
//     the extent in the raster's own projection and let it reproject the image on
//     the fly, so this survives `handleSetCrs` with no resampling — the same
//     reason the sampler reprojects the query instead of warping the raster.
//
// A vector entry (`vector: true`, core/products/vectorLayers.js) is in the project
// CRS, the view's, and becomes an OpenLayers vector layer at its place in the stack;
// the Photos entry (`images: true`) a canvas layer drawing the source images into
// their footprints (components/viewers/map/mapImageLayer.js).
//
// Lifecycle (driven by ViewerMap's build/destroy): `createGroup()` per build,
// before the map exists; `sync()` whenever `layers()` changes; `dispose()` on
// destroy. The map itself is read from `ctx.map` at call time.

import ImageLayer from 'ol/layer/Image'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import Static from 'ol/source/ImageStatic'
import LayerGroup from 'ol/layer/Group'
import { transformExtent } from 'ol/proj'
import { meridianProjection, rasterProjection } from '../utils/olProjections.js'
import { useExternalStore } from '../stores/useExternalStore.js'
import { createGpuRasterLayer, gpuRasterStyle, disposeRasterLayer } from '../components/viewers/raster/gpuRaster.js'
import { orthoAdjustFilter } from '../utils/orthoFilter.js'
import { reconcileList } from '../core/products/mapOrder.js'
import { ensureProjection, xTurn } from '../core/crs.js'
import { rasterBounds } from '../core/io/rasterSample.js'
import { makeFootprintFeature, placeFeature } from '../components/viewers/map/mapFeatures.js'
import { footprintStyle } from '../components/viewers/map/mapStyles.js'
import { createImageOverlay } from '../components/viewers/map/mapImageLayer.js'

// An image (a data URL) with its left and right halves exchanged.
async function swapHalves(url) {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = document.createElement('canvas')
  const w = (canvas.width = img.naturalWidth)
  canvas.height = img.naturalHeight
  const g = canvas.getContext('2d', { willReadFrequently: true }),
    half = Math.round(w / 2)
  g.drawImage(img, -half, 0)
  g.drawImage(img, w - half, 0)
  return canvas.toDataURL()
}

/**
 * `ctx`: the map context (components/viewers/map/mapContext.js). `layers()`: the
 * layers on the map, in stacking order, bottom first. `modelCode()`: the model frame's
 * projection code while the map shows it (registered by build(), so never looked
 * up remotely), else undefined. `selectedId()`: the selected image, which a polygon
 * linked to it is highlighted for. `place([x, y])`: a point of the project CRS where the map
 * has it (ViewerMap.vue toMap: a map over the 180° meridian counts x on past it).
 */
export function useMapLayers(ctx, { layers: wanted, modelCode, selectedId = () => null, place = (p) => p }) {
  const vectorFeatures = (v) => v.features().map((fp) => placeFeature(makeFootprintFeature(fp), place))
  const external = useExternalStore()
  let group = null
  const layers = new Map() // id → OpenLayers layer
  // Bumped per sync and by dispose(): a sync resuming after an await abandons
  // itself once a newer sync or a teardown has happened.
  let generation = 0
  // Layers that left the list but may still be in the group, and those out of it that
  // wait for the map's next frame (see retire()).
  const retiring = new Set()
  const awaitingFrame = new Set()

  // A vector layer, tagged with the revision of the features it was built from.
  function makeVectorLayer(v) {
    const layer = new VectorLayer({
      source: new VectorSource({ features: vectorFeatures(v) }),
      style: (f) => footprintStyle(f, selectedId()),
      opacity: v.opacity ?? 1,
    })
    tagVector(layer, v)
    return layer
  }
  function tagVector(layer, v) {
    layer.set('vector', true)
    layer.set('rev', v.rev)
  }

  // The Photos layer, carrying its overlay handle (items, extent, dispose).
  function makeImagesLayer(entry) {
    const overlay = createImageOverlay({ opacity: entry.opacity ?? 1, request: entry.request, place })
    overlay.setItems(entry.items())
    overlay.layer.set('overlay', overlay)
    overlay.layer.set('rev', entry.rev)
    return overlay.layer
  }

  // Every layer leaves through here: the Photos layer releases its decoded images.
  function disposeLayer(layer) {
    layer?.get('overlay')?.dispose()
    disposeRasterLayer(layer)
  }

  // A layer that was on the map is freed only once it is out of the group and the map
  // has drawn a frame without it: until then the map's last frame still lists it, and a
  // hover test (forEachFeatureAtPixel) walks that list, which a disposed layer breaks
  // ("null is not an object (evaluating 'layer.hasRenderer')" in WebKit). A detached
  // map draws no frame and takes no pointer events, so its layers go at once.
  function retire(layer) {
    if (layer) retiring.add(layer)
  }
  function freeRetired() {
    const inGroup = new Set(group?.getLayers().getArray() ?? [])
    const out = [...retiring].filter((l) => !inGroup.has(l))
    if (!out.length) return
    for (const l of out) retiring.delete(l)
    const map = ctx.map
    if (!map?.once || !map.getTargetElement?.()) {
      out.forEach(disposeLayer)
      return
    }
    for (const l of out) awaitingFrame.add(l)
    map.once('postrender', () => {
      for (const l of out) {
        if (awaitingFrame.delete(l)) disposeLayer(l)
      }
    })
    map.render()
  }

  const viewProjection = () => ctx.map?.getView?.().getProjection() ?? null

  async function makeRasterLayer(r) {
    if (r.vector) return makeVectorLayer(r)
    if (r.images) return makeImagesLayer(r)
    // An imported raster draws its tiled display file; a computed ortho (`product:
    // true`, core/products/productLayers.js) its stored COG when the layer carries one.
    // A computed DEM, or a product the COG cannot place here, draws its preview.
    if (r.product ? !!r.cog : [1, 2].includes(r.photometric ?? 1)) {
      try {
        const file = r.product ? r.cog : await external.displayFile(r.id)
        if (file) {
          const layer = await createGpuRasterLayer(r, file, viewProjection())
          layer.set('fileKey', r.fileKey ?? r.id)
          layer.set('styleKey', JSON.stringify(gpuRasterStyle(r)))
          layer.once('postrender', () => {
            r.gpuReady = true
          })
          return layer
        }
      } catch (err) {
        console.warn('Tiled raster display failed; using preview', err)
      }
    }
    const bounds = rasterBounds({ width: r.width, height: r.height, geoTransform: r.geoTransform })
    if (!bounds) return null
    let projection = rasterProjection(r.crs, bounds, viewProjection()),
      extent = bounds,
      url = r.previewDataUrl
    if (!projection) return null
    if (projection.canWrapX() && projection !== rasterProjection(r.crs, bounds)) {
      // The whole globe on a map around the 180° meridian: one image is placed once, so its
      // halves change places and it begins at the middle of the raster.
      const half = (bounds[2] - bounds[0]) / 2
      projection = meridianProjection(r.crs)
      extent = [bounds[0] + half, bounds[1], bounds[2] + half, bounds[3]]
      url = await swapHalves(url)
    }
    const layer = new ImageLayer({
      source: new Static({
        url,
        imageExtent: extent,
        projection,
        // The preview is a decimated view of the raster, so let OL scale it up
        // rather than refuse to draw past its native size.
        imageSmoothing: true,
      }),
      opacity: r.opacity ?? 1,
    })
    // Which PNG this layer was built from. An ImageStatic's url is fixed at
    // construction, so a restyle (which swaps previewDataUrl on the same raster
    // record) can only reach the map by rebuilding the source — see sync().
    layer.set('previewUrl', r.previewDataUrl)
    // A computed ortho's brightness/contrast/gamma (the GPU path's style entries) as a
    // canvas filter around this layer's draw — the same maths (utils/orthoFilter.js).
    const filter = r.product ? orthoAdjustFilter(r.adjust) : null
    if (filter) {
      layer.on('prerender', (e) => {
        e.context.filter = filter
      })
      layer.on('postrender', (e) => {
        e.context.filter = 'none'
      })
    }
    layer.set('filter', filter)
    return layer
  }

  /**
   * A fresh, empty group for a new map. The stack sits above the basemap but below
   * the project's markers; a Group (rather than loose layers)
   * keeps that position fixed no matter when the async basemap resolves and
   * inserts itself at index 0.
   */
  function createGroup() {
    layers.clear()
    group = new LayerGroup({ layers: [] })
    return group
  }

  // Reconcile the group against `rasters()`. Diffed rather than rebuilt so that
  // dragging the opacity slider re-renders instead of tearing the image down and
  // reloading it on every input event. Takes no arguments (a watch callback).
  async function sync() {
    if (!ctx.map || !group) return
    const run = ++generation
    const want = [...(wanted() ?? [])]
    for (const r of want) {
      if (!r.vector && r.crs && r.crs !== modelCode()) await ensureProjection(r.crs).catch(() => {})
    }

    if (run !== generation || !ctx.map) return
    const seen = new Set()
    for (const r of want) {
      seen.add(r.id)
      const existing = layers.get(r.id)
      if (existing) {
        existing.setOpacity(r.opacity ?? 1)
        if (r.vector) {
          // The same features stay; new ones (a re-projection, a relink) are swapped in.
          if (existing.get('rev') !== r.rev) {
            existing.getSource().clear(true)
            existing.getSource().addFeatures(vectorFeatures(r))
            tagVector(existing, r)
          }
          continue
        }
        if (r.images) {
          if (existing.get('rev') !== r.rev) {
            existing.get('overlay').setItems(r.items())
            existing.set('rev', r.rev)
          }
          continue
        }
        if (existing.get('gpuRaster')) {
          // A GPU layer restyles in place while it draws the same file; a rebuilt
          // product (new fileKey), or one that must now draw its preview, is rebuilt.
          if ((!r.product || r.cog) && existing.get('fileKey') === (r.fileKey ?? r.id)) {
            // Only a changed style is set: setStyle compiles a new shader program (OL
            // keeps no cache of them), so calling it on every opacity step redrew the
            // orthophoto from scratch while the slider moved.
            const style = gpuRasterStyle(r)
            const key = JSON.stringify(style)
            if (existing.get('styleKey') !== key) {
              existing.setStyle(style)
              existing.set('styleKey', key)
            }
            continue
          }
        } else if (
          existing.get('previewUrl') === r.previewDataUrl &&
          existing.get('filter') === (r.product ? orthoAdjustFilter(r.adjust) : null)
        ) {
          // Opacity is a live property; the image itself is not. A restyle (or a
          // kind flip) replaces previewDataUrl in place on the same record, so an
          // unchanged url is the ONLY case that may keep its source — otherwise the
          // layer would keep painting the pre-restyle PNG until the view is torn
          // down, which is exactly the "reload the view to see it" bug.
          continue
        }
        retire(existing)
        layers.delete(r.id)
      }
      const layer = await makeRasterLayer(r)
      if (run !== generation || !ctx.map) {
        disposeLayer(layer)
        return
      }
      if (layer) layers.set(r.id, layer)
    }
    for (const [id, layer] of [...layers]) {
      if (seen.has(id)) continue
      retire(layer)
      layers.delete(id)
    }

    // Bring the collection into list order (the Layers panel's order IS the draw order,
    // so a layer moved in the list restacks on the map), touching only what changed. A
    // layer taken out of the collection leaves the map and draws again from scratch
    // when put back: clearing and refilling it on every sync redrew the orthophoto on
    // each opacity step and each Photos toggle.
    reconcileList(group.getLayers(), want.map((r) => layers.get(r.id)).filter(Boolean))
    freeRetired()
  }

  /**
   * Teardown with the map. Invalidates any sync still awaiting, and drops the
   * layers rather than leaving them attached to a detached group across a CRS
   * rebuild (the Static sources hold a decoded image each).
   */
  function dispose() {
    generation++
    for (const layer of [...layers.values(), ...retiring, ...awaitingFrame]) disposeLayer(layer)
    layers.clear()
    retiring.clear()
    awaitingFrame.clear()
    group = null
  }

  // A layer's extent in the VIEW projection, or null. Each raster keeps its native
  // CRS (see makeRasterLayer), so its bounds are transformed here; one whose CRS OL
  // does not know is skipped rather than guessed. A vector layer is in the view's CRS
  // already.
  function extentOfEntry(r) {
    if (r.images) return layers.get(r.id)?.get('overlay').extent() ?? null
    if (r.vector) {
      const e = layers.get(r.id)?.getSource().getExtent()
      return e && Number.isFinite(e[0]) ? e : null
    }
    const view = ctx.map?.getView().getProjection()
    const b = rasterBounds({ width: r.width, height: r.height, geoTransform: r.geoTransform })
    const proj = r.crs ? rasterProjection(r.crs, b) : null
    if (!b || !proj || !view) return null
    // A raster of the whole globe, on a map that begins elsewhere.
    const turn = xTurn(r.crs)
    if (turn && b[2] - b[0] >= turn * 0.99 && proj !== view) return view.getExtent()
    try {
      return transformExtent(b, proj, view)
    } catch {
      return null // unknown transform
    }
  }
  // Every on-map layer's extent (Fit View), and one layer's (the Layers panel's Zoom to).
  function extents() {
    return (wanted() ?? []).map(extentOfEntry).filter(Boolean)
  }
  function extentOf(id) {
    const r = (wanted() ?? []).find((l) => l.id === id)
    return r ? extentOfEntry(r) : null
  }

  // Re-style the vector layers (the selected image changed).
  function restyle() {
    for (const layer of layers.values()) if (layer.get('vector')) layer.changed()
  }

  return { createGroup, sync, dispose, extents, extentOf, restyle }
}
