<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { relativePositions } from '../../core/products/pointView.ts'
import { MAX_BUFFER_BYTES } from '../../core/bufferLimit.js'
import { computed, onMounted, onBeforeUnmount, reactive, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { useViewerSettings } from '../../composables/useViewerSettings.js'
import { useLog } from '../../composables/useLog.js'
import { estimateUpFromCameras } from '../../core/sfm/geometry.js'
import CloudLegend from './CloudLegend.vue'
import Measure3dToolbox from './Measure3dToolbox.vue'
import TurntableToolbox from './TurntableToolbox.vue'
import ReplayToolbox from './ReplayToolbox.vue'
import TieRaysToolbox from './TieRaysToolbox.vue'
import { useReplay } from './useReplay.js'
import { useTieRays } from './useTieRays.js'
import SelectionToolbox from './SelectionToolbox.vue'
import SavedViewsToolbox from './SavedViewsToolbox.vue'
import { msg } from '../../core/i18n/msg.js'
import { useI18n } from '../../composables/useI18n.js'
import {
  buildCloudStyle,
  scalarRange,
  sharedElevationRange,
  resolveCloudStyle,
} from '../../core/products/cloudStyle.js'
import { viewerClipping } from '../../core/products/viewerClipping.js'
import { pickNearestPoint } from '../../core/products/screenPick.js'
import { settleEditLatch } from '../../core/products/editFraming.js'
import { viewerMayHandleKey } from '../../utils/keyRouting.js'
import { gesture, matches } from '../../core/help/shortcuts.js'
import { texturePageBlobs } from '../../stores/reconstruction/meshTexture.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import { createLodLayer, LOD_VIEW_MIN } from './lodLayer.js'
import { robustBounds } from './viewerFraming.js'
import {
  srgbVertexColors,
  disposeMaterial,
  disposeObject,
  disposeLayer,
  releaseStyleBuffers,
} from './threeResources.js'
import { useCameraFrustums } from './useCameraFrustums.js'
import { sparseModelStats } from '../../core/eval/sparseStats.js'
import { cameraColours } from '../../core/eval/cameraColour.js'
import { tieMetricsOf, loadTieMetrics, tieMetricsVersion } from '../../utils/tieMetrics.js'
import { cameraMoveAt, easeInOutCubic, CAMERA_MOVE_MS } from './cameraMove.js'
import { lookThroughView } from './lookThrough.js'
import { reducedMotion } from '../../composables/useUiSettings.js'
import LookThroughToolbox from './LookThroughToolbox.vue'
import { useCloudSelection } from './useCloudSelection.js'
import { useMeasure3d } from './useMeasure3d.js'
import { useRegionGizmo } from './useRegionGizmo.js'
import { useTurntable } from './useTurntable.js'

// pointSize is set from the ribbon's View ▸ Scene steppers.
const { gridZ, background, nearClip, pointSize, pointBudget, cameraColour } = useViewerSettings()

const props = defineProps({
  theme: { type: String, default: 'dark' },
  showLegend: { type: Boolean, default: false },
  // Source images ({ uuid, url, … }) — used to texture camera-frustum thumbnails.
  images: { type: Array, default: () => [] },
  showCameras: { type: Boolean, default: true },
  showGrid: { type: Boolean, default: true },
  // Estimated scene "up" (unit [x,y,z]) from the reconstruction's camera poses, so a
  // dense/mesh cloud — which carries no cameras of its own — still frames level (see
  // estimateUpFromCameras). null ⇒ fall back to the viewer's own cameras, else +Z.
  sceneUp: { type: Array, default: null },
  // The reconstruction region box to draw ({ min, max } in model coordinates) —
  // the live draft while the Region toolbox is open, else the saved region. null ⇒ none.
  regionBox: { type: Object, default: null },
  // Drawn grey and dim when the saved region no longer matches the model.
  regionStale: { type: Boolean, default: false },
  // The Region toolbox is open: the box gets drag handles, and a drag emits
  // `region-change` with the new { min, max } (the draft; Apply stores it).
  regionEdit: { type: Boolean, default: false },
  // Point picking for a running tool (point-pair alignment, orient model):
  // { cloudIds?: string[] } restricts which clouds a click can pick. null ⇒ off.
  pickMode: { type: Object, default: null },
  // Points a tool wants shown on top: [{ position: [x,y,z], color: '#rrggbb' }].
  markers: { type: Array, default: () => [] },
  // The lines of Digitize 3D: [{ id, points: [[x,y,z]], closed, chosen }], model coordinates.
  lines: { type: Array, default: () => [] },
  // What a model-unit length means now (store currentFrameSignature): 3D measurements
  // print metres only when the project has a georeference or scale bars.
  frameSignature: { type: Object, default: null },
})
// Emits ribbon command ids so App's handleCommand routes them (toggles live in App).
// `edit-selection` carries { edits: [{ cloudId, mask }], keepSelected } for App to
// apply through the store's non-destructive cloud-edit path. `select-tool` reports
// the active selection tool (null | 'rect' | 'lasso') so the ribbon's View ▸ Select
// toggles can show it — the same up-reporting raster measuring uses. `turntable`
// reports the turntable on or off, for View ▸ Present ▸ Turntable, and `ortho` the
// orthographic view, for View ▸ Camera ▸ Orthographic; `saved-views` the Views toolbox.
const emit = defineEmits([
  'command',
  'edit-selection',
  'select-tool',
  'pick',
  'measure-tool',
  'region-change',
  'turntable',
  'ortho',
  'saved-views',
  'replay',
])

const container = ref(null)
// Set when WebGL is unavailable (headless/sandboxed/GPU-disabled). We degrade to an
// overlay instead of throwing out of the mounted hook, which would crash app mount and
// take the whole UI down with the 3D view.
const glError = ref('')
let renderer, scene, camera, controls, animationId, resizeObserver, grid
// The two cameras (View ▸ Camera ▸ Orthographic): `camera` is the one in use.
let perspCamera = null,
  orthoCamera = null

// Independent cloud layers and shared camera frustums
const cloudLayers = new Map()
const selectableCount = ref(0)
const legendLayers = ref([])
let lastCameraMaps = []
// The drawn clouds that carry cameras, for View ▸ Scene ▸ Camera Colour: a sparse
// model's per-photo residuals (core/eval/sparseStats.js, memoised per model and shared
// with the Quality Report) colour its frustums (core/eval/cameraColour.js).
let lastCameraClouds = []
const cameraLegend = ref(null)
const shownLegends = computed(() =>
  cameraLegend.value
    ? [...legendLayers.value, { id: 'cameras', name: t('view3d.legend.cameras'), legend: cameraLegend.value }]
    : legendLayers.value,
)
function applyCameraColours() {
  const mode = cameraColour.value
  const rows = []
  if (mode !== 'plain')
    for (const c of lastCameraClouds) {
      if (c.points?.forEachPixel) rows.push(...sparseModelStats(c.cameras, c.points).perImage)
      else for (const uuid of c.cameras.keys()) rows.push({ uuid, nObs: 0, rmsPx: null })
    }
  const result = cameraColours(rows, mode)
  setCameraColours(result?.colours ?? null)
  cameraLegend.value = result?.legend ?? null
  requestRender()
}
watch(cameraColour, applyCameraColours)
// A sparse model's tie point measures landed: restyle the layers that wait for them.
watch(tieMetricsVersion, () => lastClouds.length && setCloudLayers(lastClouds))
let knownCloudIds = new Set()
// The cloud ids a committed selection edit will rewrite: its result (a derived
// fork of a computed/imported source, or the derived cloud refined in place)
// replaces the one the user was zoomed into, so it must not re-frame the scene the
// way a newly imported cloud does. Settled per layer update (see settleEditLatch),
// so a failed or cancelled edit does not suppress framing of a later import.
let editPendingIds = new Set()
// Imported point buffers are immutable; replacing a buffer invalidates its range.
const elevationRanges = new WeakMap()
function cachedElevationRange(cloud) {
  if (cloud.lod?.bounds) return { min: cloud.lod.bounds.min[2], max: cloud.lod.bounds.max[2] }
  const data = cloud.pos || cloud.points
  const count = cloud.nVerts ?? cloud.count ?? cloud.points?.length ?? 0
  let cached = elevationRanges.get(data)
  if (!cached || cached.count !== count) {
    cached = { count, range: scalarRange(cloud, 'elevation') }
    elevationRanges.set(data, cached)
  }
  return cached.range
}

// The atlas pages of a textured mesh as unlit materials, one per page (the geometry's
// groups say which faces use which). The pages decode asynchronously; a page shows grey
// until its texture is up. A page larger than this GPU's texture limit is downscaled
// for display only. UVs follow glTF (v down from the top row), so no flip.
function pageMaterials(layer, cloud) {
  if (layer.pageMaterials && layer.pageSource === cloud.texture) return layer.pageMaterials
  if (layer.pageMaterials && layer.pageMaterials !== layer.object.material) disposeMaterial(layer.pageMaterials)
  const blobs = texturePageBlobs(cloud.texture)
  const mats = blobs.map(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, color: 0xbbbbbb }))
  layer.pageMaterials = mats
  layer.pageSource = cloud.texture
  const max = renderer.capabilities.maxTextureSize
  blobs.forEach(async (blob, i) => {
    try {
      let bmp = await createImageBitmap(blob)
      if (bmp.width > max || bmp.height > max) {
        const s = max / Math.max(bmp.width, bmp.height)
        const w = Math.floor(bmp.width * s),
          h = Math.floor(bmp.height * s)
        bmp.close()
        bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
      }
      if (unmounted || layer.pageMaterials !== mats) {
        bmp.close()
        return
      }
      const tex = new THREE.Texture(bmp)
      tex.flipY = false
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy()
      tex.minFilter = THREE.LinearMipmapLinearFilter
      tex.needsUpdate = true
      mats[i].map = tex
      mats[i].color.set(0xffffff)
      mats[i].needsUpdate = true
      requestRender()
    } catch (err) {
      console.warn('Texture page could not be decoded', err)
    }
  })
  return mats
}

