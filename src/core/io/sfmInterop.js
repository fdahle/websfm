// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Small, pure readers for browser-friendly SfM interchange formats. They all
// normalize to the same world-to-camera/OpenCV boundary consumed by the store.

import { PART_CHARS, lineParts, lazyArray } from './parts.js'
import { COLMAP_PX } from './colmapModel.js'
import { scoped } from '../i18n/msg.js'
import { cameraCenter } from '../sfm/geometry.js'
import { transpose3 } from '../mat3.js'
const W = scoped('importWarn')

const mul3v = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])

function quatToRotation([w, x, y, z]) {
  const n = Math.hypot(w, x, y, z) || 1
  w /= n
  x /= n
  y /= n
  z /= n
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ]
}

function angleAxisToRotation(v) {
  const a = Math.hypot(...v)
  if (!a)
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]
  const [x, y, z] = v.map((n) => n / a),
    c = Math.cos(a),
    s = Math.sin(a),
    t = 1 - c
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ]
}

// A transforms.json camera's lens (nerfstudio: `camera_model` OPENCV with k1, k2, k3,
// p1, p2, or OPENCV_FISHEYE with k1–k4; the same models and order as WebSfM's), null for
// none; `unsupported` names a model WebSfM has no lens for.
export function lensFromTransforms(v) {
  const k = (n) => (Number.isFinite(v?.[n]) ? v[n] : 0)
  const model = String(v?.camera_model ?? '').toUpperCase()
  if (model === 'OPENCV_FISHEYE') {
    const lens = { fisheye: true, k1: k('k1'), k2: k('k2'), k3: k('k3'), k4: k('k4') }
    return { lens: [lens.k1, lens.k2, lens.k3, lens.k4].some((x) => x) ? lens : null }
  }
  if (model && model !== 'OPENCV' && model !== 'PINHOLE') return { lens: null, unsupported: model }
  const lens = { k1: k('k1'), k2: k('k2'), k3: k('k3'), p1: k('p1'), p2: k('p2') }
  return { lens: Object.values(lens).some((x) => x) ? lens : null }
}

export function parseTransformsJson(data) {
  const root = typeof data === 'string' ? JSON.parse(data) : data
  if (!Array.isArray(root?.frames)) throw new Error('Not a transforms.json file (frames missing)')
  const unsupported = new Set()
  const images = root.frames.map((frame, i) => {
    const m = frame.transform_matrix
    if (!Array.isArray(m) || m.length !== 4) throw new Error(`transforms frame ${i}: invalid transform_matrix`)
    // c2w_gl → c2w_cv by flipping camera Y/Z columns, then invert.
    const c2w = [
      [m[0][0], -m[0][1], -m[0][2]],
      [m[1][0], -m[1][1], -m[1][2]],
      [m[2][0], -m[2][1], -m[2][2]],
    ]
    const R = transpose3(c2w),
      C = [m[0][3], m[1][3], m[2][3]]
    const t = mul3v(R, C).map((x) => -x)
    const v = { ...root, ...frame }
    const { lens, unsupported: other } = lensFromTransforms(v)
    if (other) unsupported.add(other)
    return {
      externalId: i + 1,
      imageId: i + 1,
      name: frame.file_path,
      width: v.w,
      height: v.h,
      // nerfstudio and instant-ngp put pixel centres at +½, WebSfM at 0.
      K: { fx: v.fl_x, fy: v.fl_y ?? v.fl_x, cx: v.cx - 0.5, cy: v.cy - 0.5 },
      ...(lens ? { lens } : {}),
      R,
      t,
    }
  })
  return {
    format: 'transforms.json',
    images,
    points: [],
    warnings: [
      W('noTracks'),
      ...(unsupported.size ? [W('lens', { format: 'transforms.json', lenses: [...unsupported].join(', ') })] : []),
    ],
  }
}

