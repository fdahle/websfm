// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The few page elements the shared page makes. Every text goes in as text, never as HTML:
// titles and notes are the user's.
export const $ = (id) => document.getElementById(id)

export function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children.filter((c) => c != null))
  return e
}

/** A button that stays pressed while its mode is on. */
export function toggle(label, onClick) {
  const b = el('button', { type: 'button', textContent: label })
  b.setAttribute('aria-pressed', 'false')
  b.addEventListener('click', onClick)
  return b
}
export const press = (button, on) => button.setAttribute('aria-pressed', String(on))
