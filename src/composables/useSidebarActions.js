import { nextTick, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useModalsStore } from '../stores/useModalsStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { vectorLayerId } from '../core/products/vectorLayers.js'
import { t, tx } from './useI18n.js'
import { showToast } from './useToasts.js'

// The sidebar's context (components/layout/sidebar/sidebarContext.js), lifted out of
// App.vue: what each row action does, plus the App-level state the sections show.
// Most actions are the confirm-first removals, tab opens and exports App already
// composes; the few that only the sidebar needs (rename an image and its match
// tabs, the image-group ops, bringing a cloud / image / layer into view) live here.
//
// Injected: `tabs` (useTabs), `viewers` (the 3D / map viewer refs), `state` (App-level
// state the sections read), `actions` (handlers from the other composables).
export function useSidebarActions({ tabs, viewers, state, actions }) {
  const { activateTab, openImageTab, setTabTitle } = tabs
  const { viewerRef, mapViewerRef } = viewers
  const {
    addImagesRouted,
    openDroppedImport,
    confirmClearKeypoints,
    requestRemoveImages,
    downloadImageOriginal,
    convertImageToRaster,
    confirmRemoveSensor,
    confirmRemoveMatches,
    confirmRemoveGcp,
    selectGcp,
    jumpToImage,
    openGcpView,
    confirmRemoveVectorSet,
    openVectorExport,
    confirmRemoveCloud,
    openCloudExport,
    openProductExport,
    openComputedProductTab,
    confirmRemoveProduct,
    renameProductFromSidebar,
    exportKind,
    openRasterTab,
    confirmRemoveRaster,
    downloadRasterOriginal,
    renameRasterFromSidebar,
    confirmRasterToImage,
  } = actions
  const imagesStore = useImagesStore()
  const { imageById, selectImage, renameImage } = imagesStore
  const sensorsStore = useSensorsStore()
  const { imageCount: sensorImageCount, mergeSensors } = sensorsStore
  // A request for the Images section to select these images ({ ids, sensorId, n }), from
  // a sensor's image count: the section lists them under their sensor and selects them,
  // and the sidebar opens the section. `n` makes a repeat of the same request a change.
  const imageSelection = ref(null)
  let imageSelectionSeq = 0
  const {
    selectCloud,
    setCloudVisible,
    renameCloud,
    setMainProduct,
    setProductVisible,
    setProductOpacity,
    setMapLayerHidden,
  } = useReconstructionStore()
  // A layer put on the map is listed ticked in View ▸ Map ▸ Layers, even one that was
  // unticked there before it was taken off.
  const unhide = (id, visible) => {
    if (visible) setMapLayerHidden(id, false)
  }
  // One highlighted row in the whole sidebar. Images, GCPs and clouds each keep a
  // selection of their own (the image views, the GCP marker, the cloud the tools
  // open on), and those outlive a click elsewhere: a dense cloud stayed highlighted
  // while the user clicked a DEM or an image. The highlight is the last row clicked,
  // or the last selection made elsewhere (a camera picked in 3D, a run's new cloud).
  // { kind: 'image' | 'gcp' | 'cloud' | 'product' | 'raster' | 'vector', id } or null.
  const focus = ref(null)
  const focusRow = (kind, id) => {
    focus.value = id == null ? null : { kind, id }
  }
  const isFocused = (kind, id) => focus.value?.kind === kind && focus.value.id === id
  const reconStore = useReconstructionStore()
  watch(
    () => reconStore.selectedCloudId,
    (id) => id && focusRow('cloud', id),
  )
  watch(
    () => imagesStore.selectedId,
    (id) => id && focusRow('image', id),
  )
  watch(
    () => state.selectedGcpId?.value,
    (id) => id && focusRow('gcp', id),
  )

  const footprintsStore = useFootprintsStore()
  const { sets: vectorSets } = storeToRefs(footprintsStore)
  const { renameSet, setSetVisible, setSetOpacity } = footprintsStore
  const { setRasterKind, setRasterVisible, setRasterOpacity, rasterById } = useExternalStore()
  const {
    infoImageId,
    infoProduct,
    sensorTableOpen,
    splitSensorId,
    matchListOpen,
    symbologyCloudId,
    symbologyProductId,
    rasterStyleId,
    importRasterOpen,
    importRasterData,
  } = storeToRefs(useModalsStore())

  function renameImageFromSidebar({ id, name }) {
    if (!renameImage(id, name)) return
    setTabTitle(`img:${id}`, imageById(id).name)
  }

  // Sidebar image-group edits (ImagesSection's 'image-group' event). Display-only:
  // nothing here touches tabs or any pipeline state.
  function onImageGroupAction(a) {
    switch (a.op) {
      case 'create':
        imagesStore.createImageGroup({ id: a.id, imageIds: a.imageIds })
        break
      case 'rename':
        imagesStore.renameImageGroup(a.id, a.name)
        break
      case 'remove':
        imagesStore.removeImageGroup(a.id)
        break
      case 'assign':
        imagesStore.setImagesGroup(a.imageIds, a.groupId)
        break
      case 'collapse':
        imagesStore.setImageGroupCollapsed(a.id, a.collapsed)
        break
      case 'move':
        imagesStore.moveImageGroup(a.id, a.delta)
        break
    }
  }

  // Clouds ▸ right-click ▸ Symbology…: the cloud comes forward in the 3D view.
  function openCloudSymbology(id) {
    selectCloud(id)
    activateTab('viewer')
    symbologyCloudId.value = id
  }

  // Selection chooses the active layer without hiding the others.
  function showCloud(id) {
    selectCloud(id)
    focusRow('cloud', id)
    activateTab('viewer')
  }

  // Context-menu "Zoom to": show the cloud in the 3D viewer and re-frame the camera
  // on it (resetView frames the freshly-loaded bounding sphere).
  function zoomToCloud(id) {
    selectCloud(id)
    activateTab('viewer')
    setCloudVisible(id, true)
    nextTick(() => viewerRef.value?.zoomToCloud(id))
  }

  // Switch to the map and centre it on an image's position (pose or EXIF GPS).
  function zoomToImagePosition(imgId) {
    activateTab('map')
    nextTick(() => mapViewerRef.value?.zoomToImage(imgId))
  }

  // Switch to the map and fit the view to a vector set's extent.
  function zoomToVectorSet(id) {
    const set = vectorSets.value.find((s) => s.id === id)
    if (!set) return
    activateTab('map')
    nextTick(() => mapViewerRef.value?.zoomToFootprints(set.footprints))
  }

  const context = {
    ...state,
    sensorImageCount,
    // Drops
    addImages: addImagesRouted,
    importFile: openDroppedImport,
    // The highlighted row (see focus above).
    focus,
    focusRow,
    isFocused,
    // Images
    selectImage: (id) => {
      selectImage(id)
      focusRow('image', id)
    },
    openImage: (id) => openImageTab(id),
    showInfo: (id) => {
      infoImageId.value = id
    },
    // Show information on any other row: { cloudId }, { productId }, { rasterId },
    // { vectorSetId }, { sensorId }, { gcpId } or { matches: true } (ProductInfoModal).
    showProductInfo: (target) => {
      infoProduct.value = target
    },
    zoomToImage: zoomToImagePosition,
    deleteKeypoints: confirmClearKeypoints,
    // Detect features… / Match features… on these images (ids): the dialogs, limited to them.
    detectImages: (ids) => {
      const m = useModalsStore()
      m.detectOnlyIds = [...ids]
      m.detectFeaturesOpen = true
    },
    matchImages: (ids) => {
      const m = useModalsStore()
      m.matchOnlyIds = [...ids]
      m.matchFeaturesOpen = true
    },
    removeImage: requestRemoveImages,
    renameImage: renameImageFromSidebar,
    // Disable / Enable (core/imageEnabled.js): { ids, enabled }.
    setImagesEnabled: ({ ids, enabled }) => imagesStore.setImagesEnabled(ids, enabled),
    downloadImage: downloadImageOriginal,
    convertImageToRaster,
    imageGroup: onImageGroupAction,
    // Sensors
    removeSensor: confirmRemoveSensor,
    mergeSensors: ({ target, source }) => mergeSensors(target, source),
    splitSensor: (id) => {
      splitSensorId.value = id
    },
    openSensor: () => {
      sensorTableOpen.value = true
    },
    // Images ▸ drag onto a sensor or Set sensor ▸: { imageIds, sensorId }.
    assignSensor: ({ imageIds, sensorId }) => sensorsStore.assignImagesToSensor(imageIds, sensorId),
    newSensor: (imageIds) => sensorsStore.newSensorForImages(imageIds),
    // Sensors ▸ a sensor's image count: select its images in the Images section.
    imageSelection,
    selectSensorImages: (sensorId) => {
      const ids = imagesStore.images.filter((img) => img.sensorId === sensorId).map((img) => img.id)
      if (!ids.length) return
      imageSelection.value = { ids, sensorId, n: ++imageSelectionSeq }
      focusRow('image', ids[0])
    },
    // Matches
    openMatches: () => {
      matchListOpen.value = true
    },
    removeMatches: confirmRemoveMatches,
    downloadMatches: () => {
      exportKind.value = 'matches'
    },
    // GCPs
    removeGcp: confirmRemoveGcp,
    selectGcp: (id) => {
      selectGcp(id)
      focusRow('gcp', id)
    },
    jumpToImage,
    openGcp: openGcpView,
    // Vector layers (contours in Products, polygon files in Reference Data)
    removeVectorSet: confirmRemoveVectorSet,
    renameVectorSet: ({ id, name }) => renameSet(id, name),
    setVectorVisible: ({ id, visible }) => {
      unhide(vectorLayerId(id), visible)
      setSetVisible(id, visible)
    },
    setVectorOpacity: ({ id, opacity }) => setSetOpacity(id, opacity),
    zoomToVectorSet,
    downloadVectorSet: openVectorExport,
    // Clouds (Reconstruction, Products and Reference rows)
    selectCloud: showCloud,
    cloudSymbology: openCloudSymbology,
    cloudVisibility: ({ id, visible }) => setCloudVisible(id, visible),
    removeCloud: confirmRemoveCloud,
    renameCloud: ({ id, name }) => renameCloud(id, name),
    // Set as main, for a sparse model, a dense cloud or a mesh.
    setMainCloud: setMainProduct,
    zoomToCloud,
    downloadCloud: openCloudExport,
    // Computed products, each by its id: main or not, any DEM / ortho opens in a tab,
    // goes on the map, is styled and downloaded. Main is what the next step uses.
    setMainProduct,
    openProduct: openComputedProductTab,
    removeProduct: confirmRemoveProduct,
    renameProduct: renameProductFromSidebar,
    setProductVisible: ({ id, visible }) => {
      unhide(`product:${id}`, visible)
      setProductVisible(id, visible)
    },
    setProductOpacity: ({ id, opacity }) => setProductOpacity(id, opacity),
    productSymbology: (id) => {
      symbologyProductId.value = id
    },
    downloadProduct: openProductExport,
    // Reference rasters
    openRaster: openRasterTab,
    removeRaster: confirmRemoveRaster,
    downloadRaster: downloadRasterOriginal,
    renameRaster: renameRasterFromSidebar,
    setRasterKind: ({ id, kind }) => setRasterKind(id, kind),
    styleRaster: (id) => {
      rasterStyleId.value = id
    },
    rasterAccuracy: (id) => {
      const raster = rasterById(id)
      if (!raster) return
      importRasterData.value = { raster, fileName: raster.name, mode: 'accuracy' }
      importRasterOpen.value = true
    },
    setRasterVisible: ({ id, visible }) => {
      unhide(id, visible)
      setRasterVisible(id, visible)
    },
    setRasterOpacity: ({ id, opacity }) => setRasterOpacity(id, opacity),
    convertRasterToImage: confirmRasterToImage,
  }

  // During a run the sidebar stays usable for looking and reading (select, open, zoom,
  // show, hide, style); an action that changes the project or starts work of its own
  // waits for the run, and says so (the ribbon's RUN_SAFE_IDS, for the same reason).
  const RUN_SAFE = new Set([
    'sensorImageCount',
    'focus',
    'focusRow',
    'isFocused',
    'selectImage',
    'openImage',
    'showInfo',
    'showProductInfo',
    'zoomToImage',
    'selectSensorImages',
    'selectGcp',
    'jumpToImage',
    'openGcp',
    'setVectorVisible',
    'setVectorOpacity',
    'zoomToVectorSet',
    'selectCloud',
    'cloudSymbology',
    'cloudVisibility',
    'zoomToCloud',
    'openProduct',
    'setProductVisible',
    'setProductOpacity',
    'productSymbology',
    'openRaster',
    'styleRaster',
    'setRasterVisible',
    'setRasterOpacity',
  ])
  const { runLocked, runTitle } = state
  // → true (and a word to the user) when an edit must wait for the running step.
  context.waitsForRun = () => {
    if (!runLocked?.value) return false
    showToast(t('progress.waitEdit', { title: tx(runTitle.value) }), {
      detail: t('progress.waitEditDetail'),
      kind: 'info',
    })
    return true
  }
  context.runLocked = runLocked
  for (const [key, fn] of Object.entries(context)) {
    if (typeof fn !== 'function' || RUN_SAFE.has(key) || key === 'waitsForRun') continue
    context[key] = (...args) => (context.waitsForRun() ? undefined : fn(...args))
  }

  return { context, zoomToVectorSet }
}
