// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, watch } from 'vue'
import { loadPlaces, nearestPlace, placeMessage } from '../core/places.js'
import { uiLocale } from './useI18n.js'

// The words for where a position is ("Near Delft, Netherlands", core/places.js), with the
// country named in the UI's language by the browser (Intl.DisplayNames). `where` is a
// getter of [lon, lat] or null; the result is a ref of a message, or null while the table
// loads, when it cannot, or far from any town.
export function countryName(cc, locale = uiLocale()) {
  if (!cc) return ''
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(cc) ?? cc
  } catch {
    return cc
  }
}

export async function placeAt(lonLat) {
  if (!lonLat) return null
  try {
    const hit = nearestPlace(await loadPlaces(), lonLat[0], lonLat[1])
    return hit ? placeMessage(hit, countryName(hit.cc)) : null
  } catch {
    return null
  }
}

export function usePlaceName(where) {
  const place = ref(null)
  let asked = 0
  watch(
    [where, uiLocale],
    async ([lonLat]) => {
      const mine = ++asked
      const m = await placeAt(lonLat)
      if (mine === asked) place.value = m
    },
    { immediate: true },
  )
  return place
}
