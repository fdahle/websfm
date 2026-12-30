// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg, userError } from '../core/i18n/msg.js'
import { announceProjects } from './projectChannel.js'

const PREFIX = 'websfm:project-session:'
// The projects this tab holds the lease of (the open one, and one copied or deleted).
const heldHere = new Set()

// One editable session per project. The browser releases held locks when a tab
// exits/crashes; switching releases the old project only after acquiring the new.
// The other tabs hear of each change (projectChannel.js), to mark the project in
// their project list.
export async function acquireProjectLease(id) {
  if (!globalThis.navigator?.locks?.request) return () => {}
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(`${PREFIX}${id}`, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          reject(userError(msg('error.projectOpenElsewhere')))
          return
        }
        heldHere.add(id)
        announceProjects('lease')
        resolve(release)
        await held
        heldHere.delete(id)
      })
      .then(() => announceProjects('lease'))
      .catch(reject)
  })
}

/** The ids of the projects another tab has open (their lease is held, not by this tab). */
export async function projectsOpenElsewhere() {
  if (!globalThis.navigator?.locks?.query) return []
  const { held = [] } = await navigator.locks.query()
  return held
    .map((l) => l.name)
    .filter((n) => typeof n === 'string' && n.startsWith(PREFIX))
    .map((n) => n.slice(PREFIX.length))
    .filter((id) => !heldHere.has(id))
}
