// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// ── Project-scoped store registry ─────────────────────────────────────────────
//
// Every store whose state belongs to a *project* (and is persisted per-project)
// implements a small uniform contract so opening/closing a project doesn't have
// to know about each store individually:
//
//   async restore(ctx)  — load this store's slice for the given project
//   clear()             — reset this store (optionally purging persisted data)
//
//   ctx = { projectId: string, projectData: object, report(label, done?, total?) }
//     projectData carries the project record, including `images` and `crs`;
//     report (always present) feeds the load overlay — see restoreProjectStores.
//
// Registration happens on module import, via the registerProjectStore() wrapper
// around each store's defineStore(). App.vue imports every store (for their direct
// APIs), so all of them register.
//
// Ordering: openProject (composables/useProjectLifecycle.js) restores the two stores
// with bespoke ordering needs by hand: sensors first, then images, which run alongside
// restoreProjectStores(). restoreImages publishes the image list before its first
// await, so it is in place when the registry starts, and image-linked stores resolve
// against it; previews and keypoints keep loading meanwhile. The stores in this
// registry are mutually independent at restore time (each loads its own slice from
// OPFS), so registration order among them does not matter.
//
// To onboard a new project-scoped store: implement the contract, wrap its
// defineStore() in registerProjectStore(), and delete any manual restore/clear
// lines from App.vue — the fan-out below picks it up automatically.

import { ref } from 'vue'

const registry = []

// Register a store factory (the `useXStore` function). Returns it for chaining,
// so a store module can `export const useXStore = registerProjectStore(defineStore(...))`.
export function registerProjectStore(useStore) {
  if (!registry.includes(useStore)) registry.push(useStore)
  return useStore
}

const now = () => globalThis.performance?.now?.() ?? Date.now()

// Restore every registered store concurrently. Sensors and images are handled
// before this registry; the registered stores are independent once those exist.
//
// `onProgress(storeId, state)` (optional) is the load overlay's sink: `state` is
// `{ label, done?, total? }` while a store is restoring and `null` once it is done.
// Each store receives `ctx.report(label, done?, total?)` bound to its own id, so a
// slow restore can say what it is doing; a store that never reports still shows
// as pending under its id.
//
// Project currency is enforced HERE, so no store has to remember it: `isCurrent()`
// (optional, from the caller) says whether `projectId` is still the open project.
// Runs are serialized — a run starts only after the previous one settled — and a
// store whose restore resolves after its project stopped being current is cleared
// again, so a slow read of the project being left can never land in the next one
// (whose own run starts after this one, from a clean store).
let lastRun = Promise.resolve()

// True while a restore runs. The stores restore concurrently, so state that spans
// stores (a georeference is valid for the model AND the poses and GCPs it was fitted
// on) is not whole until every one has finished: checks across stores wait for this.
export const projectRestoring = ref(false)
let pending = 0

export function restoreProjectStores(ctx) {
  pending++
  projectRestoring.value = true
  const run = lastRun.then(
    () => restoreAll(ctx),
    () => restoreAll(ctx),
  )
  lastRun = run.catch(() => {})
  const done = () => {
    if (--pending === 0) projectRestoring.value = false
  }
  run.then(done, done)
  return run
}

async function restoreAll(ctx) {
  const { onProgress, isCurrent = () => true, ...base } = ctx
  return Promise.all(
    registry.map(async (useStore) => {
      const store = useStore()
      if (typeof store.restore !== 'function') return null
      const id = store.$id || 'unknown'
      const report = (label, done = null, total = null) => onProgress?.(id, { label, done, total })
      report(null)
      const started = now()
      try {
        await store.restore({ ...base, report })
      } finally {
        onProgress?.(id, null)
        if (!isCurrent() && typeof store.clear === 'function') store.clear()
      }
      return { store: id, ms: now() - started }
    }),
  ).then((items) => items.filter(Boolean))
}

// Clear every registered store. `opts` is forwarded to each store's clear()
// (e.g. { purge: true } to also delete persisted data).
export function clearProjectStores(opts) {
  for (const useStore of registry) {
    const store = useStore()
    if (typeof store.clear === 'function') store.clear(opts)
  }
}
