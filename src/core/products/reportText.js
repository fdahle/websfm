// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The exported Quality Report's words and numbers in the language it is exported in
// (picked beside Export, English by default): the catalogue's qualityExport.* area, and
// numbers with that language's decimal sign. A language other than English must be
// loaded first (core/i18n/index.js ▸ loadLanguage); a key it lacks shows in English.
import { render } from '../i18n/index.js'

/**
 * @param {string} [lang]
 * @returns {{ lang: string, say: (m: any) => string, num: (v: number|null|undefined, d?: number) => string,
 *   sig: (v: number, p: number, trim?: boolean) => string, int: (v: number) => string }}
 */
export function reportText(lang = 'en') {
  const fixed = new Map()
  return {
    lang,
    // A message (msg('qualityExport.…', params)) as text.
    say: (m) => render(m, lang),
    // `d` decimals, as toFixed but with the language's decimal sign; '—' when missing.
    num: (v, d = 2) => {
      if (v == null || !Number.isFinite(v)) return '—'
      let f = fixed.get(d)
      if (!f) fixed.set(d, (f = new Intl.NumberFormat(lang, { minimumFractionDigits: d, maximumFractionDigits: d })))
      return f.format(v)
    },
    // `p` significant digits, as toPrecision; `trim` drops trailing zeros (as +v.toPrecision(p)).
    sig: (v, p, trim = false) =>
      new Intl.NumberFormat(lang, { minimumSignificantDigits: trim ? 1 : p, maximumSignificantDigits: p }).format(v),
    // A count with the language's thousands separator.
    int: (v) => Number(v).toLocaleString(lang),
  }
}
