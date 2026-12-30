// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { vectorSetToKml } from './kml.js'

describe('vectorSetToKml', () => {
  const toLonLat = ([x, y]) => [x / 10, y / 10]

  it('writes closed polygons named by image, holes as inner boundaries', () => {
    const kml = vectorSetToKml(
      {
        name: 'Footprints & more',
        footprints: [
          {
            imageName: 'IMG<1>.jpg',
            rings: [
              [
                [0, 0],
                [20, 0],
                [20, 20],
              ],
              [
                [5, 5],
                [6, 5],
                [6, 6],
                [5, 5],
              ],
            ],
          },
        ],
      },
      { toLonLat },
    )
    expect(kml).toContain('<name>Footprints &amp; more</name>')
    expect(kml).toContain('<name>IMG&lt;1&gt;.jpg</name>')
    expect(kml).toContain(
      '<outerBoundaryIs><LinearRing><coordinates>0,0 2,0 2,2 0,0</coordinates></LinearRing></outerBoundaryIs>',
    )
    expect(kml).toContain('<innerBoundaryIs><LinearRing><coordinates>0.5,0.5 0.6,0.5 0.6,0.6 0.5,0.5')
  })

  it('writes contour lines with their elevation as the name', () => {
    const kml = vectorSetToKml(
      {
        name: 'Contours',
        footprints: [
          {
            level: 25,
            lines: [
              [
                [0, 0],
                [10, 0],
              ],
            ],
          },
        ],
      },
      { toLonLat },
    )
    expect(kml).toContain(
      '<Placemark><name>25</name><LineString><coordinates>0,0 1,0</coordinates></LineString></Placemark>',
    )
  })

  it('cuts a footprint and a line over the 180° meridian, each in one placemark', () => {
    const wrap = ([x, y]) => [x > 180 ? x - 360 : x, y]
    const kml = vectorSetToKml(
      {
        name: 'Fiji',
        footprints: [
          { name: 'a', rings: [[[179, 0], [181, 0], [181, 1], [179, 1]]] }, // prettier-ignore
          { level: 5, lines: [[[179, 0], [181, 2]]] }, // prettier-ignore
        ],
      },
      { toLonLat: wrap },
    )
    expect(kml.match(/<Placemark>/g)).toHaveLength(2)
    expect(kml.match(/<MultiGeometry>/g)).toHaveLength(2)
    expect(kml).toContain('<coordinates>179,0 180,1</coordinates>')
    expect(kml).toContain('<coordinates>-180,1 -179,2</coordinates>')
    for (const [, list] of kml.matchAll(/<coordinates>(.*?)<\/coordinates>/g)) {
      const lons = list.split(' ').map((c) => Number(c.split(',')[0]))
      expect(Math.max(...lons) - Math.min(...lons)).toBeLessThanOrEqual(1)
    }
  })
})