// A camera line is `<name> <f> <qw qx qy qz> <Cx Cy Cz> <r> 0` (some writers leave the
// last 0 out). VisualSFM writes the spaces of a name as `"` (ccwu.me/vsfm/doc.html ▸
// N-View Match), COLMAP as they are, so the numbers are read from the line's end.
const NVM_CAMERA = /^(.+?)((?:\s+[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?){9,10})$/i
const nvmCamera = (line) => {
  const m = NVM_CAMERA.exec(line ?? '')
  if (!m) throw new Error(`Not an NVM camera line: ${String(line ?? '(missing)').slice(0, 80)}`)
  return [m[1].replaceAll('"', ' '), ...m[2].trim().split(/\s+/)]
}
const nvmName = (name) => name.replace(/\s/g, '"')

export function parseNvm(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!/^NVM_V3/i.test(lines[0] ?? '')) throw new Error('Not an NVM_V3 file')
  let p = 1
  const n = Number(lines[p++]),
    images = []
  let distorted = 0
  for (let i = 0; i < n; i++) {
    const a = nvmCamera(lines[p++]),
      focal = Number(a[1]),
      R = quatToRotation(/** @type {[number, number, number, number]} */ (a.slice(2, 6).map(Number))),
      C = a.slice(6, 9).map(Number)
    // r, VisualSFM's radial term, is the inverse of a Brown k1 (it maps measured pixels
    // to undistorted ones) and is not read.
    if (Number(a[9]) !== 0 && Number.isFinite(Number(a[9]))) distorted++
    images.push({
      externalId: i,
      imageId: i,
      name: a[0],
      K: { fx: focal, fy: focal, cx: null, cy: null },
      R,
      t: mul3v(R, C).map((x) => -x),
    })
  }
  const pointCount = Number(lines[p++] ?? 0),
    points = []
  for (let i = 0; i < pointCount; i++) {
    const a = lines[p++].split(/\s+/),
      views = [],
      count = Number(a[6])
    for (let k = 0; k < count; k++) {
      const o = 7 + k * 4,
        imageId = Number(a[o]),
        im = images[imageId]
      if (im) views.push({ imageId, name: im.name, x: Number(a[o + 2]), y: Number(a[o + 3]) })
    }
    points.push({ xyz: a.slice(0, 3).map(Number), color: a.slice(3, 6).map(Number), error: -1, views })
  }
  return {
    format: 'VisualSFM NVM v3',
    images,
    points,
    // NVM measurements are about the principal point (the image centre), as Bundler's.
    viewsCentered: true,
    warnings: [W('nvmPrincipal'), ...(distorted ? [W('nvmDistortion', { n: distorted, total: n })] : [])],
  }
}

// The numbers of the library OpenMVG reads and writes its files with (cereal): an object or
// a type name has a number of its own, plus this at its first mention; a view is of the type
// its list holds, which has a flag instead of a name.
const CEREAL_FIRST = 0x80000000
const CEREAL_SAME_TYPE = 0x40000000

export function parseOpenMvg(data) {
  const root = typeof data === 'string' ? JSON.parse(data) : data
  if (!Array.isArray(root?.views) || !Array.isArray(root?.extrinsics)) throw new Error('Not OpenMVG sfm_data.json')
  // OpenMVG writes a lens model's name once, at its first intrinsic; later ones give its number.
  const names = new Map()
  for (const { value } of root.intrinsics ?? [])
    if (value?.polymorphic_name) names.set(value.polymorphic_id % CEREAL_FIRST, value.polymorphic_name)
  const intrinsics = new Map(
    (root.intrinsics ?? []).map((x) => [
      x.key,
      {
        ...(x.value?.ptr_wrapper?.data ?? x.value?.data ?? x.value),
        type: x.value?.polymorphic_name ?? names.get(x.value?.polymorphic_id) ?? null,
      },
    ]),
  )
  const unsupported = new Set()
  const poses = new Map(root.extrinsics.map((x) => [x.key, x.value]))
  const images = root.views
    .map((x) => {
      const v = x.value?.ptr_wrapper?.data ?? x.value?.data ?? x.value,
        pose = poses.get(v.id_pose),
        intr = intrinsics.get(v.id_intrinsic) ?? {}
      if (!pose) return null
      const R = pose.rotation,
        C = pose.center
      const pp = intr.principal_point ?? [v.width / 2, v.height / 2],
        f = intr.focal_length
      const { lens, type } = lensFromOpenMvg(intr)
      if (type) unsupported.add(type)
      return {
        externalId: v.id_view,
        imageId: v.id_view,
        name: [v.local_path, v.filename].filter(Boolean).join('/'),
        width: v.width,
        height: v.height,
        K: { fx: f, fy: f, cx: pp[0], cy: pp[1] },
        ...(lens ? { lens } : {}),
        R,
        t: mul3v(R, C).map((n) => -n),
      }
    })
    .filter(Boolean)
  const byId = new Map(images.map((im) => [im.imageId, im]))
  const points = (root.structure ?? []).map((x) => ({
    xyz: x.value.X,
    color: x.value.color ?? [180, 180, 180],
    error: -1,
    views: (x.value.observations ?? [])
      .map((o) => ({ imageId: o.key, name: byId.get(o.key)?.name, x: o.value.x[0], y: o.value.x[1] }))
      .filter((v) => v.name),
  }))
  return {
    format: 'OpenMVG sfm_data.json',
    images,
    points,
    warnings: unsupported.size ? [W('lens', { format: 'OpenMVG', lenses: [...unsupported].join(', ') })] : [],
  }
}

