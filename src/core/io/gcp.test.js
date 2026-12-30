// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { detectFileKind } from './importKind.js'
import {
  sniffDelimiter,
  splitRow,
  parseRows,
  guessMapping,
  guessGcpCrs,
  buildGcps,
  hasGcpElevation,
  normalizeGcpRole,
  isGroundControl,
  cellNumber,
} from './gcp.js'

describe('hasGcpElevation', () => {
  it('distinguishes a real zero elevation from a missing value', () => {
    expect(hasGcpElevation({ z: 0 })).toBe(true)
    expect(hasGcpElevation({ z: null })).toBe(false)
    expect(hasGcpElevation({})).toBe(false)
  })
})

describe('normalizeGcpRole', () => {
  it('recognises checkpoint aliases and defaults everything else to control', () => {
    expect(normalizeGcpRole('Check Point')).toBe('check')
    expect(normalizeGcpRole('validation')).toBe('check')
    expect(normalizeGcpRole('GCP')).toBe('control')
    expect(normalizeGcpRole(null)).toBe('control')
    // A marker MUST round-trip: collapsing it to 'control' would reload a
    // scale-bar endpoint from disk as ground control at whatever coordinates
    // the table happens to hold (D4).
    expect(normalizeGcpRole('marker')).toBe('marker')
    expect(normalizeGcpRole('Scale Bar')).toBe('marker')
    expect(normalizeGcpRole('scale_marker')).toBe('marker')
  })
})

describe('sniffDelimiter', () => {
  it('detects comma-separated data', () => {
    expect(sniffDelimiter('a,b,c\n1,2,3')).toBe('comma')
  })

  it('detects semicolons', () => {
    expect(sniffDelimiter('a;b;c;d')).toBe('semicolon')
  })

  it('detects tabs', () => {
    expect(sniffDelimiter('a\tb\tc')).toBe('tab')
  })

  it('detects whitespace-separated data', () => {
    expect(sniffDelimiter('a b c d e')).toBe('space')
  })

  it('picks the delimiter yielding the most columns on the first content line', () => {
    // Commas split into 4 columns, semicolons into 2 → comma wins.
    expect(sniffDelimiter('a,b,c,d;e')).toBe('comma')
  })

  it('skips comment and blank lines when sniffing', () => {
    expect(sniffDelimiter('# header comment\n\nx;y;z')).toBe('semicolon')
  })

  it('defaults to comma on empty input', () => {
    expect(sniffDelimiter('')).toBe('comma')
    expect(sniffDelimiter('# only a comment')).toBe('comma')
  })

  it('reads a comma file whose header names hold spaces as comma-separated', () => {
    // The header alone splits into more cells at the spaces; the data rows decide.
    expect(sniffDelimiter('Point ID, Easting, Northing, Elevation\nP1, 512345.12, 5000000.5, 312.4\nP2, 1, 2, 3')).toBe(
      'comma',
    )
  })

  it('takes the semicolon of a file with decimal commas', () => {
    expect(sniffDelimiter('name;x;y;z\nP1;512345,12;5000000,50;312,40\nP2;512346,1;5000001,2;313,3')).toBe('semicolon')
  })

  it('takes the tab of a file whose cells hold spaces', () => {
    const text = 'IMG_1.JPG\t59.8\t31.4\t2019.08.06 09:26:06\nIMG_2.JPG\t59.9\t31.5\t2019.08.06 09:26:07'
    expect(sniffDelimiter(text)).toBe('tab')
  })
})

describe('cellNumber', () => {
  it('reads a decimal point and a decimal comma', () => {
    expect(cellNumber('512345.12')).toBe(512345.12)
    expect(cellNumber('512345,12')).toBe(512345.12)
    expect(cellNumber(' -0,5 ')).toBe(-0.5)
    expect(cellNumber('1,5e3')).toBe(1500)
  })

  it('reads blank and non-numeric cells as NaN, not 0', () => {
    expect(cellNumber('')).toBeNaN()
    expect(cellNumber('   ')).toBeNaN()
    expect(cellNumber(null)).toBeNaN()
    expect(cellNumber('1,234,567')).toBeNaN()
    expect(cellNumber('abc')).toBeNaN()
    expect(cellNumber('0')).toBe(0)
  })
})

