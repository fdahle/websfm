// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The shared page's map: the coloured DEM over the orthophoto, an optional before/after
// comparison layer with a draggable vertical swipe bar, DEM of difference, vector overlays,
// position and height under the cursor, and distances and areas on the ellipsoid.
import OlMap from 'ol/Map.js'
import View from 'ol/View.js'
import Feature from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import MultiPoint from 'ol/geom/MultiPoint.js'
import Polygon from 'ol/geom/Polygon.js'
import Draw from 'ol/interaction/Draw.js'
import TileLayer from 'ol/layer/Tile.js'
import VectorLayer from 'ol/layer/Vector.js'
import XYZ from 'ol/source/XYZ.js'
import VectorSource from 'ol/source/Vector.js'
import ScaleLine from 'ol/control/ScaleLine.js'
import { defaults } from 'ol/control/defaults.js'
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj.js'
import { Circle, Fill, Stroke, Style } from 'ol/style.js'
import { ellipsoidArea, geodesicLength } from '../core/products/geodesic.js'
import { RAMPS } from '../core/products/colormap.js'
import { el, press, toggle } from './dom.js'
import { heightAt } from './heights.js'

const LINE = '#e8590c'
const VECTOR_COLOURS = ['#0c8599', '#7048e8', '#2b8a3e', '#d9480f', '#1864ab']