// Robust bounds of the loaded scene — drive the camera view presets and grid.
const sceneCenter = new THREE.Vector3(0, 0, 0)
let sceneRadius = 5
// Estimated scene up (unit); orients the initial view + grid so the model reads
// level without georeferencing (see estimateUpFromCameras). Default world +Z.
const upAxis = new THREE.Vector3(0, 0, 1)
// Signed extent of the cloud/mesh *along upAxis*, relative to sceneCenter — drives
// the grid's min/avg/max placement (see updateGrid). 0 until a cloud loads.
let sceneAlongMin = 0,
  sceneAlongMax = 0

// The parts of the view that live in their own modules. They read the renderer state
// through `view`, live: the renderer, scene and camera exist only after init().
const view = {
  get renderer() {
    return renderer
  },
  get scene() {
    return scene
  },
  get camera() {
    return camera
  },
  get unmounted() {
    return unmounted
  },
}
const {
  frustumGroup,
  setCameras,
  setCameraColours,
  afterFrame: frustumsAfterFrame,
  cameraUnder,
  cameraCentre,
  hideCamera,
  showOnlyCameras,
  dispose: disposeFrustums,
} = useCameraFrustums({
  view,
  images: () => props.images,
  requestRender,
})
const {
  selectTool,
  selectionCount,
  selectionStreamed,
  selectionClouds,
  drawShape,
  assignClass,
  setAssignClass,
  ASSIGN_CLASSES,
  selectableLayers,
  toggleSelectTool,
  exitSelection,
  clearSelection,
  pruneSelections,
  commitSelection,
  onSelectPointerDown,
  onSelectPointerMove,
  onSelectPointerUp,
  abortStroke,
  setOverlaySize,
  // Not used here: kept on the component so the browser tests can draw a shape.
  // eslint-disable-next-line no-unused-vars
  applySelectionShape,
} = useCloudSelection({
  view,
  container,
  cloudLayers,
  pointerPx,
  requestRender,
  emit,
  onEditPending: (ids) => {
    editPendingIds = ids
  },
})
// How close to the pointer (px) a pick lands, for point picking and 3D measuring.
const PICK_RADIUS_PX = 8
const {
  surfaceHit,
  measureTool,
  measurePts,
  measureDone,
  measureNote,
  measureResult,
  saved3d,
  measurementsStore,
  fmt,
  toggleMeasureTool,
  chooseMeasureTool,
  exitMeasure,
  clearMeasure,
  measureClick,
  finishMeasure,
  undoMeasure,
  savedValue,
  savedStale,
  saveMeasure,
} = useMeasure3d({
  view,
  props,
  container,
  cloudLayers,
  sceneUp: upAxis,
  pointerPx,
  pickRadiusPx: PICK_RADIUS_PX,
  requestRender,
  emit,
  selectTool,
  exitSelection,
})
const { regionHover, updateRegionBox, onRegionPointerDown, onRegionPointerMove, onRegionPointerUp, abortRegionDrag } =
  useRegionGizmo({
    view,
    props,
    container,
    pointerPx,
    requestRender,
    emit,
    otherToolActive: () => !!selectTool.value || !!measureTool.value || !!props.pickMode,
  })
const {
  turntableOn,
  turntableSeconds,
  setTurntableSeconds,
  recording,
  recordProgress,
  recordError,
  setTurntable,
  toggleTurntable,
  stepTurntable,
  recordTurn,
  stopRecording,
} = useTurntable({
  view,
  controls: () => controls,
  alignUp: alignUpToScene,
  container,
  requestRender,
  emit,
})
// View ▸ Present ▸ Replay: the sparse model built again photo by photo (useReplay.js).
const { replayOn, replayShown, replayTotal, startReplay, stepReplay, stopReplay, toggleReplay } = useReplay({
  view,
  layers: () => cloudLayers,
  showCameras: showOnlyCameras,
  requestRender,
  emit,
})
const replayBox = reactive({ replayShown, replayTotal, startReplay, stopReplay })
// Alt+click a tie point: its rays to the cameras that see it (useTieRays.js).
const { rays, showRaysAt, hideRays } = useTieRays({
  view,
  nearestPointAt: (e, use) => nearestPointAt(e, use),
  cameraCentre,
  imageName: (uuid) => props.images.find((i) => i.uuid === uuid)?.name ?? null,
  requestRender,
})
const raysBox = reactive({ rays, hideRays })
// What each toolbox shows and calls (Measure3dToolbox, TurntableToolbox,
// SelectionToolbox), as one reactive object each: its refs read as values there.
const measureBox = reactive({
  measureTool,
  measureNote,
  measureResult,
  measureDone,
  measurePts,
  saved3d,
  measurementsStore,
  fmt,
  chooseMeasureTool,
  exitMeasure,
  clearMeasure,
  finishMeasure,
  saveMeasure,
  savedValue,
  savedStale,
})
const turntableBox = reactive({
  turntableSeconds,
  setTurntableSeconds,
  recording,
  recordProgress,
  recordError,
  setTurntable,
  recordTurn,
  stopRecording,
})
const selectionBox = reactive({
  selectTool,
  selectionCount,
  selectionStreamed,
  selectionClouds,
  assignClass,
  setAssignClass,
  ASSIGN_CLASSES,
  selectableCount,
  exitSelection,
  clearSelection,
  commitSelection,
})

const BG = { dark: 0x1a1a1a, light: 0xf0f0f0, black: 0x000000 }
function backgroundColor() {
  const key = background.value === 'theme' ? props.theme : background.value
  return BG[key] ?? BG.dark
}
const GRID = {
  dark: [0x444444, 0x2a2a2a],
  light: [0xb8b8b8, 0xd8d8d8],
}

function makeGrid(t) {
  const [mc, gc] = GRID[t] ?? GRID.dark
  const g = new THREE.GridHelper(10, 10, mc, gc)
  // Reference lines should not write competing depths into a coplanar cloud.
  g.material.depthWrite = false
  // GridHelper lies in the XZ plane (normal +Y). updateGrid orients it so its normal
  // matches the estimated scene up (world +Z by default).
  g.visible = props.showGrid
  return g
}

const GRID_NORMAL = new THREE.Vector3(0, 1, 0) // GridHelper's default plane normal

// Sit the grid under the loaded scene (centred on the cloud, spanning its
// extent, its plane perpendicular to the estimated up) rather than at the world
// origin — which is usually where the camera cluster sits, leaving the grid stranded
// away from the points. Its placement along up follows the gridZ setting.
function updateGrid() {
  if (!grid) return
  const span = Math.max(sceneRadius * 2, 1)
  grid.scale.setScalar(span / 10) // GridHelper(10,…) is 10 world units wide by default
  grid.quaternion.setFromUnitVectors(GRID_NORMAL, upAxis) // lay it perpendicular to up
  const off =
    gridZ.value === 'min'
      ? sceneAlongMin
      : gridZ.value === 'max'
        ? sceneAlongMax
        : 0.5 * (sceneAlongMin + sceneAlongMax) // 'avg' → middle of the extent
  grid.position.copy(sceneCenter).addScaledVector(upAxis, off)
}