describe('parseRows', () => {
  it('splits a header + data rows into a rectangular grid of trimmed cells', () => {
    const rows = parseRows('name, x, y\nA, 1, 2\nB, 3, 4', 'comma')
    expect(rows).toEqual([
      ['name', 'x', 'y'],
      ['A', '1', '2'],
      ['B', '3', '4'],
    ])
  })

  it('drops blank lines and trailing newlines', () => {
    const rows = parseRows('A,1\n\nB,2\n', 'comma')
    expect(rows).toEqual([
      ['A', '1'],
      ['B', '2'],
    ])
  })

  it('drops #-comment lines', () => {
    const rows = parseRows('# a comment\nA,1\n   # indented comment\nB,2', 'comma')
    expect(rows).toEqual([
      ['A', '1'],
      ['B', '2'],
    ])
  })

  it('collapses runs of whitespace for the space delimiter', () => {
    expect(parseRows('A    1   2', 'space')).toEqual([['A', '1', '2']])
  })

  it('keeps a # header right above the data (Agisoft / GeoScan camera file)', () => {
    // As Agisoft writes it: tabs, CRLF, a trailing tab on the header and blank cells after the data.
    const text =
      '# file\t WGS84_lat\t WGS84_lon\t WGS84_H\t\r\n' +
      'f001.JPG\t59.84507804\t31.46683755\t225.157\t \t \r\n' +
      'f002.JPG\t59.84484605\t31.46683651\t224.29\t \t \r\n'
    const rows = parseRows(text, sniffDelimiter(text))
    expect(rows[0].slice(0, 4)).toEqual(['file', 'WGS84_lat', 'WGS84_lon', 'WGS84_H'])
    expect(rows[1][0]).toBe('f001.JPG')
    expect(rows).toHaveLength(3)
  })

  it('keeps a #Label header under a comment line (Metashape reference CSV)', () => {
    const text =
      '# CoordinateSystem: WGS 84 (EPSG::4326)\n#Label,X/Easting,Y/Northing,Z/Altitude\npoint 1,31.4,59.8,225.1'
    expect(parseRows(text, sniffDelimiter(text))).toEqual([
      ['Label', 'X/Easting', 'Y/Northing', 'Z/Altitude'],
      ['point 1', '31.4', '59.8', '225.1'],
    ])
  })

  it('drops a comment that is no header: other cell count, or above a header row', () => {
    expect(parseRows('# exported 2026\nA,1,2,3\nB,4,5,6', 'comma')).toEqual([
      ['A', '1', '2', '3'],
      ['B', '4', '5', '6'],
    ])
    expect(parseRows('# name,x\nname,x\nA,1', 'comma')).toEqual([
      ['name', 'x'],
      ['A', '1'],
    ])
  })
})

