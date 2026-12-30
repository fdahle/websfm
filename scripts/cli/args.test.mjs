// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { getOperation, validateInput } from '../../src/core/operations.js'
import { DEFAULT_RUN, parseCli } from './args.mjs'

const line = (text) => parseCli(text.split(' '))

describe('the command line', () => {
  it('reads --run as the console reads run, commas in a list of values kept', () => {
    const { run } = parseCli(['photos', '--run', 'detect preset=low  match sparse', '--type=object'])
    expect(run).toEqual([
      { id: 'run_detect', settings: { preset: 'low' } },
      { id: 'run_match', settings: {} },
      { id: 'run_sparse', settings: {} },
    ])
  })

  it('runs only operations the app has, with settings it takes', () => {
    for (const type of Object.keys(DEFAULT_RUN))
      for (const { id, settings } of line(`photos --type ${type}`).run) {
        expect(getOperation(id), id).toBeTruthy()
        expect(validateInput(id, settings).error, id).toBeUndefined()
      }
  })

  it('writes what the steps made, unless told what', () => {
    const kinds = (text) => line(text).exports.map((e) => `${e.kind}:${e.format}`)
    expect(kinds('p')).toEqual(['sensors:csv', 'poses:csv', 'cloud:laz', 'dem:cog', 'ortho:cog'])
    expect(kinds('p --type object')).toEqual(['sensors:csv', 'poses:csv', 'cloud:laz', 'mesh:glb'])
    expect(kinds('p --export cloud,dem:asc')).toEqual(['cloud:ply-binary', 'dem:asc'])
    expect(kinds('p --export none --save')).toEqual([])
  })

  it('reads --save (with or without a .websfm path), --gcps, --gcp-crs and --calibration', () => {
    expect(line('photos --save')).toMatchObject({ photos: 'photos', save: true })
    expect(line('--save photos')).toMatchObject({ photos: 'photos', save: true })
    expect(line('photos --save flight.websfm')).toMatchObject({ photos: 'photos', save: 'flight.websfm' })
    expect(line('photos --save=out/flight.websfm')).toMatchObject({ photos: 'photos', save: 'out/flight.websfm' })
    expect(line('photos --gcps control.csv --gcp-crs epsg:25832 --calibration cam.xml')).toMatchObject({
      gcps: 'control.csv',
      gcpCrs: 'EPSG:25832',
      calibration: 'cam.xml',
    })
  })

  it.each([
    ['', /Which folder/],
    ['a b', /One folder/],
    ['a --fast', /Unknown option --fast/],
    ['a --run', /--run needs a value/],
    ['a --run fly', /Unknown stage: fly/],
    ['a --type indoor', /aerial or object/],
    ['a --crs utm32', /EPSG:32632/],
    ['a --gcp-crs utm32 --gcps g.csv', /EPSG:32632/],
    ['a --gcp-crs EPSG:32632', /needs --gcps/],
    ['a --save=', /needs a file name/],
    ['a --export none', /without --save would write nothing/],
    ['a --export movie', /Unknown export "movie"/],
    ['a --export dem:laz', /dem has no format "laz"/],
    ['a --workers none', /whole number/],
  ])('refuses "%s" and says why', (text, why) => {
    expect(parseCli(text.split(' ').filter(Boolean)).error).toMatch(why)
  })
})
