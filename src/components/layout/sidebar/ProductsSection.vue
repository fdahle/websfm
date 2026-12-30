<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useFootprintsStore } from '../../../stores/useFootprintsStore.js'
import { vectorSection } from '../../../core/products/vectorLayers.js'
import CloudRows from './CloudRows.vue'
import VectorRows from './VectorRows.vue'
import { useContextMenu } from '../../../composables/useContextMenu.js'
import { useExpandedSet } from '../../../composables/useExpandedSet.js'
import { useInlineRename } from '../../../composables/useInlineRename.js'
import { productMapBlocker } from '../../../core/products/productLayers.js'
import ContextMenu from './ContextMenu.vue'
import { useSidebar } from './sidebarContext.js'
import { t, tx } from '../../../composables/useI18n.js'
import { useModalsStore } from '../../../stores/useModalsStore.js'
const modals = useModalsStore()

// Deliverables the app produced: computed dense/mesh clouds, the DEM/ortho rasters
// and the contour lines traced from the DEM. Split from Reference Data by *provenance*, not data type — everything
// here is re-derivable from the model. A rebuild adds a new product (or replaces the
// main one, when its dialog says so). Each one opens in its own tab, goes on the map,
// is styled and downloaded; the main one of each kind is what the next step uses.
const props = defineProps({
  open: { type: Boolean, default: true },
  // Computed (non-imported) kind:'dense' | 'mesh' clouds.
  clouds: { type: Array, default: () => [] },
})
const emit = defineEmits(['toggle'])
const sidebar = useSidebar()
// productLayers: map-layer state per raster product ({ dem: { visible, opacity }, … })
// — the same controls Reference Data has for its rasters.
const recon = useReconstructionStore()
const { rasterProducts, productLayers } = storeToRefs(recon)
const { sets: vectorSets } = storeToRefs(useFootprintsStore())
const contourSets = computed(() => vectorSets.value.filter((s) => vectorSection(s) === 'products'))

// One row per built raster, DEMs first; opening (double-click) shows it in a tab of
// its own, like an image.
const productRows = computed(() => {
  const rows = []
  for (const kind of ['dem', 'ortho']) {
    const ofKind = rasterProducts.value.filter((p) => p.kind === kind)
    for (const product of ofKind) {
      const main = recon.isMainProduct(product)
      const layer = productLayers.value[product.id]
      const status = recon.productStatus(product)
      rows.push({
        id: product.id,
        kind,
        name: product.name || t(`sidebar.products.name.${kind}`),
        product,
        main,
        // The badge only tells products apart: one DEM needs no "main".
        showMain: main && ofKind.length > 1,
        outdated: status.outdated ? status.reason : null,
        visible: !!layer?.visible,
        opacity: layer?.opacity ?? 1,
        mapBlocked: productMapBlocker(product),
      })
    }
  }
  return rows
})

const isEmpty = computed(() => !productRows.value.length && !props.clouds.length && !contourSets.value.length)
const badgeCount = computed(() => productRows.value.length + props.clouds.length + contourSets.value.length)

const { isExpanded: isProductExpanded, toggle: toggleProductExpand } = useExpandedSet()

// Tab id per useTabs.openProductTab. Opening focuses an existing tab either way;
// only the wording changes.
const openLabel = (id) =>
  t(sidebar.openTabIds.has(`product:${id}`) ? 'sidebar.images.menu.switchToTab' : 'sidebar.images.menu.openInTab')

const productUnit = (p) => (p?.unit && p.unit !== 'model' ? p.unit : t('sidebar.products.detail.modelUnits'))
const productCrs = (p) => (p?.crs === 'local' || !p?.crs ? t('sidebar.products.detail.local') : p.crs)

const {
  editingId: editingKind,
  editingName,
  setInput: setRenameInput,
  start: startRename,
  commit: commitRename,
  cancel: cancelRename,
} = useInlineRename((id, name) => sidebar.renameProduct({ id, name }))

