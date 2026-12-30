<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import 'ol/ol.css'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import OlMap from 'ol/Map'
import View from 'ol/View'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import Feature from 'ol/Feature'
import Draw, { createBox } from 'ol/interaction/Draw'
import { fromExtent } from 'ol/geom/Polygon'
import Attribution from 'ol/control/Attribution'
import Zoom from 'ol/control/Zoom'
import { Fill, Stroke, Style } from 'ol/style'
import { transformExtent } from 'ol/proj'
import '../../../utils/olProjections.js'
import ModalShell from '../ui/ModalShell.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import { makeBasemapLayer } from '../../viewers/map/mapBasemaps.js'
import { useMapSettings } from '../../../composables/useMapSettings.js'
import { useI18n, txError } from '../../../composables/useI18n.js'
import {
  parseLatLon,
  boxAround,
  normalizeBox,
  bboxFacts,
  placeSearchUrl,
  placesFromAnswer,
  NOMINATIM_ATTRIBUTION,
} from '../../../core/areaBox.js'
import { SEARCH_AREA_TUNING } from '../../../core/tuning.js'

// Find GCPs ▸ Mark on a map…: the user shows where the photos are when the project
// does not know, as a box on a satellite or street map. Find a place by name (OSM's
// Nominatim, on Search only) or go to typed coordinates, then click two opposite
// corners. Emits the box, [west, south, east, north] in degrees; the caller keeps it
// as a polygon layer (useFootprintsStore addSearchArea).
const props = defineProps({
  // The search area so far, [w, s, e, n] in degrees, drawn to start from (or null).
  initialBbox: { type: Array, default: null },
})
const emit = defineEmits(['close', 'picked'])
const { t, locale } = useI18n()
const { satelliteUrl, satelliteAttribution } = useMapSettings()

const mapEl = ref(null)
const map = shallowRef(null)
const boxSource = new VectorSource()
const bbox = ref(props.initialBbox ? [...props.initialBbox] : null)
const basemap = ref('satellite')
const BASEMAPS = computed(() => [
  { id: 'satellite', label: t('areaMap.basemap.satellite') },
  { id: 'osm', label: t('areaMap.basemap.map') },
])

const query = ref(''),
  places = ref(null),
  finding = ref(false),
  findNote = ref('')

const toMap = (b) => transformExtent(b, 'EPSG:4326', 'EPSG:3857')
const fromMap = (e) => normalizeBox(transformExtent(e, 'EPSG:3857', 'EPSG:4326'))

function fit(b, maxZoom = 16) {
  map.value?.getView().fit(toMap(b), { padding: [40, 40, 40, 40], maxZoom, duration: 250 })
}
function setBox(b) {
  bbox.value = b
  boxSource.clear()
  boxSource.addFeature(new Feature(fromExtent(toMap(b))))
  fit(b)
}

let basemapLayer = null
function showBasemap(kind) {
  if (!map.value) return
  if (basemapLayer) map.value.removeLayer(basemapLayer)
  basemapLayer = makeBasemapLayer(kind, { url: satelliteUrl.value, attribution: satelliteAttribution.value })
  if (basemapLayer) map.value.getLayers().insertAt(0, basemapLayer)
}
watch(basemap, showBasemap)

