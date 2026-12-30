// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  autoMaskEffects as effects,
  autoMaskShorts as shorts,
  autoMaskDoesSomething,
  contentRules,
  maskFileEffects,
  maskFileShorts,
  objectStepInactive,
} from './autoMask.js'
import { renderAll } from '../i18n/index.js'
import { AUTO_MASK_DEFAULTS as D } from '../defaults.user.js'

// In English, as the dialog shows them.
const autoMaskEffects = (s, project) => renderAll(effects(s, project))
const autoMaskShorts = (s) => renderAll(shorts(s))
const sides = (top, right = top, bottom = top, left = top) => ({ top, right, bottom, left })
const base = { ...D, sides: sides(D.border) }

describe('autoMaskEffects', () => {
  it('words a strip, even or per side, and the film frame', () => {
    expect(autoMaskEffects({ ...base, edges: 'strip' }, { photos: 12 }).edges).toBe(
      'A strip of 40 px along every edge of 12 photos.',
    )
    expect(autoMaskEffects({ ...base, edges: 'strip', sides: sides(10, 0, 300, 0) }, { photos: 1 }).edges).toBe(
      'A strip along the edges of 1 photo: top 10, right 0, bottom 300, left 0 px.',
    )
    expect(autoMaskEffects({ ...base, edges: 'strip', sides: sides(0) }, { photos: 3 }).edges).toMatch(/^All sides/)
    expect(autoMaskEffects({ ...base, edges: 'frame' }, { photos: 84 }).edges).toMatch(
      /^Finds where the photograph begins on each of 84 scans.*0\.5 % of the long side inside/,
    )
    expect(autoMaskEffects({ ...base, edges: 'off' }).edges).toMatch(/^Off/)
  })

  it('says how much text is still to read, and what recurs', () => {
    const e = autoMaskEffects({ ...base, edges: 'off', text: true }, { photos: 20, unread: 5 })
    expect(e.text).toMatch(/^Reads the text on 20 photos \(5 to read with PaddleOCR/)
    expect(e.text).toMatch(/20 px around it, and the text a sensor prints/)
    const read = autoMaskEffects({ ...base, text: true, textRecurring: false }, { photos: 20, unread: 0 })
    expect(read.text).toMatch(/\(all read before\)/)
    expect(read.text).not.toMatch(/sensor/)
    expect(autoMaskEffects({ ...base, text: false }).text).toMatch(/^Off/)
  })

  it('names the photos of unknown size it skips, and the masks it meets', () => {
    expect(autoMaskEffects({ ...base, edges: 'frame' }, { photos: 4, unsized: 2 }).edges).toMatch(
      /2 photos of unknown size are skipped\.$/,
    )
    expect(autoMaskEffects(base, { photos: 4 }).existing).toBe(
      'None of these photos has a mask from rules or files yet.',
    )
    expect(autoMaskEffects({ ...base, existing: 'replace' }, { photos: 4, masked: 3 }).existing).toMatch(
      /^Replace: .* of the 3 photos that have them\.$/,
    )
    // The painting by hand stays whichever way the rules meet the earlier ones.
    expect(autoMaskEffects({ ...base, existing: 'replace' }, { photos: 4, masked: 3, painted: 2 }).existing).toMatch(
      /The painting by hand on 2 photos stays on top\.$/,
    )
  })
})

describe('the colour key and the flat areas', () => {
  it('words each colour mode with its tolerance, where it masks and the growth', () => {
    const dark = autoMaskEffects({ ...base, colour: 'dark' }, { photos: 5 }).colour
    expect(dark).toBe(
      "Masks the near-black pixels of 5 photos, those darker than 15 % of white, where such an area touches the photo's edge, grown by 10 px.",
    )
    expect(autoMaskEffects({ ...base, colour: 'bright', colourEdge: false }, { photos: 1 }).colour).toMatch(
      /^Masks the near-white pixels of 1 photo, .* anywhere in the photo/,
    )
    expect(autoMaskEffects({ ...base, colour: 'pick', colourPick: '#00c800' }, { photos: 2 }).colour).toMatch(
      /within 15 % of #00C800 in each of red, green and blue/,
    )
    expect(autoMaskEffects(base).colour).toMatch(/^Off/)
  })

  it('words the flat areas with the threshold and the size they are judged at', () => {
    expect(autoMaskEffects({ ...base, flat: true }, { photos: 3 }).flat).toMatch(
      /^Masks the areas without texture on 3 photos .* less than 2 grey levels on average, judged at 2,048 px/,
    )
    expect(autoMaskEffects(base).flat).toMatch(/^Off/)
  })

  it('gives the run the rules that are on, and counts them as something to mask', () => {
    expect(contentRules(base)).toEqual({ colour: null, flat: null })
    expect(contentRules({ ...base, colour: 'dark', flat: true })).toEqual({
      colour: { mode: 'dark', colour: '#ffffff', tolerance: 15, edgeOnly: true, grow: 10 },
      flat: { threshold: 2, edgeOnly: true, grow: 10 },
    })
    expect(autoMaskDoesSomething({ ...base, edges: 'off', text: false })).toBe(false)
    expect(autoMaskDoesSomething({ ...base, edges: 'off', colour: 'bright' })).toBe(true)
    expect(autoMaskDoesSomething({ ...base, edges: 'off', flat: true })).toBe(true)
  })

  it('states them briefly', () => {
    const s = autoMaskShorts({ ...base, colour: 'pick', colourPick: '#ff0000', flat: true, flatEdge: false })
    expect(s.colour).toBe('#FF0000 · 15 % · edge')
    expect(s.flat).toBe('below 2')
  })
})

describe('the object', () => {
  it('words the centre and the cameras with the margin, and the photos with a camera', () => {
    expect(autoMaskEffects({ ...base, object: 'centre' }, { photos: 40 }).object).toMatch(
      /^Finds the object at the centre of each of 40 photos .* 20 px around the object kept/,
    )
    const m = autoMaskEffects({ ...base, object: 'model', objectMargin: 35 }, { photos: 40, posed: 37, point: true })
    expect(m.object).toMatch(/^Finds the object the cameras of the sparse model look at on 37 of 40 photos/)
    expect(m.object).toMatch(/35 px around the object kept/)
    // A camera for a photo outside those chosen does not count.
    expect(autoMaskEffects({ ...base, object: 'model' }, { photos: 5, posed: 9, point: true }).object).toMatch(
      /on 5 of 5 photos/,
    )
    expect(autoMaskEffects({ ...base, object: 'off' }).object).toMatch(/^Off/)
  })

  it('says why the cameras give no object, and dims the step', () => {
    const s = { ...base, object: 'model' }
    expect(autoMaskEffects(s, { photos: 5, posed: 5, point: false }).object).toMatch(/do not look at one object/)
    expect(objectStepInactive(s, { point: false })).toBe(true)
    expect(objectStepInactive(s, { point: true })).toBe(false)
    expect(objectStepInactive({ ...base, object: 'centre' })).toBe(false)
    expect(objectStepInactive({ ...base, object: 'off' }, { point: true })).toBe(true)
  })

  it('is something to mask, and states it briefly', () => {
    expect(autoMaskDoesSomething({ ...base, object: 'centre' })).toBe(true)
    expect(autoMaskDoesSomething({ ...base, object: 'model' })).toBe(true)
    expect(autoMaskDoesSomething({ ...base, object: 'off' })).toBe(false)
    expect(autoMaskShorts({ ...base, object: 'centre' }).object).toBe('centre · 20 px')
    expect(autoMaskShorts({ ...base, object: 'model', objectMargin: 5 }).object).toBe('cameras · 5 px')
    expect(autoMaskShorts({ ...base, object: 'off' }).object).toBe('off')
  })
})

describe('autoMaskShorts', () => {
  it('states the method and its numbers', () => {
    expect(autoMaskShorts({ ...base, edges: 'strip' })).toEqual({
      edges: '40 px strip',
      text: 'off',
      colour: 'off',
      flat: 'off',
      object: 'off',
      existing: 'add',
    })
    expect(autoMaskShorts({ ...base, edges: 'strip', sides: sides(1, 2, 3, 4) }).edges).toBe('strip 1/2/3/4 px')
    expect(autoMaskShorts({ ...base, edges: 'frame', text: true }).edges).toBe('film frame · 0.5 %')
    expect(autoMaskShorts({ ...base, edges: 'off', text: true }).text).toBe('20 px · recurring')
  })
})

describe('autoMaskDoesSomething', () => {
  it('is false only when neither edges nor text mask anything', () => {
    expect(autoMaskDoesSomething({ ...base, edges: 'off', text: false })).toBe(false)
    expect(autoMaskDoesSomething({ ...base, edges: 'strip', sides: sides(0), text: false })).toBe(false)
    expect(autoMaskDoesSomething({ ...base, edges: 'strip' })).toBe(true)
    expect(autoMaskDoesSomething({ ...base, edges: 'frame' })).toBe(true)
    expect(autoMaskDoesSomething({ ...base, edges: 'off', text: true })).toBe(true)
  })
})

describe('the Files step', () => {
  const files = (o) => renderAll(maskFileEffects(o))
  const plan = (pairs, extra = {}) => ({
    pairs: Array.from({ length: pairs }, (_, i) => ({ index: i, imageId: i })),
    unmatched: [],
    duplicates: [],
    skipped: [],
    imagesWithout: 0,
    ...extra,
  })

  it('asks for files before any are chosen', () => {
    expect(files({ photos: 12 }).files).toMatch(/^Choose one mask file for all 12 photos, or/)
  })

  it('words one file for every photo, and files paired by name with what did not pair', () => {
    expect(files({ plan: plan(12), pairing: 'all', fileName: 'mask.png', photos: 12 }).files).toBe(
      '"mask.png" on all 12 photos, scaled to each.',
    )
    expect(
      files({ plan: plan(9, { imagesWithout: 3, unmatched: ['x.png', 'y.png'] }), pairing: 'name', photos: 12 }).files,
    ).toBe('9 of 12 photos paired with a file by name; 3 photos without a file; 2 files matched no photo.')
  })

  it('keeps its short facts short', () => {
    const s = renderAll(maskFileShorts({ plan: plan(9), pairing: 'name', photos: 12 }))
    expect(s.files).toBe('9 of 12 paired')
    expect(renderAll(maskFileShorts({})).files).toBe('no file chosen')
    expect(renderAll(maskFileShorts({ plan: plan(4), pairing: 'all' })).files).toBe('one file · 4 photos')
  })
})
