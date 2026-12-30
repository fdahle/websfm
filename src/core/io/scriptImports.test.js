// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { parseScriptCalibration, parseScriptGcpFeatures, parseScriptGcps } from './scriptImports.js'

describe('scriptImports: unattended GCP and calibration parsing', () => {
  it('reads headered and headerless GCP tables and detects lon/lat vs project CRS', () => {
    const withHeader = [
      'name,lon,lat,z,image,px,py,role',
      'G1,8.5417,47.3769,412.5,IMG_0001.JPG,1020.5,840.25,control',
      'G1,8.5417,47.3769,412.5,IMG_0002.JPG,980.0,850.0,control',
      'C1,8.5420,47.3771,413.1,IMG_0001.JPG,1500.0,900.0,check',
    ].join('\n')
    const r1 = parseScriptGcps('gcps.csv', withHeader, { projectCrs: 'EPSG:32632' })
    expect(r1.sourceCrs).toBe('EPSG:4326')
    expect(r1.gcps).toHaveLength(2)
    expect(r1.gcps[0]).toMatchObject({ name: 'G1', role: 'control', x: 8.5417, y: 47.3769, z: 412.5 })
    expect(r1.gcps[0].observations).toHaveLength(2)
    expect(r1.gcps[1]).toMatchObject({ name: 'C1', role: 'check' })

    const headerless = 'P1 500100.25 5400200.50 120.0\nP2 500200.75 5400300.00 122.3'
    const r2 = parseScriptGcps('gcps.txt', headerless, { projectCrs: 'EPSG:32632' })
    expect(r2.sourceCrs).toBe('EPSG:32632')
    expect(r2.gcps.map((g) => g.name)).toEqual(['P1', 'P2'])
    expect(r2.gcps[0]).toMatchObject({ x: 500100.25, y: 5400200.5, z: 120 })

    const overridden = parseScriptGcps('gcps.txt', headerless, { crs: 'EPSG:25832', projectCrs: 'EPSG:32632' })
    expect(overridden.sourceCrs).toBe('EPSG:25832')
  })

  it('reads GeoJSON and vector point features as GCPs', () => {
    const geojson = JSON.stringify({
      type: 'FeatureCollection',
      crs: { type: 'name', properties: { name: 'EPSG:25832' } },
      features: [
        {
          type: 'Feature',
          properties: { label: 'T1' },
          geometry: { type: 'Point', coordinates: [450000, 5500000, 95] },
        },
      ],
    })
    const r = parseScriptGcps('points.geojson', geojson, { projectCrs: 'EPSG:32632' })
    expect(r.sourceCrs).toBe('EPSG:25832')
    expect(r.gcps).toEqual([expect.objectContaining({ name: 'T1', x: 450000, y: 5500000, z: 95 })])

    const fromFeatures = parseScriptGcpFeatures(
      [{ type: 'Feature', properties: { name: 'T2' }, geometry: { type: 'Point', coordinates: [10, 20, 30] } }],
      null,
      { projectCrs: 'EPSG:32632' },
    )
    expect(fromFeatures.sourceCrs).toBe('EPSG:32632')
    expect(fromFeatures.gcps[0].name).toBe('T2')
  })

  it('parses CSV calibration tables and binds to the sole project sensor', () => {
    const csv =
      'label,width,height,focal_px,cx,cy,k1,k2,p1,p2\nDJI,4000,3000,2850.5,1999.2,1500.1,-0.04,0.01,0.0002,-0.0001'
    const existing = [{ id: 's1', label: 'Camera 1', width: 4000, height: 3000 }]
    const images = [{ id: 'i1', name: 'A.JPG', sensorId: 's1' }]
    const r = parseScriptCalibration('cal.csv', csv, existing, images)
    expect(r.error).toBeUndefined()
    expect(r.items).toHaveLength(1)
    expect(r.items[0].targetId).toBe('s1')
    expect(r.items[0].sensor).toMatchObject({
      focal: 2850.5,
      focalUnit: 'px',
      cx: 1999.2,
      cy: 1500.1,
      k1: -0.04,
      k2: 0.01,
    })
  })

  it('parses standalone Metashape <calibration> XML and <document> XML', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<calibration>
  <projection>frame</projection>
  <width>4000</width>
  <height>3000</height>
  <f>3100.25</f>
  <cx>-2.5</cx>
  <cy>1.25</cy>
  <k1>-0.05</k1>
  <p1>0.001</p1>
  <p2>-0.002</p2>
</calibration>`
    const existing = [{ id: 's1', label: 'Cam', width: 4000, height: 3000 }]
    const r = parseScriptCalibration('cam.xml', xml, existing, [{ id: 'i1', name: 'A.JPG', sensorId: 's1' }])
    expect(r.items).toHaveLength(1)
    expect(r.items[0].targetId).toBe('s1')
    expect(r.items[0].sensor).toMatchObject({
      width: 4000,
      height: 3000,
      focal: 3100.25,
      cx: 4000 / 2 - 2.5 - 0.5,
      cy: 3000 / 2 + 1.25 - 0.5,
      k1: -0.05,
      p1: -0.002,
      p2: 0.001,
    })
  })

  it('returns clear errors on empty or non-matching files', () => {
    expect(parseScriptGcps('empty.csv', '   ').error).toMatch(/empty/)
    expect(parseScriptCalibration('empty.csv', '').error).toMatch(/empty/)
    expect(
      parseScriptGcps(
        'poly.geojson',
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                    [0, 0],
                  ],
                ],
              },
            },
          ],
        }),
      ).error,
    ).toMatch(/No point features/)
  })
})
