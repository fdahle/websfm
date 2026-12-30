// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ref, watch } from 'vue'

// A side panel's width + drag-to-resize, persisted to localStorage. Self-contained: the
// caller binds `width` to the layout and `start` to the resize handle's mousedown.
// `edge`: which side of the panel the handle is on: 'right' for a panel at the left of
// the window (the sidebar), 'left' for one at the right (the assistant).
export function usePanelResize({ key, initial, min, max, edge = 'right' }) {
  const width = ref(Number(prefGet(key)) || initial)
  watch(width, (w) => prefSet(key, w))
  const sign = edge === 'left' ? -1 : 1
  let drag = null
  function start(e) {
    drag = { x: e.clientX, w: width.value }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', end)
  }
  function onMove(e) {
    if (!drag) return
    width.value = Math.max(min, Math.min(max, drag.w + sign * (e.clientX - drag.x)))
  }
  function end() {
    drag = null
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', end)
  }
  return { width, start }
}

const SIDEBAR_KEY = 'sidebarWidth'
const ASSISTANT_KEY = 'assistantWidth'

// The sidebar's width (left of the window).
export function useSidebarResize() {
  const { width, start } = usePanelResize({ key: SIDEBAR_KEY, initial: 220, min: 160, max: 520 })
  return { sidebarWidth: width, startSidebarResize: start }
}

// The assistant's width (right of the window): its handle is on its left edge.
export function useAssistantResize() {
  return usePanelResize({ key: ASSISTANT_KEY, initial: 360, min: 280, max: 900, edge: 'left' })
}
