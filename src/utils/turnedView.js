// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The view of a photo shown turned by any angle (components/viewers/DigitizePanel.vue).
// Pure. A view is { cx, cy, scale, turn }: the photo's pixel in the middle of the panel,
// screen px per photo px and clockwise degrees. It holds the middle, not a corner's offset,
// so a panel that changes size keeps what it shows. `size` is the panel's { w, h }.

const rad = (deg) => (deg * Math.PI) / 180

/** A photo pixel → where it is in the panel. */
export function toPanel(view, size, px, py) {
  const c = Math.cos(rad(view.turn)) * view.scale,
    s = Math.sin(rad(view.turn)) * view.scale
  const dx = px - view.cx,
    dy = py - view.cy
  return { x: size.w / 2 + c * dx - s * dy, y: size.h / 2 + s * dx + c * dy }
}

/** A place in the panel → the photo pixel there (it may lie outside the photo). */
export function toPhoto(view, size, x, y) {
  const c = Math.cos(rad(view.turn)) / view.scale,
    s = Math.sin(rad(view.turn)) / view.scale
  const dx = x - size.w / 2,
    dy = y - size.h / 2
  return { px: view.cx + c * dx + s * dy, py: view.cy - s * dx + c * dy }
}

/** The view that shows a whole `width × height` photo, never larger than 1:1; null without a size. */
export function fitTurned(size, width, height, turn) {
  if (!(size.w > 0 && size.h > 0 && width > 0 && height > 0)) return null
  const c = Math.abs(Math.cos(rad(turn))),
    s = Math.abs(Math.sin(rad(turn)))
  const scale = Math.min(size.w / (width * c + height * s), size.h / (width * s + height * c), 1)
  return { cx: width / 2, cy: height / 2, scale, turn }
}

/** `view` zoomed by `factor` about a place in the panel, which stays where it is. */
export function zoomTurned(view, size, factor, x, y, min, max) {
  const scale = Math.min(max, Math.max(min, view.scale * factor))
  const at = toPhoto(view, size, x, y)
  const zoomed = { ...view, scale }
  const now = toPhoto(zoomed, size, x, y)
  return { ...zoomed, cx: view.cx + at.px - now.px, cy: view.cy + at.py - now.py }
}

/** The CSS transform (origin 0 0) of a bitmap with `bitmapScale` of its px per photo px. */
export function turnedTransform(view, size, bitmapScale = 1) {
  const o = toPanel(view, size, 0, 0)
  return `translate(${o.x}px, ${o.y}px) rotate(${view.turn}deg) scale(${view.scale / bitmapScale})`
}
