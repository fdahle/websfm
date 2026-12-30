// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Draws a project's summary image (View ▸ Present ▸ Summary Image): the 3D view on
// the left, the project's name, place and figures (core/eval/shareCard.js) on the
// right, 1200 × 630 px, the size link previews use. Text comes in rendered; the image
// is saved by the caller, never sent anywhere.

export const CARD_W = 1200
export const CARD_H = 630
const PANEL_W = 430
const PAD = 44

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

// Text cut with an ellipsis to fit `max` px.
function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1)
  return `${s}…`
}

/**
 * @param {object} c
 * @param {ImageBitmap|null} c.view   the 3D view, or null for a plain card
 * @param {string} c.title            the project's name
 * @param {string} c.place            where the photos were taken, or ''
 * @param {{ label: string, value: string }[]} c.facts
 * @param {string} c.footer           "Made with WebSfM"
 * @returns {Promise<Blob>} a PNG
 */
export function drawShareCard({ view, title, place, facts, footer }) {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  // The view, filling its part (cropped to cover), over a dark ground.
  const viewW = CARD_W - PANEL_W
  ctx.fillStyle = '#1b1f24'
  ctx.fillRect(0, 0, viewW, CARD_H)
  if (view) {
    const scale = Math.max(viewW / view.width, CARD_H / view.height)
    const w = view.width * scale,
      h = view.height * scale
    ctx.drawImage(view, (viewW - w) / 2, (CARD_H - h) / 2, w, h)
  }

  // The panel.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(viewW, 0, PANEL_W, CARD_H)
  ctx.fillStyle = '#1c6fb5'
  ctx.fillRect(viewW, 0, 6, CARD_H)
  const x = viewW + PAD,
    max = PANEL_W - 2 * PAD
  let y = PAD + 30
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#16191d'
  ctx.font = `600 30px ${FONT}`
  ctx.fillText(fit(ctx, title, max), x, y)
  if (place) {
    y += 30
    ctx.fillStyle = '#5b6470'
    ctx.font = `400 18px ${FONT}`
    ctx.fillText(fit(ctx, place, max), x, y)
  }
  y += 34
  for (const f of facts.slice(0, 5)) {
    y += 46
    ctx.fillStyle = '#16191d'
    ctx.font = `600 30px ${FONT}`
    ctx.fillText(fit(ctx, f.value, max), x, y)
    y += 24
    ctx.fillStyle = '#5b6470'
    ctx.font = `400 16px ${FONT}`
    ctx.fillText(fit(ctx, f.label, max), x, y)
  }
  ctx.fillStyle = '#1c6fb5'
  ctx.font = `600 16px ${FONT}`
  ctx.fillText(fit(ctx, footer, max), x, CARD_H - PAD)

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the canvas gave no image'))), 'image/png'),
  )
}
