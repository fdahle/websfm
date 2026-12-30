<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { lastImport } from '../../composables/useImportSummary.js'
import { importSummary, summaryText, trackInBox } from '../../core/io/importSummary.js'
import { t, tx } from '../../composables/useI18n.js'
import { usePlaceName } from '../../composables/usePlaceName.js'
import { photosLocation } from '../../core/places.js'

// The card an import of photos ends with: how many, from which camera, when, how
// much data, and a small map of where they were taken, its track drawn in the order
// they were taken (a drone's flight lines show as such). It reads the photos
// themselves (useImportSummary names them) and goes after a while, or with ×;
// hovering it keeps it.
const SHOW_MS = 14_000
const MAP_W = 248
const MAP_H = 120
// More dots than this draw no better at this size, only slower.
const MAP_MAX = 1500

const { images } = storeToRefs(useImagesStore())
const shown = ref(null) // the lastImport entry on display
let timer = null
let hovered = false

function close() {
  clearTimeout(timer)
  shown.value = null
}
function arm() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (!hovered) close()
  }, SHOW_MS)
}
watch(lastImport, (entry) => {
  shown.value = entry
  if (entry) arm()
})
onBeforeUnmount(() => clearTimeout(timer))

const summary = computed(() => {
  if (!shown.value) return null
  const wanted = new Set(shown.value.uuids)
  const batch = images.value.filter((img) => wanted.has(img.uuid))
  if (batch.length < 2) return null
  const s = importSummary(batch.map((img) => ({ meta: img.meta, bytes: 0 })))
  s.bytes = shown.value.bytes
  return s
})
const text = computed(() => (summary.value ? summaryText(summary.value) : null))
// The nearest town (core/places.js), once the table has loaded.
const where = computed(() =>
  summary.value?.track.length
    ? photosLocation(summary.value.track.map(([gpsLon, gpsLat]) => ({ gpsLon, gpsLat })))
    : null,
)
const place = usePlaceName(() => where.value)

const map = computed(() => {
  const track = summary.value?.track ?? []
  if (track.length < 2) return null
  const step = Math.max(1, Math.ceil(track.length / MAP_MAX))
  const pts = trackInBox(
    track.filter((_, i) => i % step === 0),
    MAP_W,
    MAP_H,
    10,
  )
  const path = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
  // Each dot fades in a little after the one before, the whole track within a second.
  const delay = 1 / pts.length
  return { pts, path, delay }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="import-card">
      <div
        v-if="text"
        class="import-card"
        role="status"
        @mouseenter="hovered = true"
        @mouseleave="
          () => {
            hovered = false
            arm()
          }
        "
      >
        <div class="import-head">
          <svg class="import-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          <span class="import-title">{{ tx(text.title) }}</span>
          <button
            class="import-close"
            :title="t('importSummary.close')"
            :aria-label="t('importSummary.close')"
            @click="close"
          >
            ×
          </button>
        </div>
        <div v-if="place" class="import-place">{{ tx(place) }}</div>
        <svg
          v-if="map"
          class="import-map"
          :viewBox="`0 0 ${MAP_W} ${MAP_H}`"
          :width="MAP_W"
          :height="MAP_H"
          role="img"
          :aria-label="t('importSummary.mapLabel')"
        >
          <path class="import-track" :d="map.path" pathLength="1" />
          <circle
            v-for="(p, i) in map.pts"
            :key="i"
            class="import-dot"
            :cx="p[0]"
            :cy="p[1]"
            r="2"
            :style="{ animationDelay: `${(i * map.delay).toFixed(3)}s` }"
          />
        </svg>
        <ul class="import-lines">
          <li v-for="(line, i) in text.lines" :key="i">
            <template v-if="Array.isArray(line)">
              <template v-for="(part, j) in line" :key="j">
                <span v-if="j" class="import-sep"> · </span>{{ tx(part) }}
              </template>
            </template>
            <template v-else>{{ tx(line) }}</template>
          </li>
        </ul>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.import-card {
  position: fixed;
  left: 16px;
  bottom: 16px;
  z-index: 9050;
  width: 272px;
  padding: 12px;
  border-radius: 10px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.3);
  color: var(--text);
  font-size: 12px;
}
.import-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.import-check {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: var(--accent-hover);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 22;
  stroke-dashoffset: 22;
  animation: import-draw 0.45s ease-out 0.1s forwards;
}
.import-title {
  flex: 1;
  font-size: 13px;
  font-weight: 600;
}
.import-close {
  border: none;
  background: none;
  color: var(--text-dim);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}
.import-close:hover {
  color: var(--text);
}
.import-place {
  margin: -4px 0 8px 26px;
  color: var(--text-dim);
}
.import-map {
  display: block;
  width: 100%;
  height: auto;
  margin-bottom: 8px;
  border-radius: 6px;
  background: var(--detail-bg);
}
.import-track {
  fill: none;
  stroke: var(--accent-hover);
  stroke-opacity: 0.45;
  stroke-width: 1;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: import-trace 1.1s ease-in-out forwards;
}
.import-dot {
  fill: var(--accent-hover);
  opacity: 0;
  animation: import-pop 0.25s ease-out forwards;
}
.import-lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--text-dim);
}
.import-lines li:first-child {
  color: var(--text);
}
.import-card-enter-active,
.import-card-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}
.import-card-enter-from,
.import-card-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
@keyframes import-draw {
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes import-trace {
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes import-pop {
  to {
    opacity: 0.9;
  }
}
@media (prefers-reduced-motion: reduce) {
  .import-check,
  .import-track,
  .import-dot {
    animation-duration: 0s;
    animation-delay: 0s !important;
  }
}
:global(:root[data-reduce-motion]) .import-check,
:global(:root[data-reduce-motion]) .import-track,
:global(:root[data-reduce-motion]) .import-dot {
  animation-duration: 0s;
  animation-delay: 0s !important;
}
</style>