function init() {
  const el = container.value
  const w = el.clientWidth,
    h = el.clientHeight

  // Create the WebGL renderer FIRST: if the context can't be created (sandboxed /
  // GPU-disabled / headless), the constructor throws — catch it and bail before any
  // scene/camera/controls exist, so every `if (!scene)` guard below and in the watchers
  // keeps the component inert rather than half-initialised.
  try {
    // Survey extents and close-up inspection span many orders of magnitude.
    // Log depth avoids the poor far-surface precision of a tiny near plane.
    renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true })
  } catch (e) {
    // three.js has already logged the GL details to the console; this is the reader's version.
    glError.value = msg('view3d.glError')
    console.warn('[Viewer3D] WebGL unavailable — 3D view disabled:', e)
    return
  }
  renderer.setPixelRatio(window.devicePixelRatio)
  renderer.setSize(w, h)
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  scene.background = new THREE.Color(backgroundColor())

  camera = perspCamera = new THREE.PerspectiveCamera(60, w / h, 0.1, 10000)
  // Z-up scene (elevation along +Z, matching the SfM/geospatial convention).
  camera.up.set(0, 0, 1)
  camera.position.set(3, -3, 2.5)
  camera.lookAt(0, 0, 0)

  grid = makeGrid(props.theme)
  updateGrid() // orient the (empty) grid to the default up before any cloud loads
  scene.add(grid)
  frustumGroup.visible = props.showCameras
  scene.add(frustumGroup)

  const dir = new THREE.DirectionalLight(0xffffff, 2)
  dir.position.set(5, 10, 7)
  scene.add(dir)
  scene.add(new THREE.AmbientLight(0xffffff, 0.4))
  updateRegionBox(props.regionBox)
  updateMarkers(props.markers)
  updateLines(props.lines)

  controls = makeControls()

  resizeObserver = new ResizeObserver(onResize)
  resizeObserver.observe(el)

  // Clouds handed over before the scene existed (WorkspaceView flushes them as soon as
  // it has this component, which can be before this runs) were kept, not drawn.
  if (lastClouds.length) setCloudLayers(lastClouds)

  requestRender()
}

// ── Reconstruction visualisation ─────────────────────────────────────────────

// A big dense cloud with an octree (or a streamed one, which has only that) is drawn
// level of detail (lodLayer.js): a point budget's worth of nodes for the current view.
// Selecting and index picking need every point drawn: while either is active, a cloud
// whose points are in memory is drawn whole again (a streamed one cannot be).
const reconStore = useReconstructionStore()
const { log } = useLog()
const { t, tx } = useI18n()
const needsAllPoints = () => !!selectTool.value || !!props.pickMode
// A cloud past 178 M points (its positions in shared memory, core/bigArray.js) cannot be
// drawn whole: the GPU copy would be one Float32 buffer over the browser's 2 GiB. It is
// drawn through its octree only, and not at all until the octree is built.
const tooLargeToDrawWhole = (cloud) => cloud.kind === 'dense' && 12 * (cloud.count ?? 0) > MAX_BUFFER_BYTES
const usesLod = (cloud) =>
  cloud.kind === 'dense' &&
  !!cloud.lod &&
  (!cloud.pos || tooLargeToDrawWhole(cloud) || (cloud.count >= LOD_VIEW_MIN && !needsAllPoints()))
function createLodCloudLayer(cloud) {
  const material = new THREE.PointsMaterial({ size: pointSize.value, sizeAttenuation: false })
  material.onBeforeCompile = srgbVertexColors
  const layer = createLodLayer(cloud, {
    open: (c) => reconStore.openCloudLod(c),
    material,
    onError: (message) => log(message, 'warn', 'Viewer'),
    onChange: () => {
      // The root node gives better framing bounds than the octree's box.
      if (layer.rootPoints && !layer.rootBounds && cloudLayers.get(cloud.id) === layer) {
        layer.rootBounds = true
        layer.bounds = layerBounds(layer)
        updateLayerBounds()
        updateGrid()
      }
      requestRender()
    },
  })
  layer.bounds = layerBounds(layer)
  scene.add(layer.object)
  return layer
}
const layerBounds = (layer) =>
  layer.lod ? layer.boundsFor(upAxis, robustBounds) : robustBounds(layer.positions, layer.count, upAxis)

function createCloudLayer(cloud) {
  if (usesLod(cloud)) return createLodCloudLayer(cloud)
  if (tooLargeToDrawWhole(cloud)) return null
  const isMesh = cloud.kind === 'mesh'
  const count = isMesh ? cloud.nVerts : (cloud.count ?? cloud.points?.length ?? 0)
  if (!count || (!cloud.pos && !cloud.points)) return null
  // A sparse cloud's positions are its SparsePoints pos column (read, never written).
  const positions = cloud.pos ?? cloud.points.pos
  const geometry = new THREE.BufferGeometry()
  const { origin, relative } = relativePositions(positions)
  geometry.setAttribute('position', new THREE.BufferAttribute(relative, 3))
  if (isMesh) {
    geometry.setIndex(new THREE.BufferAttribute(cloud.idx, 1))
    geometry.computeVertexNormals()
    // A textured mesh: UVs, and its faces grouped by atlas page (material index).
    if (cloud.uv && cloud.texture?.groups?.length) {
      geometry.setAttribute('uv', new THREE.BufferAttribute(cloud.uv, 2))
      for (const g of cloud.texture.groups) geometry.addGroup(3 * g.start, 3 * g.count, g.page)
    }
  }
  geometry.computeBoundingSphere()
  const material = isMesh
    ? new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 })
    : new THREE.PointsMaterial({ size: pointSize.value, sizeAttenuation: false })
  material.onBeforeCompile = srgbVertexColors
  const object = isMesh ? new THREE.Mesh(geometry, material) : new THREE.Points(geometry, material)
  object.position.set(...origin)
  object.userData.cloudId = cloud.id
  scene.add(object)
  return {
    object,
    baseMaterial: material,
    positions,
    count,
    source: cloud,
    bounds: robustBounds(positions, count, upAxis),
  }
}

function styleLayer(layer, cloud, elevationRange) {
  if (layer.lod) {
    layer.legend = layer.restyle(cloud, elevationRange)
    layer.style = cloud.style
    layer.elevationRangeKey = elevationRange ? `${elevationRange.min}:${elevationRange.max}` : ''
    return
  }
  const visual = buildCloudStyle(cloud, undefined, { elevationRange })
  const { geometry } = layer.object
  const material = layer.baseMaterial ?? layer.object.material
  if (visual.texture) {
    const mats = pageMaterials(layer, cloud)
    for (const m of mats) {
      m.opacity = visual.style.opacity
      m.transparent = visual.style.opacity < 1
      m.depthWrite = visual.style.opacity === 1
    }
    layer.object.material = mats
  } else if (layer.baseMaterial) layer.object.material = layer.baseMaterial
  const isMesh = cloud.kind === 'mesh'
  const colors = visual.colors
    ? visual.colors instanceof Uint8Array
      ? visual.colors
      : Uint8Array.from(visual.colors)
    : null
  const indices = isMesh ? null : (visual.indices ?? null)
  // A restyle that keeps the same colour bytes (an RGB cloud's own `col`) and the same
  // index keeps its buffers; only what changed is replaced (and only that re-uploads).
  const colorAttr = geometry.getAttribute('color')
  const sameColors = colorAttr ? colorAttr.array === colors : !colors
  const sameIndex = isMesh || (geometry.index?.array ?? null) === indices
  if (layer.legend && (!sameColors || !sameIndex)) {
    releaseStyleBuffers(geometry, { keepColor: sameColors, keepIndex: sameIndex })
  }
  if (!sameColors) {
    // Uint8 sRGB, normalized; decoded to linear in the shader (srgbVertexColors).
    if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true))
    else geometry.deleteAttribute('color')
  }
  if (!sameIndex) geometry.setIndex(indices ? new THREE.BufferAttribute(indices, 1) : null)
  material.vertexColors = !!visual.colors
  material.color.set(visual.colors ? 0xffffff : visual.style.colour)
  material.opacity = visual.style.opacity
  material.transparent = visual.style.opacity < 1
  material.depthWrite = visual.style.opacity === 1
  material.needsUpdate = true
  if (isMesh) showTriangles(layer, visual.style.wireframe)
  layer.style = cloud.style
  layer.legend = visual.legend
  layer.elevationRangeKey = elevationRange ? `${elevationRange.min}:${elevationRange.max}` : ''
}