onMounted(() => {
  const accent = getComputedStyle(mapEl.value).getPropertyValue('--accent').trim() || '#3b82f6'
  const boxLayer = new VectorLayer({
    source: boxSource,
    style: [
      new Style({ stroke: new Stroke({ color: 'rgba(0, 0, 0, 0.6)', width: 4 }) }),
      new Style({
        stroke: new Stroke({ color: accent, width: 2 }),
        fill: new Fill({ color: 'rgba(255, 255, 255, 0.08)' }),
      }),
    ],
  })
  map.value = new OlMap({
    target: mapEl.value,
    layers: [boxLayer],
    view: new View({ projection: 'EPSG:3857', center: [0, 0], zoom: 2 }),
    controls: [new Zoom(), new Attribution({ collapsible: true })],
  })
  showBasemap(basemap.value)
  // Click one corner, then the opposite one; dragging still pans.
  const draw = new Draw({ source: boxSource, type: 'Circle', geometryFunction: createBox() })
  draw.on('drawstart', () => boxSource.clear())
  draw.on('drawend', (e) => {
    bbox.value = fromMap(e.feature.getGeometry().getExtent())
  })
  map.value.addInteraction(draw)
  if (bbox.value) setBox(bbox.value)
})
onBeforeUnmount(() => {
  map.value?.setTarget(undefined)
  map.value = null
})

// Coordinates go straight to a box around them; anything else is a place name.
async function find() {
  const q = query.value.trim()
  if (!q) return
  places.value = null
  findNote.value = ''
  const lonLat = parseLatLon(q)
  if (lonLat) {
    setBox(boxAround(lonLat, SEARCH_AREA_TUNING.pointBoxKm))
    return
  }
  finding.value = true
  try {
    const res = await fetch(placeSearchUrl(q, { language: locale.value }))
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim())
    places.value = placesFromAnswer(await res.json())
    if (places.value.length) goTo(places.value[0])
    else findNote.value = t('areaMap.find.none', { query: q })
  } catch (err) {
    findNote.value = t('areaMap.find.failed', { why: txError(err) })
  } finally {
    finding.value = false
  }
}
// A place moves the map; the box is still the user's to draw.
function goTo(place) {
  if (place.bbox) fit(place.bbox, 15)
  else fit(boxAround(place.centre, SEARCH_AREA_TUNING.pointBoxKm), 15)
}

const boxLine = computed(() => (bbox.value ? t('areaMap.box', bboxFacts(bbox.value)) : t('areaMap.drawHint')))
</script>

<template>
  <ModalShell :title="t('areaMap.title')" width="780px" @close="emit('close')">
    <p class="am-intro">{{ t('areaMap.intro') }}</p>
    <form class="am-find" @submit.prevent="find">
      <input
        v-model="query"
        class="field-input wide"
        type="search"
        :placeholder="t('areaMap.find.placeholder')"
        :aria-label="t('areaMap.find.label')"
      />
      <button
        class="btn"
        type="submit"
        :disabled="!query.trim() || finding"
        :title="finding ? t('areaMap.find.busy') : !query.trim() ? t('areaMap.find.empty') : null"
      >
        {{ t('areaMap.find.go') }}
      </button>
      <SegmentedControl v-model="basemap" class="am-basemap" :options="BASEMAPS" />
    </form>
    <p v-if="finding" class="am-line" role="status">{{ t('areaMap.find.asking') }}</p>
    <p v-else-if="findNote" class="am-line" role="status">{{ findNote }}</p>
    <ul v-if="places?.length > 1" class="am-places">
      <li v-for="(p, i) in places" :key="i">
        <button class="link-btn" type="button" @click="goTo(p)">{{ p.name }}</button>
      </li>
    </ul>
    <div ref="mapEl" class="am-map"></div>
    <p class="am-line">{{ boxLine }}</p>
    <p class="field-hint">{{ t('areaMap.note', { attribution: NOMINATIM_ATTRIBUTION }) }}</p>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        :disabled="!bbox"
        :title="bbox ? null : t('areaMap.disabled.noBox')"
        @click="emit('picked', bbox)"
      >
        {{ t('areaMap.use') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.am-intro,
.am-line {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-dim);
}
.am-find {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.am-find .field-input {
  flex: 1 1 260px;
}
.am-basemap {
  margin-left: auto;
}
.am-places {
  margin: 0;
  padding: 0 0 0 16px;
  font-size: 12px;
  max-height: 96px;
  overflow: auto;
}
.am-map {
  width: 100%;
  height: 380px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg);
  cursor: crosshair;
}
</style>
