// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Find GCPs does (FindGcpsModal.vue): match the orthophoto to the
// reference coarse to fine (or fit the sparse cloud to a reference DEM), keep sparse
// tracks near the matches spread over the block, then review them and fill their
// heights (composables/useFindGcps.js, core/sfm/referenceGcps.js).
import { scoped } from '../i18n/msg.js'

const E = scoped('findGcps.effect')
const MATCHERS = ['auto', 'disk', 'superpoint', 'sift']

// s: { matcher, band ('rgb' | 1-based index), candidates (the limit) }
// project: { referenceName, bandCount, demName, sparsePoints, stableName,
//   stablePolygons, area: { source (searchAreaSource), name, polygons,
//   footprintImages, gpsImages, poses }, found: null before a run, else { total,
//   selected, control, check, withoutZ (selected rows without a height) } }
export function findGcpsEffects(
  s,
  {
    referenceName = '',
    bandCount = 1,
    demName = '',
    sparsePoints = 0,
    stableName = '',
    stablePolygons = 0,
    area = {},
    found = null,
  } = {},
) {
  const terrain = s.matcher === 'terrain'
  const where = terrain ? E('terrainArea') : searchAreaLine(area)
  let match
  if (terrain) match = demName ? E('terrain', { n: sparsePoints, dem: demName }) : E('chooseDem', { n: sparsePoints })
  else if (!referenceName) match = E('chooseReference')
  else
    match = E('match', {
      matcher: MATCHERS.includes(s.matcher) ? E(`matcher.${s.matcher}`) : s.matcher,
      reference: referenceName,
      band: bandCount < 2 ? '' : s.band === 'rgb' ? E('bandMean') : E('band', { n: s.band }),
      sift: s.matcher === 'sift' ? 'yes' : 'no',
    })

  const candidates = s.candidates > 0 ? s.candidates : 0 // the field's own check refuses the rest
  const g = Math.max(1, Math.round(Math.sqrt(candidates)))
  const pick = E('pick', {
    n: candidates,
    terrain: terrain ? 'yes' : 'no',
    g,
    stable: stableName ? E('pickStable', { n: stablePolygons, name: stableName }) : E('pickAnywhere'),
  })

  let review, heights
  if (!found) {
    review = E('reviewFirst')
    heights = E('heightsFirst')
  } else if (!found.total) {
    review = E('noneFound')
    heights = E('noneToFill')
  } else {
    review = E('review', { selected: found.selected, total: found.total, control: found.control, check: found.check })
    heights = !found.selected
      ? E('selectToFill')
      : !found.withoutZ
        ? found.selected === 1
          ? E('oneHasHeight')
          : E('allHaveHeight', { n: found.selected })
        : E('someLack', { without: found.withoutZ, selected: found.selected })
  }
  return { area: where, match, pick, review, heights }
}

// Where the reference is searched (useFindGcps.js searchArea).
function searchAreaLine({ source = null, name = '', polygons = 0, footprintImages = 0, gpsImages = 0, poses = 0 }) {
  switch (source) {
    case 'manual':
      return E('area.manual', { n: polygons, name })
    case 'ortho':
      return E('area.ortho')
    case 'footprints':
      return E('area.footprints', { n: footprintImages })
    case 'gps':
      return E('area.gps', { n: gpsImages })
  }
  return poses ? E('area.poses', { n: poses }) : E('area.nothing')
}

// The steps' short facts (≤ SHORT_MAX characters), from the same inputs.
export function findGcpsShorts(s, { found = null } = {}) {
  const S = scoped('findGcps.short')
  const matcher = [...MATCHERS, 'terrain'].includes(s.matcher) ? S(`matcher.${s.matcher}`) : String(s.matcher ?? '')
  let review, heights
  if (!found) {
    review = S('reviewFirst')
    heights = S('heightsFirst')
  } else if (!found.total) {
    review = heights = S('noneFound')
  } else {
    review = S('review', { selected: found.selected, total: found.total })
    heights = !found.selected
      ? S('noneChosen')
      : found.withoutZ
        ? S('someLack', { n: found.withoutZ })
        : S('allHaveHeight')
  }
  return { match: matcher, pick: S('pick', { n: s.candidates || 0 }), review, heights }
}
