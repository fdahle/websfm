// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { useVectors3dStore } from '../stores/useVectors3dStore.js'
import { useUiSettings } from './useUiSettings.js'
import { t } from './useI18n.js'

// Confirm-before-destroy for every irreversible user action, lifted out of App.vue.
//
// Two dialogs, deliberately not merged:
//   • `pendingImageDelete` — removing images. Its own state because the message is
//     computed from a name list and the sidebar multi-select drives it.
//   • `pendingConfirm` — everything else. Holds `{ title, message, confirmLabel,
//     onConfirm, onDontAsk? }`; `askConfirm` opens it and the dialog runs `onConfirm`
//     on accept. One dialog for N destructive actions is what keeps the wording
//     consistent. `onDontAsk` (optional) shows a "Don't ask again" checkbox and runs
//     when it is ticked on accept — only for small, easily redone removals.
//
// `pendingConfirm` is module state (like the toast stack), so code outside App.vue —
// the project lifecycle, the picker, settings dialogs — asks through the same dialog
// instead of the browser's native confirm(). `confirmDialog` is the awaitable form.
//
// Stores are read directly (the composable convention here — see useImportRouting);
// only the tab-management callbacks are injected, since tabs live in App.vue:
//   closeTabForImage / closeTabForRaster — close a tab whose subject is going away
//   removeGcpAndCloseTab — App.vue's remove-GCP-plus-close-its-inspector-tab
//   removeGcpObservation — App.vue's remove-one-mark-plus-refresh-the-report
const pendingConfirm = ref(null)

export function askConfirm(opts) {
  // A newer question replaces an unanswered one, which counts as cancelled.
  pendingConfirm.value?.onCancel?.()
  pendingConfirm.value = opts
}

export function confirmDialog(opts) {
  return new Promise((resolve) => {
    askConfirm({ ...opts, onConfirm: () => resolve(true), onCancel: () => resolve(false) })
  })
}

// A dialog with edits not applied yet asks before it closes (a click beside it, Escape
// or ×), then calls `close`; one with none closes at once.
export async function closeUnlessDirty(dirty, close) {
  if (
    dirty &&
    !(await confirmDialog({
      title: t('common.discard.title'),
      message: t('common.discard.message'),
      confirmLabel: t('common.discard.confirm'),
    }))
  )
    return
  close()
}

// A choice of two, and Cancel: → 'confirm' | 'alt' | null. `altLabel` names the second
// answer; the confirm button is the first.
export function chooseDialog(opts) {
  return new Promise((resolve) => {
    askConfirm({
      ...opts,
      onConfirm: () => resolve('confirm'),
      onAlt: () => resolve('alt'),
      onCancel: () => resolve(null),
    })
  })
}

export function altPendingConfirm() {
  const onAlt = pendingConfirm.value?.onAlt
  pendingConfirm.value = null
  onAlt?.()
}

export function cancelPendingConfirm() {
  const onCancel = pendingConfirm.value?.onCancel
  pendingConfirm.value = null
  onCancel?.()
}

export const confirmOpen = computed(() => !!pendingConfirm.value)