describe('guessMapping', () => {
  it('maps header names to roles case-insensitively', () => {
    const m = guessMapping(['Name', 'X', 'Y', 'Z'], 4, true)
    expect(m).toMatchObject({ name: 0, x: 1, y: 2, z: 3 })
  })

  it('recognises geographic aliases', () => {
    const m = guessMapping(['label', 'lon', 'lat', 'height'], 4, true)
    expect(m).toMatchObject({ name: 0, x: 1, y: 2, z: 3 })
  })

  it('recognises common per-axis accuracy headers', () => {
    const m = guessMapping(['name', 'x', 'y', 'z', 'sigma_x', 'accY', 'accuracyZ'], 7, true)
    expect(m).toMatchObject({ accuracyX: 4, accuracyY: 5, accuracyZ: 6 })
  })

  it('maps image observation columns only from the header', () => {
    const m = guessMapping(['id', 'x', 'y', 'z', 'image', 'col', 'row'], 7, true)
    expect(m).toMatchObject({ image: 4, px: 5, py: 6 })
  })

  it('falls back to positional columns when there is no header', () => {
    const m = guessMapping([], 4, false)
    expect(m).toMatchObject({ name: 0, x: 1, y: 2, z: 3 })
    // Image observation columns are never guessed positionally.
    expect(m.image).toBeNull()
    expect(m.px).toBeNull()
    expect(m.py).toBeNull()
  })

  it('does not assign positional columns beyond columnCount', () => {
    const m = guessMapping([], 2, false)
    expect(m).toMatchObject({ name: 0, x: 1, y: null, z: null })
  })

  it('leaves unknown columns unassigned once the header names any column', () => {
    // Header only names z; a, b, c are not guessed as name / x / y by position.
    const m = guessMapping(['a', 'b', 'c', 'elevation'], 4, true)
    expect(m).toMatchObject({ z: 3, name: null, x: null, y: null })
  })

  it('falls back to name, x, y, z by position when the header names nothing', () => {
    expect(guessMapping(['a', 'b', 'c', 'd'], 4, true)).toMatchObject({ name: 0, x: 1, y: 2, z: 3 })
  })

  // casa_grande's gcp.csv: pixel x/y per image, ground in UTM and lon/lat, accuracies.
  it('reads image observations with several ground coordinate pairs', () => {
    const header = [
      'gcp_label',
      'image_file_name',
      'x',
      'y',
      'x_map',
      'y_map',
      'lon',
      'lat',
      'elev',
      'x_map_acc',
      'y_map_acc',
      'elev_acc',
    ]
    const m = guessMapping(header, header.length, true)
    expect(m).toMatchObject({
      name: 0,
      image: 1,
      px: 2,
      py: 3,
      x: 6,
      y: 7,
      z: 8,
      accuracyX: 9,
      accuracyY: 10,
      accuracyZ: 11,
    })
    expect(guessGcpCrs(header, m)).toBe('EPSG:4326')
  })

  it('takes a projected pair when there is no lon/lat', () => {
    const header = ['name', 'image', 'x', 'y', 'easting', 'northing', 'z']
    expect(guessMapping(header, header.length, true)).toMatchObject({ x: 4, y: 5, px: 2, py: 3, z: 6 })
  })

  it('reads bare x/y beside an image name and no height as pixel observations', () => {
    const header = ['point_label', 'image_file_name', 'x', 'y']
    expect(guessMapping(header, 4, true)).toMatchObject({ name: 0, image: 1, px: 2, py: 3, x: null, y: null })
  })

  it('keeps bare x/y/z as ground coordinates next to explicit pixel columns', () => {
    const header = ['name', 'x', 'y', 'z', 'image', 'px', 'py']
    expect(guessMapping(header, header.length, true)).toMatchObject({ x: 1, y: 2, z: 3, image: 4, px: 5, py: 6 })
    expect(guessGcpCrs(header, guessMapping(header, header.length, true))).toBeNull()
  })
})

