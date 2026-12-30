<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useExternalStore } from '../../stores/useExternalStore.js'
import { useFootprintsStore } from '../../stores/useFootprintsStore.js'
import { useProjectsStore } from '../../stores/useProjectsStore.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import ImagesSection from './sidebar/ImagesSection.vue'
import SensorsSection from './sidebar/SensorsSection.vue'
import MatchesSection from './sidebar/MatchesSection.vue'
import GcpsSection from './sidebar/GcpsSection.vue'
import ReconstructionSection from './sidebar/ReconstructionSection.vue'
import ProductsSection from './sidebar/ProductsSection.vue'
import ReferenceSection from './sidebar/ReferenceSection.vue'
import { useSidebar } from './sidebar/sidebarContext.js'
import { vectorSection } from '../../core/products/vectorLayers.js'
import { tx } from '../../composables/useI18n.js'
import { openModalCount } from '../../composables/useModalStack.js'
import { dropSummary } from '../../utils/dropSummary.js'

// The sections read their data from the stores and act through the sidebar
// context App.vue provides (sidebar/sidebarContext.js); this shell only owns
// which sections are open, the cloud split between three of them, and drops.
const sidebar = useSidebar()
const { clouds } = storeToRefs(useReconstructionStore())
const { sets: vectorSets } = storeToRefs(useFootprintsStore())
// Imported polygon files go in Reference Data (core/products/vectorLayers.js).
const hasPolygonFiles = computed(() => vectorSets.value.some((s) => vectorSection(s) === 'reference'))
const { rasters, pendingRasters } = storeToRefs(useExternalStore())

// The provenance+role split behind the three cloud sections. Sparse is the model
// (Reconstruction) regardless of whether it was computed or COLMAP-imported;
// everything else divides on the already-persisted `imported` flag — computed
// outputs the pipeline may replace (Products) vs. evidence it must never touch
// (Reference Data). Filtering here keeps the sections dumb.
const sparseClouds = computed(() => clouds.value.filter((c) => c.kind === 'sparse'))
const productClouds = computed(() => clouds.value.filter((c) => c.kind !== 'sparse' && !c.imported))
const referenceClouds = computed(() => clouds.value.filter((c) => c.kind !== 'sparse' && c.imported))

// Drag-and-drop over the whole window (the sidebar stays mounted, so it owns it): a
// file let go anywhere is imported, never opened by the browser in place of the app.
// The overlay says what the drag holds ("Drop 212 photos", utils/dropSummary.js).
// Only a drag carrying files is an import: dragging image rows between groups, tabs
// or workflow blocks must not raise it. With a dialog open the drop is the dialog's
// (a model file in Download models) or nobody's; a drop a drop zone took
// (defaultPrevented) is left to it. The counter avoids a false dragleave on children.
const isDragging = ref(false)
const dropText = ref('')
let dragCounter = 0
const isFileDrag = (e) => !!e.dataTransfer?.types?.includes('Files')

function onDragEnter(e) {
  if (!isFileDrag(e)) return
  dragCounter++
  if (dragCounter === 1) {
    const items = [...(e.dataTransfer.items ?? [])].map((it) => ({ kind: it.kind, type: it.type ?? '' }))
    dropText.value = tx(dropSummary(items))
  }
  isDragging.value = openModalCount() === 0
}

