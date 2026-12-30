// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref } from 'vue'
import { msg } from '../core/i18n/msg.js'
const WHAT = new Set(['value', 'coordinate', 'pixel', 'elevation', 'color', 'summary'])

// Transient bottom-right confirmations for actions with no other visible effect.
//
// A clipboard write is the motivating case: it succeeds silently, so without
// feedback the only way to know whether it worked — and *what* landed there — is
// to paste somewhere and look. The toast therefore echoes the copied text
// verbatim rather than saying "Copied!".
//
// Module-level singleton (like useContextMenu's registry) so any component can
// raise a toast without threading a prop down from App.vue; a single
// <ToastStack /> mounted once renders them.

let nextId = 1
export const toasts = ref([]) // [{ id, title, detail, kind, timer }]

const DEFAULT_MS = 2600

export function dismissToast(id) {
  const i = toasts.value.findIndex((t) => t.id === id)
  if (i === -1) return
  clearTimeout(toasts.value[i].timer)
  toasts.value.splice(i, 1)
}

// `title` and `detail`: text or a message (core/i18n), shown in the user's language.
// kind: 'success' (default) | 'error' | 'info' (a neutral notice). `onClick` runs when the toast is clicked,
// before it is dismissed (an error toast opens the console); `action` is the text
// that says so.
export function showToast(title, { detail = '', kind = 'success', ms = DEFAULT_MS, onClick = null, action = '' } = {}) {
  const id = nextId++
  const timer = setTimeout(() => dismissToast(id), ms)
  toasts.value.push({ id, title, detail, kind, timer, onClick, action })
  return id
}

export function clickToast(id) {
  const toast = toasts.value.find((t) => t.id === id)
  toast?.onClick?.()
  dismissToast(id)
}

// The one clipboard entry point. Every "Copy …" menu action goes through this so
// the write and its confirmation can never drift apart — and so a blocked
// clipboard (insecure context, denied permission) reports instead of failing
// silently, which is what the bare try/catch at each call site used to do.
// `label` names what was copied: an id of toast.what (coordinate, pixel …), or a message.
export async function copyToClipboard(text, label = 'value') {
  const what = typeof label === 'string' && WHAT.has(label) ? msg(`toast.what.${label}`) : label
  try {
    await navigator.clipboard.writeText(text)
    showToast(msg('toast.copied', { what }), { detail: text })
    return true
  } catch {
    showToast(msg('toast.clipboard'), { detail: text, kind: 'error', ms: 4000 })
    return false
  }
}