describe('buildGcps', () => {
  const mapping = { name: 0, x: 1, y: 2, z: 3, image: null, px: null, py: null }

  it('builds numeric GCPs from valid rows', () => {
    const { gcps, skipped } = buildGcps(
      [
        ['A', '10.5', '20.5', '5'],
        ['B', '1', '2', '3'],
      ],
      mapping,
    )
    expect(skipped).toBe(0)
    expect(gcps).toEqual([
      {
        name: 'A',
        role: 'control',
        x: 10.5,
        y: 20.5,
        z: 5,
        accuracyX: null,
        accuracyY: null,
        accuracyZ: null,
        correlationXY: null,
        correlationXZ: null,
        correlationYZ: null,
        observations: [],
      },
      {
        name: 'B',
        role: 'control',
        x: 1,
        y: 2,
        z: 3,
        accuracyX: null,
        accuracyY: null,
        accuracyZ: null,
        correlationXY: null,
        correlationXZ: null,
        correlationYZ: null,
        observations: [],
      },
    ])
  })

  it('skips rows without a name', () => {
    const { gcps, skipped } = buildGcps([['', '1', '2', '3']], mapping)
    expect(gcps).toHaveLength(0)
    expect(skipped).toBe(1)
  })

  it('skips GCPs missing a valid X/Y position', () => {
    const { gcps, skipped } = buildGcps([['A', 'not-a-number', '2', '3']], mapping)
    expect(gcps).toHaveLength(0)
    expect(skipped).toBe(1)
  })

  it('leaves z null when the z cell is non-numeric', () => {
    const { gcps } = buildGcps([['A', '1', '2', 'NaN']], mapping)
    expect(gcps[0].z).toBeNull()
  })

  it('merges rows sharing a name and collects observations', () => {
    const withObs = { name: 0, x: 1, y: 2, z: 3, image: 4, px: 5, py: 6 }
    const { gcps } = buildGcps(
      [
        ['A', '1', '2', '3', 'img1.jpg', '100', '200'],
        ['A', '', '', '', 'img2.jpg', '110', '210'],
      ],
      withObs,
    )
    expect(gcps).toHaveLength(1)
    expect(gcps[0]).toMatchObject({ name: 'A', x: 1, y: 2, z: 3 })
    expect(gcps[0].observations).toEqual([
      { imageName: 'img1.jpg', px: 100, py: 200, accuracyX: null, accuracyY: null },
      { imageName: 'img2.jpg', px: 110, py: 210, accuracyX: null, accuracyY: null },
    ])
  })

  it('takes the first coordinates seen for a merged name', () => {
    const { gcps } = buildGcps(
      [
        ['A', '1', '2', '3'],
        ['A', '9', '9', '9'],
      ],
      mapping,
    )
    expect(gcps).toHaveLength(1)
    expect(gcps[0]).toMatchObject({ x: 1, y: 2, z: 3 })
  })

  it('imports a role column and lets checkpoint win across repeated rows', () => {
    const withRole = { ...mapping, role: 4 }
    const { gcps } = buildGcps(
      [
        ['A', '1', '2', '3', 'control'],
        ['A', '', '', '', 'check point'],
        ['B', '4', '5', '6', 'gcp'],
      ],
      withRole,
    )
    expect(gcps.map((g) => [g.name, g.role])).toEqual([
      ['A', 'check'],
      ['B', 'control'],
    ])
  })

  it('imports marker observations without surveyed coordinates', () => {
    const withMarker = {
      name: 0,
      role: 1,
      x: 2,
      y: 3,
      z: 4,
      image: 5,
      px: 6,
      py: 7,
    }
    const { gcps, skipped } = buildGcps([['scale-a', 'marker', '', '', '', 'img.jpg', '100.5', '200.5']], withMarker)
    expect(skipped).toBe(0)
    expect(gcps).toHaveLength(1)
    expect(gcps[0]).toMatchObject({ name: 'scale-a', role: 'marker', x: null, y: null, z: null })
    expect(gcps[0].observations).toEqual([
      { imageName: 'img.jpg', px: 100.5, py: 200.5, accuracyX: null, accuracyY: null },
    ])
  })

  it('rejects marker rows that have neither coordinates nor an observation', () => {
    const { gcps, skipped } = buildGcps([['scale-a', 'marker', '', '', '', '', '', '']], {
      name: 0,
      role: 1,
      x: 2,
      y: 3,
      z: 4,
      image: 5,
      px: 6,
      py: 7,
    })
    expect(gcps).toEqual([])
    expect(skipped).toBe(1)
  })

  it('maps positive per-axis accuracy and ignores invalid values', () => {
    const withAccuracy = { ...mapping, accuracyX: 4, accuracyY: 5, accuracyZ: 6 }
    const { gcps } = buildGcps(
      [
        ['A', '1', '2', '3', '0.02', '0.03', '0.05'],
        ['B', '4', '5', '6', '0', '-1', 'nope'],
      ],
      withAccuracy,
    )
    expect(gcps[0]).toMatchObject({ accuracyX: 0.02, accuracyY: 0.03, accuracyZ: 0.05 })
    expect(gcps[1]).toMatchObject({ accuracyX: null, accuracyY: null, accuracyZ: null })
  })

  it('drops an observation with a non-numeric pixel coordinate', () => {
    const withObs = { name: 0, x: 1, y: 2, z: 3, image: 4, px: 5, py: 6 }
    const { gcps } = buildGcps([['A', '1', '2', '3', 'img.jpg', 'x', '200']], withObs)
    expect(gcps[0].observations).toHaveLength(0)
  })
})

