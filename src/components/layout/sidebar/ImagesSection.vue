<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import QuickLook from './QuickLook.vue'
import { prefGet, prefSet } from '../../../utils/localPrefs.js'
import { ref, computed, watch, watchEffect, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { gesture, matches } from '../../../core/help/shortcuts.js'
import { viewerMayHandleKey } from '../../../utils/keyRouting.js'
import {
  IMAGE_FILTER_STATES,
  NO_IMAGE_FILTER,
  imageFilterActive,
  matchesImageFilter,
} from '../../../core/imageFilter.js'
import { useSensorsStore } from '../../../stores/useSensorsStore.js'
import { useModalsStore } from '../../../stores/useModalsStore.js'
import { confirmDialog } from '../../../composables/useConfirmations.js'
import { usePosesStore } from '../../../stores/usePosesStore.js'
import { useFootprintsStore } from '../../../stores/useFootprintsStore.js'
import { useContextMenu } from '../../../composables/useContextMenu.js'
import { useExpandedSet } from '../../../composables/useExpandedSet.js'
import { useInlineRename } from '../../../composables/useInlineRename.js'
import { isImageEnabled } from '../../../core/imageEnabled.js'
import { isTiff } from '../../../utils/tiff.js'
import { groupImageSections } from '../../../utils/imageGroups.js'
import { useVirtualList } from '../../../composables/useVirtualList.js'
import { imageListOrder } from '../../../composables/useImageOrder.js'
import ContextMenu from './ContextMenu.vue'
import { useI18n } from '../../../composables/useI18n.js'
import { useSidebar } from './sidebarContext.js'
import { hasExifGps } from '../../../core/io/gpsTag.js'
const modals = useModalsStore()

defineProps({
  open: { type: Boolean, default: true },
})
const emit = defineEmits(['toggle'])
// sidebar.alignedUuids: UUIDs registered in the sparse model; sidebar.hasSparse
// gates whether "not in this set" means unaligned (vs. reconstruction simply not
// having run yet). sidebar.imageGroup takes
// { op: 'create', id, imageIds } | { op: 'rename', id, name } | { op: 'remove', id }
// | { op: 'assign', imageIds, groupId|null } | { op: 'collapse', id, collapsed }
// | { op: 'move', id, delta }
const sidebar = useSidebar()
// imageGroups: user-named display folders (utils/imageGroups.js); membership is img.groupId.
const imagesStore = useImagesStore()
const { images, imageGroups, selectedId } = storeToRefs(imagesStore)
const { sensors } = storeToRefs(useSensorsStore())
const { poses } = storeToRefs(usePosesStore())
const { footprintSet } = storeToRefs(useFootprintsStore())
const { t } = useI18n()

// ── Groups ───────────────────────────────────────────────────────────────────
// With no groups the list is flat, exactly as before groups existed. Once one
// exists, every image sits under a header — its group, or "Ungrouped" last. The
// list renders from `rows`: headers and image rows interleaved, with a
// collapsed group contributing only its header. `groupKey` names a section
// (a group id, or UNGROUPED); it is the drop-target identity.
const UNGROUPED = '__ungrouped__'
const ungroupedCollapsed = ref(false)

// ── Filter ───────────────────────────────────────────────────────────────────
// By name and by state (core/imageFilter.js), for this session. While it is on, the
// list shows only the matches: a group with none is left out, and a collapsed group
// shows its matches. Previous / Next and a shift-click range follow what it shows.
const filter = ref({ ...NO_IMAGE_FILTER })
const filtering = computed(() => imageFilterActive(filter.value))
const shownImages = computed(() =>
  filtering.value
    ? images.value.filter((img) =>
        matchesImageFilter(img, filter.value, { unaligned: isUnaligned(img), enabled: isImageEnabled(img) }),
      )
    : images.value,
)
const filterStates = computed(() =>
  IMAGE_FILTER_STATES.map((id) => ({
    id,
    label: t(`sidebar.images.filter.state.${id}`),
    disabled: id === 'unaligned' && !sidebar.hasSparse,
  })),
)
// A state that cannot apply any more (the sparse model was removed) falls back to All.
watch(
  () => sidebar.hasSparse,
  (has) => {
    if (!has && filter.value.state === 'unaligned') filter.value = { ...filter.value, state: 'all' }
  },
)
function clearFilter() {
  filter.value = { ...NO_IMAGE_FILTER }
}

const sections = computed(() => groupImageSections(shownImages.value, imageGroups.value))

// Group by ▸ Sensors lists the images under their sensors instead (every sensor,
// in the Sensors section's order, then "No sensor" while any image has none), and
// dropping images on a sensor's header moves them to it. A sensor section's key is
// `sensor:<id>`. The choice is this browser's (a per-viewer convenience).
const GROUP_BY_KEY = 'websfm.images.groupBy'
const SENSORLESS = '__nosensor__'
const sensorKey = (id) => `sensor:${id}`
const isSensorKey = (key) => typeof key === 'string' && key.startsWith('sensor:')
function storedGroupBy() {
  try {
    return prefGet(GROUP_BY_KEY) === 'sensor' ? 'sensor' : 'group'
  } catch {
    return 'group'
  }
}
const groupBy = ref(storedGroupBy())
const bySensor = computed(() => groupBy.value === 'sensor')
function setGroupBy(mode) {
  groupBy.value = mode
  try {
    prefSet(GROUP_BY_KEY, mode)
  } catch {
    // Storage blocked: the choice lasts for this session.
  }
}
const collapsedSensorKeys = ref(new Set())
const sensorSections = computed(() => {
  const by = new Map(sensors.value.map((s) => [s.id, []]))
  const none = []
  for (const img of shownImages.value) (by.get(img.sensorId) ?? none).push(img)
  const out = sensors.value.map((s) => ({ groupKey: sensorKey(s.id), sensor: s, images: by.get(s.id) }))
  if (none.length) out.push({ groupKey: SENSORLESS, sensor: null, images: none })
  return out
})
// An expanded image contributes a third row kind, its 'details' card, right after
// it — so every element the list renders is one entry here (the virtual list's unit).
const rows = computed(() => {
  const out = []
  const pushImage = (img, groupKey) => {
    out.push({ kind: 'image', key: img.id, img, groupKey })
    if (isExpanded(img.id)) out.push({ kind: 'details', key: `details:${img.id}`, img, groupKey })
  }
  if (bySensor.value) {
    for (const { groupKey, sensor, images } of sensorSections.value) {
      if (filtering.value && !images.length) continue
      const collapsed = !filtering.value && collapsedSensorKeys.value.has(groupKey)
      out.push({
        kind: 'group',
        key: `group:${groupKey}`,
        groupKey,
        group: null,
        sensor,
        count: images.length,
        collapsed,
      })
      if (!collapsed) for (const img of images) pushImage(img, groupKey)
    }
    return out
  }
  if (!imageGroups.value.length) {
    for (const img of shownImages.value) pushImage(img, undefined)
    return out
  }
  for (const { group, images } of sections.value) {
    if (filtering.value && !images.length) continue
    const groupKey = group?.id ?? UNGROUPED
    const collapsed = !filtering.value && (group ? group.collapsed : ungroupedCollapsed.value)
    out.push({ kind: 'group', key: `group:${groupKey}`, groupKey, group, count: images.length, collapsed })
    if (!collapsed) for (const img of images) pushImage(img, groupKey)
  }
  return out
})
// Image ids in on-screen order — what a shift-click range spans.
const visibleIds = computed(() => rows.value.filter((r) => r.kind === 'image').map((r) => r.img.id))
// Every image the list shows, in its order, collapsed groups included: what Previous /
// Next step through (composables/useImageOrder.js).
watchEffect(() => {
  const ordered = bySensor.value
    ? sensorSections.value.flatMap((x) => x.images)
    : imageGroups.value.length
      ? sections.value.flatMap((x) => x.images)
      : shownImages.value
  imageListOrder.value = ordered.map((img) => img.id)
})

function membersOf(groupKey) {
  if (bySensor.value) return sensorSections.value.find((x) => x.groupKey === groupKey)?.images ?? []
  const s = sections.value.find((x) => (x.group?.id ?? UNGROUPED) === groupKey)
  return s ? s.images : []
}

function setCollapsed(groupKey, collapsed) {
  if (isSensorKey(groupKey) || groupKey === SENSORLESS) {
    const next = new Set(collapsedSensorKeys.value)
    if (collapsed) next.add(groupKey)
    else next.delete(groupKey)
    collapsedSensorKeys.value = next
  } else if (groupKey === UNGROUPED) ungroupedCollapsed.value = collapsed
  else sidebar.imageGroup({ op: 'collapse', id: groupKey, collapsed })
}

// A section header's name and tooltip: a sensor, "No sensor", a group or "Ungrouped".
function headerName(row) {
  if (row.sensor) return row.sensor.label
  if (row.group) return row.group.name
  return bySensor.value ? t('sidebar.images.noSensor') : t('sidebar.images.ungrouped')
}
function headerTitle(row) {
  if (row.sensor) return t('sidebar.images.sensorHeader', { name: row.sensor.label, n: row.count })
  if (bySensor.value) return t('sidebar.images.noSensorTitle')
  return row.group
    ? t('sidebar.images.groupHeader', { name: row.group.name, n: row.count })
    : t('sidebar.images.ungroupedTitle')
}
function toggleGroup(row) {
  setCollapsed(row.groupKey, !row.collapsed)
}

// Inline group rename (same interaction as an image rename).
const {
  editingId: editingGroupId,
  editingName: editingGroupName,
  setInput: setGroupRenameInput,
  start: beginGroupRename,
  commit: commitGroupRename,
  cancel: cancelGroupRename,
} = useInlineRename((id, name) => sidebar.imageGroup({ op: 'rename', id, name }))
function startGroupRename(id) {
  const group = imageGroups.value.find((g) => g.id === id)
  if (!group) return
  // In a long (virtualised) list the header may be outside the rendered window:
  // reveal it first, then start editing (which focuses on the next tick).
  nextTick(() => {
    revealRow(`group:${id}`)
    beginGroupRename(id, group.name)
  })
}

// Drag image rows onto a group header (or any row of that group) to move them.
// A private MIME type keeps this apart from file drops: the sidebar's file
// drop-zone ignores drags that carry no Files, and a header only accepts ours.
const DRAG_TYPE = 'application/x-websfm-image-ids'
const dropTarget = ref(null)
function onRowDragStart(e, img) {
  const ids = selectedSet.value.has(img.id) ? visibleIds.value.filter((id) => selectedSet.value.has(id)) : [img.id]
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids))
  e.dataTransfer.effectAllowed = 'move'
}
function isImageDrag(e) {
  return !!e.dataTransfer?.types?.includes(DRAG_TYPE)
}
function onDragOver(e, groupKey) {
  // "No sensor" takes no drop: an image without a sensor gets one again at once.
  if (!groupKey || groupKey === SENSORLESS || !isImageDrag(e)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  dropTarget.value = groupKey
}
function onListDragLeave(e) {
  if (!e.currentTarget.contains(e.relatedTarget)) dropTarget.value = null
}
function onDrop(e, groupKey) {
  if (!groupKey || !isImageDrag(e)) return
  e.preventDefault()
  e.stopPropagation()
  dropTarget.value = null
  let imageIds
  try {
    imageIds = JSON.parse(e.dataTransfer.getData(DRAG_TYPE))
  } catch {
    return
  }
  if (isSensorKey(groupKey)) sidebar.assignSensor({ imageIds, sensorId: groupKey.slice('sensor:'.length) })
  else if (groupKey !== SENSORLESS)
    sidebar.imageGroup({ op: 'assign', imageIds, groupId: groupKey === UNGROUPED ? null : groupKey })
}

// Group header context menu. { x, y, row }
const { menu: groupCtx, open: openGroupCtx, close: closeGroupMenu } = useContextMenu()
const groupCtxIndex = computed(() =>
  groupCtx.value?.row.group ? imageGroups.value.findIndex((g) => g.id === groupCtx.value.row.groupKey) : -1,
)
// Run a group menu item against the header it was opened on, then close.
function fromGroupMenu(fn) {
  const { row } = groupCtx.value
  closeGroupMenu()
  fn(row)
}
function groupCtxSelect() {
  const { row } = groupCtx.value
  const ids = membersOf(row.groupKey).map((i) => i.id)
  if (row.collapsed) setCollapsed(row.groupKey, false)
  selectMany(ids)
  closeGroupMenu()
}
function groupCtxCollapseAll(collapsed) {
  if (bySensor.value) collapsedSensorKeys.value = new Set(collapsed ? sensorSections.value.map((x) => x.groupKey) : [])
  else {
    for (const g of imageGroups.value) if (g.collapsed !== collapsed) setCollapsed(g.id, collapsed)
    ungroupedCollapsed.value = collapsed
  }
  closeGroupMenu()
}

// Images added instantly, but metadata (EXIF + dimensions) extracts async per
// file — for a 444-image drop that's a visible lag. Surface the progress so the
// (disabled) pipeline buttons aren't the only signal something is still running.
const metaPending = computed(() => images.value.filter((i) => i.loading).length)
const metaDone = computed(() => images.value.length - metaPending.value)

// Per-image expand state
const { isExpanded, toggle: toggleExpand } = useExpandedSet()

// Pose record (exterior orientation) for an image, if any. Indexed once per pose
// list: a scan of every pose per row was O(images × poses).
const poseByImageId = computed(() => {
  const m = new Map()
  for (const p of poses.value) if (p.imageId != null && !m.has(p.imageId)) m.set(p.imageId, p)
  return m
})
const sensorById = computed(() => new Map(sensors.value.map((s) => [s.id, s])))
function poseFor(img) {
  return poseByImageId.value.get(img.id) || null
}
// Pose status shown on the image row: an imported pose, an EXIF GPS prior, or none.
function poseStatus(img) {
  if (poseFor(img)) return t('sidebar.images.detail.poseImported')
  if (hasExifGps(img.meta)) return t('sidebar.images.detail.poseGps')
  return '—'
}
// The images with a computed footprint (the footprints have no sidebar row of their own).
const footprintImageIds = computed(() => new Set((footprintSet.value?.footprints ?? []).map((fp) => fp.imageId)))
// Label of the sensor an image is bound to.
function sensorLabel(img) {
  return sensorById.value.get(img.sensorId)?.label || '—'
}
// Film sensor (F4) an image belongs to, or null — gates the fiducial-marks flag.
function filmSensor(img) {
  const s = sensorById.value.get(img.sensorId)
  return s?.kind === 'film' ? s : null
}
// Marks placed on this image (F4). <3 ⇒ interior orientation incomplete.
function fiducialCount(img) {
  return img.fiducialDetections?.length || 0
}
// True once a sparse model exists but this image wasn't registered into it — the
// reconstruction couldn't place its camera. Meaningless before reconstruction runs.
function isUnaligned(img) {
  return sidebar.hasSparse && !sidebar.alignedUuids.has(img.uuid)
}

// Why an image can't be shown. 'source-lost' is the mid-session case: the file
// behind its blob: URL went away and project storage had no usable copy, so it
// will also fail detection / dense / ortho — worth saying, not just "failed".
function failReason(img) {
  return img.previewFailReason === 'source-lost' ? t('sidebar.images.fail.sourceLost') : t('sidebar.images.fail.decode')
}

// Tooltip for the image row, reflecting its load state.
function rowTitle(img) {
  const name = img.name
  if (img.previewPending) return t('sidebar.images.rowTitle.decoding', { name })
  if (img.previewFailed) return t('sidebar.images.rowTitle.failed', { name, reason: failReason(img) })
  if (isUnaligned(img)) return t('sidebar.images.rowTitle.unaligned', { name })
  if (!isImageEnabled(img)) return t('sidebar.images.rowTitle.disabled', { name })
  return name
}

// Multi-select: local array of selected ids + anchor for shift-range
const localSelected = ref([])
// Membership test for rendering: `includes` per row was O(rows × selection).
const selectedSet = computed(() => new Set(localSelected.value))
const anchor = ref(null)
// Set while our own click changes `selectedId`, so its watcher leaves the multi-selection
// alone. Only when the id changes: a click on the selected image fires no watcher, and a
// flag left set would swallow the next change made elsewhere (Next, a tab).
let suppressWatch = false

// Select several photos at once (a group header's Select, a sensor's photos) as a click
// would: the first becomes the selected image, which focuses the list, so the rows show
// highlighted and a right-click acts on what is shown, not on a selection nobody sees.
function selectMany(ids) {
  localSelected.value = ids
  anchor.value = ids[0] ?? null
  if (!ids.length) return
  suppressWatch = selectedId.value !== ids[0]
  sidebar.selectImage(ids[0])
}

function handleItemClick(e, img) {
  suppressWatch = selectedId.value !== img.id
  // Ranges follow the on-screen order, which differs from list order once
  // images are grouped; an anchor hidden in a collapsed group starts afresh.
  const ids = visibleIds.value
  if (gesture(e, 'images.range') && anchor.value !== null && ids.includes(anchor.value)) {
    const ai = ids.indexOf(anchor.value)
    const ci = ids.indexOf(img.id)
    const [from, to] = ai <= ci ? [ai, ci] : [ci, ai]
    localSelected.value = ids.slice(from, to + 1)
  } else if (gesture(e, 'images.toggle')) {
    localSelected.value = selectedSet.value.has(img.id)
      ? localSelected.value.filter((id) => id !== img.id)
      : [...localSelected.value, img.id]
    anchor.value = img.id
  } else {
    localSelected.value = [img.id]
    anchor.value = img.id
  }
  sidebar.selectImage(img.id)
}

// The sidebar has one highlighted row (useSidebarActions ▸ focus): a click on a cloud,
// GCP or product ends the image selection, so a right-click later never acts on a
// selection that is no longer shown.
const imagesFocused = computed(() => sidebar.focus?.kind === 'image')
watch(imagesFocused, (focused) => {
  if (!focused) localSelected.value = []
})
// For the same reason a photo the list stops showing (a filter, a closed group, a
// removed photo) leaves the selection: a Remove from the menu acts on what is shown.
watch(visibleIds, (ids) => {
  if (!localSelected.value.length) return
  const shown = new Set(ids)
  const kept = localSelected.value.filter((id) => shown.has(id))
  if (kept.length !== localSelected.value.length) localSelected.value = kept
})

// Select every image the list shows (images.selectAll), while an image row was the
// last thing clicked in the sidebar and focus is in no field or dialog.
function onSelectAllKey(e) {
  if (!imagesFocused.value || !matches(e, 'images.selectAll') || !viewerMayHandleKey(e)) return
  e.preventDefault()
  localSelected.value = [...visibleIds.value]
  anchor.value = visibleIds.value[0] ?? null
}
onMounted(() => document.addEventListener('keydown', onSelectAllKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onSelectAllKey))

// Space: a quick look at the selected photo (QuickLook.vue), as Finder and Explorer
// do; its arrow keys step through the photos the list shows, and the selection follows.
const quickLookId = ref(null)
const quickLookImages = computed(() => {
  if (!quickLookId.value) return []
  const byId = new Map(images.value.map((img) => [img.id, img]))
  return visibleIds.value.map((id) => byId.get(id)).filter(Boolean)
})
function onQuickLookKey(e) {
  if (quickLookId.value || !imagesFocused.value || !selectedId.value) return
  if (!matches(e, 'images.quickLook') || !viewerMayHandleKey(e)) return
  if (!visibleIds.value.includes(selectedId.value)) return
  e.preventDefault()
  quickLookId.value = selectedId.value
}
function quickLookStep(id) {
  quickLookId.value = id
  selectMany([id])
  nextTick(() => revealRow(id))
}
onMounted(() => document.addEventListener('keydown', onQuickLookKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onQuickLookKey))

// Sensors ▸ a sensor's image count: list by sensor, open that sensor and select its images.
watch(
  () => sidebar.imageSelection,
  (req) => {
    if (!req) return
    setGroupBy('sensor')
    const key = sensorKey(req.sensorId)
    if (collapsedSensorKeys.value.has(key)) setCollapsed(key, false)
    selectMany([...req.ids])
    nextTick(() => revealRow(`group:${key}`))
  },
)

watch(selectedId, (newId) => {
  if (suppressWatch) {
    suppressWatch = false
    return
  }
  localSelected.value = newId ? [newId] : []
  anchor.value = newId
  // Chosen elsewhere (Previous / Next, a tab): bring its row into view.
  if (newId) nextTick(() => revealRow(newId))
})

// Image context menu (right-click). { x, y, img }
const { menu: ctxMenu, open: openImageCtx, close: closeMenu } = useContextMenu()

// The set of images the context menu should act on:
// multi if right-clicking within an existing multi-selection, else just the one image.
const ctxTargets = computed(() => {
  if (!ctxMenu.value) return []
  const { img } = ctxMenu.value
  if (localSelected.value.length > 1 && selectedSet.value.has(img.id))
    return images.value.filter((i) => selectedSet.value.has(i.id))
  return [img]
})
const ctxIsMulti = computed(() => ctxTargets.value.length > 1)
const ctxHasKp = computed(() => ctxTargets.value.some((i) => i.kpStatus === 'done'))
// Can we point at this image on the map? True if it has a pose or an EXIF GPS fix.
const ctxHasPosition = computed(() => {
  const img = ctxMenu.value?.img
  return !!img && (!!poseFor(img) || hasExifGps(img.meta))
})

// Only a TIFF can carry GeoTIFF geolocation tags, so only a TIFF is worth
// offering to re-route into reference data. The offer is deliberately not
// gated on the tags actually being *present* — the whole point of this action
// is that the ingest-time sniff already said "no" and the user disagrees; the
// import itself is what decides, and it fails loudly if there is no
// geotransform.
const ctxIsTiff = computed(
  () => !ctxIsMulti.value && isTiff(ctxMenu.value?.img?.sourceName ?? ctxMenu.value?.img?.name),
)

// Inline rename. Multi-selection deliberately cannot be renamed as one action;
// the context menu leaves Rename disabled until it targets a single image.
const {
  editingId: editingImageId,
  editingName,
  setInput: setRenameInput,
  start: startRename,
  commit: commitRename,
  cancel: cancelRename,
} = useInlineRename((id, name) => sidebar.renameImage({ id, name }))

function onRightClick(e, img) {
  // Right-clicking outside the current selection collapses to that single image
  if (!selectedSet.value.has(img.id)) {
    localSelected.value = [img.id]
    anchor.value = img.id
    suppressWatch = selectedId.value !== img.id
    sidebar.selectImage(img.id)
  }
  openImageCtx(e, { img })
}

// The action is the same either way (openImageTab focuses an existing tab), but
// the label should tell you which one you'll get. Tab id per useTabs.openImageTab.
const ctxOpenLabel = computed(() =>
  t(
    sidebar.openTabIds.has(`img:${ctxMenu.value?.img?.id}`)
      ? 'sidebar.images.menu.switchToTab'
      : 'sidebar.images.menu.openInTab',
  ),
)

// Run a menu item against the image it was opened on, then close.
function fromMenu(fn) {
  const { img } = ctxMenu.value
  closeMenu()
  fn(img)
}
// Detect features… / Match features… on the menu's images: the run dialogs, limited to them.
function ctxDetect() {
  const ids = ctxTargets.value.map((img) => img.id)
  closeMenu()
  sidebar.detectImages(ids)
}
function ctxMatch() {
  const ids = ctxTargets.value.filter((img) => img.kpStatus === 'done').map((img) => img.id)
  closeMenu()
  if (ids.length) sidebar.matchImages(ids)
}
// Masks… on the menu's images (the Masks dialog, on them), and clearing their masks,
// rules, files and painting, after a confirm: a mask can be long hand work.
const ctxHasMask = computed(() => ctxTargets.value.some((img) => img.mask || imagesStore.hasMaskPaint(img)))
function ctxMasks() {
  const ids = ctxTargets.value.map((img) => img.id)
  closeMenu()
  if (!sidebar.waitsForRun()) useModalsStore().openMaskDialog({ imageIds: ids, scope: 'selected' })
}
async function ctxClearMasks() {
  const ids = ctxTargets.value.filter((img) => img.mask || imagesStore.hasMaskPaint(img)).map((img) => img.id)
  closeMenu()
  if (!ids.length) return
  const ok = await confirmDialog({
    title: t('sidebar.images.menu.clearMasksTitle'),
    message: t('sidebar.images.menu.clearMasksMessage', { n: ids.length }),
    confirmLabel: t('sidebar.images.menu.clearMasksConfirm'),
  })
  if (ok && !sidebar.waitsForRun()) imagesStore.clearMasks(ids)
}
function ctxDeleteKp() {
  // Pass the whole target set at once so App confirms a batch with a single
  // prompt (matches the remove-image path).
  const ids = ctxTargets.value.filter((img) => img.kpStatus === 'done').map((img) => img.id)
  if (ids.length) sidebar.deleteKeypoints(ids)
  closeMenu()
}
// Grouping acts on the whole target set, like remove/delete-keypoints.
const ctxMoveTargets = computed(() =>
  imageGroups.value.filter((g) => ctxTargets.value.some((img) => img.groupId !== g.id)),
)
const ctxInGroup = computed(() =>
  ctxTargets.value.some((img) => img.groupId != null && imageGroups.value.some((g) => g.id === img.groupId)),
)
function ctxNewGroup() {
  const id = crypto.randomUUID()
  sidebar.imageGroup({ op: 'create', id, imageIds: ctxTargets.value.map((img) => img.id) })
  closeMenu()
  nextTick(() => startGroupRename(id))
}
function ctxMoveTo(groupId) {
  sidebar.imageGroup({ op: 'assign', imageIds: ctxTargets.value.map((img) => img.id), groupId })
  closeMenu()
}
// Set sensor ▸ (the sensors not every target already uses) and New sensor.
const ctxSensorTargets = computed(() =>
  sensors.value.filter((s) => ctxTargets.value.some((img) => img.sensorId !== s.id)),
)
function ctxSetSensor(sensorId) {
  sidebar.assignSensor({ imageIds: ctxTargets.value.map((img) => img.id), sensorId })
  closeMenu()
}
function ctxNewSensor() {
  sidebar.newSensor(ctxTargets.value.map((img) => img.id))
  closeMenu()
}
function ctxUngroup() {
  sidebar.imageGroup({ op: 'assign', imageIds: ctxTargets.value.map((img) => img.id), groupId: null })
  closeMenu()
}
// Disable / Enable the menu's images (core/imageEnabled.js). Offered as Disable while
// any of them is on, so a mixed selection ends all disabled.
const ctxAllDisabled = computed(() => ctxTargets.value.every((img) => !isImageEnabled(img)))
function ctxToggleEnabled() {
  sidebar.setImagesEnabled({ ids: ctxTargets.value.map((img) => img.id), enabled: ctxAllDisabled.value })
  closeMenu()
}
function ctxRemove() {
  // Pass the whole target set at once so App can confirm a batch delete
  // with a single prompt.
  sidebar.removeImage(ctxTargets.value.map((img) => img.id))
  closeMenu()
}

// ── Virtual scrolling ──
// Thousands of images: only the rows inside the sidebar's scroll viewport are in the
// DOM. Heights are fixed by CSS, so the spacers need no measuring: an image row or a
// group header is ROW_PX; a details card is its 4 + 4 px padding, DETAIL_ROW_PX per
// line (how many lines depends on the image) and its 4 px bottom margin. Declared
// last: its watchers read `rows` (and through it everything above) immediately.
const ROW_PX = 24
const DETAIL_ROW_PX = 20
function detailLines(img) {
  // One per detail-row in the card below.
  return 4 + (footprintSet.value ? 1 : 0) + (filmSensor(img) ? 1 : 0) + (sidebar.hasSparse ? 1 : 0)
}
function rowHeight(row) {
  return row.kind === 'details' ? 8 + DETAIL_ROW_PX * detailLines(row.img) + 4 : ROW_PX
}
const {
  listRef: listEl,
  visibleItems: visibleRows,
  padTop,
  padBottom,
  scrollToIndex,
} = useVirtualList({ items: () => rows.value, heightOf: rowHeight, threshold: 150 })
// Scroll a row into the rendered window (a rename on a header that is off-screen).
function revealRow(key) {
  const i = rows.value.findIndex((r) => r.key === key)
  if (i >= 0) scrollToIndex(i)
}
</script>

<template>
  <div class="section">
    <button class="section-hd" @click="emit('toggle')">
      <span class="chevron">{{ open ? '▾' : '▸' }}</span>
      <span class="section-name">{{ t('sidebar.images.title') }}</span>
      <span v-if="images.length" class="badge">{{ images.length }}</span>
    </button>
    <div
      v-if="open && metaPending"
      class="meta-progress"
      :title="t('sidebar.images.readingMetaTitle', { done: metaDone, total: images.length })"
    >
      <div class="meta-progress-track">
        <div class="meta-progress-fill" :style="{ width: (metaDone / images.length) * 100 + '%' }"></div>
      </div>
      <span class="meta-progress-label">{{
        t('sidebar.images.readingMeta', { done: metaDone, total: images.length })
      }}</span>
    </div>
    <div v-if="open && images.length" class="group-by" role="group" :aria-label="t('sidebar.images.groupBy')">
      <span class="group-by-label">{{ t('sidebar.images.groupBy') }}</span>
      <button
        class="group-by-btn"
        :class="{ on: !bySensor }"
        :aria-pressed="!bySensor"
        :title="t('sidebar.images.byGroupTitle')"
        @click="setGroupBy('group')"
      >
        {{ t('sidebar.images.byGroup') }}
      </button>
      <button
        class="group-by-btn"
        :class="{ on: bySensor }"
        :aria-pressed="bySensor"
        :title="t('sidebar.images.bySensorTitle')"
        @click="setGroupBy('sensor')"
      >
        {{ t('sidebar.images.bySensor') }}
      </button>
    </div>
    <div v-if="open && images.length > 1" class="image-filter">
      <input
        v-model="filter.text"
        class="filter-text"
        type="text"
        spellcheck="false"
        :placeholder="t('sidebar.images.filter.placeholder')"
        :aria-label="t('sidebar.images.filter.label')"
        @keydown.esc.stop="clearFilter"
      />
      <select v-model="filter.state" class="filter-state" :aria-label="t('sidebar.images.filter.stateLabel')">
        <option
          v-for="s in filterStates"
          :key="s.id"
          :value="s.id"
          :disabled="s.disabled"
          :title="s.disabled ? t('common.need.sparse') : null"
        >
          {{ s.label }}
        </option>
      </select>
    </div>
    <div v-if="open && filtering" class="filter-status">
      <span>{{ t('sidebar.images.filter.count', { shown: shownImages.length, total: images.length }) }}</span>
      <button class="link-btn" @click="clearFilter">{{ t('sidebar.images.filter.clear') }}</button>
    </div>
    <ul v-if="open" ref="listEl" class="item-list" @dragleave="onListDragLeave" @dragend="dropTarget = null">
      <li v-if="padTop" class="v-spacer" aria-hidden="true" :style="{ height: padTop + 'px' }"></li>
      <template v-for="row in visibleRows" :key="row.key">
        <li
          v-if="row.kind === 'group'"
          class="group-hd"
          :class="{ 'drop-target': dropTarget === row.groupKey, 'group-ungrouped': !row.group && !row.sensor }"
          :title="headerTitle(row)"
          @click="toggleGroup(row)"
          @contextmenu="openGroupCtx($event, { row })"
          @dragover="onDragOver($event, row.groupKey)"
          @drop="onDrop($event, row.groupKey)"
        >
          <span class="group-chevron">{{ row.collapsed ? '▸' : '▾' }}</span>
          <input
            v-if="row.group && editingGroupId === row.groupKey"
            :ref="setGroupRenameInput"
            v-model="editingGroupName"
            class="rename-input"
            @click.stop
            @keydown.enter.prevent="commitGroupRename"
            @keydown.esc.prevent.stop="cancelGroupRename"
            @blur="commitGroupRename"
          />
          <span v-else class="group-name">{{ headerName(row) }}</span>
          <span class="group-count">{{ row.count }}</span>
        </li>
        <li
          v-else-if="row.kind === 'image'"
          class="list-item"
          :class="{
            'selected': imagesFocused && selectedSet.has(row.img.id),
            'unaligned': isUnaligned(row.img),
            'disabled-img': !isImageEnabled(row.img),
            'loading': row.img.previewPending,
            'failed': row.img.previewFailed,
            'in-group': row.groupKey,
            'drop-target': row.groupKey && dropTarget === row.groupKey,
          }"
          :title="rowTitle(row.img)"
          :draggable="(bySensor || imageGroups.length > 0) && editingImageId !== row.img.id"
          @click="handleItemClick($event, row.img)"
          @dblclick="sidebar.openImage(row.img.id)"
          @contextmenu="onRightClick($event, row.img)"
          @dragstart="onRowDragStart($event, row.img)"
          @dragover="onDragOver($event, row.groupKey)"
          @drop="onDrop($event, row.groupKey)"
        >
          <button
            class="expand-btn"
            :class="{ open: isExpanded(row.img.id) }"
            @click.stop="toggleExpand(row.img.id)"
            :title="t(isExpanded(row.img.id) ? 'sidebar.images.collapse' : 'sidebar.images.expand')"
          ></button>
          <span v-if="row.img.previewPending" class="status-dot loading"></span>
          <span
            v-else-if="row.img.loading"
            class="status-dot loading"
            :title="t('sidebar.images.readingMetaRow')"
          ></span>
          <span v-else-if="row.img.kpStatus === 'running'" class="status-dot running"></span>
          <span v-else-if="row.img.kpStatus === 'error'" class="status-dot error"></span>
          <input
            v-if="editingImageId === row.img.id"
            :ref="setRenameInput"
            v-model="editingName"
            class="rename-input"
            @click.stop
            @dblclick.stop
            @keydown.enter.prevent="commitRename"
            @keydown.esc.prevent.stop="cancelRename"
            @blur="commitRename"
          />
          <span v-else class="item-name">{{ row.img.name }}</span>
          <span
            v-if="row.img.note"
            class="note-mark"
            :title="t('note.mark', { text: row.img.note })"
            :aria-label="t('note.mark', { text: row.img.note })"
          ></span>
          <span v-if="!isImageEnabled(row.img)" class="off-tag" :title="t('sidebar.images.offTitle')">{{
            t('sidebar.images.off')
          }}</span>
          <span v-if="row.img.previewPending" class="load-tag" :title="t('sidebar.images.decodingTitle')">{{
            t('sidebar.images.decoding')
          }}</span>
          <span v-else-if="row.img.previewFailed" class="unaligned-tag failed-tag" :title="failReason(row.img)">⚠</span>
          <span v-else-if="isUnaligned(row.img)" class="unaligned-tag" :title="t('sidebar.images.unalignedTitle')"
            >⚠</span
          >
        </li>
        <li v-else class="img-details" :class="{ 'in-group': row.groupKey }" @contextmenu.stop>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.keypoints') }}</span>
            <span class="detail-value">
              <template v-if="row.img.kpStatus === 'done'">
                {{ row.img.kpCount }}
              </template>
              <span v-else-if="row.img.kpStatus === 'running'" class="detail-dim">{{
                t('sidebar.images.detail.detecting')
              }}</span>
              <span v-else-if="row.img.kpStatus === 'error'" class="detail-error">{{
                t('sidebar.images.detail.failed')
              }}</span>
              <span v-else class="detail-dim">—</span>
            </span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.mask') }}</span>
            <span class="detail-value">
              <span v-if="row.img.mask">{{ t('sidebar.images.detail.yes') }}</span>
              <span v-else class="detail-dim">—</span>
            </span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.sensor') }}</span>
            <span class="detail-value" :class="{ 'detail-dim': !row.img.sensorId }" :title="sensorLabel(row.img)">{{
              sensorLabel(row.img)
            }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.pose') }}</span>
            <span class="detail-value" :class="{ 'detail-dim': poseStatus(row.img) === '—' }">{{
              poseStatus(row.img)
            }}</span>
          </div>
          <div v-if="footprintSet" class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.footprint') }}</span>
            <span v-if="footprintImageIds.has(row.img.id)" class="detail-value">
              <button class="link-btn" @click.stop="sidebar.zoomToImage(row.img.id)">
                {{ t('sidebar.images.detail.showOnMap') }}
              </button>
            </span>
            <span v-else class="detail-value detail-dim">—</span>
          </div>
          <div v-if="filmSensor(row.img)" class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.fiducials') }}</span>
            <span
              class="detail-value"
              :class="{ 'detail-error': fiducialCount(row.img) < 3 }"
              :title="fiducialCount(row.img) < 3 ? t('sidebar.images.detail.fiducialsIncompleteTitle') : ''"
              >{{
                fiducialCount(row.img) < 3
                  ? t('sidebar.images.detail.fiducialsIncomplete', { n: fiducialCount(row.img) })
                  : fiducialCount(row.img)
              }}</span
            >
          </div>
          <div v-if="sidebar.hasSparse" class="detail-row">
            <span class="detail-label">{{ t('sidebar.images.detail.registered') }}</span>
            <span class="detail-value" :class="{ 'detail-error': isUnaligned(row.img) }">{{
              t(isUnaligned(row.img) ? 'sidebar.images.detail.no' : 'sidebar.images.detail.yes')
            }}</span>
          </div>
        </li>
      </template>
      <li v-if="padBottom" class="v-spacer" aria-hidden="true" :style="{ height: padBottom + 'px' }"></li>
      <li v-if="!images.length" class="empty">{{ t('sidebar.images.noImages') }}</li>
      <li v-else-if="filtering && !shownImages.length" class="empty">{{ t('sidebar.images.filter.none') }}</li>
    </ul>

    <!-- Image context menu -->
    <ContextMenu :menu="ctxMenu">
      <template #default>
        <!-- Groups, in the order every sidebar menu uses: go there → inspect →
             change what it is → destructive. -->
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': ctxIsMulti }"
          :disabled="ctxIsMulti"
          :title="ctxIsMulti ? t('sidebar.images.menu.oneImage') : null"
          @click="fromMenu((img) => sidebar.openImage(img.id))"
        >
          {{ ctxOpenLabel }}
        </button>
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': ctxIsMulti || !ctxHasPosition }"
          :disabled="ctxIsMulti || !ctxHasPosition"
          :title="
            ctxIsMulti
              ? t('sidebar.images.menu.oneImage')
              : !ctxHasPosition
                ? t('sidebar.images.menu.noPosition')
                : null
          "
          @click="fromMenu((img) => sidebar.zoomToImage(img.id))"
        >
          {{ t('sidebar.images.menu.locate') }}
        </button>
        <div class="ctx-sep"></div>
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': ctxIsMulti }"
          :disabled="ctxIsMulti"
          :title="ctxIsMulti ? t('sidebar.images.menu.oneImage') : null"
          @click="fromMenu((img) => sidebar.showInfo(img.id))"
        >
          {{ t('sidebar.images.menu.showInfo') }}
        </button>
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': ctxIsMulti }"
          :disabled="ctxIsMulti"
          :title="ctxIsMulti ? t('sidebar.images.menu.oneImage') : null"
          @click="fromMenu((img) => sidebar.downloadImage(img.id))"
        >
          {{ t('sidebar.images.menu.download') }}
        </button>
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': ctxIsMulti }"
          :disabled="ctxIsMulti"
          :title="ctxIsMulti ? t('sidebar.images.menu.oneImage') : null"
          @click="fromMenu((img) => startRename(img.id, img.name))"
        >
          {{ t('sidebar.images.menu.rename') }}
        </button>
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': ctxIsMulti }"
          :disabled="ctxIsMulti"
          :title="ctxIsMulti ? t('sidebar.images.menu.oneImage') : null"
          @click="fromMenu((img) => (modals.noteTarget = { kind: 'image', id: img.id }))"
        >
          {{ t('note.menu') }}
        </button>
        <div class="ctx-sep"></div>
        <button class="ctx-item" @click="ctxNewGroup">
          {{ t('sidebar.images.menu.newGroup', { n: ctxTargets.length }) }}
        </button>
        <div v-if="ctxMoveTargets.length" class="ctx-sub-wrap">
          <button class="ctx-item ctx-has-sub">
            {{ t('sidebar.images.menu.moveToGroup') }}<span class="ctx-arrow">▸</span>
          </button>
          <div class="ctx-submenu">
            <button v-for="g in ctxMoveTargets" :key="g.id" class="ctx-item" @click="ctxMoveTo(g.id)">
              {{ g.name }}
            </button>
          </div>
        </div>
        <button v-if="ctxInGroup" class="ctx-item" @click="ctxUngroup">
          {{ t('sidebar.images.menu.removeFromGroup') }}
        </button>
        <div class="ctx-sep"></div>
        <div v-if="ctxSensorTargets.length" class="ctx-sub-wrap">
          <button class="ctx-item ctx-has-sub">
            {{ t('sidebar.images.setSensor') }}<span class="ctx-arrow">▸</span>
          </button>
          <div class="ctx-submenu">
            <button v-for="s in ctxSensorTargets" :key="s.id" class="ctx-item" @click="ctxSetSensor(s.id)">
              {{ s.label }}
            </button>
          </div>
        </div>
        <button class="ctx-item" :title="t('sidebar.images.newSensorTitle')" @click="ctxNewSensor">
          {{ t('sidebar.images.newSensor', { n: ctxTargets.length }) }}
        </button>
        <template v-if="ctxIsTiff">
          <div class="ctx-sep"></div>
          <button
            class="ctx-item"
            :title="t('sidebar.images.menu.convertTitle')"
            @click="fromMenu((img) => sidebar.convertImageToRaster(img.id))"
          >
            {{ t('sidebar.images.menu.convert') }}
          </button>
        </template>
        <div class="ctx-sep"></div>
        <button
          class="ctx-item"
          :title="t(ctxAllDisabled ? 'sidebar.images.menu.enableTitle' : 'sidebar.images.menu.disableTitle')"
          @click="ctxToggleEnabled"
        >
          {{ t(ctxAllDisabled ? 'sidebar.images.menu.enable' : 'sidebar.images.menu.disable') }}
        </button>
        <button class="ctx-item" @click="ctxDetect">{{ t('sidebar.images.menu.detect') }}</button>
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': !ctxHasKp }"
          :disabled="!ctxHasKp"
          :title="t('sidebar.images.menu.matchTitle')"
          @click="ctxMatch"
        >
          {{ t('sidebar.images.menu.match') }}
        </button>
        <button class="ctx-item" :title="t('sidebar.images.menu.masksTitle')" @click="ctxMasks">
          {{ t('sidebar.images.menu.masks') }}
        </button>
        <div class="ctx-sep"></div>
        <button v-if="ctxHasMask" class="ctx-item danger" @click="ctxClearMasks">
          {{ t('sidebar.images.menu.clearMasks', { n: ctxTargets.length }) }}
        </button>
        <button v-if="ctxHasKp" class="ctx-item danger" @click="ctxDeleteKp">
          {{ t('sidebar.images.menu.deleteKeypoints') }}
        </button>
        <button class="ctx-item danger" @click="ctxRemove">
          {{ t('sidebar.images.menu.remove', { n: ctxTargets.length }) }}
        </button>
      </template>
    </ContextMenu>

    <!-- Group header context menu -->
    <ContextMenu :menu="groupCtx">
      <template #default="{ menu }">
        <button
          class="ctx-item"
          :class="{ 'ctx-disabled': !menu.row.count }"
          :disabled="!menu.row.count"
          :title="menu.row.count ? null : t('sidebar.images.groupMenu.empty')"
          @click="groupCtxSelect"
        >
          {{ t('sidebar.images.groupMenu.select') }}
        </button>
        <template v-if="menu.row.group">
          <button class="ctx-item" @click="fromGroupMenu((row) => startGroupRename(row.groupKey))">
            {{ t('sidebar.images.groupMenu.rename') }}
          </button>
          <button
            class="ctx-item"
            :class="{ 'ctx-disabled': groupCtxIndex <= 0 }"
            :disabled="groupCtxIndex <= 0"
            :title="groupCtxIndex <= 0 ? t('sidebar.images.groupMenu.first') : null"
            @click="fromGroupMenu((row) => sidebar.imageGroup({ op: 'move', id: row.groupKey, delta: -1 }))"
          >
            {{ t('sidebar.images.groupMenu.moveUp') }}
          </button>
          <button
            class="ctx-item"
            :class="{ 'ctx-disabled': groupCtxIndex >= imageGroups.length - 1 }"
            :disabled="groupCtxIndex >= imageGroups.length - 1"
            :title="groupCtxIndex >= imageGroups.length - 1 ? t('sidebar.images.groupMenu.last') : null"
            @click="fromGroupMenu((row) => sidebar.imageGroup({ op: 'move', id: row.groupKey, delta: 1 }))"
          >
            {{ t('sidebar.images.groupMenu.moveDown') }}
          </button>
        </template>
        <button
          v-if="menu.row.sensor"
          class="ctx-item"
          @click="fromGroupMenu((row) => sidebar.showProductInfo({ sensorId: row.sensor.id }))"
        >
          {{ t('sidebar.images.sensorInfo') }}
        </button>
        <div class="ctx-sep"></div>
        <button class="ctx-item" @click="groupCtxCollapseAll(true)">
          {{ t('sidebar.images.groupMenu.collapseAll') }}
        </button>
        <button class="ctx-item" @click="groupCtxCollapseAll(false)">
          {{ t('sidebar.images.groupMenu.expandAll') }}
        </button>
        <template v-if="menu.row.group">
          <div class="ctx-sep"></div>
          <button
            class="ctx-item"
            :title="t('sidebar.images.groupMenu.removeTitle')"
            @click="fromGroupMenu((row) => sidebar.imageGroup({ op: 'remove', id: row.groupKey }))"
          >
            {{ t('sidebar.images.groupMenu.remove') }}
          </button>
        </template>
      </template>
    </ContextMenu>
    <QuickLook
      v-if="quickLookId && quickLookImages.length"
      :id="quickLookId"
      :images="quickLookImages"
      @close="quickLookId = null"
      @step="quickLookStep"
    />
  </div>
</template>

<style scoped src="./sidebar-sections.css"></style>
<style scoped>
/* A disabled image: dimmed, with an "off" tag. */
.list-item.disabled-img .item-name {
  opacity: 0.5;
}
.off-tag {
  margin-left: auto;
  padding: 0 4px;
  font-size: 10px;
  color: var(--text-dim);
  border: 1px solid currentColor;
  border-radius: 3px;
}
/* Group by: Groups | Sensors — a small segmented switch under the header. */
.group-by {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 12px 4px 26px;
  font-size: 11px;
  color: var(--text-dim);
}
.group-by-label {
  margin-right: 2px;
}
.group-by-btn {
  padding: 0 6px;
  font-size: 11px;
  line-height: 16px;
  color: var(--text-dim);
  background: none;
  border: 1px solid var(--panel-border);
  border-radius: 3px;
  cursor: pointer;
}
.group-by-btn:hover {
  color: var(--text);
}
.group-by-btn.on {
  color: var(--text);
  border-color: var(--accent);
  background: rgba(14, 99, 156, 0.18);
}
/* The filter: a name field, a state, and while it is on, its count and a clear button. */
.image-filter {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 12px 4px 26px;
  font-size: 11px;
  color: var(--text-dim);
}
.filter-text,
.filter-state {
  min-width: 0;
  height: 20px;
  padding: 0 5px;
  font: inherit;
  font-size: 11px;
  color: var(--text);
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 3px;
}
.filter-text {
  flex: 1 1 50px;
}
/* As wide as its longest state, as a select is (docs/conventions.md). */
.filter-state {
  flex: 0 0 auto;
}
.filter-text:focus,
.filter-state:focus {
  outline: none;
  border-color: var(--accent);
}
.filter-status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px 4px 26px;
  font-size: 11px;
  color: var(--text-dim);
}
/* Image group headers — lighter than a section header, heavier than a row. */
.group-hd {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 3px 12px 3px 8px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.group-hd:hover {
  background: var(--hover-bg);
}
.group-hd.group-ungrouped .group-name {
  color: var(--text-dim);
  font-style: italic;
  font-weight: 400;
}
.group-chevron {
  width: 10px;
  font-size: 10px;
  color: var(--text-dim);
  flex-shrink: 0;
}
.group-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.group-count {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-dim);
  flex-shrink: 0;
}
.list-item.in-group {
  padding-left: 24px;
}
/* Fixed line height: the virtual list computes a details card's height from it
   (ImagesSection DETAIL_ROW_PX) instead of measuring. */
.img-details .detail-row {
  height: 20px;
  line-height: 20px;
  gap: 8px;
}
.img-details .detail-label {
  flex-shrink: 0;
}
.img-details .detail-value {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.v-spacer {
  list-style: none;
  pointer-events: none;
}
.img-details.in-group {
  margin-left: 31px;
}
.drop-target {
  background: rgba(14, 99, 156, 0.18);
}
.group-hd.drop-target {
  box-shadow: inset 0 0 0 1px var(--accent);
}
</style>