// An OpenMVG intrinsic's lens as WebSfM's, null for none; `type` set when its model has
// no WebSfM lens. OpenMVG's radial terms act on normalised coordinates as OpenCV's; its
// Brown t1, t2 are OpenCV's p1, p2 (same formula); its fisheye is OpenCV's (θ, k1–k4).
export function lensFromOpenMvg(intr) {
  const type = intr?.type ?? 'pinhole'
  const d = (name) => (Array.isArray(intr?.[name]) ? intr[name] : [])
  const any = (lens) => (Object.values(lens).some((v) => v) ? lens : null)
  switch (type) {
    case 'pinhole':
      return { lens: null }
    case 'pinhole_radial_k1':
      return { lens: any({ k1: d('disto_k1')[0] ?? 0, k2: 0, k3: 0, p1: 0, p2: 0 }) }
    case 'pinhole_radial_k3': {
      const [k1 = 0, k2 = 0, k3 = 0] = d('disto_k3')
      return { lens: any({ k1, k2, k3, p1: 0, p2: 0 }) }
    }
    case 'pinhole_brown_t2': {
      const [k1 = 0, k2 = 0, k3 = 0, t1 = 0, t2 = 0] = d('disto_t2')
      return { lens: any({ k1, k2, k3, p1: t1, p2: t2 }) }
    }
    case 'fisheye': {
      const [k1 = 0, k2 = 0, k3 = 0, k4 = 0] = d('fisheye')
      return { lens: { fisheye: true, k1, k2, k3, k4 } }
    }
    default:
      return { lens: null, type }
  }
}

// An OpenSfM camera's lens as WebSfM's (core/sfm/distortion.js), null for none; `type`
// set when its projection has no WebSfM lens. OpenSfM's distortion acts on the same
// normalised ray coordinates (x/z, y/z) as WebSfM's, its Brown terms in OpenCV's order
// and signs, its fisheyes Kannala–Brandt in the angle.
export function lensFromOpenSfm(c) {
  const k = (n) => (Number.isFinite(c?.[n]) ? c[n] : 0)
  const type = c?.projection_type ?? 'perspective'
  const brown = (lens) => (Object.values(lens).some((v) => v) ? lens : null)
  switch (type) {
    case 'perspective':
    case 'radial':
      return { lens: brown({ k1: k('k1'), k2: k('k2'), k3: 0, p1: 0, p2: 0 }) }
    case 'simple_radial':
      return { lens: brown({ k1: k('k1'), k2: 0, k3: 0, p1: 0, p2: 0 }) }
    case 'brown':
      return { lens: brown({ k1: k('k1'), k2: k('k2'), k3: k('k3'), p1: k('p1'), p2: k('p2') }) }
    case 'fisheye':
      return { lens: { fisheye: true, k1: k('k1'), k2: k('k2'), k3: 0, k4: 0 } }
    case 'fisheye_opencv':
      return { lens: { fisheye: true, k1: k('k1'), k2: k('k2'), k3: k('k3'), k4: k('k4') } }
    default:
      return { lens: null, type }
  }
}

