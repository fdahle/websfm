// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import * as effects from './match.js'
import { onlyNewPairsDefault, smallDetection } from './match.js'
import { render } from '../i18n/index.js'
import { MATCH_DEFAULTS } from '../defaults.user.js'
import { MATCH_TUNING } from '../tuning.js'

// The English the dialog shows (each line is a message).
const repairEffect = (...a) => render(effects.repairEffect(...a))
const onlyNewPairsEffect = (...a) => render(effects.onlyNewPairsEffect(...a))
const selectionPairsEffect = (...a) => render(effects.selectionPairsEffect(...a))

describe('repairEffect', () => {
  it('names the pair budget when on, and what happens to the pieces when off', () => {
    expect(repairEffect(MATCH_DEFAULTS)).toContain(`up to ${MATCH_TUNING.bridgePerComponent} pairs`)
    expect(repairEffect(MATCH_DEFAULTS)).toContain(`(${MATCH_TUNING.bridgeMaxPairs} in all)`)
    expect(repairEffect({ ...MATCH_DEFAULTS, repairSplits: false })).toMatch(/^Off: .* stays in pieces/)
  })

  it('says whether pieces still apart are detected again at full size', () => {
    const small = { images: 171, scale: 0.385, nativeMax: 10400 }
    expect(repairEffect(MATCH_DEFAULTS, MATCH_TUNING, small)).toContain(
      'detected again at full size (171 images were detected at 0.39× of up to 10,400 px), with about 65 % as many',
    )
    expect(repairEffect(MATCH_DEFAULTS)).toContain('nothing to detect again')
    expect(repairEffect({ ...MATCH_DEFAULTS, gapRedetect: false }, MATCH_TUNING, small)).toContain(
      'keep the features they were detected with',
    )
  })

  it('names the search for turned photos only for learned features', () => {
    const turn = render({ key: 'matchFeatures.effect.repair.turnOn' }).trim()
    expect(repairEffect(MATCH_DEFAULTS, MATCH_TUNING, undefined, { learned: true })).toContain(turn)
    expect(repairEffect(MATCH_DEFAULTS, MATCH_TUNING, undefined, { lightglue: true })).not.toContain(turn)
    expect(repairEffect(MATCH_DEFAULTS, MATCH_TUNING, undefined, { learned: true, selection: true })).not.toContain(
      turn,
    )
  })

  it('does not promise a detection the run skips: LightGlue or a selection', () => {
    const small = { images: 171, scale: 0.385, nativeMax: 10400 }
    const lg = repairEffect(MATCH_DEFAULTS, MATCH_TUNING, small, { lightglue: true })
    expect(lg).toContain('With LightGlue, pieces still apart keep their features')
    expect(lg).not.toContain('detected again at full size (')
    expect(repairEffect(MATCH_DEFAULTS, MATCH_TUNING, small, { selection: true })).toContain(
      'A run on a selection never detects its images again',
    )
  })

  it('counts the SIFT images detected well under their size', () => {
    const im = (detectScale, detector = 'sift', kpStatus = 'done') => ({
      kpStatus,
      detector,
      detectScale,
      meta: { width: 10400, height: 10200 },
    })
    expect(smallDetection([im(0.385), im(0.4), im(0.39), im(1), im(0.3, 'disk'), im(0.3, 'sift', null)])).toEqual({
      images: 3,
      scale: 0.39,
      nativeMax: 10400,
    })
    expect(smallDetection([im(1)])).toEqual({ images: 0, scale: null, nativeMax: 0 })
  })
})

describe('selectionPairsEffect', () => {
  it('counts the pairs with one of the selected images', () => {
    expect(selectionPairsEffect('exhaustive', { k: 2, n: 10 })).toBe(
      '2 selected images with every other image: 17 pairs.',
    )
    expect(selectionPairsEffect('preselect', { k: 2, n: 10 })).toMatch(/preselection chooses, those with one of them/)
    expect(selectionPairsEffect('retrieval', { k: 2, n: 10 })).toMatch(/image similarity chooses/)
    expect(selectionPairsEffect('sequential', { k: 2, n: 10 })).toMatch(/capture order chooses/)
    expect(selectionPairsEffect('exhaustive', { k: 0, n: 10 })).toMatch(/^None of the selected images/)
  })
})

