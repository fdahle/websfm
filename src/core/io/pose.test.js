// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { guessMapping, buildPoses, guessPoseCrs, normalizePoseHeader } from './pose.js'

describe('guessMapping', () => {
  it('maps standard pose headers', () => {
    const m = guessMapping(['image', 'x', 'y', 'z', 'omega', 'phi', 'kappa'], 7, true)
    expect(m).toMatchObject({
      image: 0,
      x: 1,
      y: 2,
      z: 3,
      omega: 4,
      phi: 5,
      kappa: 6,
    })
  })

  it('maps roll/pitch/yaw as gimbal angles, never as omega/phi/kappa', () => {
    const m = guessMapping(['file', 'e', 'n', 'h', 'roll', 'pitch', 'yaw'], 7, true)
    expect(m).toMatchObject({ image: 0, x: 1, y: 2, z: 3, roll: 4, pitch: 5, yaw: 6 })
    expect(m.omega).toBeNull()
    expect(m.kappa).toBeNull()
  })

  it('turns gimbal yaw/pitch/roll into omega/phi/kappa as the EXIF path does', () => {
    const m = guessMapping(['file', 'e', 'n', 'h', 'roll', 'pitch', 'yaw'], 7, true)
    // Nadir, top of the photo to the east: kappa −90, phi 0 (not phi −90, kappa 90).
    const { poses, yprLeftOut } = buildPoses([['a.jpg', '1', '2', '3', '0', '-90', '90']], m)
    expect(yprLeftOut).toBe(false)
    expect(poses[0].omega).toBeCloseTo(0, 6)
    expect(poses[0].phi).toBeCloseTo(0, 6)
    expect(poses[0].kappa).toBeCloseTo(-90, 6)
  })

  it('leaves out yaw/pitch/roll whose pitch is near 0 (not a gimbal pitch)', () => {
    const m = guessMapping(['file', 'e', 'n', 'h', 'roll', 'pitch', 'yaw'], 7, true)
    const rows = [
      ['a.jpg', '1', '2', '3', '1.2', '-2.3', '85'],
      ['b.jpg', '1', '2', '3', '0.4', '1.1', '86'],
    ]
    const { poses, yprLeftOut } = buildPoses(rows, m)
    expect(yprLeftOut).toBe(true)
    expect(poses.every((p) => p.omega == null && p.phi == null && p.kappa == null)).toBe(true)
  })

  it('maps accuracy columns', () => {
    const m = guessMapping(
      [
        'image',
        'x',
        'y',
        'z',
        'omega',
        'phi',
        'kappa',
        'accuracy',
        'angacc',
        'sigma_x',
        'accuracy_y',
        'acc_z',
        'sigma_omega',
        'pitch_accuracy',
        'acc_kappa',
      ],
      15,
      true,
    )
    expect(m).toMatchObject({
      accXYZ: 7,
      accAngle: 8,
      accuracyX: 9,
      accuracyY: 10,
      accuracyZ: 11,
      accuracyOmega: 12,
      accuracyPhi: 13,
      accuracyKappa: 14,
    })
  })

  it('reads a GeoScan / Agisoft camera file header, accuracies included', () => {
    // Agisoft's PUTI sample (Metadata/Cameras_WGS84.txt), as written: a leading '#',
    // datum prefixes, units in parentheses, a horizontal σ that is no axis of its own.
    const head = [
      '# file',
      ' WGS84_lat',
      ' WGS84_lon',
      ' WGS84_H',
      ' roll',
      ' pitch',
      ' yaw',
      ' time',
      'Std Dev n (m)',
      'Std Dev e (m)',
      'Std Dev u (m)',
      'Std Dev Hz (m)',
    ]
    const m = guessMapping(head, head.length, true)
    expect(m).toMatchObject({ image: 0, x: 2, y: 1, z: 3, accuracyX: 9, accuracyY: 8, accuracyZ: 10 })
    expect(m.accXYZ).toBeNull()
    expect(guessPoseCrs(head, m)).toBe('EPSG:4326')
  })

  it('normalises header cells before matching', () => {
    expect(normalizePoseHeader('# file')).toBe('file')
    expect(normalizePoseHeader('Std Dev e (m)')).toBe('Std_Dev_e')
    expect(normalizePoseHeader('WGS84_lon')).toBe('lon')
    expect(normalizePoseHeader('Z [m]')).toBe('Z')
    expect(normalizePoseHeader('  easting ')).toBe('easting')
  })

  it('falls back to positional columns without a header', () => {
    const m = guessMapping([], 7, false)
    expect(m).toMatchObject({
      image: 0,
      x: 1,
      y: 2,
      z: 3,
      omega: 4,
      phi: 5,
      kappa: 6,
    })
    // Accuracy columns are never guessed positionally.
    expect(m.accXYZ).toBeNull()
    expect(m.accAngle).toBeNull()
  })

  it('stops positional fallback at columnCount', () => {
    const m = guessMapping([], 4, false)
    expect(m).toMatchObject({ image: 0, x: 1, y: 2, z: 3, omega: null })
  })
})

