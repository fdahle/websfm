import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import proj4 from 'proj4'
import {
  readMetashapeXml,
  readChunkCrs,
  metashapeChunkToImport,
  metashapeSensor,
  ellipsoidOf,
  geographicDefOf,
  geocentricToGeodetic,
  scaleSensorTo,
  fitMetashapeFrame,
  metashapeCameraFrames,
  buildMetashapeXml,
  WGS84_WKT,
  metashapeGeoFrame,
  geodeticToGeocentric,
} from './metashapeXml.js'
import { opkMatrix } from '../footprint.js'
import { buildMetricFrame } from '../products/localFrame.js'
import { applySimilarity } from '../products/georef.js'
import { makePinholeToMark } from '../sfm/displayFrame.js'
import { distortionOf } from '../sfm/distortion.js'

const fixture = (name) => readFileSync(new URL(`../../../tests/fixtures/metashape/${name}`, import.meta.url), 'utf8')
const UTM17 = '+proj=utm +zone=17 +datum=WGS84 +units=m +no_defs'
const WGS84 = '+proj=longlat +datum=WGS84 +no_defs'

describe('readMetashapeXml', () => {
  const doc = readMetashapeXml(fixture('aukerman-markers.xml'))
  const chunk = doc.chunks[0]

  it('reads the sensors, cameras, components and markers with their marks', () => {
    expect(doc.version).toBe('2.0.0')
    expect(chunk.crs).toMatchObject({ epsg: 'EPSG:4326', local: false, verticalDatum: 'ellipsoidal' })
    expect(chunk.sensors).toHaveLength(1)
    expect(chunk.sensors[0]).toMatchObject({ label: 'DSC-WX220 (4.45mm)', type: 'frame', width: 2400, height: 1800 })
    expect(chunk.sensors[0].calibration).toMatchObject({ class: 'adjusted', f: 1776.9135451498098, k4: 0 })
    expect(chunk.cameras).toHaveLength(42)
    expect(chunk.cameras.every((c) => c.transform?.length === 16 && c.componentId === '0')).toBe(true)
    expect(chunk.components.get('0').s).toBeCloseTo(21.691, 3)
    expect(chunk.markers.map((m) => [m.label, m.reference.enabled])).toEqual([
      ['GCP1', true],
      ['GCP2', true],
      ['GCP3', false],
    ])
    expect(chunk.markers[0].locations[0]).toEqual({ cameraId: '2', x: 104.079048, y: 1020.72284, pinned: true })
  })

  it('refuses a file that is not a Metashape document', () => {
    expect(() => readMetashapeXml('<kml></kml>')).toThrow(/Not a Metashape XML/)
    expect(() => readMetashapeXml('<document version="2.0.0"/>')).toThrow(/no chunk/)
  })
})

describe('readChunkCrs', () => {
  it('names the horizontal EPSG code and the vertical datum of a compound CRS', () => {
    const compound =
      'COMPD_CS["WGS 84 + EGM96 height",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,' +
      'AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],' +
      'UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9102"]],AUTHORITY["EPSG","4326"]],' +
      'VERT_CS["EGM96 height",VERT_DATUM["EGM96 geoid",2005,AUTHORITY["EPSG","5171"]],AUTHORITY["EPSG","5773"]]]'
    expect(readChunkCrs(compound)).toMatchObject({ epsg: 'EPSG:4326', verticalDatum: 'geoid:EGM96', local: false })
    expect(readChunkCrs('LOCAL_CS["Local Coordinates (m)",LOCAL_DATUM["Local Datum",0]]')).toMatchObject({
      epsg: null,
      local: true,
    })
    expect(readChunkCrs('')).toMatchObject({ local: true })
  })
})