// Symbology ▸ Show triangles: the mesh's edges as a child drawn over its surface. It
// shares the mesh's geometry; the surface is pushed back a little (polygon offset, which
// moves faces and not lines), so the lines are not lost in it.
function showTriangles(layer, on) {
  const surfaces = [layer.baseMaterial, ...(layer.pageMaterials ?? [])].filter(Boolean)
  for (const m of surfaces) {
    if (m.polygonOffset === on) continue
    m.polygonOffset = on
    m.polygonOffsetFactor = on ? 1 : 0
    m.polygonOffsetUnits = on ? 1 : 0
    m.needsUpdate = true
  }
  if (on && !layer.wire) {
    const lines = new THREE.MeshBasicMaterial({
      wireframe: true,
      color: 0x111111,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
    layer.wire = new THREE.Mesh(layer.object.geometry, lines)
    layer.wire.raycast = () => {}
    layer.object.add(layer.wire)
  } else if (!on && layer.wire) {
    layer.object.remove(layer.wire)
    layer.wire.material.dispose()
    layer.wire = null
  }
  requestRender()
}

function updateLayerBounds() {
  if (!cloudLayers.size) {
    sceneCenter.set(0, 0, 0)
    sceneRadius = 5
    sceneAlongMin = 0
    sceneAlongMax = 0
    return
  }
  const box = new THREE.Box3()
  let low = Infinity,
    high = -Infinity
  for (const { bounds: b } of cloudLayers.values()) {
    box.expandByPoint(b.center.clone().addScalar(-b.radius))
    box.expandByPoint(b.center.clone().addScalar(b.radius))
    const height = b.center.dot(upAxis)
    low = Math.min(low, height + b.alongMin)
    high = Math.max(high, height + b.alongMax)
  }
  box.getCenter(sceneCenter)
  sceneRadius = Math.max(0.001, box.getSize(new THREE.Vector3()).length() / 2)
  sceneAlongMin = low - sceneCenter.dot(upAxis)
  sceneAlongMax = high - sceneCenter.dot(upAxis)
}

// Reconcile by cloud id, retaining GPU geometry when only selection, names,
// symbology or another layer changes. Each origin is placed in the same world
// frame, so projected survey coordinates stay aligned across multiple files.
let lastClouds = []
// `follow`: the layers are a model still growing (the live view of a running sparse
// reconstruction); the view is refitted whenever it has outgrown the last fit.
let fittedRadius = 0
function setCloudLayers(clouds, { follow = false } = {}) {
  lastClouds = clouds
  if (!scene) return
  // The layers are about to change under a replay: it ends, and the layer shows again.
  stopReplay()
  hideRays()
  const hadContent = cloudLayers.size > 0 || frustumGroup.children.length > 0
  const addedCloud = clouds.some((c) => c.visible !== false && !knownCloudIds.has(c.id))
  // Read against the layers as last drawn, before this update reconciles them.
  const edit = settleEditLatch(editPendingIds, clouds, (id) => cloudLayers.get(id)?.source, addedCloud)
  editPendingIds = edit.pending
  knownCloudIds = new Set(clouds.map((c) => c.id))
  const visible = clouds.filter((c) => c.visible !== false)
  const elevationRange = sharedElevationRange(clouds, cachedElevationRange)
  const ids = new Set(visible.map((c) => c.id))
  for (const [id, layer] of cloudLayers) {
    if (!ids.has(id)) {
      scene.remove(layer.object)
      disposeLayer(layer)
      cloudLayers.delete(id)
    }
  }
  const cameraMaps = visible.map((c) => c.cameras).filter(Boolean)
  const camerasChanged =
    cameraMaps.length !== lastCameraMaps.length || cameraMaps.some((m, i) => m !== lastCameraMaps[i])
  const cameras = new Map()
  for (const map of cameraMaps) for (const [id, cam] of map) cameras.set(id, cam)
  const up = props.sceneUp || estimateUpFromCameras(cameras)
  const prevUp = upAxis.clone()
  if (up) upAxis.set(...up).normalize()
  else upAxis.set(0, 0, 1)
  // Bounds are measured along upAxis: when the estimate moved (new cameras, no
  // prop), the layers kept below must be re-measured like the prop watcher does.
  const upChanged = !prevUp.equals(upAxis)
  for (const cloud of visible) {
    let layer = cloudLayers.get(cloud.id)
    if (
      layer &&
      (layer.source.pos !== cloud.pos ||
        layer.source.points !== cloud.points ||
        layer.source.idx !== cloud.idx ||
        layer.source.uv !== cloud.uv ||
        layer.source.count !== cloud.count ||
        layer.source.kind !== cloud.kind ||
        !!layer.lod !== usesLod(cloud) ||
        (layer.lod && layer.source.lod !== cloud.lod))
    ) {
      scene.remove(layer.object)
      disposeLayer(layer)
      cloudLayers.delete(cloud.id)
      layer = null
    }
    if (!layer) {
      layer = createCloudLayer(cloud)
      if (!layer) continue
      cloudLayers.set(cloud.id, layer)
    } else if (upChanged) {
      layer.bounds = layerBounds(layer)
    }
    const style = resolveCloudStyle(cloud)
    // Coloured by a tie point measure: styled with the measures once they are computed
    // (utils/tieMetrics.js, in a worker), grey until then.
    let tieMetrics = null
    if (style.field.startsWith('tie:')) {
      tieMetrics = tieMetricsOf(cloud)
      if (!tieMetrics) loadTieMetrics(cloud)
    }
    const sharedRange = style.field === 'elevation' && style.range === 'auto' ? elevationRange : null
    const rangeKey = sharedRange ? `${sharedRange.min}:${sharedRange.max}` : ''
    if (
      !layer.legend ||
      layer.style !== cloud.style ||
      layer.source.col !== cloud.col ||
      layer.source.attributes !== cloud.attributes ||
      layer.elevationRangeKey !== rangeKey ||
      layer.tieMetrics !== tieMetrics
    ) {
      styleLayer(layer, tieMetrics ? { ...cloud, tieMetrics } : cloud, sharedRange)
      layer.tieMetrics = tieMetrics
    }
    layer.source = cloud
  }
  legendLayers.value = [...cloudLayers].map(([id, layer]) => ({ id, name: layer.source.name, legend: layer.legend }))
  updateLayerBounds()
  updateGrid()
  const cameraClouds = visible.filter((c) => c.cameras)
  const residualsChanged =
    cameraClouds.length !== lastCameraClouds.length ||
    cameraClouds.some((c, i) => c.points !== lastCameraClouds[i].points)
  lastCameraClouds = cameraClouds
  if (camerasChanged) {
    lastCameraMaps = cameraMaps
    setCameras(cameras)
  }
  if (camerasChanged || residualsChanged) applyCameraColours()
  // Fit newly added layers together, including distant survey tiles. Selection,
  // symbology and visibility toggles preserve the user's camera position.
  const fit = (!hadContent || (addedCloud && !edit.editResult)) && cloudLayers.size
  // An up estimated from more cameras turns the grid: refit, or the view is left tilted.
  const outgrown = follow && cloudLayers.size && (sceneRadius > 1.3 * fittedRadius || upChanged)
  if (fit || outgrown) {
    // The first model in an empty view arrives with a sweep in from afar.
    resetView({ reveal: !hadContent })
    fittedRadius = sceneRadius
  }
  updateClipping()
  pruneSelections()
  // The layer map is not reactive: the Select toolbox reads this count instead.
  selectableCount.value = selectableLayers().length
  requestRender()
}

function zoomToCloud(id) {
  const layer = cloudLayers.get(id)
  if (!layer) return
  const center = sceneCenter.clone(),
    radius = sceneRadius
  sceneCenter.copy(layer.bounds.center)
  sceneRadius = layer.bounds.radius
  resetView()
  sceneCenter.copy(center)
  sceneRadius = radius
  updateClipping()
  requestRender()
}

function updateClipping() {
  if (!camera || !controls) return
  const { near, far } = viewerClipping(sceneRadius, camera.position.distanceTo(controls.target), nearClip.value)
  if (Math.abs(camera.near - near) > near * 0.01 || Math.abs(camera.far - far) > far * 0.01) {
    camera.near = near
    camera.far = far
    camera.updateProjectionMatrix()
  }
}

function clearReconstructionData() {
  setCloudLayers([])
}

watch([() => !!selectTool.value, () => !!props.pickMode], () => setCloudLayers(lastClouds))

function pointerPx(e) {
  const r = container.value.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}
// Keys reach this before App's global handler (see utils/keyRouting): nothing is
// done while a dialog is open or a field has focus, and a key acted on is consumed
// so App does not also close a modal or leave the active 3D tool on the same press.
function onSelectKey(e) {
  if (!container.value?.offsetParent) return // tab hidden (v-show)
  if (!viewerMayHandleKey(e)) return
  if (onViewKey(e)) return
  if (matches(e, 'region3d.abort') && abortRegionDrag()) {
    e.preventDefault()
    return
  }
  if (measureTool.value) {
    if (matches(e, 'measure3d.clear')) {
      e.preventDefault()
      if (measurePts.value.length) clearMeasure()
      else exitMeasure()
      return
    }
    if (matches(e, 'measure3d.undo')) {
      e.preventDefault()
      undoMeasure()
      return
    }
    if (matches(e, 'measure3d.finish')) {
      e.preventDefault()
      finishMeasure()
      return
    }
  }
  if (matches(e, 'view3d.raysHide') && !selectTool.value && hideRays()) {
    e.preventDefault()
    return
  }
  if (matches(e, 'select3d.clear') && abortStroke()) {
    e.preventDefault()
  } else if (matches(e, 'select3d.clear') && (selectionCount.value || selectTool.value)) {
    e.preventDefault()
    if (selectionCount.value) clearSelection()
    else selectTool.value = null
  } else if (matches(e, 'select3d.delete') && selectionCount.value) {
    e.preventDefault()
    commitSelection(false)
  }
}

// ── Camera view presets ──────────────────────────────────────────────────────
// Presets are relative to the estimated scene up (upAxis), not world axes, so a
// model in a tilted SfM frame still frames level (Top looks down upAxis, the four
// sides are horizontal about it). Build an orthonormal {right, fwd, up} basis around
// upAxis with a stable horizontal reference.
function upBasis() {
  const up = upAxis.clone().normalize()
  // Reference axis to derive "horizontal" from — avoid the degenerate case where it
  // is parallel to up.
  const ref = Math.abs(up.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(up, ref).normalize()
  const fwd = new THREE.Vector3().crossVectors(right, up).normalize()
  return { up, right, fwd }
}

// Build the orbit controls against the camera's *current* `up`. Split out because
// OrbitControls derives its orbit axis from camera.up in its constructor and never
// recomputes it (no public setter, and the cached `_quat`/`_quatInverse` are
// private) — so retargeting up means rebuilding the controls; see syncControlsUp.
function makeControls() {
  const c = new OrbitControls(camera, renderer.domElement)
  c.enableDamping = true
  c.dampingFactor = 0.08
  // Zoom toward the cursor and drag the orbit pivot in with it: when zoomed deep
  // into the tie-points, orbit/pan then work around the region under the cursor
  // instead of the far scene centre (which otherwise makes navigation fiddly).
  c.zoomToCursor = true
  // Every user gesture runs `update()`, which dispatches 'change' when the camera
  // moved: that is what wakes the on-demand render loop.
  c.addEventListener('change', requestRender)
  // A drag or a wheel turn during a glide takes over from where the camera is.
  c.addEventListener('start', stopGlide)
  c.update()
  return c
}

// Whenever we retarget camera.up (the estimated scene up), rebuild the controls so
// their orbit axis follows — otherwise a horizontal drag twists instead of orbiting.
// Rebuilding uses only public API; poking the private `_quat` cache instead worked
// but silently breaks on a three.js upgrade. Callers set camera.up first, and the
// target is carried across (it is the one piece of state a fresh instance loses).
function syncControlsUp() {
  if (!controls || !camera || !renderer) return
  const target = controls.target.clone()
  controls.dispose()
  controls = makeControls()
  controls.target.copy(target)
  controls.update()
}

// The turntable turns about the scene's up axis, which needs the camera's up on it:
// the Top and Bottom presets tilt it into the ground plane.
function alignUpToScene() {
  if (!camera || camera.up.angleTo(upAxis) < 1e-6) return
  camera.up.copy(upAxis)
  syncControlsUp()
}

// The camera presets' keys (shortcuts.js ▸ view3d): 7 top, 1 front, 3 right, 9 the
// opposite of the last preset, 0 the oblique overview. → whether the key was one.
const OPPOSITE = { top: 'bottom', bottom: 'top', front: 'back', back: 'front', right: 'left', left: 'right' }
let lastPreset = null
function onViewKey(e) {
  const dir = matches(e, 'view3d.top')
    ? 'top'
    : matches(e, 'view3d.front')
      ? 'front'
      : matches(e, 'view3d.right')
        ? 'right'
        : matches(e, 'view3d.opposite') && lastPreset
          ? OPPOSITE[lastPreset]
          : null
  if (dir) setView(dir)
  else if (matches(e, 'view3d.reset')) resetView()
  else if (matches(e, 'view3d.ortho')) setOrtho(!ortho.value)
  else return false
  e.preventDefault()
  return true
}

// ── Gliding camera moves (cameraMove.js) ─────────────────────────────────────
// The presets, Reset View, a saved view and a double-click glide to their new view in
// about half a second instead of jumping; Settings ▸ General ▸ Motion (or the
// system's reduced motion) makes them jump again. OrbitControls keeps the up it was
// built with until the glide ends, when it is rebuilt once for the new up.
let glide = null
function applyCameraState({ position, target, up }) {
  camera.position.fromArray(position)
  controls.target.fromArray(target)
  camera.up.fromArray(up)
  camera.lookAt(controls.target)
}
// `to`: { position, target, up } as arrays. `turnOnly`: the camera stays where it is
// and turns to the new target (a double-click's orbit centre).
function glideTo(to, { turnOnly = false, ms = CAMERA_MOVE_MS, onArrive = null } = {}) {
  if (!camera || !controls) return
  const from = {
    position: camera.position.toArray(),
    target: controls.target.toArray(),
    up: camera.up.toArray(),
  }
  glide = null
  if (reducedMotion() || ms <= 0 || !container.value?.offsetParent) {
    finishGlide(from, to)
    onArrive?.()
    return
  }
  glide = { from, to, turnOnly, start: performance.now(), ms, onArrive }
  requestRender()
}
function finishGlide(from, to) {
  applyCameraState(to)
  const upChanged = from.up.some((v, i) => Math.abs(v - to.up[i]) > 1e-9)
  if (upChanged) syncControlsUp()
  controls.update()
  updateClipping()
  requestRender()
}
// One frame of the glide; → whether more frames are wanted.
function stepGlide(now) {
  if (!glide) return false
  const g = glide
  const k = Math.min(1, (now - g.start) / g.ms)
  if (k >= 1) {
    glide = null
    finishGlide(g.from, g.to)
    g.onArrive?.()
    return false
  }
  const at = cameraMoveAt(g.from, g.to, easeInOutCubic(k))
  if (g.turnOnly) at.position = g.from.position
  applyCameraState(at)
  return true
}
// Arrive now: a snapshot, a saved view, the orthographic switch or the turntable
// wants the camera where it is going, not half way.
function finishGlideNow() {
  if (!glide) return
  const g = glide
  glide = null
  finishGlide(g.from, g.to)
  g.onArrive?.()
}
// The user took over: stay where the glide got to (and leave a photo looked through,
// whose view the drag is about to change).
function stopGlide() {
  if (through.value) leaveLookThrough()
  if (!glide) return
  const g = glide
  glide = null
  finishGlide(g.from, {
    position: camera.position.toArray(),
    target: controls.target.toArray(),
    up: camera.up.toArray(),
  })
}

// ── Look through a photo's camera (double-click a camera; lookThrough.js) ─────
// The view glides into the camera and the photo fades in over the model, where that
// camera saw it: a check, by eye, that the photo and the model agree. The opacity
// slider blends the two. Any drag, a preset, Esc or Back leaves; Back glides to where
// the view was. A photo wider than the view widens the field of view for as long.
const through = ref(null) // { uuid, name, url, box } while looking through a photo
const throughOpacity = ref(0.7)
let throughBack = null // the view to return to, and the field of view it had
function lookThroughCamera(cam) {
  if (!cam?.K || !camera || !controls) return false
  const img = props.images.find((i) => i.uuid === cam.uuid)
  const w = img?.meta?.width || 2 * cam.K.cx
  const h = img?.meta?.height || 2 * cam.K.cy
  if (ortho.value) setOrtho(false)
  finishGlideNow()
  if (!through.value)
    throughBack = {
      position: camera.position.toArray(),
      target: controls.target.toArray(),
      up: camera.up.toArray(),
      fov: camera.fov,
    }
  through.value = null
  const el = container.value
  const v = lookThroughView(
    cam,
    w,
    h,
    { width: el.clientWidth, height: el.clientHeight },
    {
      fov: throughBack.fov,
      depth: Math.max(sceneRadius * 0.5, 1e-6),
    },
  )
  glideTo(
    { position: v.position, target: v.target, up: v.up },
    {
      onArrive: () => {
        camera.fov = v.fov
        camera.updateProjectionMatrix()
        hideCamera(cam.uuid)
        through.value = { uuid: cam.uuid, name: img?.name ?? '', url: img?.url ?? null, box: v.box, cam, w, h }
        requestRender()
      },
    },
  )
  return true
}
// The photo's box again after the view changed size.
function refitLookThrough() {
  const th = through.value
  if (!th || !container.value) return
  const el = container.value
  const v = lookThroughView(
    th.cam,
    th.w,
    th.h,
    { width: el.clientWidth, height: el.clientHeight },
    {
      fov: throughBack?.fov ?? 60,
    },
  )
  camera.fov = v.fov
  camera.updateProjectionMatrix()
  through.value = { ...th, box: v.box }
}
function leaveLookThrough({ back = false } = {}) {
  if (!through.value) return
  through.value = null
  hideCamera(null)
  const prev = throughBack
  throughBack = null
  if (prev && camera.isPerspectiveCamera) {
    camera.fov = prev.fov
    camera.updateProjectionMatrix()
  }
  if (back && prev) glideTo({ position: prev.position, target: prev.target, up: prev.up })
  requestRender()
}
const throughBox = reactive({
  through,
  throughOpacity,
  setOpacity: (v) => {
    throughOpacity.value = v
  },
  back: () => leaveLookThrough({ back: true }),
  leave: () => leaveLookThrough(),
})
// Look through the camera of an image, by its uuid (the console, a menu).
function lookThroughImage(uuid) {
  const cam = lastCameraMaps.flatMap((m) => (m.has(uuid) ? [[uuid, m.get(uuid)]] : []))[0]
  return cam ? lookThroughCamera({ uuid, ...cam[1] }) : false
}
// The camera glyph under a double-click, if the cameras are shown.
function cameraAt(e) {
  if (!camera || !container.value) return null
  const [px, py] = pointerPx(e)
  const ndc = new THREE.Vector2((px / container.value.clientWidth) * 2 - 1, 1 - (py / container.value.clientHeight) * 2)
  const ray = new THREE.Raycaster()
  ray.setFromCamera(ndc, camera)
  return cameraUnder(ray)
}

// Double-click on the cloud or a mesh with no tool active (view3d.focus): orbit about
// the point under the pointer. The camera stays where it is and turns to it, so the
// point comes to the centre at the same distance; orbit and zoom then work around it.
function onDoubleClick(e) {
  if (measureTool.value) {
    finishMeasure()
    return
  }
  if (selectTool.value || props.pickMode || !camera || !controls || !gesture(e, 'view3d.focus')) return
  // On a camera's glyph: look through its photo.
  const cam = cameraAt(e)
  if (cam && lookThroughCamera(cam)) return
  const hit = surfaceHit(e)
  if (!hit) return
  glideTo({ position: camera.position.toArray(), target: [...hit.pos], up: camera.up.toArray() }, { turnOnly: true })
}

// Save Image (View ▸ Present): a frame drawn now, as the PNG the canvas holds, at the
// canvas's own pixel size. → { blob, width, height } or null.
function snapshot() {
  if (!renderer || !container.value?.offsetParent) return Promise.resolve(null)
  finishGlideNow()
  renderFrame()
  const canvas = renderer.domElement
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob ? { blob, width: canvas.width, height: canvas.height } : null), 'image/png'),
  )
}

