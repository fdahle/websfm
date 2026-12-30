// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { render } from '../i18n/index.js'
import { cameraToWorldGl } from './transforms.js'
import {
  parseNvm,
  parseTransformsJson,
  parseOpenSfm,
  parseOpenMvg,
  lensFromTransforms,
  lensFromOpenMvg,
  buildNvmParts,
  buildOpenMvg,
  parseBundler,
  parseSfmText,
} from './sfmInterop.js'
import { joinParts, jsonParts } from './parts.js'

describe('SfM interop readers', () => {
  it('round-trips transforms camera convention', () => {
    const R = [
        [0, -1, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      t = [2, 3, 4]
    const parsed = parseTransformsJson({
      fl_x: 900,
      fl_y: 901,
      cx: 400,
      cy: 300,
      w: 800,
      h: 600,
      frames: [{ file_path: 'a.jpg', transform_matrix: cameraToWorldGl(R, t) }],
    })
    expect(parsed.images[0].R.flat()).toEqual(R.flat())
    expect(parsed.images[0].t).toEqual(t)
    // Its pixel centres are at +½, WebSfM's at 0.
    expect(parsed.images[0].K).toMatchObject({ cx: 399.5, cy: 299.5 })
  })

  it('reads an OpenSfM principal point in WebSfM pixels', () => {
    const parsed = parseOpenSfm({
      cameras: { cam: { width: 800, height: 600, focal: 1, c_x: 0, c_y: 0 } },
      shots: { 'a.jpg': { camera: 'cam', rotation: [0, 0, 0], translation: [0, 0, 0] } },
    })
    // A centred OpenSfM principal point is the image centre: ((w − 1)/2, (h − 1)/2).
    expect(parsed.images[0].K).toMatchObject({ cx: 399.5, cy: 299.5 })
  })

  it('keeps an OpenSfM lens, and says which projections it cannot keep', () => {
    const shot = { rotation: [0, 0, 0], translation: [0, 0, 0] }
    const cam = { width: 800, height: 600, focal: 1 }
    const parsed = parseOpenSfm({
      cameras: {
        b: { ...cam, projection_type: 'brown', k1: -0.1, k2: 0.02, k3: 0.001, p1: 1e-4, p2: -2e-4 },
        f: { ...cam, projection_type: 'fisheye', k1: 0.05, k2: -0.01 },
        p: { ...cam, projection_type: 'perspective', k1: 0, k2: 0 },
        s: { ...cam, projection_type: 'spherical' },
      },
      shots: {
        'b.jpg': { ...shot, camera: 'b' },
        'f.jpg': { ...shot, camera: 'f' },
        'p.jpg': { ...shot, camera: 'p' },
        's.jpg': { ...shot, camera: 's' },
      },
    })
    const [b, f, p, s] = parsed.images
    expect(b.lens).toEqual({ k1: -0.1, k2: 0.02, k3: 0.001, p1: 1e-4, p2: -2e-4 })
    expect(f.lens).toEqual({ fisheye: true, k1: 0.05, k2: -0.01, k3: 0, k4: 0 })
    expect(p.lens).toBeUndefined()
    expect(s.lens).toBeUndefined()
    expect(parsed.warnings.map((w) => render(w)).join(' ')).toMatch(/spherical cameras have no WebSfM lens/)
  })

  it('reads an NVM camera and measurement', () => {
    const parsed = parseNvm('NVM_V3\n1\na.jpg 1000 1 0 0 0 1 2 3 0\n1\n0 0 0 255 0 0 1 0 7 10 20\n0')
    expect(parsed.images[0].t).toEqual([-1, -2, -3])
    expect(parsed.points[0].views[0].name).toBe('a.jpg')
    // Measurements are about the image centre, which the import adds once it knows it.
    expect(parsed.viewsCentered).toBe(true)
  })

  it("reads an NVM camera whose name holds spaces, as VisualSFM's quotes or as they are", () => {
    const line = (name) => `NVM_V3\n1\n${name} 1000 1 0 0 0 1 2 3 0 0\n0\n0`
    for (const [written, name] of [
      ['my"photo"2.jpg', 'my photo 2.jpg'],
      ['my photo 2.jpg', 'my photo 2.jpg'],
      ['scan 12', 'scan 12'],
    ]) {
      const [im] = parseNvm(line(written)).images
      expect(im).toMatchObject({ name, K: { fx: 1000 }, t: [-1, -2, -3] })
    }
    expect(() => parseNvm(line('a.jpg x'))).not.toThrow()
    expect(() => parseNvm('NVM_V3\n1\na.jpg 1000 1 0\n0\n0')).toThrow(/Not an NVM camera line: a\.jpg/)
  })

  it('writes a name with spaces as one word, and reads it back', () => {
    const R = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]
    const im = { imageId: 1, name: 'Flight 2 (west).jpg', q: [1, 0, 0, 0], t: [-1, -2, -3], R }
    const text = joinParts(
      buildNvmParts({ images: [{ ...im, K: { fx: 900, cx: 5, cy: 5 }, points2D: [] }], points3D: [] }),
    )
    // <file name> <focal> <quaternion> <centre> <radial> 0: eleven words.
    expect(text.split('\n')[3].split(' ')).toHaveLength(11)
    expect(text).toContain('Flight"2"(west).jpg 900 ')
    expect(parseNvm(text).images[0]).toMatchObject({ name: im.name, K: { fx: 900 }, t: im.t })
  })

  it('round-trips an NVM measurement to the same pixel', () => {
    // A model as sfmProject.js builds it: points2D in COLMAP's pixels (+½), K in WebSfM's;
    // a WebSfM pixel (59.5, 49.5) about the centre of a 100 × 80 image.
    const im = {
      imageId: 1,
      name: 'a.jpg',
      q: [1, 0, 0, 0],
      t: [0, 0, 0],
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    }
    const model = {
      images: [{ ...im, K: { fx: 100, cx: 49.5, cy: 39.5 }, width: 100, height: 80, points2D: [[60, 50, 1]] }],
      points3D: [{ point3dId: 1, xyz: [0, 0, 1], rgb: [0, 0, 0], error: 0, track: [[1, 0]] }],
    }
    const back = parseNvm(joinParts(buildNvmParts(model)))
    const v = back.points[0].views[0]
    // importers.js: a view about the centre plus the default principal point (w − 1)/2.
    expect([v.x + (100 - 1) / 2, v.y + (80 - 1) / 2]).toEqual([59.5, 49.5])
  })

  it('writes OpenMVG observations in the pixels of its principal point', () => {
    const im = {
      imageId: 1,
      cameraId: 1,
      name: 'a.jpg',
      q: [1, 0, 0, 0],
      t: [0, 0, 0],
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    }
    const model = {
      images: [{ ...im, K: { fx: 100, cx: 49.5, cy: 39.5 }, width: 100, height: 80, points2D: [[60, 50, 1]] }],
      points3D: [{ point3dId: 1, xyz: [0, 0, 1], rgb: [0, 0, 0], error: 0, track: [[1, 0]] }],
    }
    const doc = buildOpenMvg(model)
    expect(doc.structure.at(0).value.observations[0].value.x).toEqual([59.5, 49.5])
    expect(parseOpenMvg(joinParts(jsonParts(doc))).points[0].views[0]).toMatchObject({ x: 59.5, y: 49.5 })
  })
})

describe('NVM / OpenMVG writers — streamed', () => {
  const model = {
    images: [
      {
        imageId: 1,
        cameraId: 1,
        name: 'a.jpg',
        q: [1, 0, 0, 0],
        t: [1, 2, 3],
        R: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        K: { fx: 100, cx: 50, cy: 40 },
        width: 100,
        height: 80,
        points2D: [[60, 50, 1]],
      },
      {
        imageId: 2,
        cameraId: 2,
        name: 'b.jpg',
        q: [1, 0, 0, 0],
        t: [0, 0, 0],
        R: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        K: { fx: 90, cx: 45, cy: 35 },
        width: 90,
        height: 70,
        points2D: [
          [1, 2, -1],
          [47, 36, 1],
        ],
      },
    ],
    points3D: [
      {
        point3dId: 1,
        xyz: [0.5, 1, 2],
        rgb: [10, 20, 30],
        error: 0,
        track: [
          [1, 0],
          [2, 1],
        ],
      },
    ],
  }
  it('NVM text is unchanged and splits into parts', () => {
    expect(joinParts(buildNvmParts(model))).toBe(
      'NVM_V3\n\n2\na.jpg 100 1 0 0 0 -1 -2 -3 0 0\nb.jpg 90 1 0 0 0 0 0 0 0 0\n\n1\n0.5 1 2 10 20 30 2 0 0 9.5 9.5 1 1 1.5 0.5\n\n0\n',
    )
    expect([...buildNvmParts(model, { partChars: 8 })].length).toBeGreaterThan(3)
  })
  it('OpenMVG JSON streams to the same text as the materialized document', () => {
    const doc = buildOpenMvg(model)
    const materialized = {
      ...doc,
      structure: Array.from({ length: doc.structure.length }, (_, i) => doc.structure.at(i)),
    }
    expect(joinParts(jsonParts(doc, { space: 2 }))).toBe(JSON.stringify(materialized, null, 2))
  })
})

describe('parseBundler', () => {
  // A camera turned 0.3 rad about y, a point in front of it: Bundler projects
  // p = −(R X + t)/z, image (x, y) = f·p with y up about the centre.
  const a = 0.3
  const Rb = [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ]
  const tb = [0.2, -0.1, 0.5]
  const X = [0.4, 0.7, -5]
  const f = 800
  const P = Rb.map((r, i) => r[0] * X[0] + r[1] * X[1] + r[2] * X[2] + tb[i])
  const xb = (-f * P[0]) / P[2],
    yb = (-f * P[1]) / P[2]
  const text = [
    '# Bundle file v0.3',
    '2 1',
    `${f} 0 0`,
    ...Rb.map((r) => r.join(' ')),
    tb.join(' '),
    '0 0 0',
    '0 0 0',
    '0 0 0',
    '0 0 0',
    '0 0 0',
    X.join(' '),
    '200 100 50',
    `1 0 12 ${xb} ${yb}`,
  ].join('\n')

  it('turns the Bundler camera into an OpenCV pose that sees the point where Bundler did', () => {
    const m = parseSfmText(text, 'bundle.out', { listText: 'images/a.jpg 0 800\nimages/b.jpg\n' })
    expect(m.format).toBe('Bundler bundle.out')
    // The second camera is all zeros: Bundler did not place it.
    expect(m.images.map((im) => im.name)).toEqual(['images/a.jpg'])
    expect(m.warnings.map((w) => render(w)).join(' ')).toMatch(/did not place/)
    const { R, t, K } = m.images[0]
    const c = R.map((r, i) => r[0] * X[0] + r[1] * X[1] + r[2] * X[2] + t[i])
    expect(c[2]).toBeGreaterThan(0) // in front, looking down +z
    const w = 1000,
      h = 600
    const view = m.points[0].views[0]
    expect(m.viewsCentered).toBe(true)
    expect((K.fx * c[0]) / c[2] + w / 2).toBeCloseTo(view.x + w / 2, 6)
    expect((K.fy * c[1]) / c[2] + h / 2).toBeCloseTo(view.y + h / 2, 6)
    expect(m.points[0].color).toEqual([200, 100, 50])
  })

  it('reads names with spaces from list.txt', () => {
    const list = 'images/Flight 2 a.jpg 0 812.5\n'
    expect(parseBundler(text, list).images[0].name).toBe(
      parseBundler(text, 'images/x.jpg').images[0].name.replace('x', 'Flight 2 a'),
    )
  })

  it('says when list.txt is missing', () => {
    expect(
      parseBundler(text)
        .warnings.map((w) => render(w))
        .join(' '),
    ).toMatch(/No list\.txt/)
    expect(render(parseBundler(text).warnings[0], 'de')).toMatch(/^Keine list\.txt/)
  })
})

describe('imported lenses (transforms.json, OpenMVG, NVM)', () => {
  it("reads a nerfstudio OPENCV and OPENCV_FISHEYE lens as WebSfM's", () => {
    expect(lensFromTransforms({ camera_model: 'OPENCV', k1: -0.1, k2: 0.02, p1: 0.001, p2: -0.002 }).lens).toEqual({
      k1: -0.1,
      k2: 0.02,
      k3: 0,
      p1: 0.001,
      p2: -0.002,
    })
    expect(lensFromTransforms({ camera_model: 'OPENCV_FISHEYE', k1: 0.05, k4: -0.001 }).lens).toEqual({
      fisheye: true,
      k1: 0.05,
      k2: 0,
      k3: 0,
      k4: -0.001,
    })
    expect(lensFromTransforms({ camera_model: 'PINHOLE' }).lens).toBeNull()
    expect(lensFromTransforms({ camera_model: 'EQUIRECTANGULAR' }).unsupported).toBe('EQUIRECTANGULAR')
  })

  it("reads OpenMVG's radial, Brown (t1, t2 = p1, p2) and fisheye intrinsics", () => {
    expect(lensFromOpenMvg({ type: 'pinhole_radial_k3', disto_k3: [-0.2, 0.05, -0.01] }).lens).toEqual({
      k1: -0.2,
      k2: 0.05,
      k3: -0.01,
      p1: 0,
      p2: 0,
    })
    expect(lensFromOpenMvg({ type: 'pinhole_brown_t2', disto_t2: [-0.2, 0.05, 0, 0.001, -0.003] }).lens).toMatchObject({
      p1: 0.001,
      p2: -0.003,
    })
    expect(lensFromOpenMvg({ type: 'spherical' }).type).toBe('spherical')
    // In a file: the lens rides on the camera, the polymorphic name picks the model.
    const parsed = parseOpenMvg({
      views: [
        {
          key: 0,
          value: {
            ptr_wrapper: {
              data: { id_view: 0, id_pose: 0, id_intrinsic: 0, filename: 'a.jpg', width: 100, height: 80 },
            },
          },
        },
      ],
      intrinsics: [
        {
          key: 0,
          value: {
            polymorphic_name: 'pinhole_radial_k1',
            ptr_wrapper: { data: { focal_length: 90, principal_point: [50, 40], disto_k1: [-0.15] } },
          },
        },
      ],
      extrinsics: [
        {
          key: 0,
          value: {
            rotation: [
              [1, 0, 0],
              [0, 1, 0],
              [0, 0, 1],
            ],
            center: [0, 0, 0],
          },
        },
      ],
      structure: [],
    })
    expect(parsed.images[0].lens).toEqual({ k1: -0.15, k2: 0, k3: 0, p1: 0, p2: 0 })
  })

  it('warns when NVM cameras carry a radial distortion it cannot import', () => {
    const parsed = parseNvm('NVM_V3\n1\na.jpg 1000 1 0 0 0 1 2 3 -0.05 0\n0\n0')
    expect(parsed.warnings.some((w) => /radial distortion/.test(render(w)))).toBe(true)
    expect(parseNvm('NVM_V3\n1\na.jpg 1000 1 0 0 0 1 2 3 0 0\n0\n0').warnings).toHaveLength(1)
  })
})

describe('OpenMVG sfm_data as OpenMVG itself reads and writes it', () => {
  // The intrinsics of a file OpenMVG 2.1 wrote: a lens model is named at its first camera only.
  const intrinsic = (key, id, name, data) => ({
    key,
    value: {
      polymorphic_id: id,
      ...(name ? { polymorphic_name: name } : {}),
      ptr_wrapper: { id: 2147483650 + key, data: { width: 80, height: 60, focal_length: 90, ...data } },
    },
  })
  const file = {
    sfm_data_version: '0.3',
    views: [1, 2, 3].map((k) => ({
      key: k,
      value: {
        polymorphic_id: 1073741824,
        ptr_wrapper: {
          id: 2147483648 + k,
          data: { filename: `${k}.jpg`, width: 80, height: 60, id_view: k, id_intrinsic: k, id_pose: k },
        },
      },
    })),
    intrinsics: [
      intrinsic(3, 2147483649, 'pinhole_brown_t2', { disto_t2: [-0.3, 0, 0, 0.001, 0.002] }),
      intrinsic(2, 2147483650, 'pinhole_radial_k3', { disto_k3: [-0.2, 0.03, 0] }),
      intrinsic(1, 2, null, { disto_k3: [-0.1, 0.02, 0] }),
    ],
    extrinsics: [1, 2, 3].map((key) => ({
      key,
      value: {
        rotation: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        center: [key, 0, 0],
      },
    })),
  }

  it('reads the lens of every camera, not only the first of its model', () => {
    const { images, warnings } = parseOpenMvg(file)
    expect(images.map((im) => im.lens)).toEqual([
      { k1: -0.1, k2: 0.02, k3: 0, p1: 0, p2: 0 },
      { k1: -0.2, k2: 0.03, k3: 0, p1: 0, p2: 0 },
      { k1: -0.3, k2: 0, k3: 0, p1: 0.001, p2: 0.002 },
    ])
    expect(warnings).toEqual([])
  })

  it('writes what OpenMVG asks of each view and camera: a type, and a number of its own', () => {
    const R = file.extrinsics[0].value.rotation
    const model = {
      images: [1, 2].map((k) => ({
        ...{ imageId: k, cameraId: k, name: `${k}.jpg`, width: 80, height: 60, points2D: [] },
        ...{ R, t: [0, 0, k], K: { fx: 90, fy: 90, cx: 39.5, cy: 29.5 } },
      })),
      points3D: [],
    }
    const doc = buildOpenMvg(model)
    const first = 0x80000000
    expect(doc.views.map((v) => v.value.polymorphic_id)).toEqual([0x40000000, 0x40000000])
    expect(doc.intrinsics.map(({ value: v }) => [v.polymorphic_id, v.polymorphic_name])).toEqual([
      [first + 1, 'pinhole'],
      [1, undefined],
    ])
    const ids = [...doc.views, ...doc.intrinsics].map((x) => x.value.ptr_wrapper.id)
    expect(ids).toEqual([first + 1, first + 2, first + 3, first + 4])
  })
})