// Without this the browser refuses the drop, or opens the file itself.
function onDragOver(e) {
  if (!isFileDrag(e)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = openModalCount() === 0 || e.defaultPrevented ? 'copy' : 'none'
}

function onDragLeave(e) {
  if (!isFileDrag(e)) return
  if (--dragCounter <= 0) {
    dragCounter = 0
    isDragging.value = false
  }
}

function onDrop(e) {
  if (!isFileDrag(e)) return
  const taken = e.defaultPrevented
  e.preventDefault()
  dragCounter = 0
  isDragging.value = false
  if (taken || openModalCount() > 0) return
  const all = [...e.dataTransfer.files]
  const images = all.filter((f) => f.type.startsWith('image/'))
  if (images.length) sidebar.addImages(images)
  // Route the first non-image file (e.g. a .csv/.txt list of GCPs or camera
  // positions) to the importer, which classifies it and opens the right modal. The
  // others go with it: a shapefile is a .shp with its .dbf, .prj and .cpg beside it.
  const others = all.filter((f) => !f.type.startsWith('image/'))
  if (others.length) sidebar.importFile(others[0], others)
}

onMounted(() => {
  window.addEventListener('dragenter', onDragEnter)
  window.addEventListener('dragover', onDragOver)
  window.addEventListener('dragleave', onDragLeave)
  window.addEventListener('drop', onDrop)
})
onBeforeUnmount(() => {
  window.removeEventListener('dragenter', onDragEnter)
  window.removeEventListener('dragover', onDragOver)
  window.removeEventListener('dragleave', onDragLeave)
  window.removeEventListener('drop', onDrop)
})

// Collapsible section open/close state (kept here; sections receive it as a prop
// and emit `toggle`). Each section owns its own row rendering + context menu.
// Sections start collapsed on load and re-collapse whenever a project is
// created/opened, so a new project always presents the same tidy sidebar.
function allClosed() {
  return {
    images: false,
    gcps: false,
    sensors: false,
    matches: false,
    reconstruction: false,
    products: false,
    reference: false,
  }
}

const open = ref(allClosed())

function toggle(key) {
  open.value[key] = !open.value[key]
}

// The sidebar stays mounted across project switches, so the initial value alone
// wouldn't reset it.
const projects = useProjectsStore()
watch(
  () => projects.currentProjectId,
  () => {
    open.value = allClosed()
  },
)
watch(
  () => pendingRasters.value.length,
  (count, previous) => {
    if (count > previous) open.value.reference = true
  },
)
// A sensor's image count selects its images in Images, so that section opens.
watch(
  () => sidebar.imageSelection,
  (req) => {
    if (req) open.value.images = true
  },
)
</script>

<template>
  <aside class="sidebar">
    <!-- Drop overlay, over the whole window -->
    <Teleport to="body">
      <Transition name="drop-fade">
        <div v-if="isDragging" class="drop-overlay">
          <div class="drop-card">
            <svg class="drop-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            <span class="drop-text">{{ dropText }}</span>
          </div>
        </div>
      </Transition>
    </Teleport>

    <ImagesSection :open="open.images" @toggle="toggle('images')" />
    <SensorsSection :open="open.sensors" @toggle="toggle('sensors')" />
    <MatchesSection :open="open.matches" @toggle="toggle('matches')" />
    <GcpsSection :open="open.gcps" @toggle="toggle('gcps')" />

    <ReconstructionSection :open="open.reconstruction" :clouds="sparseClouds" @toggle="toggle('reconstruction')" />
    <ProductsSection :open="open.products" :clouds="productClouds" @toggle="toggle('products')" />

    <!-- Only shown once something imported exists — an always-empty section is
         noise in a sidebar this dense. -->
    <ReferenceSection
      v-if="referenceClouds.length || rasters.length || pendingRasters.length || hasPolygonFiles"
      :open="open.reference"
      :clouds="referenceClouds"
      @toggle="toggle('reference')"
    />
  </aside>
</template>

<style scoped>
.sidebar {
  width: 220px;
  flex-shrink: 0;
  height: 100%;
  background: var(--panel);
  border-right: 1px solid var(--panel-border);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  position: relative;
}

/* Drop overlay: the whole window, under the pointer but never in its way. */
.drop-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  pointer-events: none;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  box-shadow: inset 0 0 0 3px var(--accent);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
}
.drop-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 22px 32px;
  border-radius: 14px;
  background: var(--panel);
  border: 2px dashed var(--accent);
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
  color: var(--accent);
  animation: drop-lift 0.18s ease-out;
}
.drop-icon {
  width: 34px;
  height: 34px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  animation: drop-bob 1.2s ease-in-out infinite;
}
.drop-text {
  font-size: 15px;
  font-weight: 600;
}
.drop-fade-enter-active,
.drop-fade-leave-active {
  transition: opacity 0.12s ease;
}
.drop-fade-enter-from,
.drop-fade-leave-to {
  opacity: 0;
}
@keyframes drop-lift {
  from {
    transform: scale(0.96);
  }
}
@keyframes drop-bob {
  50% {
    transform: translateY(3px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .drop-card,
  .drop-icon {
    animation: none;
  }
}
:global(:root[data-reduce-motion]) .drop-card,
:global(:root[data-reduce-motion]) .drop-icon {
  animation: none;
}
</style>
