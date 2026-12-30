<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { useContextMenu } from '../../../composables/useContextMenu.js'
import { useExpandedSet } from '../../../composables/useExpandedSet.js'
import { useInlineRename } from '../../../composables/useInlineRename.js'
import ContextMenu from './ContextMenu.vue'
import { useSidebar } from './sidebarContext.js'
import { useI18n } from '../../../composables/useI18n.js'

// The vector layer rows, shared by Products (contour lines from the DEM) and
// Reference Data (imported polygon files, search areas marked on a map), as CloudRows is for clouds. Renders a
// fragment of <li>s for the section's own <ul>. Each set is managed as a unit, like
// a raster: on the map (in its Layers) or not, opacity, zoom to, download, rename, remove. The
// polygons of an imported file keep their own image link (used for spatial match
// preselection), counted in the details. The image footprints are not a layer and
// have no row (core/products/vectorLayers.js).
defineProps({
  // [{ id, name, source, kind?, visible, opacity, footprints }]
  sets: { type: Array, default: () => [] },
})
const sidebar = useSidebar()
const { t } = useI18n()

const { isExpanded, toggle: toggleExpand } = useExpandedSet()

const isLines = (set) => set.kind === 'lines'
const linkedCount = (set) => set.footprints.filter((fp) => fp.imageId).length
const kindLabel = (set) => t(`sidebar.layers.kind.${isLines(set) ? 'lines' : 'polygons'}`)
const countLabel = (set) => t('sidebar.layers.count', { lines: isLines(set) ? 'yes' : 'no', n: set.footprints.length })
const sourceLabel = (set) =>
  t(`sidebar.layers.source.${set.source === 'imported' || set.source === 'drawn' ? set.source : 'contours'}`)

const {
  editingId,
  editingName,
  setInput: setRenameInput,
  start: startRename,
  commit: commitRename,
  cancel: cancelRename,
} = useInlineRename((id, name) => sidebar.renameVectorSet({ id, name }))

const { menu: ctx, open: openCtx, close: closeMenu } = useContextMenu()
// Run a menu item against the row it was opened on, then close.
function fromMenu(fn) {
  const set = ctx.value.set
  closeMenu()
  fn(set)
}
</script>

<template>
  <template v-for="set in sets" :key="set.id">
    <li
      class="list-item"
      :class="{ selected: sidebar.isFocused('vector', set.id) }"
      :title="t('sidebar.layers.rowTitle', { name: set.name })"
      @click="sidebar.focusRow('vector', set.id)"
      @dblclick="sidebar.zoomToVectorSet(set.id)"
      @contextmenu="openCtx($event, { set })"
    >
      <button
        class="expand-btn"
        :class="{ open: isExpanded(set.id) }"
        @click.stop="toggleExpand(set.id)"
        :title="isExpanded(set.id) ? t('sidebar.layers.collapse') : t('sidebar.layers.expand')"
      ></button>
      <input
        class="map-visibility"
        type="checkbox"
        :checked="set.visible !== false"
        :aria-label="t('sidebar.layers.onMap', { name: set.name })"
        :title="t('sidebar.layers.onMapTitle')"
        @click.stop
        @change="sidebar.setVectorVisible({ id: set.id, visible: $event.target.checked })"
      />
      <input
        v-if="editingId === set.id"
        :ref="setRenameInput"
        v-model="editingName"
        class="rename-input"
        @click.stop
        @dblclick.stop
        @keydown.enter.prevent="commitRename"
        @keydown.esc.prevent.stop="cancelRename"
        @blur="commitRename"
      />
      <span v-else class="item-name">{{ set.name }}</span>
      <span class="obs-badge" :title="countLabel(set)">{{ kindLabel(set) }}</span>
    </li>
    <li v-if="isExpanded(set.id)" class="img-details" @contextmenu.stop>
      <div class="detail-row">
        <span class="detail-label">{{ t('sidebar.layers.source.label') }}</span>
        <span class="detail-value">{{ sourceLabel(set) }}</span>
      </div>
      <div class="detail-row">
        <span class="detail-label">{{ kindLabel(set) }}</span>
        <span class="detail-value">{{ t('sidebar.layers.number', { n: set.footprints.length }) }}</span>
      </div>
      <div v-if="!isLines(set)" class="detail-row">
        <span class="detail-label">{{ t('sidebar.layers.linked') }}</span>
        <span class="detail-value">{{
          t('sidebar.layers.linkedValue', { linked: linkedCount(set), total: set.footprints.length })
        }}</span>
      </div>
      <!-- Opacity only matters while the layer is up (same rule as the rasters). -->
      <div v-if="set.visible !== false" class="detail-row">
        <span class="detail-label">{{ t('sidebar.layers.opacity') }}</span>
        <span class="detail-value opacity-cell">
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="set.opacity ?? 1"
            class="opacity-slider"
            @click.stop
            @input="sidebar.setVectorOpacity({ id: set.id, opacity: Number($event.target.value) })"
          />
          <span class="opacity-pct">{{ t('sidebar.layers.opacityValue', { v: set.opacity ?? 1 }) }}</span>
        </span>
      </div>
      <button class="link-btn" @click.stop="sidebar.zoomToVectorSet(set.id)">
        {{ t('sidebar.layers.menu.zoomTo') }}
      </button>
    </li>
  </template>

  <ContextMenu :menu="ctx">
    <template #default="{ menu }">
      <!-- Groups: get at it / how it's displayed → change it → destructive, as the
           raster and cloud menus. -->
      <button class="ctx-item" @click="fromMenu((s) => sidebar.zoomToVectorSet(s.id))">
        {{ t('sidebar.layers.menu.zoomTo') }}
      </button>
      <button
        class="ctx-item"
        @click="fromMenu((s) => sidebar.setVectorVisible({ id: s.id, visible: s.visible === false }))"
      >
        {{
          menu.set.visible === false ? t('sidebar.layers.menu.addToLayers') : t('sidebar.layers.menu.removeFromLayers')
        }}
      </button>
      <button class="ctx-item" @click="fromMenu((s) => sidebar.showProductInfo({ vectorSetId: s.id }))">
        {{ t('sidebar.layers.menu.showInfo') }}
      </button>
      <button class="ctx-item" @click="fromMenu((s) => sidebar.downloadVectorSet(s.id))">
        {{ t('sidebar.layers.menu.download') }}
      </button>
      <div class="ctx-sep"></div>
      <button class="ctx-item" @click="fromMenu((s) => startRename(s.id, s.name))">
        {{ t('sidebar.layers.menu.rename') }}
      </button>
      <div class="ctx-sep"></div>
      <button class="ctx-item danger" @click="fromMenu((s) => sidebar.removeVectorSet(s.id))">
        {{ t('sidebar.layers.menu.remove') }}
      </button>
    </template>
  </ContextMenu>
</template>

<style scoped src="./sidebar-sections.css"></style>
