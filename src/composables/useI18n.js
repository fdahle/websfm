// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { prefGet, prefSet } from '../utils/localPrefs.js'
import { ref } from 'vue'
import { formatBytes } from '../core/formatBytes.js'
import { CATALOGS, FALLBACK, LANGUAGES, loadLanguage, msg, render, renderAll, renderRich } from '../core/i18n/index.js'

// The UI language, for this browser: the one chosen (Settings ▸ General ▸ Language, or
// the console's `lang`), else the first of the browser's languages WebSfM has in full (not a
// `preview` one), else English. Text in a template is `t('area.key',
// params)`; a message that came from core (a step effect, a preset card) is `tx(m)`,
// and a plain string passes through `tx` unchanged. Both read `locale`, so whatever
// shows them redraws when the language changes. Rich text (bold menu paths) goes
// through <I18nText>.
const STORAGE_KEY = 'uiLanguage'
const IDS = LANGUAGES.map((l) => l.id)

function initial() {
  try {
    const stored = prefGet(STORAGE_KEY)
    if (IDS.includes(stored)) return stored
  } catch {
    // Storage blocked: fall through to the browser's languages.
  }
  const wanted = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])
  const full = LANGUAGES.filter((l) => !l.preview).map((l) => l.id)
  return wanted.map((l) => String(l ?? '').slice(0, 2)).find((l) => full.includes(l)) ?? FALLBACK
}

// English until the chosen language's catalogue has loaded (main.js mounts the app
// after `languageReady`, so the first screen is already in it).
const locale = ref(FALLBACK)
function apply(id) {
  locale.value = id
  if (typeof document !== 'undefined') document.documentElement.lang = id
}
const wanted = initial()
export const languageReady = loadLanguage(wanted)
  .then(() => apply(wanted))
  .catch((err) => console.warn(`The ${wanted} interface failed to load; staying in English:`, err))

/** Switch the interface language: at once when its catalogue is loaded, else once it is. */
export function setLanguage(id) {
  if (!IDS.includes(id)) return Promise.resolve()
  try {
    prefSet(STORAGE_KEY, id)
  } catch {
    // Not remembered in this browser; the choice still holds until reload.
  }
  if (CATALOGS[id]) {
    apply(id)
    return Promise.resolve()
  }
  return loadLanguage(id).then(() => apply(id))
}

export const t = (key, params) => render(msg(key, params), locale.value)
// A name looked up by id in a catalogue (a lens model, a workflow block), or the core
// table's own English where the catalogue has no entry for it yet.
export const tOr = (key, fallback, params) => (key in CATALOGS[FALLBACK] ? t(key, params) : fallback)
// The UI language as a locale for toLocaleString / toLocaleDateString: numbers and dates
// on screen follow the app's language, not the operating system's.
export const uiLocale = () => locale.value
// A size in bytes on screen, with the UI language's decimal sign (core/formatBytes.js).
export const fmtBytes = (bytes) => formatBytes(bytes, locale.value)
export const tx = (m) => render(m, locale.value)
export const txAll = (obj) => renderAll(obj, locale.value)
/** An error for the screen: a userError's message in the user's language, else its text. */
export const txError = (err) => (err?.msg ? tx(err.msg) : String(err?.message ?? err))
export const txRich = (m, extraTags) => renderRich(m, locale.value, undefined, extraTags)

export function useI18n() {
  return { locale, t, tx, txAll, txRich, setLanguage, languages: LANGUAGES }
}