describe('isGroundControl', () => {
  const surveyed = {
    role: 'control',
    enabled: true,
    x: 1,
    y: 2,
    z: 3,
    accuracyX: 0.01,
    accuracyY: 0.01,
    accuracyZ: 0.02,
  }
  const precision = (g) => (g.accuracyX > 0 && g.accuracyY > 0 && g.accuracyZ > 0 ? {} : null)

  it('accepts an enabled control point with coordinates and a precision', () => {
    expect(isGroundControl(surveyed, { precision })).toBe(true)
  })

  it('rejects a MARKER even with deliberately finite coordinates and accuracy', () => {
    // The whole point of D4: a marker that somehow acquires a full surveyed
    // record — migrated, imported, or edited by accident — still must not
    // constrain georeferencing, anchored BA or the leave-one-out report.
    expect(isGroundControl({ ...surveyed, role: 'marker' }, { precision })).toBe(false)
  })

  it('rejects checkpoints, disabled points, and missing coordinates', () => {
    expect(isGroundControl({ ...surveyed, role: 'check' }, { precision })).toBe(false)
    expect(isGroundControl({ ...surveyed, enabled: false }, { precision })).toBe(false)
    expect(isGroundControl({ ...surveyed, z: null }, { precision })).toBe(false)
    expect(isGroundControl({ ...surveyed, x: NaN }, { precision })).toBe(false)
    expect(isGroundControl(null, { precision })).toBe(false)
  })

  it('rejects a point whose covariance the caller cannot resolve', () => {
    expect(isGroundControl({ ...surveyed, accuracyZ: null }, { precision })).toBe(false)
  })

  it('treats an absent role as control (back-compat with older projects)', () => {
    const { role, ...noRole } = surveyed
    expect(isGroundControl(noRole, { precision })).toBe(true)
  })
})

describe('buildGcps — image observations only', () => {
  it('keeps points with observations when the file has no ground columns', () => {
    const mapping = guessMapping(['point_label', 'image_file_name', 'x', 'y'], 4, true)
    const { gcps, skipped } = buildGcps(
      [
        ['AA44', 'a.tif', '917.79', '3075.5'],
        ['AA44', 'b.tif', '4812.94', '3198.71'],
      ],
      mapping,
    )
    expect(skipped).toBe(0)
    expect(gcps).toHaveLength(1)
    expect(gcps[0]).toMatchObject({ name: 'AA44', x: null, y: null })
    expect(gcps[0].observations.map((o) => o.imageName)).toEqual(['a.tif', 'b.tif'])
  })
  it('still skips a row without coordinates when the file has ground columns', () => {
    const mapping = { name: 0, x: 1, y: 2, z: null, image: null, px: null, py: null }
    expect(buildGcps([['A', '', '']], mapping)).toMatchObject({ gcps: [], skipped: 1 })
  })
})

describe('quoted cells', () => {
  it.each([
    ['comma', 'name,x,y,z\n"Smith, east",1.5,2,3\n"6"" pipe",4,5,6\nP3,7,8,9'],
    ['semicolon', 'name;x;y;z\n"Smith, east";1.5;2;3\n"6"" pipe";4;5;6\nP3;7;8;9'],
    ['tab', '"name"\t"x"\t"y"\t"z"\n"Smith, east"\t"1.5"\t"2"\t"3"\n"6"" pipe"\t"4"\t"5"\t"6"\n"P3"\t"7"\t"8"\t"9"'],
    ['space', 'name x y z\n"Smith, east"  1.5 2 3\n"6"" pipe" 4 5 6\nP3 7 8 9'],
  ])('are one cell without their quotes (%s)', (delim, text) => {
    expect(sniffDelimiter(text)).toBe(delim)
    expect(parseRows(text, delim)).toEqual([
      ['name', 'x', 'y', 'z'],
      ['Smith, east', '1.5', '2', '3'],
      ['6" pipe', '4', '5', '6'],
      ['P3', '7', '8', '9'],
    ])
  })

  it('a quote inside a cell, or one never closed, stays text', () => {
    expect(splitRow('P1,48°12\'33.5",7°1\'2"', 'comma')).toEqual(['P1', '48°12\'33.5"', '7°1\'2"'])
    expect(splitRow('"P1,1,2', 'comma')).toEqual(['"P1', '1', '2'])
  })

  it('a fully quoted file gives its points', () => {
    const text = '"point_id","easting","northing","elevation"\r\n"A","500000.5","5300000.25","412"\r\n'
    const [header, ...rows] = parseRows(text, sniffDelimiter(text))
    const built = buildGcps(rows, guessMapping(header, 4, true))
    expect((built.gcps ?? built)[0]).toMatchObject({ name: 'A', x: 500000.5, y: 5300000.25, z: 412 })
    expect(detectFileKind(text, 'points.csv').kind).toBe('gcp')
  })
})
