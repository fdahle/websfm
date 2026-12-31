// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What the project-load overlay shows, from the phases still running.
//
// Images and the project stores restore concurrently (useProjectLifecycle). The
// image count is the most concrete thing to show while it runs; once it is done
// the overlay names the slowest remaining step instead of falling silent — that
// silence, after the last image, read as a hang.
//
// `images`: { done, total, label } while images load, else null.
// `stores`: Map storeId → { label, done, total } | null (null = finished).
// Returns { label, done, total, detail } (label and detail are messages) or null when
// nothing is pending.

import { msg } from '../core/i18n/msg.js'

// Labels are messages (core/i18n): the overlay renders them in the UI language.
const STORE_IDS = new Set([
  'reconstruction',
  'matches',
  'external',
  'gcps',
  'scaleBars',
  'footprints',
  'poses',
  'measurements',
  'vectors3d',
  'workflows',
  'log',
])

export const storeDisplayName = (id) => (STORE_IDS.has(id) ? msg(`loading.store.${id}`) : id)

export function loadProgressView(images, stores) {
  const pending = [...(stores ?? [])].filter(([, s]) => s)
  const others = (exclude) => pending.filter(([id]) => id !== exclude).map(([id]) => storeDisplayName(id))
  if (images) {
    return {
      label: msg('loading.images', { hasLabel: images.label ? 'yes' : 'no', label: images.label ?? '' }),
      done: images.done ?? 0,
      total: images.total ?? 0,
      detail: null,
    }
  }
  if (!pending.length) return null
  // The store that said what it is doing; a counted step first, since it moves.
  const active = pending.find(([, s]) => s.label && s.total > 0) ?? pending.find(([, s]) => s.label)
  if (!active) {
    return { label: msg('loading.restoring', { stores: others(null) }), done: 0, total: 0, detail: null }
  }
  const [id, s] = active
  const rest = others(id)
  return {
    label: msg('loading.step', { store: storeDisplayName(id), label: s.label }),
    done: s.done ?? 0,
    total: s.total ?? 0,
    detail: rest.length ? msg('loading.also', { stores: rest }) : null,
  }
}