function setView(dir) {
  if (!camera || !controls) return
  leaveLookThrough()
  lastPreset = dir
  const { up, right, fwd } = upBasis()
  const d = sceneRadius * 2.5
  let dirVec, camUp
  switch (dir) {
    // Top/bottom look along the up axis, so use an in-plane up (fwd) to avoid
    // OrbitControls gimbal-locking.
    case 'top':
      dirVec = up.clone()
      camUp = fwd.clone()
      break
    case 'bottom':
      dirVec = up.clone().negate()
      camUp = fwd.clone()
      break
    case 'back':
      dirVec = fwd.clone()
      camUp = up.clone()
      break
    case 'left':
      dirVec = right.clone().negate()
      camUp = up.clone()
      break
    case 'right':
      dirVec = right.clone()
      camUp = up.clone()
      break
    case 'front':
    default:
      dirVec = fwd.clone().negate()
      camUp = up.clone()
      break
  }
  fitOrthoFrame(sceneRadius)
  camera.updateProjectionMatrix()
  glideTo({
    position: sceneCenter.clone().addScaledVector(dirVec, d).toArray(),
    target: sceneCenter.toArray(),
    up: camUp.toArray(),
  })
}

// `reveal`: the first model shown in an empty view. The camera starts further out,
// higher and a little round to one side, and sweeps in to the overview more slowly.
const REVEAL_MS = 1400
function resetView({ reveal = false } = {}) {
  if (!camera || !controls) return
  leaveLookThrough()
  lastPreset = null
  const { up, right, fwd } = upBasis()
  // Oblique bird's-eye: behind + to the side + above the scene centre, all relative
  // to the estimated up so the horizon is level.
  const position = sceneCenter
    .clone()
    .addScaledVector(fwd, -sceneRadius * 1.8)
    .addScaledVector(right, sceneRadius * 1.2)
    .addScaledVector(up, sceneRadius * 1.2)
  fitOrthoFrame(sceneRadius)
  camera.updateProjectionMatrix()
  if (reveal && !reducedMotion()) {
    const start = position
      .clone()
      .sub(sceneCenter)
      .applyAxisAngle(up, -0.7)
      .multiplyScalar(2.6)
      .addScaledVector(up, sceneRadius * 1.5)
      .add(sceneCenter)
    glide = null
    applyCameraState({ position: start.toArray(), target: sceneCenter.toArray(), up: up.toArray() })
    syncControlsUp()
    updateClipping()
    glideTo({ position: position.toArray(), target: sceneCenter.toArray(), up: up.toArray() }, { ms: REVEAL_MS })
    return
  }
  glideTo({ position: position.toArray(), target: sceneCenter.toArray(), up: up.toArray() })
}

