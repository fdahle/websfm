// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Export ▸ Web Page: a folder with the orthophoto, the DEM and 3D models and a small viewer
// (src/shareViewer/), to put on any static web host. Pure: what share.json says, the page's
// HTML head, the zooms its tiles are written at, and how large the folder gets. The parts are
// made by the tile exports (workers/ops/webTiles.js, workers/ops/tiles3d.js) and put together
// in composables/exports/webPage.js.
import { tileRange, tileResolution, zoomRange } from './webTiles.js'

// share.json's `format`, raised when an older viewer could not read a newer file. A page
// carries the viewer it was made with, so nothing has to read an older one.
export const SHARE_FORMAT = 1

const text = (s) => String(s ?? '').trim()

/**
 * share.json: what the page shows, in plain data the viewer words in its reader's language.
 * An empty part is left out, so the file holds only what the user chose to publish.
 * @param {object} p
 * @param p.title, p.note, p.date, p.credit  the user's texts
 * @param p.madeWith   show "Made with WebSfM"
 * @param p.crs        the CRS of the products ('EPSG:…'), or null
 * @param p.map        { bbox, ortho?: { url, minZoom, maxZoom, cell }, dem?: { …, cell, unit,
 *                     datum, min, max, ramp }, heights?: { url, … } }, or null
 * @param p.models     [{ kind: 'mesh' | 'cloud', url, metric }]
 * @param p.cameras    [[lon, lat], …], or null: they show where the photographer stood
 * @param p.background a street map from another site behind the products
 * @param p.downloads  [{ kind: 'ortho' | 'dem', url, bytes }]
 */
export function shareConfig({
  title,
  note = '',
  date = '',
  credit = '',
  madeWith = true,
  crs = null,
  map = null,
  models = [],
  cameras = null,
  background = false,
  downloads = [],
}) {
  const out = { format: SHARE_FORMAT, title: text(title) || 'WebSfM', madeWith: !!madeWith }
  for (const [key, value] of Object.entries({ note, date, credit })) if (text(value)) out[key] = text(value)
  if (crs && crs !== 'local') out.crs = crs
  if (map) {
    out.map = { ...map }
    if (background) out.map.background = true
    // Six decimals of a degree: about 10 cm.
    if (cameras?.length) out.map.cameras = cameras.map((c) => c.slice(0, 2).map((v) => Number(v.toFixed(6))))
  }
  if (models.length) out.models = models
  if (downloads.length) out.downloads = downloads
  return out
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The page's HTML with the title and note in its head, where a link preview reads them. */
export function sharePageHtml(template, { title, note }) {
  const t = escapeHtml(text(title) || 'WebSfM')
  const meta = [
    `<title>${t}</title>`,
    `<meta property="og:title" content="${t}">`,
    text(note) ? `<meta property="og:description" content="${escapeHtml(text(note))}">` : '',
  ].join('')
  // A function: a "$&" in a title is not a replacement pattern.
  return template.replace(/<title>[^<]*<\/title>/, () => meta)
}

/**
 * The zooms of a raster's tiles in the page.
 * @param raster     { bbox: [w, s, e, n] in degrees, gsd in metres }
 * @param zoomsLess  leave out this many of the finest zooms, each half as fine as the next
 * @returns {{ minZoom, maxZoom, renderZoom, cell, tiles }} renderZoom: the raster's own zoom,
 *   which the coarser ones are averaged from; cell: metres per pixel at maxZoom
 */
export function shareTiles({ bbox, gsd }, zoomsLess = 0) {
  const lat = (bbox[1] + bbox[3]) / 2
  const { minZoom, maxZoom: renderZoom } = zoomRange({ gsd, lat, bbox })
  const maxZoom = Math.max(minZoom, renderZoom - zoomsLess)
  let tiles = 0
  for (let z = minZoom; z <= maxZoom; z++) {
    const r = tileRange(bbox, z)
    tiles += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1)
  }
  return { minZoom, maxZoom, renderZoom, cell: maxZoom === renderZoom ? gsd : tileResolution(lat, maxZoom), tiles }
}

/** The pixels of a mesh's texture pages; one without its size counts as a full 4,096 px page. */
export const texturePixels = (pages) => pages.reduce((n, p) => n + (p.width || 4096) * (p.height || 4096), 0)

/**
 * The day or days of the photos, from their capture times in seconds (null where unknown):
 * '2026-05-04', '2026-05-04 – 2026-05-06', or ''. EXIF times name no zone and are read as
 * local time, so the day is the camera's own.
 */
