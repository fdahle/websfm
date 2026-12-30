// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Bytes → a short human size, the one formatter for the UI and the logs: binary
// units, one decimal below 10 and whole numbers above (512 B, 2.0 KB, 50 MB,
// 1.2 GB). A missing or non-numeric value reads '—'. Dependency-free on purpose,
// so pure core modules can use it too. The logs stay English; text on screen passes
// the UI language as `locale` (useI18n's fmtBytes), for its decimal sign: "1,2 GB".
export function formatBytes(bytes, locale = null) {
  if (bytes == null || !Number.isFinite(Number(bytes))) return '—'
  const n = Math.max(0, Number(bytes))
  if (n < 1024) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024,
    i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const num = v < 10 ? v.toFixed(1) : String(Math.round(v))
  return `${locale ? num.replace('.', decimalSign(locale)) : num} ${units[i]}`
}

const SIGNS = new Map()
function decimalSign(locale) {
  let sign = SIGNS.get(locale)
  if (sign == null) {
    sign = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.'
    SIGNS.set(locale, sign)
  }
  return sign
}
