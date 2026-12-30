// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Detect Fiducials does (FiducialDetectModal.vue): search the
// expected slots around the film frame, match the template, then store the marks
// (useImagesStore.detectFiducialsForSensor). Generic marks are detected automatically
// (core/sfm/fiducialAuto.js, fiducialFlight.js): Tolerance and Polarity don't apply.
// Each line is a message (core/i18n); its words are in core/i18n/<lang>/fiducialDetect.js.
import { msg } from '../i18n/msg.js'

const WHERE = { 'corners': 'corners', 'sides': 'sides', 'corners+sides': 'both' }
const where = (s) => WHERE[s.positions] ?? 'corners'
const isGeneric = (s) => (s.family ?? 'generic') === 'generic'
const POLARITY = { auto: 'auto', dark: 'dark', light: 'light' }
const storeKey = (s) => `${s.overwrite ? 'replace' : 'keep'}${s.generateMasks ? 'Mask' : ''}`

// project: { images (searched) }
export function fiducialDetectEffects(s, { images = 0 } = {}) {
  const at = msg(`fiducialDetect.effect.where.${where(s)}`)
  const search = !images
    ? msg('fiducialDetect.noImages')
    : isGeneric(s)
      ? msg('fiducialDetect.effect.search.generic', { images, where: at })
      : msg('fiducialDetect.effect.search.other', { images, where: at, tolerance: Math.round(s.tolerance * 100) })
  const match =
    s.family === 'frame'
      ? msg('fiducialDetect.effect.match.frame')
      : isGeneric(s)
        ? msg('fiducialDetect.effect.match.generic')
        : msg(`fiducialDetect.effect.match.${POLARITY[s.polarity] ?? 'auto'}`)
  const store = msg(`fiducialDetect.effect.store.${storeKey(s)}`)
  return { search, match, store }
}

// The steps' short facts for Detect Fiducials' step chain (≤ SHORT_MAX characters).
export function fiducialDetectShorts(s, { images = 0 } = {}) {
  return {
    search: !images
      ? msg('fiducialDetect.short.noImages')
      : msg('fiducialDetect.short.search', { images, where: msg(`fiducialDetect.short.where.${where(s)}`) }),
    match: msg(
      `fiducialDetect.short.match.${s.family === 'frame' ? 'frame' : isGeneric(s) ? 'generic' : (POLARITY[s.polarity] ?? 'auto')}`,
    ),
    store: msg(`fiducialDetect.short.store.${storeKey(s)}`),
  }
}