describe('geodesy helpers', () => {
  it('reads the ellipsoid and the geographic definition of a proj4 string', () => {
    expect(ellipsoidOf(UTM17)).toEqual({ a: 6378137, f: 1 / 298.257223563 })
    expect(ellipsoidOf('+proj=somerc +ellps=bessel +towgs84=674.374,15.056,405.346')).toEqual({
      a: 6377397.155,
      f: 1 / 299.1528128,
    })
    expect(ellipsoidOf('+proj=tmerc')).toBeNull()
    expect(geographicDefOf('+proj=somerc +lat_0=46.9 +ellps=bessel +towgs84=674.374,15.056,405.346 +units=m')).toBe(
      '+proj=longlat +ellps=bessel +towgs84=674.374,15.056,405.346 +no_defs',
    )
  })

  it('turns geocentric coordinates into longitude, latitude and height', () => {
    const wgs = ellipsoidOf(UTM17)
    const [lon, lat, h] = geocentricToGeodetic([688370.3956, -4748974.1729, 4188100.6355], wgs)
    // Back through the closed-form forward conversion.
    const a = wgs.a,
      e2 = wgs.f * (2 - wgs.f),
      la = (lat * Math.PI) / 180,
      lo = (lon * Math.PI) / 180
    const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2)
    expect((N + h) * Math.cos(la) * Math.cos(lo)).toBeCloseTo(688370.3956, 6)
    expect((N + h) * Math.cos(la) * Math.sin(lo)).toBeCloseTo(-4748974.1729, 6)
    expect((N * (1 - e2) + h) * Math.sin(la)).toBeCloseTo(4188100.6355, 6)
  })
})

describe('metashapeSensor', () => {
  it('moves the principal point to pixel centres and exchanges p1 and p2', () => {
    const sensor = readMetashapeXml(fixture('aukerman-markers.xml')).chunks[0].sensors[0]
    const { sensor: s, dropped } = metashapeSensor(sensor, ['DSC00268'])
    const c = sensor.calibration
    expect(s).toMatchObject({ width: 2400, height: 1800, focal: c.f, distortionModel: 'brown', images: ['DSC00268'] })
    expect(s.cx).toBeCloseTo(1200 + c.cx - 0.5, 12)
    expect(s.cy).toBeCloseTo(900 + c.cy - 0.5, 12)
    expect([s.p1, s.p2]).toEqual([c.p2, c.p1])
    expect(s.pixelSize).toBeCloseTo(0.0025671525, 9)
    expect(dropped).toEqual([])
  })

  it('names the terms it cannot keep, and how far they move a corner', () => {
    const base = { label: 'Cam', type: 'frame', width: 4000, height: 3000 }
    const c = {
      width: 4000,
      height: 3000,
      f: 3000,
      cx: 0,
      cy: 0,
      k1: -0.1,
      k2: 0,
      k3: 0,
      k4: 0,
      p1: 0,
      p2: 0,
      p3: 0,
      p4: 0,
    }
    const r = metashapeSensor({ ...base, calibration: { ...c, b1: 0.6, b2: 0 } })
    expect(r.dropped).toEqual(['b1'])
    expect(r.droppedPx).toBeCloseTo(0.6 * (2000 / 3000), 9)
    expect(metashapeSensor({ ...base, type: 'spherical', calibration: c }).skip).toMatch(/spherical/)
    expect(metashapeSensor({ ...base, calibration: null }).skip).toMatch(/no calibration/)
  })
})

