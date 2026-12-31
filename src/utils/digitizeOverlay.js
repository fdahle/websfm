// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What Digitize 3D draws over its two photos (components/viewers/DigitizePanel.vue). Pure
// painters on a 2D context; `at(px, py)` places a photo pixel in the panel ({ x, y }).
import { statusColours } from './statusColours.js'

// Magenta and yellow: neither is common in a photo, nor a colour the keypoints or the
// states below use.
export const LINE_COLOUR = '#ff4fd8'
export const AIM_COLOUR = '#ffe14d'
const CASING = 'rgba(0,0,0,0.65)'

function trace(ctx, at, path) {
  ctx.beginPath()
  path.forEach(([px, py], i) => {
    const { x, y } = at(px, py)
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  })
  ctx.stroke()
}

// A stroke with a dark edge, so it reads on a bright roof as on dark trees.
function cased(ctx, at, path, colour, width, dash = []) {
  ctx.setLineDash([])
  ctx.strokeStyle = CASING
  ctx.lineWidth = width + 2.5
  if (!dash.length) trace(ctx, at, path)
  ctx.setLineDash(dash)
  if (dash.length) trace(ctx, at, path)
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  trace(ctx, at, path)
  ctx.setLineDash([])
}

function label(ctx, x, y, text, colour) {
  ctx.font = '600 12px sans-serif'
  const w = ctx.measureText(text).width
  ctx.fillStyle = 'rgba(0,0,0,0.7)'
  ctx.fillRect(x - 4, y - 9, w + 8, 18)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = colour
  ctx.fillText(text, x, y)
}

/** The colour of a point: green in 3D, orange when uncertain, red when its marks do not meet, else the line's. */
export function pointColour(state) {
  const c = statusColours()
  return { solved: c.good, weak: c.warn, failed: c.bad }[state] ?? LINE_COLOUR
}

/**
 * The lines over one photo (core/sfm/digitize3d.js linesInPhoto). An edge is solid once both
 * its ends are in 3D, dashed before. A point is filled where it is marked in this photo, a
 * ring where its 3D position falls. The point being placed (`vertexId`) has a second ring,
 * and `aimLabel` beside the line it must be on. `moving` ({ id, px, py }) is a mark being
 * dragged. The lines other than `lineId` are thin and without numbers.
 */
export function paintLines3d(ctx, at, lines, { lineId, vertexId, aimLabel = '', moving = null, size } = {}) {
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const l of [...lines].sort((a, b) => (a.id === lineId) - (b.id === lineId))) {
    const own = l.id === lineId
    ctx.globalAlpha = own ? 1 : 0.6
    for (const e of l.edges) cased(ctx, at, e.path, LINE_COLOUR, own ? 2.5 : 1.5, e.in3d ? [] : [6, 6])
    const aimed = own ? l.vertices.find((v) => v.id === vertexId) : null
    for (const path of aimed?.aim ?? []) cased(ctx, at, path, AIM_COLOUR, 2, [8, 7])
    l.vertices.forEach((v, i) => {
      const p = moving?.id === v.id ? [moving.px, moving.py] : (v.mark ?? v.at)
      if (!p) return
      const { x, y } = at(p[0], p[1])
      const colour = pointColour(v.state)
      const r = own ? 6 : 3.5
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.strokeStyle = CASING
      ctx.lineWidth = 5
      ctx.stroke()
      if (v.mark) {
        ctx.fillStyle = colour
        ctx.fill()
      }
      ctx.strokeStyle = v.mark ? '#fff' : colour
      ctx.lineWidth = 2
      ctx.stroke()
      if (!own) return
      if (v.id === vertexId) {
        ctx.beginPath()
        ctx.arc(x, y, r + 6, 0, Math.PI * 2)
        ctx.strokeStyle = AIM_COLOUR
        ctx.lineWidth = 2
        ctx.stroke()
      }
      label(ctx, x + r + 9, y - r - 7, String(i + 1), '#fff')
    })
    const where = aimLabel && aimed?.aim.length ? labelPlace(aimed.aim, at, size) : null
    if (where) label(ctx, where.x + 10, where.y - 16, aimLabel, AIM_COLOUR)
  }
  ctx.restore()
}

// Where the aiming line's label goes: on the line, a quarter of its way across the panel.
function labelPlace(paths, at, { w, h }) {
  const seen = paths
    .flat()
    .map(([px, py]) => at(px, py))
    .filter((p) => p.x > 8 && p.x < w - 170 && p.y > 34 && p.y < h - 12)
  return seen[Math.floor(seen.length / 4)] ?? null
}

/**
 * The photo's pixels around `mouse`, magnified in the panel's corner and turned as the photo
 * is: which pixel a click takes. `photo` is that pixel ({ px, py }), `frame` the bitmap's
 * (utils/imageViewport.js).
 */
export function paintTurnedLoupe(ctx, { img, frame, photo, turn, mouse, size, colour = '#fff' }) {
  const SIZE = 132,
    ZOOM = 6
  // In the corner the pointer is not in.
  const left = mouse.x > size.w / 2 && mouse.y < size.h / 2 ? 10 : size.w - SIZE - 10
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, 10, SIZE, SIZE)
  ctx.clip()
  ctx.fillStyle = '#000'
  ctx.fillRect(left, 10, SIZE, SIZE)
  ctx.translate(left + SIZE / 2, 10 + SIZE / 2)
  ctx.save()
  ctx.rotate((turn * Math.PI) / 180)
  ctx.imageSmoothingEnabled = false
  // Only what the window shows is read from the bitmap, corner to corner.
  const reach = SIZE / ZOOM
  const x0 = Math.max(0, photo.px - reach),
    y0 = Math.max(0, photo.py - reach),
    x1 = Math.min(frame.width, photo.px + reach),
    y1 = Math.min(frame.height, photo.py + reach)
  const b = frame.bitmapScale
  if (x1 > x0 && y1 > y0)
    ctx.drawImage(
      img,
      x0 * b,
      y0 * b,
      (x1 - x0) * b,
      (y1 - y0) * b,
      (x0 - photo.px) * ZOOM,
      (y0 - photo.py) * ZOOM,
      (x1 - x0) * ZOOM,
      (y1 - y0) * ZOOM,
    )
  ctx.restore()
  ctx.strokeStyle = colour
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(-10, 0)
  ctx.lineTo(10, 0)
  ctx.moveTo(0, -10)
  ctx.lineTo(0, 10)
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'
  ctx.lineWidth = 1
  ctx.strokeRect(left + 0.5, 10.5, SIZE, SIZE)
}
