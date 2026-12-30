<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useExternalStore } from '../../../stores/useExternalStore.js'
import { useFootprintsStore } from '../../../stores/useFootprintsStore.js'
import { vectorSection } from '../../../core/products/vectorLayers.js'
import { crsAxisReason } from '../../../core/crs.js'
import CloudRows from './CloudRows.vue'
import VectorRows from './VectorRows.vue'
import { useContextMenu } from '../../../composables/useContextMenu.js'
import { useExpandedSet } from '../../../composables/useExpandedSet.js'
import { useInlineRename } from '../../../composables/useInlineRename.js'
import ContextMenu from './ContextMenu.vue'
import { useSidebar } from './sidebarContext.js'
import { t, tx, uiLocale } from '../../../composables/useI18n.js'

// Evidence you brought in: imported dense/mesh clouds, imported georeferenced
// rasters (reference DEM / orthophoto) and imported polygon files. The pipeline never overwrites anything
// in here — that's the whole point of the section, and it's the one thing the
// old type-split "Clouds vs Products" taxonomy could not express.
const props = defineProps({
  open: { type: Boolean, default: true },
  // Imported (imported:true) kind:'dense' | 'mesh' clouds.
  clouds: { type: Array, default: () => [] },
})
const emit = defineEmits(['toggle'])
const sidebar = useSidebar()
// External rasters (metadata only — the pixel plane is loaded lazily, so a row
// renders long before any plane is in memory).
const { rasters, pendingRasters } = storeToRefs(useExternalStore())
const { sets: vectorSets } = storeToRefs(useFootprintsStore())
const polygonSets = computed(() => vectorSets.value.filter((s) => vectorSection(s) === 'reference'))
const itemCount = computed(
  () => props.clouds.length + rasters.value.length + pendingRasters.value.length + polygonSets.value.length,
)

const { isExpanded: isRasterExpanded, toggle: toggleRasterExpand } = useExpandedSet()

const kindLabel = (k) => t('sidebar.reference.kind', { kind: k })
// `d` significant digits in the user's language, or a dash.
const num = (v, d = 3) =>
  Number.isFinite(v) ? v.toLocaleString(uiLocale(), { minimumSignificantDigits: d, maximumSignificantDigits: d }) : '—'

// A raster whose vertical datum we could not determine is a standing hazard in
// polar work (ellipsoid-vs-geoid runs tens of metres in Antarctica), so the
// warning lives on the row itself, not only in the report that consumes it.
const datumWarn = (r) => r.kind === 'dem' && (!r.verticalDatum || r.verticalDatum === 'unknown')

// A raster with no preview PNG can't be drawn on the map (the layer renders the
// preview, never the lazily-loaded plane — see useExternalStore.mapRasters), so
// the toggle is hidden rather than offered and silently doing nothing.
const canMap = (r) => !!r.previewDataUrl && !!r.crs && !r.crsUnresolved
// Why a raster cannot go on the map (its map checkbox's tooltip); its own tab still opens.
const axisReason = (r) => {
  const m = crsAxisReason(r.crs)
  return m ? tx(m) : null
}
const mapBlocker = (r) =>
  !r.crs
    ? t('sidebar.reference.noCrs')
    : r.crsUnresolved
      ? (axisReason(r) ?? t('sidebar.reference.crsUnresolved', { crs: r.crs }))
      : !r.previewDataUrl
        ? t('sidebar.reference.noPreview')
        : ''

const {
  editingId: editingRasterId,
  editingName,
  setInput: setRenameInput,
  start: startRename,
  commit: commitRename,
  cancel: cancelRename,
} = useInlineRename((id, name) => sidebar.renameRaster({ id, name }))

const { menu: ctx, open: openCtx, close: closeCtx } = useContextMenu()
// Run a menu item against the row it was opened on, then close.
function fromMenu(fn) {
  const raster = ctx.value.raster
  closeCtx()
  fn(raster)
}

// Tab id per useTabs.openRasterTab — openRaster focuses an existing tab either
// way, so only the wording changes.
const ctxOpenLabel = computed(() =>
  sidebar.openTabIds.has(`raster:${ctx.value?.raster?.id}`)
    ? t('sidebar.images.menu.switchToTab')
    : t('sidebar.images.menu.openInTab'),
)
</script>