// ── Orthographic view (View ▸ Camera ▸ Orthographic, key 5) ─────────────────
// A parallel projection: no perspective, so heights and distances read the same across
// the view (a façade, a profile, a plan). Picking, selection, measuring and the
// level-of-detail layers work in either (they ask the camera, not its kind). The
// switch keeps what is in view: the orthographic frame is as tall as the perspective
// view is at the orbit centre, and back again the camera stands where that frame
// is as tall. The orthographic camera stands well back of the scene: a parallel view
// does not change with distance, and everything stays in front of it.
const ortho = ref(false)
function orthoAspect() {
  const el = container.value
  return el?.clientWidth && el?.clientHeight ? el.clientWidth / el.clientHeight : 1
}
// The orthographic frame `halfHeight` tall each side of the centre, unzoomed.
function setOrthoFrame(cam, halfHeight) {
  const a = orthoAspect()
  cam.top = halfHeight
  cam.bottom = -halfHeight
  cam.left = -halfHeight * a
  cam.right = halfHeight * a
  cam.zoom = 1
}
// A preset or Reset View in the orthographic view: the frame takes in the scene.
function fitOrthoFrame(radius) {
  if (camera?.isOrthographicCamera) setOrthoFrame(camera, radius * 1.1)
}
function setOrtho(on) {
  if (!renderer || !controls || !!on === ortho.value) return
  finishGlideNow()
  const target = controls.target.clone()
  const away = camera.position.clone().sub(target)
  const toward = away.lengthSq() > 0 ? away.clone().normalize() : upAxis.clone().normalize()
  const fovTan = Math.tan(THREE.MathUtils.degToRad(perspCamera.fov) / 2)
  let next
  if (on) {
    orthoCamera ??= new THREE.OrthographicCamera()
    next = orthoCamera
    setOrthoFrame(next, away.length() * fovTan)
    next.position.copy(target).addScaledVector(toward, Math.max(away.length(), sceneRadius * 3))
  } else {
    next = perspCamera
    const halfHeight = (camera.top - camera.bottom) / 2 / camera.zoom
    next.aspect = orthoAspect()
    next.position.copy(target).addScaledVector(toward, halfHeight / fovTan)
  }
  next.up.copy(camera.up)
  next.lookAt(target)
  next.updateProjectionMatrix()
  camera = next
  syncControlsUp()
  ortho.value = !!on
  emit('ortho', ortho.value)
  updateClipping()
  requestRender()
}
const toggleOrtho = () => setOrtho(!ortho.value)

