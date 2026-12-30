// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useModalStackEntry } from './useModalStack.js'

// Shared right-click context-menu behaviour for the sidebar sections. Each menu
// owner (image / sensor / cloud rows) gets its own reactive `menu` ref but they
// coordinate through a module-level registry so opening one closes the others
// (mutual exclusion), and a single document-level `click` listener dismisses any
// open menu — exactly the behaviour the monolithic Sidebar had before the split.
const closers = new Set()
let docBound = false
function closeAll() {
  for (const c of closers) c()
}

export function useContextMenu() {
  const menu = ref(null) // { x, y, …payload } | null
  const close = () => {
    menu.value = null
  }

  // Open at the cursor, closing any other open menu first. ContextMenu.vue keeps
  // it on screen by its measured size.
  function open(e, payload = {}) {
    e.preventDefault()
    closeAll()
    menu.value = { x: e.clientX, y: e.clientY, ...payload }
  }

  // Escape closes the menu before anything under it.
  useModalStackEntry(close, { open: () => !!menu.value })
  onMounted(() => {
    closers.add(close)
    if (!docBound) {
      document.addEventListener('click', closeAll)
      docBound = true
    }
  })
  onBeforeUnmount(() => {
    closers.delete(close)
  })

  return { menu, open, close }
}

// A viewer's own right-click menu (the image view's, a raster tab's): while it is open,
// Escape closes it before anything else (it sits on the modal stack), and so does a
// press anywhere outside it. `root` is the menu's element, or a getter for it.
export function useMenuDismiss(isOpen, close, root) {
  useModalStackEntry(close, { open: isOpen })
  const onDown = (e) => {
    const el = typeof root === 'function' ? root() : root?.value
    if (!el?.contains(e.target)) close()
  }
  const bind = (on) =>
    on
      ? document.addEventListener('pointerdown', onDown, true)
      : document.removeEventListener('pointerdown', onDown, true)
  watch(isOpen, (on) => bind(!!on))
  onBeforeUnmount(() => bind(false))
}
