// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// v-copy: a number or value a click copies, with the toast that echoes what landed on
// the clipboard (useToasts.js ▸ copyToClipboard). `v-copy` copies the element's text
// as shown; `v-copy="text"` copies `text` instead (a value without its unit). A click
// that ends a text selection copies nothing, so the text can still be selected by hand.
// Import it where it is used (`import { vCopy } from '…/utils/copyValue.js'`); script
// setup registers it as v-copy.
import { copyToClipboard } from '../composables/useToasts.js'
import { t } from '../composables/useI18n.js'

// What a click on the element copies: the bound text, else the element's own text;
// '' when there is nothing worth copying (empty, or the dash a missing value shows).
export function copyTextOf(bound, shown) {
  const s = String(bound ?? shown ?? '').trim()
  return s === '—' || s === '-' ? '' : s
}

function onClick(e) {
  const el = e.currentTarget
  if (String(window.getSelection?.() ?? '')) return
  const text = copyTextOf(el._copyValue, el.textContent)
  if (text) copyToClipboard(text, 'value')
}

export const vCopy = {
  mounted(el, { value }) {
    el._copyValue = value
    el.classList.add('copyable')
    el.title = t('toast.clickToCopy')
    el.addEventListener('click', onClick)
  },
  updated(el, { value }) {
    el._copyValue = value
    el.title = t('toast.clickToCopy')
  },
  beforeUnmount(el) {
    el.removeEventListener('click', onClick)
  },
}
