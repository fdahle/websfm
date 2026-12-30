// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, watch } from 'vue'
import * as opfs from '../utils/opfs.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'

// The picture of each project in the project list: the 3D view, small, taken when a
// run finished with the 3D view in front, and when the project list opens (so the
// list shows the project as it was left). Nothing is taken from an empty view or a
// hidden one. `previewVersion` moves when a picture is saved, for the list to read it
// again.
export const previewVersion = ref(0)

const WIDTH = 320
// A run's result reaches the 3D view a moment after the run ends.
const AFTER_RUN_MS = 1500

let currentViewer = null

// The 3D view as a PNG, as it is on screen ({ blob, width, height }), or null when it
// is empty or not in front: for the summary image (useSummaryImage.js).
export async function viewSnapshot() {
  const viewer = currentViewer?.value
  if (!viewer?.hasContent?.()) return null
  return (await viewer.snapshot()) ?? null
}

export function useProjectPreview({ viewerRef, lastRun, pickerOpen }) {
  currentViewer = viewerRef
  const projects = useProjectsStore()
  let busy = false

  async function capture() {
    const id = projects.currentProjectId
    const viewer = viewerRef.value
    if (busy || !id || !projects.isPersisting || !viewer?.hasContent?.()) return
    busy = true
    try {
      const shot = await viewer.snapshot()
      if (!shot || projects.currentProjectId !== id) return
      const height = Math.max(1, Math.round((WIDTH * shot.height) / shot.width))
      const bmp = await createImageBitmap(shot.blob, {
        resizeWidth: WIDTH,
        resizeHeight: height,
        resizeQuality: 'high',
      })
      const canvas = new OffscreenCanvas(WIDTH, height)
      canvas.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0)
      bmp.close()
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
      await opfs.saveProjectPreview(id, blob)
      previewVersion.value++
    } catch {
      // A picture is a nicety: the list does without it.
    } finally {
      busy = false
    }
  }

  watch(lastRun, (run) => {
    if (run?.ok && !run.cancelled) setTimeout(capture, AFTER_RUN_MS)
  })
  watch(pickerOpen, (open) => {
    if (open) capture()
  })
  return { capture }
}
