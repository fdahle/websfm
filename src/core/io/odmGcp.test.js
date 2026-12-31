// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { looksLikeOdmGcp, parseOdmGcp } from './odmGcp.js'

const marks = (g) => g.observations.map((o) => [o.imageName, o.px, o.py])
const summary = (file) => ({
  crs: file.crs,
  points: file.gcps.map((g) => [g.name, g.role, g.x, g.y, g.z, marks(g)]),
  errors: file.errors.map((e) => [e.line, e.code]),
})
const PROJ = '+proj=utm +zone=17 +datum=WGS84 +units=m +no_defs'

describe('parseOdmGcp', () => {
  it.each([
    {
      case: 'an EPSG line, tabs, point names and a check point',
      text: 'EPSG:32617\n500000.5\t4600000\t12.5\t10.5\t20\ta.jpg\tP1\n500010\t4600010\t13\t30\t40\tb.jpg\tCHK-2\n',
      crs: 'EPSG:32617',
      points: [
        ['P1', 'control', 500000.5, 4600000, 12.5, [['a.jpg', 10.5, 20]]],
        ['CHK-2', 'check', 500010, 4600010, 13, [['b.jpg', 30, 40]]],
      ],
    },
    {
      case: 'a PROJ line, comments, blank lines and no names: one point per place',
      text: `# survey\n\n${PROJ}\n1 2 3 10 20 a.jpg\n  4  5 6 11 21 a.jpg\n# again\n1.0 2.00 3 12 22 b.jpg\n1 2 3 12 22 b.jpg\n`,
      crs: PROJ,
      points: [
        [
          'GCP-1',
          'control',
          1,
          2,
          3,
          [
            ['a.jpg', 10, 20],
            ['b.jpg', 12, 22],
          ],
        ],
        ['GCP-2', 'control', 4, 5, 6, [['a.jpg', 11, 21]]],
      ],
    },
    {
      case: 'a UTM line, south; quoted names and names with spaces',
      text: 'WGS84 UTM 17S\n1 2 3 4 5 "my photo.jpg" "corner post"\n1 2 3 6 7 DJI 0001.JPG\n',
      crs: 'EPSG:32717',
      // The line without a name joins the only named point at its place.
      points: [
        [
          'corner post',
          'control',
          1,
          2,
          3,
          [
            ['my photo.jpg', 4, 5],
            ['DJI 0001.JPG', 6, 7],
          ],
        ],
      ],
    },
    {
      case: 'generated names keep clear of given ones',
      text: 'wgs84 utm 3n\n1 2 3 4 5 a.jpg\n7 8 9 4 5 a.jpg gcp-1\n',
      crs: 'EPSG:32603',
      points: [
        ['GCP-2', 'control', 1, 2, 3, [['a.jpg', 4, 5]]],
        ['gcp-1', 'control', 7, 8, 9, [['a.jpg', 4, 5]]],
      ],
    },
    {
      case: 'bad lines are reported with their numbers',
      text: 'EPSG:32617\n1 2 3 4 a.jpg\n1 2 x 4 5 a.jpg\n1 2 3 4 5 "a.jpg\n1 2 3 4 5 a.jpg P\n9 9 9 4 5 b.jpg P\n',
      crs: 'EPSG:32617',
      points: [['P', 'control', 1, 2, 3, [['a.jpg', 4, 5]]]],
      errors: [
        [2, 'fields'],
        [3, 'number'],
        [4, 'quote'],
        [6, 'conflict'],
      ],
    },
    {
      case: 'an unknown first line: no CRS, the marks are still read',
      text: 'NAD83 zone 17\n1 2 3 4 5 a.jpg P\n',
      crs: null,
      points: [['P', 'control', 1, 2, 3, [['a.jpg', 4, 5]]]],
      errors: [[1, 'projection']],
    },
  ])('reads $case', ({ text, crs, points, errors = [] }) => {
    expect(summary(parseOdmGcp(text))).toEqual({ crs, points, errors })
  })

  it('says which columns after the point name it did not read', () => {
    const file = parseOdmGcp('EPSG:4326\r\n1 2 3 4 5 a.jpg P extra # note\r\n1 2 3 4 6 b.jpg P # note\r\n')
    expect(file.warnings.map((w) => [w.line, w.code])).toEqual([[2, 'extraColumns']])
  })
})

describe('looksLikeOdmGcp', () => {
  it.each([
    ['EPSG:32617\n1 2 3 4 5 a.jpg', 'points.txt', true],
    ['EPSG:4326\na.jpg 11.5 46.1 200', 'geo.txt', false],
    ['name x y z\nA 1 2 3', 'points.txt', false],
    ['bad line\n1 2 3 4 5 a.jpg', 'GCP_list.txt', true],
  ])('%j (%s): %s', (text, name, expected) => {
    expect(looksLikeOdmGcp(text, name)).toBe(expected)
  })
})