export function captureDates(seconds) {
  let min = Infinity,
    max = -Infinity
  for (const s of seconds)
    if (Number.isFinite(s)) {
      min = Math.min(min, s)
      max = Math.max(max, s)
    }
  if (min > max) return ''
  const day = (s) => {
    const d = new Date(s * 1000)
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('-')
  }
  return day(min) === day(max) ? day(min) : `${day(min)} – ${day(max)}`
}

// What the parts weigh, for the estimate the dialog shows before anything is made.
const BYTES = {
  orthoTile: 14_000, // a full 256 px WebP tile
  demTile: 13_000,
  heights: 1_000_000, // the grid the cursor reads
  point: 20, // glTF: position and colour
  triangle: 60, // with the coarser levels
  texturePixel: 0.25, // JPEG
  viewer: 1_000_000,
}
const POINTS_PER_FILE = 9_000
const VIEWER_FILES = 8

/**
 * About how large the page gets.
 * @param p.ortho, p.dem   shareTiles' answer, or null
 * @param p.compare, p.dod shareTiles' answer for the comparison raster and DEM of difference, or null
 * @param p.vectorBytes    bytes of vectors.json, when vector layers are included
 * @param p.points         of the point cloud
 * @param p.triangles, p.texturePixels, p.texturePages, p.tileTriangles  of the mesh
 * @param p.downloads      bytes of each file offered for download
 * @returns {{ files, bytes, largest }} largest: the largest single file, in bytes
 */
export function estimateSharePage({
  ortho = null,
  dem = null,
  compare = null,
  compareIsDem = false,
  dod = null,
  vectorBytes = 0,
  points = 0,
  triangles = 0,
  texturePixels = 0,
  texturePages = 0,
  tileTriangles = 65_536,
  downloads = [],
}) {
  const parts = [
    { files: VIEWER_FILES, bytes: BYTES.viewer },
    { files: ortho?.tiles ?? 0, bytes: (ortho?.tiles ?? 0) * BYTES.orthoTile },
    { files: dem ? dem.tiles + 1 : 0, bytes: dem ? dem.tiles * BYTES.demTile + BYTES.heights : 0 },
    {
      files: compare ? compare.tiles + (compareIsDem ? 1 : 0) : 0,
      bytes: compare
        ? compare.tiles * (compareIsDem ? BYTES.demTile : BYTES.orthoTile) + (compareIsDem ? BYTES.heights : 0)
        : 0,
    },
    { files: dod ? dod.tiles + 1 : 0, bytes: dod ? dod.tiles * BYTES.demTile + BYTES.heights : 0 },
    { files: vectorBytes > 0 ? 1 : 0, bytes: vectorBytes },
    { files: points ? Math.ceil(points / POINTS_PER_FILE) + 1 : 0, bytes: points * BYTES.point },
    // Leaves of up to tileTriangles, and about a third as many joined ones above them.
    {
      files: triangles ? Math.ceil((1.33 * triangles) / tileTriangles) + 1 + texturePages : 0,
      bytes: triangles * BYTES.triangle + texturePixels * BYTES.texturePixel,
    },
    ...downloads.map((bytes) => ({ files: 1, bytes })),
  ]
  return {
    files: parts.reduce((n, p) => n + p.files, 0),
    bytes: parts.reduce((n, p) => n + p.bytes, 0),
    largest: Math.max(
      BYTES.viewer / 2,
      vectorBytes,
      texturePages ? (texturePixels / texturePages) * BYTES.texturePixel : 0,
      ...downloads,
    ),
  }
}

// What common free static hosts take (their documentation, December 2026).
export const HOST_LIMITS = [
  { id: 'cloudflare', name: 'Cloudflare Pages', files: 20_000, file: 25 * 2 ** 20 },
  { id: 'github', name: 'GitHub Pages', bytes: 1e9, file: 100 * 2 ** 20 },
]

/** The hosts of HOST_LIMITS the page does not fit: [{ id, name, why: 'files' | 'bytes' | 'file', limit }]. */
export function hostsTooSmall({ files, bytes, largest }) {
  return HOST_LIMITS.flatMap((h) => {
    const why = files > h.files ? 'files' : bytes > h.bytes ? 'bytes' : largest > h.file ? 'file' : null
    return why ? [{ id: h.id, name: h.name, why, limit: h[why] }] : []
  })
}
