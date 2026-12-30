// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The tabs of WebSfM in one browser tell each other when the project list changed
// (a project created, renamed, moved, duplicated or deleted) or a project was opened or
// closed, so every tab's project list stays true without a reload
// (stores/useProjectsStore.js startProjectSync). A message says only what kind of thing
// changed; each tab reads the rest from storage itself.
const NAME = 'websfm:projects'
let channel = null
let started = false

function open() {
  if (!started || channel || typeof BroadcastChannel === 'undefined') return channel
  channel = new BroadcastChannel(NAME)
  return channel
}

/**
 * Tell the other tabs: kind 'index' (the project list), 'lease' (a project opened or
 * closed) or 'closing' (this tab is going, and its projects with it).
 */
export function announceProjects(kind) {
  try {
    open()?.postMessage({ kind })
  } catch {
    /* a tab that cannot post only leaves the others a little behind */
  }
}

/** Listen to the other tabs (only the app's own start does, never a test). → unsubscribe */
export function onProjectsAnnounced(fn) {
  started = true
  const ch = open()
  if (!ch) return () => {}
  const handler = (e) => fn(e.data ?? {})
  ch.addEventListener('message', handler)
  return () => ch.removeEventListener('message', handler)
}