// ── Saved views (View ▸ Camera ▸ Views; reconstruction/frameState.js) ──────────
// The camera as a saved view keeps it, and a saved view put back: the camera kind,
// where it stands and looks, and an orthographic frame's height.
function cameraState() {
  if (!camera || !controls) return null
  finishGlideNow()
  return {
    position: camera.position.toArray(),
    target: controls.target.toArray(),
    up: camera.up.toArray(),
    ortho: !!camera.isOrthographicCamera,
    halfHeight: camera.isOrthographicCamera ? (camera.top - camera.bottom) / 2 / camera.zoom : null,
  }
}
function saveCurrentView(name) {
  const state = cameraState()
  return state ? reconStore.saveView(name, state) : null
}
function goToView(id) {
  const view = reconStore.savedViews.find((v) => v.id === id)
  if (!view || !camera || !controls) return false
  leaveLookThrough()
  setOrtho(view.ortho)
  if (camera.isOrthographicCamera && view.halfHeight) setOrthoFrame(camera, view.halfHeight)
  camera.updateProjectionMatrix()
  glideTo({ position: [...view.position], target: [...view.target], up: [...view.up] })
  lastPreset = null
  return true
}
// The Views toolbox, open or not; reported up for the ribbon like the turntable.
const viewsOpen = ref(false)
function setViewsOpen(on) {
  viewsOpen.value = !!on
  emit('saved-views', viewsOpen.value)
}
const toggleViews = () => setViewsOpen(!viewsOpen.value)

// Select and Measure take the same clicks: starting Select leaves Measure (starting
// Measure leaves Select, useMeasure3d.toggleMeasureTool).
watch(selectTool, (tool) => {
  if (tool && measureTool.value) exitMeasure()
})

// Leave selecting and measuring (a run's live view keeps orbit and zoom only).
function exitTools() {
  exitSelection()
  exitMeasure()
  leaveLookThrough()
}

defineExpose({
  setCloudLayers,
  clearReconstructionData,
  setView,
  resetView,
  zoomToCloud,
  toggleSelectTool,
  toggleMeasureTool,
  exitTools,
  toggleTurntable,
  toggleReplay,
  toggleOrtho,
  toggleViews,
  saveCurrentView,
  goToView,
  lookThroughImage,
  snapshot,
  // Whether the view shows anything but the grid (a picture for the project list).
  hasContent: () => cloudLayers.size > 0,
})

function onResize() {
  const el = container.value
  if (!el || !renderer) return
  const w = el.clientWidth,
    h = el.clientHeight
  // A tab hidden under v-show measures 0×0; keep the last real size (the observer
  // fires again, with the real size, when the tab comes back to the front).
  if (!w || !h) return
  if (camera.isOrthographicCamera) {
    const halfHeight = camera.top
    camera.left = -halfHeight * (w / h)
    camera.right = halfHeight * (w / h)
  } else camera.aspect = w / h
  camera.updateProjectionMatrix()
  renderer.setSize(w, h)
  refitLookThrough()
  requestRender()
}

// ── On-demand rendering ──────────────────────────────────────────────────────
// A frame is drawn only when something changed: a camera move (OrbitControls
// 'change', including the damping glide after release, which keeps requesting
// frames while `update()` still moves the camera), a resize or tab switch (the
// ResizeObserver), or a scene edit (every mutation path below calls requestRender).
// A continuous loop redrew a multi-million-point cloud 60× a second while nothing
// moved, competing with WebGPU compute for the GPU and draining laptop batteries.
// Tabs stay mounted under v-show; a hidden view defers its frame until it is shown.
let frameRequested = false
let unmounted = false
function requestRender() {
  if (frameRequested || !renderer || unmounted) return
  frameRequested = true
  animationId = requestAnimationFrame(renderFrame)
}
function renderFrame() {
  frameRequested = false
  if (!renderer || !scene || !camera || !controls) return
  if (!container.value?.offsetParent) return // hidden: the resize on show re-requests
  // The turntable turns the camera first, and keeps frames coming while it runs.
  const now = performance.now()
  const gliding = stepGlide(now)
  const turning = stepTurntable(now)
  const replaying = stepReplay(now)
  // Damping: update() keeps moving the camera for a while after the gesture ends and
  // returns true while it does; its 'change' event re-requests the next frame.
  controls.update()
  updateClipping()
  // Level-of-detail layers choose their nodes for this view (and fetch missing ones).
  for (const layer of cloudLayers.values()) {
    if (layer.lod && layer.object.visible)
      layer.update(camera, renderer.domElement.clientHeight || 1, pointBudget.value * 1e6)
  }
  renderer.render(scene, camera)
  frustumsAfterFrame()
  if (turning || gliding || replaying) requestRender()
}

watch(
  () => props.theme,
  (theme) => {
    if (!scene) return
    scene.background = new THREE.Color(backgroundColor())
    scene.remove(grid)
    disposeObject(grid)
    grid = makeGrid(theme)
    updateGrid()
    scene.add(grid)
    requestRender()
  },
)

watch(background, () => {
  if (scene) scene.background = new THREE.Color(backgroundColor())
  requestRender()
})

watch(
  () => props.showCameras,
  (v) => {
    if (frustumGroup) frustumGroup.visible = v
    requestRender()
  },
)
watch(
  () => props.showGrid,
  (v) => {
    if (grid) grid.visible = v
    requestRender()
  },
)
watch(gridZ, () => {
  updateGrid()
  requestRender()
})
// The reconstruction's up estimate can arrive/refine after content is already shown
// (e.g. a dense cloud selected before the sparse cameras are pushed). Re-orient the
// grid to it without yanking the user's current viewpoint.
watch(
  () => props.sceneUp,
  (u) => {
    if (u && u.length === 3) {
      upAxis.set(u[0], u[1], u[2]).normalize()
      for (const layer of cloudLayers.values()) layer.bounds = layerBounds(layer)
      updateLayerBounds()
      updateGrid()
      requestRender()
    }
  },
)

// ── Point picking (tool-driven) ───────────────────────────────────────────────
// While `pickMode` is set, a click WITHOUT a drag (a drag still orbits) picks the
// drawn point nearest the camera within a few pixels (core/products/screenPick.js,
// on the Float32 render buffer and the matrix that drew it) and emits its EXACT
// Float64 source coordinates: { cloudId, index, position:[x,y,z] }. With no tool,
// Alt+click on a tie point shows its rays (view3d.rays, useTieRays.js).
let pickDown = null
function onPickPointerDown(e) {
  const rays = !props.pickMode && !measureTool.value && !selectTool.value && gesture(e, 'view3d.rays')
  if (
    (!props.pickMode && !measureTool.value && !rays) ||
    e.button !== 0 ||
    !renderer ||
    e.target !== renderer.domElement
  ) {
    pickDown = null
    return
  }
  pickDown = { x: e.clientX, y: e.clientY, rays }
}
// The drawn point nearest the camera within PICK_RADIUS_PX of the pointer, among the
// layers `use(id, layer)` allows: { id, layer, index, depth } or null.
function nearestPointAt(e, use) {
  const [px, py] = pointerPx(e)
  const w = container.value.clientWidth,
    h = container.value.clientHeight
  const x = (px / w) * 2 - 1,
    y = 1 - (py / h) * 2
  const tolX = (2 * PICK_RADIUS_PX) / w,
    tolY = (2 * PICK_RADIUS_PX) / h
  camera.updateMatrixWorld()
  const viewProj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  let best = null
  for (const [id, layer] of cloudLayers) {
    // A level-of-detail layer draws nodes, not the cloud's indexed points.
    if (layer.lod || !layer.object.visible || !use(id, layer)) continue
    layer.object.updateMatrixWorld()
    const matrix = viewProj.clone().multiply(layer.object.matrixWorld).elements
    const geometry = layer.object.geometry
    // A mesh's index lists triangle corners; any drawn vertex may be picked.
    const indices = layer.object.isPoints ? (geometry.index?.array ?? null) : null
    const hit = pickNearestPoint(geometry.getAttribute('position').array, layer.count, {
      matrix,
      x,
      y,
      tolX,
      tolY,
      indices,
    })
    if (hit && (!best || hit.depth < best.depth)) best = { ...hit, id, layer }
  }
  return best
}
function onPickPointerUp(e) {
  const down = pickDown
  pickDown = null
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
  if (!props.pickMode) {
    if (measureTool.value) measureClick(e)
    else if (down.rays) showRaysAt(e)
    return
  }
  const allowed = props.pickMode.cloudIds ? new Set(props.pickMode.cloudIds) : null
  const best = nearestPointAt(e, (id) => !allowed || allowed.has(id))
  if (!best) return
  const src = best.layer.positions
  const i = best.index
  emit('pick', { cloudId: best.id, index: i, position: [src[i * 3], src[i * 3 + 1], src[i * 3 + 2]] })
}