export function parseOpenSfm(data) {
  const raw = typeof data === 'string' ? JSON.parse(data) : data
  const root = Array.isArray(raw) ? raw[0] : raw
  if (!root?.shots || !root?.cameras) throw new Error('Not OpenSfM reconstruction.json')
  const unsupported = new Set()
  const images = Object.entries(root.shots).map(([name, shot], i) => {
    const c = root.cameras[shot.camera] ?? {},
      R = angleAxisToRotation(shot.rotation ?? [0, 0, 0]),
      scale = Math.max(c.width ?? 0, c.height ?? 0)
    const f = (c.focal_x ?? c.focal ?? 0) * scale
    const { lens, type } = lensFromOpenSfm(c)
    if (type) unsupported.add(type)
    return {
      externalId: name,
      imageId: name,
      name,
      width: c.width,
      height: c.height,
      K: {
        fx: f,
        fy: (c.focal_y ?? c.focal ?? 0) * scale,
        // OpenSfM normalises (x + ½ − w/2)/max(w, h): its pixel centres sit at +½.
        cx: (c.c_x ?? 0) * scale + c.width / 2 - 0.5,
        cy: (c.c_y ?? 0) * scale + c.height / 2 - 0.5,
      },
      R,
      t: shot.translation,
      ...(lens ? { lens } : {}),
    }
  })
  const points = Object.values(root.points ?? {}).map((x) => ({
    xyz: x.coordinates,
    color: x.color ?? [180, 180, 180],
    error: x.reprojection_error ?? -1,
    views: [],
  }))
  return {
    format: 'OpenSfM reconstruction.json',
    images,
    points,
    warnings: [
      W('openSfmNoObs'),
      ...(unsupported.size ? [W('lens', { format: 'OpenSfM', lenses: [...unsupported].join(', ') })] : []),
    ],
  }
}

// Bundler's bundle.out (v0.3), with the list.txt beside it that names its images in
// order (`images/0001.jpg [0 focal]` per line). A Bundler camera looks down −z with y up
// and its image coordinates are centred, y up: flipping y and z of the camera frame gives
// the OpenCV pose, and a view (x, y) is the pixel (x + w/2, h/2 − y), which the import
// resolves once it knows the image size (`viewsCentered`). Bundler's k1, k2 have no place
// in the imported pinhole camera; a warning says when they are not zero.
export function parseBundler(text, listText = null) {
  const rows = String(text).split(/\r?\n/)
  let p = 0
  while (p < rows.length && /^\s*#/.test(rows[p])) p++
  const values = rows.slice(p).join(' ').trim().split(/\s+/).map(Number)
  let v = 0
  const take = (n) => {
    if (v + n > values.length) throw new Error('bundle.out ends early')
    const out = values.slice(v, v + n)
    v += n
    return out
  }
  const [nCams, nPoints] = take(2)
  if (!Number.isInteger(nCams) || !Number.isInteger(nPoints)) throw new Error('Not a Bundler bundle.out file')
  const names = listText
    ? String(listText)
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/\s+\d+\s+[\d.e+-]+$/i, '')) // a name may hold spaces
        .filter(Boolean)
    : []
  const warnings = []
  if (!names.length) warnings.push(W('noList'))
  else if (names.length !== nCams) warnings.push(W('listCount', { names: names.length, cams: nCams }))
  const images = []
  let distorted = 0
  for (let i = 0; i < nCams; i++) {
    const [f, k1, k2] = take(3)
    const Rb = [take(3), take(3), take(3)]
    const tb = take(3)
    // A camera Bundler could not place is all zeros.
    if (!f) continue
    if (k1 || k2) distorted++
    images.push({
      externalId: i,
      imageId: i,
      name: names[i] ?? `camera ${i}`,
      K: { fx: f, fy: f, cx: null, cy: null },
      R: [Rb[0], Rb[1].map((x) => -x), Rb[2].map((x) => -x)],
      t: [tb[0], -tb[1], -tb[2]],
    })
  }
  const byId = new Map(images.map((im) => [im.imageId, im]))
  const points = []
  for (let i = 0; i < nPoints; i++) {
    const xyz = take(3),
      color = take(3),
      [n] = take(1)
    const views = []
    for (let k = 0; k < n; k++) {
      const [cam, , x, y] = take(4)
      const im = byId.get(cam)
      if (im) views.push({ imageId: cam, name: im.name, x, y: -y })
    }
    points.push({ xyz, color, error: -1, views })
  }
  if (distorted) warnings.push(W('bundlerDistortion', { n: distorted }))
  if (images.length < nCams) warnings.push(W('bundlerUnplaced', { n: nCams - images.length }))
  return { format: 'Bundler bundle.out', images, points, viewsCentered: true, warnings }
}