describe('Match only new pairs', () => {
  it('starts on only when matched pairs exist and some images are in none of them', () => {
    expect(onlyNewPairsDefault({ matchedPairs: 120, unpairedImages: 8 })).toBe(true)
    expect(onlyNewPairsDefault({ matchedPairs: 120, unpairedImages: 0 })).toBe(false)
    expect(onlyNewPairsDefault({ matchedPairs: 0, unpairedImages: 30 })).toBe(false)
  })
  it('says which pairs keep their result', () => {
    const p = { matchedPairs: 120, unpairedImages: 8 }
    expect(onlyNewPairsEffect({ onlyNewPairs: true }, p)).toBe(
      'The 120 pairs already matched keep their result; only the others are matched (8 images in no pair yet).',
    )
    expect(onlyNewPairsEffect({ onlyNewPairs: false }, p)).toMatch(/^The 120 pairs already matched are matched again/)
    expect(onlyNewPairsEffect({ onlyNewPairs: true }, { matchedPairs: 0 })).toBe('')
  })
})

describe('in German', () => {
  it('words the repair line and the pair counts from the German catalogue', () => {
    const small = { images: 171, scale: 0.385, nativeMax: 10400 }
    expect(render(effects.repairEffect(MATCH_DEFAULTS, MATCH_TUNING, small), 'de')).toContain(
      '(171 Bilder wurden mit 0,39× von bis zu 10.400 px detektiert)',
    )
    expect(render(effects.selectionPairsEffect('exhaustive', { k: 1, n: 10 }), 'de')).toBe(
      '1 ausgewähltes Bild mit jedem anderen Bild: 9 Paare.',
    )
  })
})

describe('FlexGlue effects', () => {
  const T = { ...MATCH_TUNING, fgSecondsFull: 1, fgSecondsFast: 0.5, fgMaxKeypoints: 4096 }
  const full = { ...MATCH_DEFAULTS, fgDepth: 'full' },
    fast = { ...MATCH_DEFAULTS, fgDepth: 'fast' }
  it('estimates the time from the pairs and the depth', () => {
    expect(effects.flexGlueTime(full, 30, T)).toEqual({ unit: 'less', v: 0 })
    expect(effects.flexGlueTime(full, 600, T)).toEqual({ unit: 'min', v: 10 })
    expect(effects.flexGlueTime(fast, 600, T)).toEqual({ unit: 'min', v: 5 })
    // From an hour and a half, in hours with one decimal.
    expect(effects.flexGlueTime(full, 9000, T)).toEqual({ unit: 'h', v: 2.5 })
  })
  it('says the depth, the keypoints and the time in the long line', () => {
    const line = render(effects.flexGlueEffect(full, 600, T))
    expect(line).toContain('Full, 9 layers')
    expect(line).toContain('4,096 keypoints')
    expect(line).toContain('about 10 min')
    expect(render(effects.flexGlueEffect(fast, 9000, T))).toContain('Fast, 5 layers')
    expect(render(effects.flexGlueEffect(fast, 9000, T))).toContain('about 75 min')
    expect(render(effects.flexGlueEffect(fast, 12000, T))).toContain('about 1.7 h')
  })
  it('leaves the time out where the pairs are not known', () => {
    expect(render(effects.flexGlueEffect(full, null, T))).not.toMatch(/min|about/)
    expect(render(effects.flexGlueShort(full, null, T))).toBe('FlexGlue · Full')
  })
  it('keeps the short fact short', () => {
    const short = render(effects.flexGlueShort(fast, 123456, T))
    expect(short).toBe('FlexGlue · Fast · ~17.1 h')
    expect(short.length).toBeLessThanOrEqual(40)
  })
})