// Tool markers, drawn on top of everything. Positions relative to the first marker
// so a survey-coordinate pick keeps its precision in the Float32 GPU buffer.
let markerObject = null
function updateMarkers(markers) {
  if (markerObject) {
    scene?.remove(markerObject)
    disposeObject(markerObject)
    markerObject = null
  }
  requestRender()
  if (!scene || !markers?.length) return
  const o = markers[0].position
  const pos = new Float32Array(markers.length * 3),
    col = new Float32Array(markers.length * 3)
  markers.forEach((m, k) => {
    pos[k * 3] = m.position[0] - o[0]
    pos[k * 3 + 1] = m.position[1] - o[1]
    pos[k * 3 + 2] = m.position[2] - o[2]
    const c = new THREE.Color(m.color || '#ffb020')
    col[k * 3] = c.r
    col[k * 3 + 1] = c.g
    col[k * 3 + 2] = c.b
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const material = new THREE.PointsMaterial({
    size: 11,
    sizeAttenuation: false,
    vertexColors: true,
    depthTest: false,
    transparent: true,
  })
  markerObject = new THREE.Points(geometry, material)
  markerObject.position.set(o[0], o[1], o[2])
  markerObject.renderOrder = 12
  scene.add(markerObject)
}
watch(() => props.markers, updateMarkers, { deep: true })

// The digitized lines and their vertices, on top of everything and relative to the first
// vertex, as the markers are; the line being drawn stands out.
const LINE3D_COLORS = { chosen: '#ffd200', other: '#50c8ff' }
let lineObject = null
function updateLines(lines) {
  if (lineObject) {
    scene?.remove(lineObject)
    lineObject.children.forEach(disposeObject)
    lineObject = null
  }
  requestRender()
  const drawn = (lines ?? []).filter((l) => l.points.length)
  if (!scene || !drawn.length) return
  const o = drawn[0].points[0]
  const at = (p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]]
  lineObject = new THREE.Group()
  for (const l of drawn) {
    const color = l.chosen ? LINE3D_COLORS.chosen : LINE3D_COLORS.other
    const geometry = () =>
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(l.points.flatMap(at), 3))
    const over = { color, depthTest: false, transparent: true }
    const Line = l.closed ? THREE.LineLoop : THREE.Line
    if (l.points.length > 1) lineObject.add(new Line(geometry(), new THREE.LineBasicMaterial(over)))
    lineObject.add(new THREE.Points(geometry(), new THREE.PointsMaterial({ ...over, size: 7, sizeAttenuation: false })))
  }
  for (const c of lineObject.children) c.renderOrder = 11
  lineObject.position.set(o[0], o[1], o[2])
  scene.add(lineObject)
}
watch(() => props.lines, updateLines)

watch(pointSize, (v) => {
  for (const layer of cloudLayers.values()) {
    if (layer.lod) layer.baseMaterial.size = v
    else if (layer.object.isPoints) layer.object.material.size = v
  }
  setOverlaySize(v)
  requestRender()
})
watch(nearClip, () => {
  updateClipping()
  requestRender()
})
watch(pointBudget, () => requestRender())

// No right-click context menu here on purpose: OrbitControls uses the right mouse
// button to pan, so any menu competes with the primary navigation gesture. Coordinate
// readout stays in the 2D views (image / map).

onMounted(() => {
  init()
  window.addEventListener('keydown', onSelectKey)
})

onBeforeUnmount(() => {
  unmounted = true
  cancelAnimationFrame(animationId)
  window.removeEventListener('keydown', onSelectKey)
  clearSelection()
  resizeObserver?.disconnect()
  disposeFrustums()
  for (const layer of cloudLayers.values()) disposeLayer(layer)
  cloudLayers.clear()
  // The overlays each update function disposes when given nothing: the tool markers,
  // the measurement drawing and the region box with its handles.
  updateMarkers(null)
  updateLines(null)
  exitMeasure()
  updateRegionBox(null)
  if (grid) {
    disposeObject(grid)
    grid = null
  }
  controls?.dispose()
  renderer?.dispose()
  renderer?.domElement.remove()
})
</script>

<template>
  <div
    ref="container"
    class="viewer"
    :class="{ 'selecting': !!selectTool || !!pickMode || !!measureTool, 'region-handle': !!regionHover }"
    @contextmenu.prevent
    @dblclick="onDoubleClick"
    @pointerdown.capture="
      (e) => {
        onRegionPointerDown(e)
        onPickPointerDown(e)
        onSelectPointerDown(e)
      }
    "
    @pointermove="
      (e) => {
        onRegionPointerMove(e)
        onSelectPointerMove(e)
      }
    "
    @pointerup="
      (e) => {
        onRegionPointerUp(e)
        onSelectPointerUp(e)
        onPickPointerUp(e)
      }
    "
    @pointercancel="
      (e) => {
        onRegionPointerUp(e)
        abortStroke(e)
      }
    "
  >
    <!-- WebGL unavailable: degrade gracefully instead of crashing app mount. -->
    <div v-if="glError" class="gl-error">
      <div class="gl-error-box">{{ tx(glError) }}</div>
    </div>

    <CloudLegend v-if="showLegend" :layers="shownLegends" />

    <svg v-if="drawShape" class="select-shape" aria-hidden="true">
      <rect
        v-if="drawShape.kind === 'rect'"
        :x="Math.min(drawShape.points[0], drawShape.points[2])"
        :y="Math.min(drawShape.points[1], drawShape.points[3])"
        :width="Math.abs(drawShape.points[2] - drawShape.points[0])"
        :height="Math.abs(drawShape.points[3] - drawShape.points[1])"
      />
      <polygon v-else :points="drawShape.points.join(' ')" />
    </svg>

    <!-- Toolboxes of tools that live outside this component (Region, point-pair
         alignment) render over the 3D view here. -->
    <slot name="toolbox" />

    <!-- 3D measuring (Tools ▸ Measure ▸ Measure in 3D). -->
    <Measure3dToolbox v-if="measureTool" :m="measureBox" @command="(...a) => emit('command', ...a)" />

    <!-- The turntable (View ▸ Present ▸ Turntable): its speed, and one turn recorded as
         a video. -->
    <TurntableToolbox v-if="turntableOn" :tt="turntableBox" />

    <!-- The replay (View ▸ Present ▸ Replay): the model built again photo by photo. -->
    <ReplayToolbox v-if="replayOn" :rp="replayBox" />
    <TieRaysToolbox v-if="rays" :tr="raysBox" />

    <!-- A photo looked through (double-click a camera), over the model where its
         camera saw it. -->
    <img
      v-if="through?.url"
      class="through-photo"
      :src="through.url"
      alt=""
      :style="{
        left: `${through.box.left}px`,
        top: `${through.box.top}px`,
        width: `${through.box.width}px`,
        height: `${through.box.height}px`,
        opacity: throughOpacity,
      }"
    />
    <LookThroughToolbox v-if="through" :lt="throughBox" />

    <!-- Saved viewpoints (View ▸ Camera ▸ Views). -->
    <SavedViewsToolbox v-if="viewsOpen" :save-current="saveCurrentView" :go="goToView" @close="setViewsOpen(false)" />

    <!-- The selection tool's toolbox. The ribbon (View ▸ Select) chooses the tool;
         what you do with the selection lives here. -->
    <SelectionToolbox v-if="selectTool || selectionCount" :sel="selectionBox" />
  </div>
</template>

<style scoped>
.viewer {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
}
.through-photo {
  position: absolute;
  pointer-events: none;
  object-fit: fill;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5);
  animation: through-in 0.3s ease-out;
}
@keyframes through-in {
  from {
    opacity: 0;
  }
}

.gl-error {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  pointer-events: none;
}
.gl-error-box {
  max-width: 360px;
  padding: 14px 16px;
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  background: var(--panel);
  color: var(--text-dim);
  font-size: 12.5px;
  line-height: 1.5;
  text-align: center;
}

.overlay {
  position: absolute;
  top: 12px;
  left: 16px;
  font-size: 12px;
  color: var(--text-dim);
  pointer-events: none;
  user-select: none;
}

.viewer.selecting :deep(canvas) {
  cursor: crosshair;
}
.viewer.region-handle :deep(canvas) {
  cursor: move;
}

.select-shape {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.select-shape rect,
.select-shape polygon {
  fill: rgba(255, 61, 113, 0.12);
  stroke: #ff3d71;
  stroke-width: 1.5;
  stroke-dasharray: 5 3;
}
</style>
