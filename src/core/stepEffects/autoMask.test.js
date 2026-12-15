import { describe, it, expect } from 'vitest'
import {
  autoMaskEffects as effects,
  autoMaskShorts as shorts,
  autoMaskDoesSomething,
  contentRules,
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
    expect(autoMaskEffects(base, { photos: 4 }).existing).toBe('None of these photos has a mask yet.')
    expect(autoMaskEffects({ ...base, existing: 'replace' }, { photos: 4, masked: 3 }).existing).toMatch(
      /^Replace: .* the 3 photos that have one/,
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

describe('autoMaskShorts', () => {
  it('states the method and its numbers', () => {
    expect(autoMaskShorts({ ...base, edges: 'strip' })).toEqual({
      edges: '40 px strip',
      text: 'off',
      colour: 'off',
      flat: 'off',
      existing: 'merge',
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