describe('buildPoses', () => {
  const mapping = {
    image: 0,
    x: 1,
    y: 2,
    z: 3,
    omega: 4,
    phi: 5,
    kappa: 6,
    accuracyX: null,
    accuracyY: null,
    accuracyZ: null,
    accXYZ: null,
    accuracyOmega: null,
    accuracyPhi: null,
    accuracyKappa: null,
    accAngle: null,
  }

  it('builds numeric poses from valid rows', () => {
    const { poses, skipped } = buildPoses([['img1', '1', '2', '3', '10', '20', '30']], mapping)
    expect(skipped).toBe(0)
    expect(poses[0]).toMatchObject({
      imageName: 'img1',
      x: 1,
      y: 2,
      z: 3,
      omega: 10,
      phi: 20,
      kappa: 30,
    })
  })

  it('skips rows without an image name', () => {
    const { poses, skipped } = buildPoses([['', '1', '2', '3', '0', '0', '0']], mapping)
    expect(poses).toHaveLength(0)
    expect(skipped).toBe(1)
  })

  it('skips rows without a valid X/Y position', () => {
    const { poses, skipped } = buildPoses([['img', 'oops', '2', '3', '0', '0', '0']], mapping)
    expect(poses).toHaveLength(0)
    expect(skipped).toBe(1)
  })

  it('leaves missing angle columns null', () => {
    const noAngles = { ...mapping, omega: null, phi: null, kappa: null }
    const { poses } = buildPoses([['img', '1', '2', '3']], noAngles)
    expect(poses[0]).toMatchObject({
      imageName: 'img',
      x: 1,
      y: 2,
      z: 3,
      omega: null,
      phi: null,
      kappa: null,
    })
  })

  it('lets a later row override an earlier one with the same image name', () => {
    const { poses } = buildPoses(
      [
        ['img', '1', '1', '1', '0', '0', '0'],
        ['img', '9', '9', '9', '1', '2', '3'],
      ],
      mapping,
    )
    expect(poses).toHaveLength(1)
    expect(poses[0]).toMatchObject({ x: 9, y: 9, z: 9, omega: 1 })
  })

  it('passes accuracy columns through when mapped', () => {
    const withAcc = {
      ...mapping,
      accXYZ: 7,
      accAngle: 8,
      accuracyX: 9,
      accuracyY: 10,
      accuracyZ: 11,
      accuracyOmega: 12,
      accuracyPhi: 13,
      accuracyKappa: 14,
    }
    const { poses } = buildPoses(
      [['img', '1', '2', '3', '0', '0', '0', '0.05', '0.5', '0.01', '0.02', '0.03', '0.1', '0.2', '0.3']],
      withAcc,
    )
    expect(poses[0]).toMatchObject({
      accXYZ: 0.05,
      accAngle: 0.5,
      accuracyX: 0.01,
      accuracyY: 0.02,
      accuracyZ: 0.03,
      accuracyOmega: 0.1,
      accuracyPhi: 0.2,
      accuracyKappa: 0.3,
    })
  })
})

describe('guessPoseCrs', () => {
  it('reads lon/lat position columns as WGS 84', () => {
    const header = ['image_file_name', 'lon', 'lat', 'alt', 'x_map', 'y_map']
    const m = guessMapping(header, header.length, true)
    expect(m).toMatchObject({ image: 0, x: 1, y: 2, z: 3 })
    // x_map / y_map are not recognised and, with a header, not guessed as angles.
    expect(m).toMatchObject({ omega: null, phi: null, kappa: null })
    expect(guessPoseCrs(header, m)).toBe('EPSG:4326')
  })
  it('says nothing for projected or generic columns', () => {
    const header = ['image', 'x', 'y', 'z']
    expect(guessPoseCrs(header, guessMapping(header, 4, true))).toBeNull()
  })
})