export function useConfirmations({ closeTabForImage, closeTabForRaster, removeGcpAndCloseTab, removeGcpObservation }) {
  const imagesStore = useImagesStore()
  const { imageById, removeImage, clearKeypoints } = imagesStore
  const { sensors } = storeToRefs(useSensorsStore())
  const { removeSensor } = useSensorsStore()
  const matchesStore = useMatchesStore()
  const { matchStore } = storeToRefs(matchesStore)
  const { clouds } = storeToRefs(useReconstructionStore())
  const { removeCloud } = useReconstructionStore()
  const externalStore = useExternalStore()
  const { gcps } = storeToRefs(useGcpsStore())
  const footprintsStore = useFootprintsStore()
  const { sets: vectorSets, footprintSet } = storeToRefs(footprintsStore)
  const { confirmRemoveMark, setConfirmRemoveMark } = useUiSettings()

  // ── Image removal ───────────────────────────────────────────────────────────
  const pendingImageDelete = ref(null)

  function requestRemoveImages(idOrIds) {
    const ids = (Array.isArray(idOrIds) ? idOrIds : [idOrIds]).filter(Boolean)
    if (!ids.length) return
    const names = ids.map((id) => imageById(id)?.name).filter(Boolean)
    pendingImageDelete.value = { ids, names }
  }

  function confirmRemoveImages() {
    const ids = pendingImageDelete.value?.ids ?? []
    for (const id of ids) removeImage(id, closeTabForImage)
    pendingImageDelete.value = null
  }

  const deleteMessage = computed(() => {
    const p = pendingImageDelete.value
    if (!p) return ''
    if (p.ids.length === 1) return t('ask.removeImages.one', { name: p.names[0] ?? t('ask.removeImages.thisImage') })
    return t('ask.removeImages.many', { n: p.ids.length })
  })

  // ── Generic confirm-before-delete (sidebar removals) ────────────────────────
  function runPendingConfirm(dontAskAgain = false) {
    const { onConfirm, onDontAsk } = pendingConfirm.value ?? {}
    pendingConfirm.value = null
    if (dontAskAgain) onDontAsk?.()
    onConfirm?.()
  }

  function confirmRemoveSensor(id) {
    const s = sensors.value.find((x) => x.id === id)
    askConfirm({
      title: t('ask.removeSensor.title'),
      message: t('ask.removeSensor.message', { name: s?.label ?? id }),
      onConfirm: () => removeSensor(id),
    })
  }

  function confirmRemoveCloud(id) {
    const c = clouds.value.find((x) => x.id === id)
    askConfirm({
      title: t('ask.removeCloud.title'),
      message: t('ask.removeCloud.message', { name: c?.name ?? t('ask.removeCloud.fallback') }),
      onConfirm: () => removeCloud(id),
    })
  }

  function confirmRemoveRaster(id) {
    const r = externalStore.rasterById(id)
    askConfirm({
      title: t('ask.removeRaster.title'),
      message: t('ask.removeRaster.message', { name: r?.name ?? t('ask.removeRaster.fallback') }),
      onConfirm: async () => {
        closeTabForRaster(id)
        await externalStore.removeRaster(id)
      },
    })
  }

  function confirmRemoveGcp(id) {
    const g = gcps.value.find((x) => x.id === id)
    askConfirm({
      title: t('ask.removeGcp.title'),
      message: t('ask.removeGcp.message', { name: g?.name ?? id }),
      onConfirm: () => removeGcpAndCloseTab(id),
    })
  }

  // One image mark of a control point/marker. Re-marking is a right-click away, so
  // this is the one removal that can be told not to ask again (Settings ▸ General
  // turns the question back on).
  function confirmRemoveGcpObservation({ gcpId, imageId }) {
    if (!confirmRemoveMark.value) {
      removeGcpObservation({ gcpId, imageId })
      return
    }
    const g = gcps.value.find((x) => x.id === gcpId)
    const imageName =
      g?.observations.find((o) => o.imageId === imageId)?.imageName ??
      imageById(imageId)?.name ??
      t('ask.removeImages.thisImage')
    askConfirm({
      title: t('ask.removeMark.title'),
      message: t('ask.removeMark.message', { gcp: g?.name ?? gcpId, image: imageName }),
      onConfirm: () => removeGcpObservation({ gcpId, imageId }),
      onDontAsk: () => setConfirmRemoveMark(false),
    })
  }

  function confirmRemoveVectorSet(id) {
    const set = vectorSets.value.find((s) => s.id === id)
    askConfirm({
      title: t('ask.removeLayer.title'),
      message: t(`ask.removeLayer.${set?.kind === 'lines' ? 'lines' : 'polygons'}`, {
        name: set?.name ?? t('ask.removeLayer.fallback'),
        n: set?.footprints.length ?? 0,
      }),
      onConfirm: () => footprintsStore.removeSet(id),
    })
  }

  // The image footprints (map right-click); Footprints from poses builds them again.
  function confirmRemoveFootprints() {
    const set = footprintSet.value
    if (!set) return
    askConfirm({
      title: t('ask.removeFootprints.title'),
      message: t('ask.removeFootprints.message', { n: set.footprints.length }),
      onConfirm: () => footprintsStore.removeSet(set.id),
    })
  }

  // The lines of Digitize 3D.
  const lines3dStore = useVectors3dStore()
  function confirmRemoveLine3d(id) {
    const line = lines3dStore.lines.find((l) => l.id === id)
    if (!line) return
    askConfirm({
      title: t('ask.removeLine3d.title'),
      message: t('ask.removeLine3d.message', { name: line.name, n: line.vertices.length }),
      onConfirm: () => lines3dStore.removeLine(id),
    })
  }

  function confirmRemoveVertex3d({ lineId, vertexId }) {
    const line = lines3dStore.lines.find((l) => l.id === lineId)
    const at = line?.vertices.findIndex((v) => v.id === vertexId) ?? -1
    if (at < 0) return
    askConfirm({
      title: t('ask.removeVertex3d.title'),
      message: t('ask.removeVertex3d.message', {
        n: at + 1,
        name: line.name,
        photos: line.vertices[at].marks.length,
      }),
      onConfirm: () => lines3dStore.removeVertex(lineId, vertexId),
    })
  }

  function confirmClearKeypoints(idOrIds) {
    const ids = (Array.isArray(idOrIds) ? idOrIds : [idOrIds]).filter(Boolean)
    if (!ids.length) return
    const msg =
      ids.length === 1
        ? t('ask.clearKeypoints.one', { name: imageById(ids[0])?.name ?? t('ask.removeImages.thisImage') })
        : t('ask.clearKeypoints.many', { n: ids.length })
    askConfirm({
      title: t('ask.clearKeypoints.title'),
      message: msg,
      confirmLabel: t('ask.clearKeypoints.confirm'),
      onConfirm: () => ids.forEach((id) => clearKeypoints(id)),
    })
  }

  function confirmRemoveMatches() {
    const count = matchStore.value.size
    if (!count) return
    askConfirm({
      title: t('ask.removeMatches.title'),
      message: t('ask.removeMatches.message', { n: count }),
      confirmLabel: t('ask.removeMatches.confirm'),
      onConfirm: () => matchesStore.clear({ purge: true }),
    })
  }

  return {
    pendingImageDelete,
    requestRemoveImages,
    confirmRemoveImages,
    deleteMessage,
    pendingConfirm,
    askConfirm,
    runPendingConfirm,
    cancelPendingConfirm,
    confirmRemoveSensor,
    confirmRemoveCloud,
    confirmRemoveRaster,
    confirmRemoveGcp,
    confirmRemoveGcpObservation,
    confirmRemoveVectorSet,
    confirmRemoveFootprints,
    confirmRemoveLine3d,
    confirmRemoveVertex3d,
    confirmClearKeypoints,
    confirmRemoveMatches,
  }
}