const { menu: productCtx, open: openProductCtx, close: closeProductCtx } = useContextMenu()
// Run a menu item against the row it was opened on, then close.
function fromMenu(fn) {
  const row = productCtx.value.row
  closeProductCtx()
  fn(row)
}
// A greyed entry keeps its place and names why (.ctx-disabled swallows pointer
// events, so a title tooltip would never show).
// The product's frame never blocks the toggle: the map explains when its current
// frame cannot place a product (useMapProducts notes).
function mapCtxLabel(row) {
  if (row.visible) return t('sidebar.layers.menu.removeFromLayers')
  return row.mapBlocked ? t('sidebar.products.menu.addRebuild') : t('sidebar.layers.menu.addToLayers')
}
function toggleMap(row) {
  if (row.visible || !row.mapBlocked) sidebar.setProductVisible({ id: row.id, visible: !row.visible })
}
</script>

<template>
  <div class="section">
    <button class="section-hd" @click="emit('toggle')">
      <span class="chevron">{{ open ? '▾' : '▸' }}</span>
      <span class="section-name">{{ t('sidebar.products.title') }}</span>
      <span v-if="badgeCount" class="badge">{{ badgeCount }}</span>
    </button>
    <ul v-if="open" class="item-list">
      <CloudRows :clouds="clouds" />
      <template v-for="row in productRows" :key="row.id">
        <li
          class="list-item"
          :class="{ selected: sidebar.isFocused('product', row.id) }"
          :title="t('sidebar.products.rowTitle', { name: row.name })"
          @click="sidebar.focusRow('product', row.id)"
          @dblclick="sidebar.openProduct(row.id)"
          @contextmenu="openProductCtx($event, { row })"
        >
          <button
            class="expand-btn"
            :class="{ open: isProductExpanded(row.id) }"
            @click.stop="toggleProductExpand(row.id)"
            :title="t(isProductExpanded(row.id) ? 'sidebar.clouds.collapse' : 'sidebar.clouds.expand')"
          ></button>
          <input
            class="map-visibility"
            type="checkbox"
            :checked="row.visible"
            :disabled="row.mapBlocked && !row.visible"
            :aria-label="t('sidebar.products.addToMap', { name: row.name })"
            :title="
              row.mapBlocked && !row.visible ? t('sidebar.products.rebuildForMap') : t('sidebar.layers.onMapTitle')
            "
            @click.stop
            @change="sidebar.setProductVisible({ id: row.id, visible: $event.target.checked })"
          />
          <input
            v-if="editingKind === row.id"
            :ref="setRenameInput"
            v-model="editingName"
            class="rename-input"
            @click.stop
            @dblclick.stop
            @keydown.enter.prevent="commitRename"
            @keydown.esc.prevent.stop="cancelRename"
            @blur="commitRename"
          />
          <span v-else class="item-name">{{ row.name }}</span>
          <span
            v-if="row.product.note"
            class="note-mark"
            :title="t('note.mark', { text: row.product.note })"
            :aria-label="t('note.mark', { text: row.product.note })"
          ></span>
          <span v-if="row.showMain" class="main-badge" :title="t('sidebar.products.mainTitle')">{{
            t('sidebar.clouds.main')
          }}</span>
          <span
            v-if="row.outdated"
            class="outdated-badge"
            :title="t('sidebar.clouds.outdatedTitle', { reason: row.outdated })"
            >{{ t('sidebar.clouds.outdated') }}</span
          >
          <span
            class="obs-badge product-size"
            :title="t('sidebar.products.sizePx', { w: row.product.width, h: row.product.height })"
          >
            {{ t('sidebar.products.size', { w: row.product.width, h: row.product.height }) }}
          </span>
        </li>
        <li v-if="isProductExpanded(row.id)" class="img-details" @contextmenu.stop>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.products.detail.frame') }}</span>
            <span class="detail-value">{{ productCrs(row.product) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.products.detail.size') }}</span>
            <span class="detail-value">{{
              t('sidebar.products.sizePx', { w: row.product.width, h: row.product.height })
            }}</span>
          </div>
          <template v-if="row.kind === 'dem'">
            <div class="detail-row">
              <span class="detail-label">{{ t('sidebar.products.detail.gsd') }}</span>
              <span class="detail-value">{{
                t('sidebar.products.detail.gsdValue', { gsd: row.product.gsd, unit: productUnit(row.product) })
              }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">{{ t('sidebar.products.detail.elevation') }}</span>
              <span class="detail-value">{{
                t('sidebar.products.detail.elevationValue', { lo: row.product.zMin, hi: row.product.zMax })
              }}</span>
            </div>
          </template>
          <div v-else-if="row.product.covered != null" class="detail-row">
            <span class="detail-label">{{ t('sidebar.products.detail.coverage') }}</span>
            <span class="detail-value">{{
              t('sidebar.products.detail.percent', {
                v: Math.round((100 * row.product.covered) / (row.product.width * row.product.height)) / 100,
              })
            }}</span>
          </div>
          <!-- Opacity only matters while the layer is up (same rule as Reference Data). -->
          <div v-if="row.visible" class="detail-row">
            <span class="detail-label">{{ t('sidebar.products.detail.opacity') }}</span>
            <span class="detail-value opacity-cell">
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                :value="row.opacity"
                class="opacity-slider"
                @click.stop
                @input="sidebar.setProductOpacity({ id: row.id, opacity: Number($event.target.value) })"
              />
              <span class="opacity-pct">{{ t('sidebar.products.detail.percent', { v: row.opacity }) }}</span>
            </span>
          </div>
          <button class="link-btn products-open" @click.stop="sidebar.openProduct(row.id)">
            {{ openLabel(row.id) }}
          </button>
        </li>
      </template>
      <VectorRows :sets="contourSets" />
      <li v-if="isEmpty" class="empty">{{ t('sidebar.products.empty') }}</li>
    </ul>

    <ContextMenu :menu="productCtx">
      <template #default="{ menu }">
        <!-- Groups: go there / display → change it → destructive. Same order as
             the cloud and reference-raster menus. Any product, main or not. -->
        <button class="ctx-item" @click="fromMenu((r) => sidebar.openProduct(r.id))">
          {{ openLabel(menu.row.id) }}
        </button>
        <!-- Greyed with the reason (not hidden) when the product has no map position. -->
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': !menu.row.visible && !!menu.row.mapBlocked }"
          :disabled="!menu.row.visible && !!menu.row.mapBlocked"
          :title="!menu.row.visible && menu.row.mapBlocked ? tx(menu.row.mapBlocked) : null"
          @click="fromMenu(toggleMap)"
        >
          {{ mapCtxLabel(menu.row) }}
        </button>
        <button class="ctx-item" @click="fromMenu((r) => sidebar.showProductInfo({ productId: r.id }))">
          {{ t('sidebar.clouds.menu.showInfo') }}
        </button>
        <button class="ctx-item" @click="fromMenu((r) => sidebar.productSymbology(r.id))">
          {{ t('sidebar.clouds.menu.symbology') }}
        </button>
        <button class="ctx-item" @click="fromMenu((r) => sidebar.downloadProduct(r.id))">
          {{ t('sidebar.clouds.menu.download') }}
        </button>
        <div class="ctx-sep"></div>
        <button v-if="!menu.row.main" class="ctx-item" @click="fromMenu((r) => sidebar.setMainProduct(r.id))">
          {{ t('sidebar.clouds.menu.setMain') }}
        </button>
        <button class="ctx-item" @click="fromMenu((r) => startRename(r.id, r.name))">
          {{ t('sidebar.clouds.menu.rename') }}
        </button>
        <button class="ctx-item" @click="fromMenu((r) => (modals.noteTarget = { kind: 'product', id: r.id }))">
          {{ t('note.menu') }}
        </button>
        <div class="ctx-sep"></div>
        <button class="ctx-item danger" @click="fromMenu((r) => sidebar.removeProduct(r.id))">
          {{ t('sidebar.clouds.menu.remove') }}
        </button>
      </template>
    </ContextMenu>
  </div>
</template>

<style scoped src="./sidebar-sections.css"></style>