describe('metashapeChunkToImport', () => {
  const chunk = readMetashapeXml(fixture('aukerman-markers.xml')).chunks[0]
  const toUtm = proj4(WGS84, UTM17)
  const opts = {
    ellipsoid: ellipsoidOf(UTM17),
    toTarget: (lon, lat) => toUtm.forward([lon, lat]),
    fromChunk: (x, y) => toUtm.forward([x, y]),
    metric: true,
  }
  const out = metashapeChunkToImport(chunk, opts)
  const expected = JSON.parse(fixture('aukerman-opk-utm17n.json')).cameras

  it("places every camera where Metashape's own Omega Phi Kappa export does", () => {
    expect(out.poses).toHaveLength(42)
    let dPos = 0,
      dRot = 0
    for (const p of out.poses) {
      const [E, N, h, om, ph, ka] = expected[p.imageName]
      dPos = Math.max(dPos, Math.abs(p.x - E), Math.abs(p.y - N), Math.abs(p.z - h))
      const A = opkMatrix(p.omega, p.phi, p.kappa),
        B = opkMatrix(om, ph, ka)
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) dRot = Math.max(dRot, Math.abs(A[i][j] - B[i][j]))
    }
    expect(dPos).toBeLessThan(1e-6)
    expect(dRot).toBeLessThan(1e-8)
    expect(out.poses[0]).toMatchObject({ verticalDatum: 'ellipsoidal', enabled: true })
    expect(out.poses[0].accuracyX).toBeGreaterThan(0)
  })

  it('gives the markers as GCPs with their pinned marks, a disabled one as a check', () => {
    expect(out.gcps.map((g) => [g.name, g.role, g.observations.length])).toEqual([
      ['GCP1', 'control', 17],
      ['GCP2', 'control', 12],
      ['GCP3', 'check', 6],
    ])
    const [E, N] = toUtm.forward([-81.752370943336345, 41.304116404511582])
    expect(out.gcps[0]).toMatchObject({ accuracyX: 0.02, accuracyY: 0.02, accuracyZ: 0.03 })
    expect(out.gcps[0].x).toBeCloseTo(E, 6)
    expect(out.gcps[0].y).toBeCloseTo(N, 6)
    expect(out.gcps[0].observations[0]).toMatchObject({ imageName: 'DSC00272', px: 104.079048, py: 1020.72284 })
    expect(out.sensors).toHaveLength(1)
    expect(out.sensors[0].images).toHaveLength(42)
    expect(out.counts).toEqual({ cameras: 42, aligned: 42, sensors: 1, markers: 3, marks: 35, scaleBars: 3 })
    expect(out.warnings).toEqual([])
  })

  it('gives the scale bars between markers or cameras by name, a disabled one as a check', () => {
    expect(out.scaleBars).toEqual([
      {
        name: 'tape A',
        a: { kind: 'marker', name: 'GCP1' },
        b: { kind: 'marker', name: 'GCP2' },
        distanceM: 12.345,
        accuracyM: 0.002,
        enabled: true,
      },
      {
        name: 'check B',
        a: { kind: 'marker', name: 'GCP2' },
        b: { kind: 'marker', name: 'GCP3' },
        distanceM: 20.5,
        accuracyM: 0.005,
        enabled: false,
      },
      {
        name: 'cams C',
        a: { kind: 'camera', name: chunk.cameras[0].label },
        b: { kind: 'camera', name: chunk.cameras[1].label },
        distanceM: 3.25,
        accuracyM: null,
        enabled: true,
      },
    ])
  })

  it('keeps the calibration and the marks of a local chunk, and says the poses stay behind', () => {
    const local = { ...chunk, crs: readChunkCrs('LOCAL_CS["Local Coordinates (m)"]') }
    const r = metashapeChunkToImport(local, opts)
    expect(r.poses).toEqual([])
    expect(r.sensors).toHaveLength(1)
    expect(r.gcps.every((g) => g.role === 'marker' && g.x == null && g.observations.length > 0)).toBe(true)
    expect(r.warnings.join(' ')).toMatch(/local frame/)
  })
})

describe('scaleSensorTo', () => {
  const s = { width: 2400, height: 1800, focal: 1777, cx: 1237.2, cy: 882.66, k1: 0.008, pixelSize: 0.00257 }
  it('scales the pixel quantities of a calibration made at another size', () => {
    const half = scaleSensorTo(s, 1200, 900)
    expect(half).toMatchObject({ width: 1200, height: 900, focal: 888.5, k1: 0.008 })
    // Pixel centres: the centre of pixel 0 at full size is at ¼ px of half-size pixel 0.
    expect(half.cx).toBeCloseTo((1237.2 + 0.5) / 2 - 0.5, 12)
    expect(half.pixelSize).toBeCloseTo(0.00514, 12)
    expect(scaleSensorTo(s, 2400, 1800)).toBe(s)
  })
  it('refuses a different aspect', () => {
    expect(scaleSensorTo(s, 1800, 1800)).toBeNull()
  })
})

