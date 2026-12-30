// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Detect Targets does to this project (DetectTargetsModal.vue):
// the target's size in these photos, where the search runs, and which marks it keeps.
// Each line is a message (core/i18n); its words are in core/i18n/<lang>/detectTargets.js.
import { msg } from '../i18n/msg.js'

const E = 'detectTargets.effect'

// project: { halfPx (median half-size of the target in the photos, null without a
// scale), predictions, photos, gcps (how many places, in how many photos, for how many
// GCPs the search will look), unplaced (GCPs with nothing to place them by) }; for
// AprilTags and ArUco markers { photos (enabled), gcps, tagged (GCPs with a number in their
// name) }.
export function detectTargetsEffects(s, project = {}) {
  if (s.kind === 'apriltag' || s.kind === 'aruco') return tagEffects(s, project)
  const { halfPx = null, predictions = 0, photos = 0, gcps = 0, unplaced = 0 } = project
  const targets =
    halfPx > 0 ? msg(`${E}.checker`, { size: s.sizeM, px: Math.round(2 * halfPx) }) : msg(`${E}.checkerUnscaled`)
  const search = !predictions
    ? msg(`${E}.nothing`)
    : msg(`${E}.search`, {
        places: predictions,
        photos,
        gcps,
        radius: s.searchPx,
        unplaced: unplaced ? msg(`${E}.unplaced`, { n: unplaced }) : '',
      })
  const marks = msg(`${E}.marks`, { score: s.minScore, replace: replaceText(s) })
  return { targets, search, marks }
}

const replaceText = (s) => msg(s.replaceDetected ? `${E}.replace` : `${E}.keep`)

function tagEffects(s, { photos = 0, gcps = 0, tagged = 0 }) {
  const what = s.kind === 'aruco' ? msg(`${E}.aruco`, { dict: String(s.arucoDict).toUpperCase() }) : msg(`${E}.april`)
  const targets = !gcps
    ? msg(s.addMarkers ? `${E}.tagsNoGcps` : `${E}.tagsNoGcpsOff`, { what })
    : msg(`${E}.tagsGcps`, { what, tagged, gcps })
  const search = photos ? msg(`${E}.tagsSearch`, { photos }) : msg(`${E}.noPhotos`)
  const marks = msg(s.addMarkers ? `${E}.tagMarksAdd` : `${E}.tagMarksSkip`, { replace: replaceText(s) })
  return { targets, search, marks }
}