<template>
  <div class="section">
    <button class="section-hd" @click="emit('toggle')">
      <span class="chevron">{{ open ? '▾' : '▸' }}</span>
      <span class="section-name">{{ t('sidebar.reference.title') }}</span>
      <span v-if="itemCount" class="badge">{{ itemCount }}</span>
    </button>
    <ul v-if="open" class="item-list">
      <CloudRows :clouds="clouds" />

      <li
        v-for="r in pendingRasters"
        :key="r.id"
        class="list-item loading raster-loading"
        :title="t('sidebar.reference.readingTitle', { name: r.name })"
        aria-busy="true"
      >
        <span class="raster-spinner busy-motion" aria-hidden="true"></span>
        <span class="item-name">{{ r.name }}</span>
        <span class="load-tag">{{ t('sidebar.reference.reading') }}</span>
      </li>

      <template v-for="r in rasters" :key="r.id">
        <li
          class="list-item"
          :class="{ selected: sidebar.isFocused('raster', r.id) }"
          :title="t('sidebar.products.rowTitle', { name: r.name })"
          @click="sidebar.focusRow('raster', r.id)"
          @dblclick="sidebar.openRaster(r.id)"
          @contextmenu="openCtx($event, { raster: r })"
        >
          <button
            class="expand-btn"
            :class="{ open: isRasterExpanded(r.id) }"
            @click.stop="toggleRasterExpand(r.id)"
            :title="isRasterExpanded(r.id) ? t('sidebar.layers.collapse') : t('sidebar.layers.expand')"
          ></button>
          <input
            class="map-visibility"
            type="checkbox"
            :checked="!!r.visible"
            :disabled="!canMap(r) && !r.visible"
            :aria-label="t('sidebar.layers.onMap', { name: r.name })"
            :title="canMap(r) ? t('sidebar.layers.onMapTitle') : mapBlocker(r)"
            @click.stop
            @change="sidebar.setRasterVisible({ id: r.id, visible: $event.target.checked })"
          />
          <input
            v-if="editingRasterId === r.id"
            :ref="setRenameInput"
            v-model="editingName"
            class="rename-input"
            @click.stop
            @dblclick.stop
            @keydown.enter.prevent="commitRename"
            @keydown.esc.prevent.stop="cancelRename"
            @blur="commitRename"
          />
          <span v-else class="item-name">{{ r.name }}</span>
          <span v-if="datumWarn(r)" class="warn-flag" :title="t('sidebar.reference.datumWarn')">⚠</span>
          <span class="obs-badge" :title="t('sidebar.products.sizePx', { w: r.width, h: r.height })">{{
            kindLabel(r.kind)
          }}</span>
        </li>
        <li v-if="isRasterExpanded(r.id)" class="img-details" @contextmenu.stop>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.clouds.detail.type') }}</span>
            <span class="detail-value">{{ kindLabel(r.kind) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.reference.detail.crs') }}</span>
            <span class="detail-value">{{ r.crs || t('sidebar.reference.detail.unknown') }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.products.detail.size') }}</span>
            <span class="detail-value">{{ t('sidebar.products.sizePx', { w: r.width, h: r.height }) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.products.detail.gsd') }}</span>
            <span class="detail-value">{{
              t('sidebar.reference.detail.gsdValue', { v: num(Math.abs(r.geoTransform?.scaleX)) })
            }}</span>
          </div>
          <div v-if="r.horizontalAccuracy != null" class="detail-row">
            <span class="detail-label">{{ t('sidebar.reference.detail.sigmaH') }}</span>
            <span class="detail-value">{{
              t('sidebar.reference.detail.metres', { v: num(r.horizontalAccuracy, 3) })
            }}</span>
          </div>
          <template v-if="r.kind === 'dem'">
            <div class="detail-row">
              <span class="detail-label">{{ t('sidebar.products.detail.elevation') }}</span>
              <span class="detail-value">{{
                t('sidebar.reference.detail.range', { lo: num(r.zMin, 4), hi: num(r.zMax, 4) })
              }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">{{ t('sidebar.reference.detail.vertical') }}</span>
              <span class="detail-value" :class="{ warn: datumWarn(r) }">{{
                r.verticalDatum || t('sidebar.reference.detail.unknown')
              }}</span>
            </div>
            <div v-if="r.verticalAccuracy != null" class="detail-row">
              <span class="detail-label">{{ t('sidebar.reference.detail.sigmaV') }}</span>
              <span class="detail-value">{{ num(r.verticalAccuracy, 3) }}</span>
            </div>
          </template>
          <!-- Opacity only matters while the layer is up, and an always-present
               slider that does nothing invites fiddling with it to find out why. -->
          <div v-if="r.visible" class="detail-row">
            <span class="detail-label">{{ t('sidebar.layers.opacity') }}</span>
            <span class="detail-value opacity-cell">
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                :value="r.opacity ?? 1"
                class="opacity-slider"
                @click.stop
                @input="sidebar.setRasterOpacity({ id: r.id, opacity: Number($event.target.value) })"
              />
              <span class="opacity-pct">{{ t('sidebar.layers.opacityValue', { v: r.opacity ?? 1 }) }}</span>
            </span>
          </div>
          <button class="link-btn products-open" @click.stop="sidebar.openRaster(r.id)">
            {{
              sidebar.openTabIds.has(`raster:${r.id}`)
                ? t('sidebar.images.menu.switchToTab')
                : t('sidebar.images.menu.openInTab')
            }}
          </button>
        </li>
      </template>

      <VectorRows :sets="polygonSets" />

      <li v-if="!itemCount" class="empty">
        {{ t('sidebar.reference.empty') }}
      </li>
    </ul>

    <ContextMenu :menu="ctx">
      <template #default="{ menu }">
        <!-- Groups: get at it / how it's displayed → change what it is →
             destructive. Same order as the Products and cloud menus; the map
             toggle and styling join the first group, so an unstyleable raster
             never leaves "Add to Layers" alone between two lines. -->
        <button class="ctx-item" @click="fromMenu((r) => sidebar.openRaster(r.id))">{{ ctxOpenLabel }}</button>
        <button class="ctx-item" @click="fromMenu((r) => sidebar.showProductInfo({ rasterId: r.id }))">
          {{ t('sidebar.layers.menu.showInfo') }}
        </button>
        <!-- The file exactly as imported, not a re-encode. -->
        <button class="ctx-item" @click="fromMenu((r) => sidebar.downloadRaster(r.id))">
          {{ t('sidebar.reference.menu.downloadOriginal') }}
        </button>
        <!-- A toggle, not a one-shot "show": which reference layers are up is
             something you adjust continuously while working. -->
        <button
          v-if="canMap(menu.raster)"
          class="ctx-item"
          @click="fromMenu((r) => sidebar.setRasterVisible({ id: r.id, visible: !r.visible }))"
        >
          {{ menu.raster.visible ? t('sidebar.layers.menu.removeFromLayers') : t('sidebar.layers.menu.addToLayers') }}
        </button>
        <!-- Only for rasters band math can actually change: >3 bands or deeper
             than 8-bit. An 8-bit RGB ortho has nothing to choose. -->
        <button v-if="menu.raster.styleable" class="ctx-item" @click="fromMenu((r) => sidebar.styleRaster(r.id))">
          {{ t('sidebar.reference.menu.styleBands') }}
        </button>
        <!-- A confident import never asks for these, and Fill Z / GCP picking need them. -->
        <button class="ctx-item" @click="fromMenu((r) => sidebar.rasterAccuracy(r.id))">
          {{ t('sidebar.reference.menu.accuracy') }}
        </button>

        <div class="ctx-sep"></div>
        <!-- The classifier is confident but not infallible (an 8-bit hillshade is
             a DEM by intent and imagery by content). One click beats a
             delete-and-reimport, and it's what makes skipping the modal on a
             high-confidence sniff defensible. -->
        <button
          class="ctx-item"
          @click="fromMenu((r) => sidebar.setRasterKind({ id: r.id, kind: r.kind === 'dem' ? 'ortho' : 'dem' }))"
        >
          {{ t('sidebar.reference.menu.treatAs', { kind: menu.raster.kind }) }}
        </button>
        <!-- The mirror of ImagesSection's "Convert to reference data": the ingest
             geokey sniff called this a raster, but it's really a source photo. A
             raster the app fetched (Sentinel-2) never is. -->
        <button
          v-if="!menu.raster.origin"
          class="ctx-item"
          :title="t('sidebar.reference.menu.convertTitle')"
          @click="fromMenu((r) => sidebar.convertRasterToImage(r.id))"
        >
          {{ t('sidebar.reference.menu.convert') }}
        </button>
        <button class="ctx-item" @click="fromMenu((r) => startRename(r.id, r.name))">
          {{ t('sidebar.layers.menu.rename') }}
        </button>

        <div class="ctx-sep"></div>
        <button class="ctx-item danger" @click="fromMenu((r) => sidebar.removeRaster(r.id))">
          {{ t('sidebar.layers.menu.remove') }}
        </button>
      </template>
    </ContextMenu>
  </div>
</template>

<style scoped src="./sidebar-sections.css"></style>
<style scoped>
.warn-flag {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 15px;
  color: var(--warn, #d9a441);
}
.detail-value.warn {
  color: var(--warn, #d9a441);
}

.raster-loading {
  cursor: default;
  pointer-events: none;
  opacity: 0.7;
}

.raster-spinner {
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  flex: 0 0 12px;
  border: 2px solid color-mix(in srgb, var(--text-dim) 30%, transparent);
  border-top-color: var(--text-dim);
  border-radius: 50%;
  animation: raster-spin 0.8s linear infinite;
}

@keyframes raster-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