describe('writing Metashape XML', () => {
  const chunk = readMetashapeXml(fixture('aukerman-markers.xml')).chunks[0]
  const msCal = chunk.sensors[0].calibration

  it("fits back Metashape's own calibration through WebSfM's lens chain", () => {
    // Metashape → WebSfM sensor → the camera's pinhole-to-mark mapping → Metashape again.
    const { sensor } = metashapeSensor(chunk.sensors[0])
    const K = { fx: sensor.focal, fy: sensor.focal, cx: sensor.cx, cy: sensor.cy }
    const toMark = makePinholeToMark({ K, dist: distortionOf(sensor) })
    const { calibration: c, rmsPx } = fitMetashapeFrame(toMark, K, 2400, 1800)
    expect(rmsPx).toBeLessThan(1e-6)
    expect(c.f).toBeCloseTo(msCal.f, 6)
    expect(c.cx).toBeCloseTo(msCal.cx, 6)
    expect(c.cy).toBeCloseTo(msCal.cy, 6)
    for (const k of ['k1', 'k2', 'k3', 'p1', 'p2']) expect(c[k]).toBeCloseTo(msCal[k], 8)
  })

  it('writes cameras and markers that read back to the same poses and marks', () => {
    const toUtm = proj4(WGS84, UTM17)
    const opts = {
      ellipsoid: ellipsoidOf(UTM17),
      toTarget: (lon, lat) => toUtm.forward([lon, lat]),
      fromChunk: (x, y) => toUtm.forward([x, y]),
    }
    const before = metashapeChunkToImport(chunk, opts)
    // Solver cameras in a UTM model frame: R = D·opkMatrixᵀ, t = −R·C.
    const cams = before.poses.map((p) => {
      const M = opkMatrix(p.omega, p.phi, p.kappa)
      const R = [0, 1, 2].map((i) => [M[0][i], M[1][i], M[2][i]].map((v) => (i ? -v : v)))
      const C = [p.x, p.y, p.z]
      return { R, t: R.map((r) => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2])) }
    })
    const geo = {
      toGeodetic: ([x, y, z]) => [...toUtm.inverse([x, y]), z],
      enuToFrame: (lon, lat) => {
        const [x, y] = toUtm.forward([lon, lat]),
          [x2, y2] = toUtm.forward([lon, lat + 1e-5])
        const g = -Math.atan2(x2 - x, y2 - y)
        return [
          [Math.cos(g), -Math.sin(g), 0],
          [Math.sin(g), Math.cos(g), 0],
          [0, 0, 1],
        ]
      },
    }
    const frames = metashapeCameraFrames(cams, null, null, geo)
    const xml = buildMetashapeXml({
      sensors: [{ id: 0, label: 'Cam', type: 'frame', width: 2400, height: 1800, calibration: msCal }],
      cameras: before.poses.map((p, i) => ({
        id: i,
        label: p.imageName,
        sensorId: 0,
        transform: frames.transforms[i],
      })),
      markers: chunk.markers.map((m, i) => ({
        id: i,
        label: m.label,
        reference: { ...m.reference, sxy: m.reference.sx, sz: m.reference.sz },
        locations: m.locations.map((l) => ({
          cameraId: before.poses.findIndex((p) => p.imageName === chunk.cameras.find((c) => c.id === l.cameraId).label),
          x: l.x,
          y: l.y,
        })),
      })),
      scalebars: [
        { label: 'tape A', a: { markerId: 0 }, b: { markerId: 1 }, distance: 12.345, accuracy: 0.002 },
        { label: 'cams C', a: { cameraId: 0 }, b: { cameraId: 1 }, distance: 3.25, enabled: false },
      ],
      chunk: frames.chunk,
      wkt: WGS84_WKT,
    })
    const again = readMetashapeXml(xml).chunks[0]
    expect(metashapeChunkToImport(again, opts).scaleBars).toEqual([
      {
        name: 'tape A',
        a: { kind: 'marker', name: 'GCP1' },
        b: { kind: 'marker', name: 'GCP2' },
        distanceM: 12.345,
        accuracyM: 0.002,
        enabled: true,
      },
      {
        name: 'cams C',
        a: { kind: 'camera', name: before.poses[0].imageName },
        b: { kind: 'camera', name: before.poses[1].imageName },
        distanceM: 3.25,
        accuracyM: null,
        enabled: false,
      },
    ])
    expect(again.crs.epsg).toBe('EPSG:4326')
    expect(again.sensors[0].calibration).toMatchObject({ f: msCal.f, p1: msCal.p1, p2: msCal.p2 })
    const after = metashapeChunkToImport(again, opts)
    let dPos = 0,
      dRot = 0
    after.poses.forEach((p, i) => {
      const q = before.poses[i]
      expect(p.imageName).toBe(q.imageName)
      dPos = Math.max(dPos, Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z))
      const A = opkMatrix(p.omega, p.phi, p.kappa),
        B = opkMatrix(q.omega, q.phi, q.kappa)
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) dRot = Math.max(dRot, Math.abs(A[a][b] - B[a][b]))
    })
    expect(dPos).toBeLessThan(1e-6)
    expect(dRot).toBeLessThan(1e-9)
    expect(after.gcps.map((g) => [g.name, g.role, g.observations.length])).toEqual(
      before.gcps.map((g) => [g.name, g.role, g.observations.length]),
    )
    expect(after.gcps[0].observations[0]).toEqual(before.gcps[0].observations[0])
  })

  it('leaves out a non-finite value instead of writing it as 0', () => {
    const T = [1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3, 0, 0, 0, 1]
    const xml = buildMetashapeXml({
      cameras: [
        { id: 0, label: 'ok', sensorId: 0, transform: T },
        { id: 1, label: 'lost', sensorId: 0, transform: T.map((v, i) => (i === 3 ? NaN : v)) },
      ],
      markers: [
        // No height: a check without z, not control at 0 m.
        { id: 0, label: 'noZ', reference: { x: 5, y: 6, z: NaN, sxy: NaN, sz: 0.02, enabled: true }, locations: [] },
        { id: 1, label: 'noXY', reference: { x: NaN, y: 6, z: 7, enabled: true }, locations: [] },
        {
          id: 2,
          label: 'marks',
          reference: null,
          locations: [
            { cameraId: 0, x: 10, y: 20 },
            { cameraId: 1, x: Infinity, y: 20 },
          ],
        },
      ],
    })
    expect(xml).not.toMatch(/NaN|Infinity/)
    const back = readMetashapeXml(xml).chunks[0]
    expect(back.cameras.map((c) => [c.label, c.transform?.length ?? 0])).toEqual([
      ['ok', 16],
      ['lost', 0],
    ])
    const [noZ, noXY, marks] = back.markers
    expect(noZ.reference).toMatchObject({ x: 5, y: 6, z: null, sx: null, sz: 0.02, enabled: false })
    expect(noXY.reference).toBeNull()
    expect(marks.locations.map((l) => [l.cameraId, l.x])).toEqual([['0', 10]])
  })

  it('refuses an export frame with a non-finite term', () => {
    const chunk = {
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, NaN],
      ],
      t: [0, 0, 0],
      s: 1,
    }
    expect(() => buildMetashapeXml({ chunk })).toThrow(/non-finite/)
  })

  it('writes a local chunk with the cameras in the export frame', () => {
    const I = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]
    const { chunk: c, transforms } = metashapeCameraFrames([{ R: I, t: [-1, -2, -3] }], null, null, null)
    expect(c).toBeNull()
    expect(transforms[0]).toEqual([1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3, 0, 0, 0, 1])
    const xml = buildMetashapeXml({ cameras: [{ id: 0, label: 'a&b', sensorId: 0, transform: transforms[0] }] })
    const back = readMetashapeXml(xml).chunks[0]
    expect(back.crs.local).toBe(true)
    expect(back.cameras[0]).toMatchObject({ label: 'a&b', transform: transforms[0] })
  })
})