export function parseSfmText(text, fileName = '', { listText = null } = {}) {
  if (/^\s*#\s*Bundle file/i.test(text) || /\.out$/i.test(fileName)) return parseBundler(text, listText)
  if (/\.nvm$/i.test(fileName) || /^\s*NVM_V3/i.test(text)) return parseNvm(text)
  const data = JSON.parse(text)
  if (Array.isArray(data?.frames)) return parseTransformsJson(data)
  if (Array.isArray(data?.views) && Array.isArray(data?.extrinsics)) return parseOpenMvg(data)
  if ((Array.isArray(data) ? data[0] : data)?.shots) return parseOpenSfm(data)
  throw new Error('JSON is not a supported SfM project (transforms, OpenMVG, or OpenSfM)')
}

// NVM_V3 text, as bounded string parts (core/io/parts.js): one line per camera and
// per point, every point carrying its whole track.
export function* buildNvmParts(model, { partChars = PART_CHARS } = {}) {
  const nCam = model.images.length,
    nPts = model.points3D.length
  yield* lineParts(
    `NVM_V3\n\n${nCam}\n`,
    nCam + 1 + nPts,
    (k) => {
      if (k < nCam) {
        const im = model.images[k],
          c = cameraCenter({ R: im.R, t: im.t })
        return `${nvmName(im.name)} ${im.K.fx} ${im.q.join(' ')} ${c.join(' ')} 0 0`
      }
      if (k === nCam) return `\n${nPts}`
      const p = model.points3D[k - nCam - 1]
      const obs = p.track
        .map(([imageId, point2dIdx]) => {
          const im = model.images[imageId - 1],
            px = im?.points2D?.[point2dIdx]
          // points2D are in COLMAP's pixels (+½), K in WebSfM's.
          return im && px
            ? `${imageId - 1} ${point2dIdx} ${px[0] - COLMAP_PX - im.K.cx} ${px[1] - COLMAP_PX - im.K.cy}`
            : null
        })
        .filter(Boolean)
      return `${p.xyz.join(' ')} ${p.rgb.join(' ')} ${obs.length}${obs.length ? ` ${obs.join(' ')}` : ''}`
    },
    { partChars },
  )
  yield '\n0\n'
}

// OpenMVG sfm_data, with `structure` as a lazyArray: serialize with jsonParts,
// which writes one point (and its observations) at a time.
export function buildOpenMvg(model) {
  const pointer = (n, data) => ({ ptr_wrapper: { id: CEREAL_FIRST + n, data } })
  return {
    sfm_data_version: '0.3',
    root_path: '',
    views: model.images.map((im, i) => ({
      key: im.imageId,
      value: {
        polymorphic_id: CEREAL_SAME_TYPE,
        ...pointer(i + 1, {
          local_path: '',
          filename: im.name,
          width: im.width,
          height: im.height,
          id_view: im.imageId,
          id_intrinsic: im.cameraId,
          id_pose: im.imageId,
        }),
      },
    })),
    intrinsics: model.images.map((im, i) => ({
      key: im.cameraId,
      value: {
        ...(i ? { polymorphic_id: 1 } : { polymorphic_id: CEREAL_FIRST + 1, polymorphic_name: 'pinhole' }),
        ...pointer(model.images.length + i + 1, {
          width: im.width,
          height: im.height,
          focal_length: im.K.fx,
          principal_point: [im.K.cx, im.K.cy],
        }),
      },
    })),
    extrinsics: model.images.map((im) => ({
      key: im.imageId,
      value: { rotation: im.R, center: cameraCenter({ R: im.R, t: im.t }) },
    })),
    structure: lazyArray(model.points3D.length, (i) => {
      const p = model.points3D[i]
      return {
        key: p.point3dId,
        value: {
          X: p.xyz,
          color: p.rgb,
          observations: p.track.map(([imageId, point2dIdx]) => ({
            key: imageId,
            // In WebSfM's pixels, as principal_point: points2D are COLMAP's (+½).
            value: {
              id_feat: point2dIdx,
              x: model.images[imageId - 1].points2D[point2dIdx].slice(0, 2).map((v) => v - COLMAP_PX),
            },
          })),
        },
      }
    }),
    control_points: [],
  }
}