export function openMap(target, share, { panel, readout, w }) {
  const m = share.map
  const extent = transformExtent(m.bbox, 'EPSG:4326', 'EPSG:3857')
  const tiles = (l, ext = extent) =>
    new TileLayer({
      extent: l.bbox ? transformExtent(l.bbox, 'EPSG:4326', 'EPSG:3857') : ext,
      source: new XYZ({ url: l.url, minZoom: l.minZoom, maxZoom: l.maxZoom, transition: 0 }),
    })
  const background =
    m.background &&
    new TileLayer({ source: new XYZ({ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 }) })
  const dem = m.dem && tiles(m.dem)
  const ortho = m.ortho && tiles(m.ortho)
  const compare = m.compare && tiles(m.compare)
  const dod = m.dod && tiles(m.dod)
  const cameras =
    m.cameras &&
    new VectorLayer({
      source: new VectorSource({ features: [new Feature(new MultiPoint(m.cameras.map((c) => fromLonLat(c))))] }),
      style: new Style({
        image: new Circle({
          radius: 4,
          fill: new Fill({ color: '#1971c2' }),
          stroke: new Stroke({ color: '#fff', width: 1.5 }),
        }),
      }),
    })
  const vectorGroup = []
  if (m.vectors?.layers?.length) {
    m.vectors.layers.forEach((meta, idx) => {
      const colour = VECTOR_COLOURS[idx % VECTOR_COLOURS.length]
      const layer = new VectorLayer({
        source: new VectorSource(),
        style: new Style({
          stroke: new Stroke({ color: colour, width: 2 }),
          fill: meta.kind === 'polygons' ? new Fill({ color: `${colour}22` }) : undefined,
        }),
      })
      vectorGroup.push({ meta, layer })
    })
  }
  const drawn = new VectorSource()
  const drawStyle = new Style({
    stroke: new Stroke({ color: LINE, width: 3 }),
    fill: new Fill({ color: `${LINE}33` }),
    image: new Circle({
      radius: 5,
      fill: new Fill({ color: LINE }),
      stroke: new Stroke({ color: '#fff', width: 1.5 }),
    }),
  })
  const map = new OlMap({
    target,
    layers: [
      background,
      ortho,
      dem,
      compare,
      dod,
      ...vectorGroup.map((v) => v.layer),
      cameras,
      new VectorLayer({ source: drawn, style: drawStyle }),
    ].filter(Boolean),
    controls: defaults({ attribution: false, rotate: false }).extend([new ScaleLine()]),
    view: new View({ maxZoom: 26 }),
  })
  target.tabIndex = 0 // arrows and +/− move the map
  target.setAttribute('aria-label', w.t('map'))
  map.getView().fit(extent, { padding: [20, 20, 20, 20] })

  // ── Swipe comparison bar ──
  let split = 0.5,
    swipeOn = !!compare
  let swipeBar = null
  if (compare) {
    swipeBar = el(
      'div',
      { className: 'swipe', tabIndex: 0 },
      el('span', { className: 'swipe-knob', textContent: '‹ ›' }),
    )
    swipeBar.setAttribute('role', 'slider')
    swipeBar.setAttribute('aria-label', w.t('swipeSplit'))
    swipeBar.setAttribute('aria-valuemin', '0')
    swipeBar.setAttribute('aria-valuemax', '100')
    const setSplit = (v) => {
      split = Math.max(0.02, Math.min(0.98, v))
      swipeBar.style.left = `${(split * 100).toFixed(2)}%`
      swipeBar.setAttribute('aria-valuenow', String(Math.round(split * 100)))
      map.render()
    }
    setSplit(0.5)
    let dragging = false
    swipeBar.addEventListener('pointerdown', (e) => {
      dragging = true
      swipeBar.setPointerCapture(e.pointerId)
      e.preventDefault()
      e.stopPropagation()
    })
    swipeBar.addEventListener('pointermove', (e) => {
      if (!dragging) return
      const r = target.getBoundingClientRect()
      if (r.width > 0) setSplit((e.clientX - r.left) / r.width)
    })
    const release = () => (dragging = false)
    swipeBar.addEventListener('pointerup', release)
    swipeBar.addEventListener('pointercancel', release)
    swipeBar.addEventListener('keydown', (e) => {
      const d =
        e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : e.key === 'Home' ? -1 : e.key === 'End' ? 1 : 0
      if (!d) return
      e.preventDefault()
      e.stopPropagation()
      setSplit(split + d)
    })
    target.append(swipeBar)

    compare.on('prerender', (ev) => {
      if (!swipeOn) return
      const ctx = ev.context
      const x = Math.round(ctx.canvas.width * split)
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, 0, ctx.canvas.width - x, ctx.canvas.height)
      ctx.clip()
    })
    compare.on('postrender', (ev) => {
      if (swipeOn) ev.context.restore()
    })
  }

  // ── Position and height ──
  let grid = null,
    compareGrid = null,
    dodGrid = null
  const loadGrid = (h, assign) =>
    h &&
    fetch(h.url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => assign(b && new Uint16Array(b)))
      .catch(() => {})
  loadGrid(m.heights, (g) => (grid = g))
  loadGrid(m.compare?.heights, (g) => (compareGrid = g))
  loadGrid(m.dod?.heights, (g) => (dodGrid = g))

  const height = (lon, lat) => (grid ? heightAt(m.heights, grid, lon, lat) : null)
  const compareHeight = (lon, lat) => (compareGrid ? heightAt(m.compare.heights, compareGrid, lon, lat) : null)
  const dodHeight = (lon, lat) => (dodGrid ? heightAt(m.dod.heights, dodGrid, lon, lat) : null)

  map.on('pointermove', (ev) => {
    const [lon, lat] = toLonLat(ev.coordinate)
    const z = height(lon, lat)
    const parts = [`${lat.toFixed(6)}, ${lon.toFixed(6)}`]
    const unit = m.dem?.unit ?? m.compare?.unit ?? m.dod?.unit ?? 'm'
    if (z != null) parts.push(`${w.t('about')} ${w.n(z, 1)} ${unit}`)
    if (compare?.getVisible() && m.compare?.heights) {
      const z2 = compareHeight(lon, lat)
      if (z2 != null) parts.push(`${m.compare.name}: ${w.n(z2, 1)} ${m.compare.unit ?? unit}`)
    }
    const dz = dod?.getVisible()
      ? dodHeight(lon, lat)
      : z != null && compare?.getVisible() && m.compare?.heights
        ? (() => {
            const z2 = compareHeight(lon, lat)
            return z2 == null ? null : z - z2
          })()
        : null
    if (dz != null) parts.push(w.t('diff', `${dz >= 0 ? '+' : ''}${w.n(dz, 2)} ${m.dod?.unit ?? unit}`))
    readout.textContent = parts.join(' · ')
  })

  // ── Vector overlays ──
  if (m.vectors?.url && vectorGroup.length) {
    fetch(m.vectors.url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.sets) return
        const byId = new Map(vectorGroup.map((v) => [v.meta.id, v.layer.getSource()]))
        for (const s of data.sets) {
          const src = byId.get(s.id)
          if (!src) continue
          const feats = []
          for (const f of s.features ?? []) {
            const g = f.geometry
            if (g?.type === 'LineString' && g.coordinates?.length > 1)
              feats.push(new Feature(new LineString(g.coordinates.map((c) => fromLonLat(c)))))
            else if (g?.type === 'MultiLineString')
              for (const line of g.coordinates ?? [])
                if (line.length > 1) feats.push(new Feature(new LineString(line.map((c) => fromLonLat(c)))))
            if (g?.type === 'Polygon' && g.coordinates?.length)
              feats.push(new Feature(new Polygon(g.coordinates.map((r) => r.map((c) => fromLonLat(c))))))
            else if (g?.type === 'MultiPolygon')
              for (const poly of g.coordinates ?? [])
                if (poly.length) feats.push(new Feature(new Polygon(poly.map((r) => r.map((c) => fromLonLat(c))))))
          }
          src.addFeatures(feats)
        }
      })
      .catch(() => {})
  }

  // ── Layers ──
  const row = (...children) => panel.append(el('div', { className: 'row' }, ...children))
  const check = (label, layer, on = true, then) => {
    const input = el('input', { type: 'checkbox', checked: on })
    const set = () => {
      layer.setVisible(input.checked)
      then?.(input.checked)
    }
    input.addEventListener('change', set)
    set()
    return el('label', {}, input, ` ${label}`)
  }
  if (ortho) row(check(w.t('ortho'), ortho))
  if (dem) {
    // Over the orthophoto, so off until the visitor wants it; the slider lets what is below show.
    const slider = el('input', { type: 'range', min: 0, max: 100, value: 100 })
    slider.setAttribute('aria-label', w.t('opacity'))
    slider.title = w.t('opacity')
    slider.addEventListener('input', () => dem.setOpacity(slider.value / 100))
    const below = !!(ortho || background)
    row(
      check(w.t('dem'), dem, !ortho, (on) => (slider.hidden = !on || !below)),
      legend(m.dem, w),
    )
    row(slider)
  }
  if (compare) {
    const base = !!(ortho || dem || background)
    const slider = el('input', { type: 'range', min: 0, max: 100, value: 100 })
    slider.setAttribute('aria-label', w.t('compareOpacity'))
    slider.title = w.t('compareOpacity')
    slider.addEventListener('input', () => compare.setOpacity(slider.value / 100))
    const swipeBtn = toggle(w.t('swipe'), () => {
      swipeOn = !swipeOn
      press(swipeBtn, swipeOn)
      syncCompareUi(compare.getVisible())
      map.render()
    })
    press(swipeBtn, swipeOn)
    const syncCompareUi = (on) => {
      swipeBtn.hidden = !on || !base
      if (swipeBar) swipeBar.hidden = !on || !base || !swipeOn
      slider.hidden = !on || !base || swipeOn
    }
    row(
      check(w.t('compare', m.compare.name), compare, true, syncCompareUi),
      swipeBtn,
      ...(m.compare.ramp ? [legend(m.compare, w)] : []),
    )
    row(slider)
  }
  if (dod) {
    const slider = el('input', { type: 'range', min: 0, max: 100, value: 100 })
    slider.setAttribute('aria-label', w.t('dodOpacity'))
    slider.title = w.t('dodOpacity')
    slider.addEventListener('input', () => dod.setOpacity(slider.value / 100))
    const hasBelow = !!(ortho || dem || compare || background)
    row(
      check(w.t('dod'), dod, !ortho && !compare, (on) => (slider.hidden = !on || !hasBelow)),
      legend(m.dod, w),
    )
    row(slider)
  }
  for (const v of vectorGroup) row(check(v.meta.name, v.layer, true))
  if (cameras) row(check(w.t('cameras'), cameras))

  // ── Measuring ──
  const result = el('output', { className: 'result' })
  let draw = null
  const buttons = {}
  const stop = () => {
    if (draw) map.removeInteraction(draw)
    draw = null
    for (const b of Object.values(buttons)) press(b, false)
  }
  const start = (kind) => {
    const again = draw?.kind === kind
    stop()
    if (again) return
    drawn.clear()
    result.textContent = w.t(kind === 'area' ? 'drawArea' : 'drawLine')
    draw = new Draw({ source: drawn, type: kind === 'area' ? 'Polygon' : 'LineString', style: drawStyle })
    draw.kind = kind
    draw.on('drawstart', ({ feature }) => {
      drawn.clear()
      feature.getGeometry().on('change', ({ target: g }) => (result.textContent = measured(g, w)))
    })
    draw.on('drawend', ({ feature }) => (result.textContent = measured(feature.getGeometry(), w)))
    map.addInteraction(draw)
    press(buttons[kind], true)
  }
  buttons.distance = toggle(w.t('distance'), () => start('distance'))
  buttons.area = toggle(w.t('area'), () => start('area'))
  const clear = el('button', { type: 'button', textContent: w.t('clear') })
  const reset = () => {
    stop()
    drawn.clear()
    result.textContent = ''
  }
  clear.addEventListener('click', reset)
  row(buttons.distance, buttons.area, clear)
  panel.append(result)
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !target.hidden) draw ? draw.abortDrawing() : reset()
  })

  return {
    map,
    height,
    compareHeight,
    dodHeight,
    get split() {
      return split
    },
    setActive: (on) => on && map.updateSize(),
  }
}

// A drawn line's length or a polygon's area, on the ellipsoid.
export function measured(geometry, w) {
  if (geometry.getType() === 'Polygon') {
    const ring = geometry.getCoordinates()[0].map((c) => toLonLat(c))
    return ring.length > 3 ? w.area(ellipsoidArea(ring.slice(0, -1))) : ''
  }
  return w.length(geodesicLength(geometry.getCoordinates().map((c) => toLonLat(c))))
}

function legend({ min, max, ramp, unit }, w) {
  const colour = RAMPS[ramp] ?? RAMPS.turbo
  const stops = Array.from({ length: 9 }, (_, i) => `rgb(${colour(i / 8).join(',')})`)
  const bar = el('span', { className: 'ramp' })
  bar.style.background = `linear-gradient(90deg, ${stops.join(',')})`
  return el('span', { className: 'legend' }, w.n(min, 1), bar, `${w.n(max, 1)} ${unit}`)
}
