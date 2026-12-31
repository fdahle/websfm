// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { shallowRef } from 'vue'
import { isStorageFull } from './opfs/base.js'
import { askToMove, clearStorageFullDecline, isAsking } from './storageFull.js'

export const pendingPersistence = shallowRef(0)
export const persistenceFailures = shallowRef([])
const pending = new Set()
const failures = new Map()
const queues = new Map()

// Writes waiting for the storage-full question (askToMove): the move waits for the
// other writes in flight, never for these, which wait for it.
const parked = new Set()
// The others, settled, or after a while: a write may itself wait on a parked one.
const settleUnparked = () => [
  Promise.race([
    Promise.allSettled([...pending].filter((p) => !parked.has(p))),
    new Promise((resolve) => setTimeout(resolve, 15000)),
  ]),
]

/** Register before the first await, including directory lookups and queued writes. */
export function trackPersistence(key, work) {
  pendingPersistence.value++
  // Browser storage full: ask to move the project to a folder (utils/storageFull.js);
  // once it has moved, the write goes there. A write begun while the question is
  // open (the move's own index write among them) fails as it would without one, so it
  // never waits on the move it is part of; it stays a failed save, retried after the move.
  const duringQuestion = isAsking()
  const promise = Promise.resolve()
    .then(work)
    .catch(async (error) => {
      if (!isStorageFull(error) || duringQuestion) throw error
      parked.add(promise)
      let moved
      try {
        moved = await askToMove({ settleFirst: settleUnparked })
      } finally {
        parked.delete(promise)
      }
      if (!moved) throw error
      return work()
    })
  pending.add(promise)
  promise
    .then(
      () => failures.delete(key),
      (error) => {
        // A write inside this one failed with the same error (a document's file inside the
        // store's save of it): doing this one again covers it, with what there is to save
        // then, where the inner one would write what it was given once more, and maybe last.
        for (const [inner, f] of failures) if (f.error === error) failures.delete(inner)
        failures.set(key, { key, error, retry: work })
      },
    )
    .finally(() => {
      pending.delete(promise)
      pendingPersistence.value--
      persistenceFailures.value = [...failures.values()]
      if (!failures.size) clearStorageFullDecline()
    })
  return promise
}

export async function flushPersistence() {
  while (pending.size) await Promise.allSettled([...pending])
  if (failures.size)
    throw new Error(`Unsaved changes: ${[...failures.values()][0].error?.message ?? 'storage write failed'}`)
}

// → how many were forgotten.
function discardFailures(isGone) {
  const gone = [...failures.keys()].filter(isGone)
  for (const key of gone) failures.delete(key)
  if (gone.length) persistenceFailures.value = [...failures.values()]
  if (!failures.size) clearStorageFullDecline()
  return gone.length
}

/** Forget an operation only after its caller explicitly rolled back the edit. */
export function discardPersistenceFailure(key) {
  discardFailures((k) => k === key)
}

/** Forget the failed saves whose key begins with `prefix`: what they would write was deleted. */
export function discardFailuresUnder(prefix) {
  discardFailures((k) => k.startsWith(prefix))
}

/** The "Unsaved changes" card's Dismiss: forget every failed save (what it held stays in this session only). */
export function discardAllPersistenceFailures() {
  failures.clear()
  persistenceFailures.value = []
  clearStorageFullDecline()
}

/**
 * Forget the failed saves of a project that is no longer open (its id ends the key,
 * `<what>:<projectId>`); → how many. Leaving it, the user chose to go on without them
 * ("Unsaved changes"), and they can no longer be written: a retry of a document's save
 * would find another project open and write nothing, yet count as saved. Saves that are
 * no project's ('project-index') stay.
 */
export function discardProjectFailures(projectId) {
  const id = String(projectId)
  return discardFailures((key) => {
    const at = key.lastIndexOf(':')
    return at >= 0 && key.slice(at + 1) === id
  })
}

export async function retryPersistence() {
  for (const { key, retry } of [...failures.values()]) {
    if (failures.has(key)) await trackPersistence(key, retry).catch(() => {})
  }
  await flushPersistence()
}

/** Web Locks coordinate tabs; the fallback also serializes independent store instances. */
export function persistenceLock(key, work) {
  if (globalThis.navigator?.locks?.request) return navigator.locks.request(`websfm:${key}`, work)
  const previous = queues.get(key) ?? Promise.resolve()
  const run = previous.then(work, work)
  const tail = run.then(
    () => {},
    () => {},
  )
  queues.set(key, tail)
  tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key)
  })
  return run
}

export function ignoreMissing(error) {
  if (error?.name !== 'NotFoundError') throw error
}
