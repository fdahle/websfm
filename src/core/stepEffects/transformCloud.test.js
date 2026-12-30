// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { transformCloudEffects as effects } from './transformCloud.js'
import { renderAll } from '../i18n/index.js'
import { msg } from '../i18n/msg.js'
import { parseMatrixText } from '../products/rigidTransform.js'

const transformCloudEffects = (p, o) => renderAll(effects(p, o))
const ID = { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, scale: 1, pivot: 'centre' }

describe('transformCloudEffects', () => {
  it('says when nothing changes', () => {
    const e = transformCloudEffects(ID)
    expect(e.rotate).toMatch(/^No rotation and scale 1/)
    expect(e.move).toBe('Not moved.')
  })
  it('words the rotation, scale, pivot and move', () => {
    const e = transformCloudEffects({ ...ID, rz: 90, scale: 2, pivot: 'origin', tx: 5 })
    expect(e.rotate).toBe('Rotated 0°, 0°, 90° about X, then Y, then Z and scaled 2×, about the coordinate origin.')
    expect(e.move).toBe('Moved by 5, 0, 0 along X, Y, Z.')
    expect(transformCloudEffects({ ...ID, rx: 10 }).rotate).toBe(
      'Rotated 10°, 0°, 0° about X, then Y, then Z, about the cloud’s centre.',
    )
    expect(transformCloudEffects({ ...ID, scale: 0.5 }).rotate).toBe(
      'Not rotated, scaled 0.5×, about the cloud’s centre.',
    )
  })
  it('keeps the digits of a survey-sized move', () => {
    expect(transformCloudEffects({ ...ID, tx: 512345.125, ty: -0.000125 }).move).toBe(
      'Moved by 512,345.125, -0.000125, 0 along X, Y, Z.',
    )
  })
  it('passes on the matrix check', () => {
    const bad = msg('transformCloud.matrixError.count', { n: 15 })
    expect(transformCloudEffects(ID, { mode: 'matrix', parsed: { error: bad } }).matrix).toBe(
      'Not applied yet: Expected 16 numbers (4×4) or 12 numbers (3×4), found 15.',
    )
    expect(transformCloudEffects(ID, { mode: 'matrix', parsed: {} }).matrix).toMatch(/as given/)
  })
  it('words why a pasted matrix cannot be used', () => {
    const reason = (text) => {
      try {
        parseMatrixText(text)
      } catch (err) {
        return renderAll({ m: err.msg }).m
      }
      return null
    }
    expect(reason('1 0 0 0  0 1 0 0  0 0 1 0  0 0 0')).toMatch(/found 15/)
    expect(reason('1 0 0 0  0 1 x 0  0 0 1 0')).toBe('Could not read “x” as a number.')
    expect(reason('1 0 0 0  0 1 0 0  0 0 0 0')).toMatch(/singular/)
    expect(reason('1 0 0 0  0 1 0 0  0 0 1 0  0.1 0 0 1')).toMatch(/perspective/)
    expect(reason('1 0 0 0  0 1 0 0  0 0 1 0  0 0 0 0')).toMatch(/bottom-right/)
    expect(reason('2 0 0 1  0 2 0 0  0 0 2 0')).toBeNull()
  })
})
