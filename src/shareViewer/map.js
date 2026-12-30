// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The shared page's map: the coloured DEM over the orthophoto, position and height under the
// cursor, and distances and areas on the ellipsoid.
import OlMap from 'ol/Map.js'
import View from 'ol/View.js'
import Feature from 'ol/Feature.js'
import MultiPoint from 'ol/geom/MultiPoint.js'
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

export function openMap(target, share, { panel, readout, w }) {
  const m = share.map
  const extent = transformExtent(m.bbox, 'EPSG:4326', 'EPSG:3857')
  const tiles = (l) =>
    new TileLayer({ extent, source: new XYZ({ url: l.url, minZoom: l.minZoom, maxZoom: l.maxZoom, transition: 0 }) })
  const background =
    m.background &&
    new TileLayer({ source: new XYZ({ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 }) })
  const dem = m.dem && tiles(m.dem)
  const ortho = m.ortho && tiles(m.ortho)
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
    layers: [background, ortho, dem, cameras, new VectorLayer({ source: drawn, style: drawStyle })].filter(Boolean),
    controls: defaults({ attribution: false, rotate: false }).extend([new ScaleLine()]),
    view: new View({ maxZoom: 26 }),
  })
  target.tabIndex = 0 // arrows and +/− move the map
  target.setAttribute('aria-label', w.t('map'))
  map.getView().fit(extent, { padding: [20, 20, 20, 20] })

  // ── Position and height ──
  let grid = null
  if (m.heights)
    fetch(m.heights.url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => (grid = b && new Uint16Array(b)))
      .catch(() => {}) // the map works without its heights
  const height = (lon, lat) => (grid ? heightAt(m.heights, grid, lon, lat) : null)
  map.on('pointermove', (ev) => {
    const [lon, lat] = toLonLat(ev.coordinate)
    const z = height(lon, lat)
    readout.textContent =
      `${lat.toFixed(6)}, ${lon.toFixed(6)}` + (z == null ? '' : ` · ${w.t('about')} ${w.n(z, 1)} ${m.dem.unit}`)
  })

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
