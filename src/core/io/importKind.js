// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Decide what a dropped non-image file actually contains, so the sidebar
// drag-and-drop can route it without forcing the user to pick a command first.
//
// The hard case is ground control points vs. camera positions: both are just a
// label followed by an absolute X/Y/Z. We classify confidently when the data
// carries a distinctive signal (pixel observations → GCP, orientation angles →
// pose, intrinsics → sensor), fall back to weak header hints, and otherwise
// report 'ambiguous' so the caller can ask the user.

import { sniffDelimiter, parseRows, guessMapping as guessGcps } from './gcp.js'
import { guessMapping as guessPoses } from './pose.js'
import { guessMapping as guessSensors } from './sensor.js'
import { guessMapping as guessFiducials, wideFiducialLayout } from './fiducialObs.js'
import { looksLikeFiducialMarks } from './fiducialMarks.js'
import { looksLikeGeoJson, parseGeoJson } from './geojson.js'
import { looksLikeXyzText } from './cloudImport.js'
import { IMAGE_COLUMN } from './nameMatch.js'
import { looksLikeOdmGcp } from './odmGcp.js'

// GCP-specific vs. image/photo-specific header tokens (the shared 'label' token
// is deliberately excluded — it tells us nothing either way).
const GCP_NAME_TOKEN = /^(name|id|gcp|point|pt|marker|target)$|^(gcp|point|pt|marker|target)_?(name|id|label)$/i
const INTRINSIC_KEYS = ['focal', 'k1', 'k2', 'k3', 'p1', 'p2', 'b1', 'b2', 'cx', 'cy', 'ppxMm', 'ppyMm', 'pixelSize']

// A COLMAP sparse model is a *set* of files recognised by name, not content —
// `cameras.txt` / `images.txt` / `points3D.txt` (or their `.bin` variants). Detected
// up front so a dropped model file (or `.zip`) routes to the COLMAP importer.
const COLMAP_FILE = /^(cameras|images|points3D)\.(txt|bin)$/i
export function isColmapFile(fileName = '') {
  return COLMAP_FILE.test(String(fileName).split(/[\\/]/).pop() || '')
}

// A Metashape cameras or markers export (core/io/metashapeXml.js): an XML <document>
// that holds a <chunk>.
export function looksLikeMetashapeXml(text) {
  const head = String(text).slice(0, 4096)
  return /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<document[\s>]/.test(head) && /<chunk[\s/>]/.test(head)
}

// Returns { kind, confidence } where
//   kind:       'colmap' | 'metashape' | 'gcp' | 'footprint' | 'pose' | 'sensor' |
//               'fiducialObs' | 'fiducialMarks' | 'cloud' | 'ambiguous'
//   confidence: 'high' | 'low'
// 'gcp' and 'footprint' both route through the GeoJSON/GCP importer. NOTE: this
// takes decoded TEXT — binary cloud formats (PLY/LAS) are sniffed by magic bytes
// in the routing layer (sniffCloudFormat) BEFORE the text decode ever happens;
// only text-shaped clouds (a bare numeric xyz table) are detected here.
export function detectFileKind(text, fileName = '') {
  if (isColmapFile(fileName)) return { kind: 'colmap', confidence: 'high' }
  if (looksLikeMetashapeXml(text)) return { kind: 'metashape', confidence: 'high' }
  if (looksLikeOdmGcp(text, fileName)) return { kind: 'gcp', confidence: 'high' }
  // A pure-numeric 3–7 column table with no header is a point cloud, not a
  // labelled GCP/pose list (those lead with a name/image column). Checked before
  // the delimited-table guessing so xyz files don't land in 'ambiguous'.
  if (looksLikeXyzText(text)) return { kind: 'cloud', confidence: 'low' }
  if (looksLikeGeoJson(fileName, text)) {
    const parsed = parseGeoJson(text)
    // points (alone or with more) are handled by the GCP importer, polygons and lines
    // by the layer one.
    return { kind: parsed.kind === 'polygons' || parsed.kind === 'lines' ? 'footprint' : 'gcp', confidence: 'high' }
  }

  const rows = parseRows(text, sniffDelimiter(text))
  if (!rows.length) return { kind: 'ambiguous', confidence: 'low' }

  const header = rows[0]
  const columnCount = rows.reduce((m, r) => Math.max(m, r.length), 0)

  // Header-only signals: positional fallbacks would fabricate matches (every
  // file gets an image/orientation/focal column by position) and defeat the
  // mutually-distinctive checks below.
  const gcpMap = guessGcps(header, columnCount, true, { positional: false })
  const poseMap = guessPoses(header, columnCount, true, { positional: false })
  const sensorMap = guessSensors(header, columnCount, true, { positional: false })
  const fidMap = guessFiducials(header, columnCount, true, { positional: false })

  // Strong, mutually-distinctive signals.
  const hasPixels = gcpMap.px != null && gcpMap.py != null
  const hasOrientation = poseMap.omega != null || poseMap.phi != null || poseMap.kappa != null
  const hasIntrinsics = INTRINSIC_KEYS.some((k) => sensorMap[k] != null)
  // Fiducial obs hallmark: an image column + a fiducial-id column + px/py, and no
  // ground coordinates (which would make it a GCP). Checked before GCP because a
  // GCP file also carries image+px+py — the fiducial-id column is the tie-breaker.
  const hasFiducialCol = fidMap.fiducial != null && fidMap.image != null && fidMap.px != null && fidMap.py != null
  const hasGroundCoords = gcpMap.x != null && gcpMap.y != null

  // Image fiducials, one image per row (`corner_top_left_x` in scan pixels). First:
  // its principal-point columns would otherwise read as intrinsics.
  if (wideFiducialLayout(header)) return { kind: 'fiducialObs', confidence: 'high' }
  // Camera fiducial marks: a mark id plus millimetre x/y (no image, no pixels).
  if (looksLikeFiducialMarks(header) && fidMap.image == null) return { kind: 'fiducialMarks', confidence: 'high' }
  if (hasIntrinsics && poseMap.image == null) return { kind: 'sensor', confidence: 'high' }
  if (hasFiducialCol && !hasGroundCoords) return { kind: 'fiducialObs', confidence: 'high' }
  if (hasPixels) return { kind: 'gcp', confidence: 'high' }
  if (hasOrientation) return { kind: 'pose', confidence: 'high' }
  // Per-image intrinsics: an image column with intrinsics and no ground position.
  if (hasIntrinsics && !hasGroundCoords) return { kind: 'sensor', confidence: 'high' }

  // Bare label + X/Y/Z: lean on header wording if it points one way.
  const cells = header.map((c) => String(c ?? '').trim())
  const looksGcp = cells.some((c) => GCP_NAME_TOKEN.test(c))
  const looksImage = cells.some((c) => IMAGE_COLUMN.test(c))
  // A point-name column (`gcp_label`, `point_id`) names ground control even beside an
  // image column: those rows are observations of the point in images.
  if (cells.some((c) => /^(gcp|point|pt|marker|target)_?(name|id|label)?$/i.test(c)))
    return { kind: 'gcp', confidence: 'low' }
  if (looksImage && !looksGcp) return { kind: 'pose', confidence: 'low' }
  if (looksGcp && !looksImage) return { kind: 'gcp', confidence: 'low' }

  return { kind: 'ambiguous', confidence: 'low' }
}
