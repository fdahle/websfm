// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A Web Lock held until released, for work that spans many awaits and worker calls
// (an octree build's temporary files): another tab asks with `ifAvailable` and leaves
// alone what is held. The browser lets go of every lock of a tab that closes or
// crashes, so what such a tab left behind reads as free.
const PREFIX = 'websfm:'

/** Hold `key` until the returned function is called. Without Web Locks it is a no-op. */
export function holdLock(key) {
  const locks = globalThis.navigator?.locks
  if (!locks?.request) return () => {}
  let release = () => {}
  const held = new Promise((resolve) => (release = resolve))
  // Queued at once: an `ifAvailable` request made after this one is not granted.
  locks.request(PREFIX + key, () => held).catch(() => {})
  return release
}

/**
 * Run `work()` while holding `key` if nobody holds it; → whether it ran. Without Web
 * Locks, `fallback` says whether to run it.
 */
export async function ifLockFree(key, work, { fallback = true } = {}) {
  const locks = globalThis.navigator?.locks
  if (!locks?.request) {
    if (fallback) await work()
    return fallback
  }
  return locks.request(PREFIX + key, { ifAvailable: true }, async (lock) => {
    if (!lock) return false
    await work()
    return true
  })
}
