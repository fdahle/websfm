// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The notice a pinned version (/v/<version>/) shows when the site has a newer one
// (core/appVersion.js ▸ The notice in a pinned version). It is not part of the app: the
// build emits it on its own as /pinned-notice.js (vite.config.js ▸ pinnedNoticeScript),
// and the Worker adds it to every pinned page, so it runs inside whichever version that
// page is, old or new. Hence plain DOM with inline styles, nothing shared with the page,
// and every failure silent: the pinned version must work exactly as without it.
import en from '../core/i18n/en/about.js'
import de from '../core/i18n/de/about.js'
import { hiddenNoticeVersions, pinnedNotice, pinnedVersionOfPath } from '../core/appVersion.js'

const TEXT = { en: en.pinnedNotice, de: de.pinnedNotice }
// localStorage: the pinned versions whose notice the user asked not to see again.
const HIDDEN_KEY = 'websfm.pinnedNotice.hidden'
const CLOSED = 'websfm.pinnedNotice.closed' // sessionStorage: closed in this tab

// The app's own choice (useI18n.js ▸ uiLanguage), else the browser's languages.
function language() {
  let stored = null
  try {
    stored = localStorage.getItem('uiLanguage')
  } catch {
    /* storage blocked */
  }
  if (TEXT[stored]) return stored
  const wanted = navigator.languages ?? [navigator.language]
  return wanted.map((l) => String(l ?? '').slice(0, 2)).find((l) => TEXT[l]) ?? 'en'
}

// The messages hold plain {name} arguments only (no plural or number), so a fill is enough.
const fill = (message, params) => message.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '')

function storageGet(storage, key) {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}
function storageSet(storage, key, value) {
  try {
    storage.setItem(key, value)
  } catch {
    /* not remembered: the notice shows again next time */
  }
}

function show(version, latest) {
  const text = TEXT[language()] ?? TEXT.en
  const params = { version, latest }
  const box = document.createElement('div')
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-labelledby', 'websfm-pinned-notice-title')
  box.style.cssText =
    'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:380px;padding:14px 16px;' +
    'background:#22262f;color:#e6e8ee;border:1px solid #3a404c;border-radius:8px;' +
    'box-shadow:0 8px 28px rgba(0,0,0,.45);font:13px/1.45 system-ui,sans-serif'
  const title = document.createElement('div')
  title.id = 'websfm-pinned-notice-title'
  title.style.cssText = 'font-weight:600;margin-bottom:6px'
  title.textContent = fill(text.title, params)
  const body = document.createElement('div')
  body.style.cssText = 'margin-bottom:10px;color:#c3c7d1'
  body.textContent = fill(text.body, params)

  const label = document.createElement('label')
  label.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:12px;cursor:pointer;color:#c3c7d1'
  const hide = document.createElement('input')
  hide.type = 'checkbox'
  label.append(hide, document.createTextNode(fill(text.hide, params)))

  const row = document.createElement('div')
  row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end'
  const button = 'padding:5px 12px;border-radius:5px;font:inherit;cursor:pointer;text-decoration:none;'
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = fill(text.close, params)
  close.style.cssText = button + 'background:transparent;color:#e6e8ee;border:1px solid #4a5160'
  const open = document.createElement('a')
  open.href = '/'
  open.textContent = fill(text.open, params)
  open.style.cssText = button + 'background:#3b82f6;color:#fff;border:1px solid #3b82f6'
  row.append(close, open)

  // Closing (by either way) remembers it for this tab; the box asks for "not again".
  const dismiss = () => {
    storageSet(sessionStorage, CLOSED, version)
    if (hide.checked) {
      const list = hiddenNoticeVersions(storageGet(localStorage, HIDDEN_KEY))
      if (!list.includes(version)) list.push(version)
      storageSet(localStorage, HIDDEN_KEY, JSON.stringify(list))
    }
    box.remove()
  }
  close.addEventListener('click', dismiss)
  open.addEventListener('click', dismiss)
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') dismiss()
  })
  box.append(title, body, label, row)
  document.body.append(box)
}

async function main() {
  const version = pinnedVersionOfPath(location.pathname)
  if (!version || storageGet(sessionStorage, CLOSED) === version) return
  const hidden = hiddenNoticeVersions(storageGet(localStorage, HIDDEN_KEY))
  if (hidden.includes(version)) return
  let latestJson = null
  try {
    const res = await fetch('/version.json', { cache: 'no-store' })
    if (res.ok) latestJson = await res.json()
  } catch {
    return // offline: nothing to say
  }
  const { show: wanted, latest } = pinnedNotice({ pinned: version, latestJson, hidden })
  if (wanted) show(version, latest)
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => main())
else main()