describe('metashapeGeoFrame', () => {
  // A vector in the export frame, turned into geocentric axes as metashapeCameraFrames
  // turns a camera (ENU at the place, then enuToFrame), must be the geocentric
  // difference of its two ends: a camera's axes are then where its rays really go.
  // West of UTM 32N's central meridian the grid's convergence is about −0.6° and its
  // scale 0.99964, so a frame that took grid axes or grid metres would be centimetres off.
  const utm = '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs'
  const toLonLat = (xy) => proj4(utm, 'EPSG:4326', xy)
  const fromLonLat = (ll) => proj4('EPSG:4326', utm, ll)
  const WGS = { a: 6378137, f: 1 / 298.257223563 }
  const I = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  const enu = (lon, lat) => {
    const r = Math.PI / 180,
      so = Math.sin(lon * r),
      co = Math.cos(lon * r),
      sa = Math.sin(lat * r),
      ca = Math.cos(lat * r)
    return [
      [-so, co, 0],
      [-sa * co, -sa * so, ca],
      [ca * co, ca * so, sa],
    ]
  }
  const mulv = (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
  const Tm = (A) => A[0].map((_, j) => A.map((r) => r[j]))

  function worstMiss(sim, toGrid, points, rays) {
    const geo = metashapeGeoFrame({ toLonLat, fromLonLat, sim })
    const ecef = (p) => geodeticToGeocentric(geo.toGeodetic(toGrid(p)), WGS)
    let worst = 0
    for (const p of points)
      for (const d of rays) {
        const [lon, lat] = geo.toGeodetic(toGrid(p))
        // export-frame axes → ENU (enuToFrame transposed) → geocentric (ENU rows transposed)
        const turned = mulv(Tm(enu(lon, lat)), mulv(Tm(geo.enuToFrame(lon, lat)), d))
        const q = p.map((v, k) => v + d[k])
        const want = ecef(q).map((v, k) => v - ecef(p)[k])
        worst = Math.max(worst, Math.hypot(...turned.map((v, k) => v - want[k])))
      }
    return worst
  }
  const rays = [
    [25, 15, -120],
    [-30, 20, -118],
    [0, 0, -120],
  ]

  it('turns a local metric frame (sim.local) to the ground within 0.1 mm over 120 m', () => {
    const local = buildMetricFrame(toLonLat, 440000, 5400000, { radius: 200 })
    const sim = { scale: 1, R: I, t: [0, 0, 0], local }
    const cams = [
      [-30, -20, 320],
      [40, 25, 321],
    ]
    expect(worstMiss(sim, (p) => applySimilarity(sim, p), cams, rays)).toBeLessThan(1e-4)
  })

  it('turns grid axes by the convergence at each place, so a grid frame holds in direction', () => {
    // Without a local frame the export frame is the grid itself: its axes are the grid's
    // (convergence), its metres the grid's (scale k horizontally only), so a ray misses
    // by its horizontal length times (1/k − 1) — about 1 cm at 30 m here — but not by
    // the convergence, which would be 0.3 m.
    const cams = [
      [440000 - 30, 5400000 - 20, 320],
      [440000 + 40, 5400000 + 25, 321],
    ]
    const miss = worstMiss(null, (p) => p, cams, rays)
    expect(miss).toBeLessThan(0.03)
    expect(miss).toBeGreaterThan(0.005) // the grid's scale is there, as the frame says
  })
})
