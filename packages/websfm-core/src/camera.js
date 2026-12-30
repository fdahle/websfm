// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A caller's camera as the solver's EXIF record and sensor (core/sfm/reconstruction.js
// resolveK, core/sfm/distortion.js).
import {
  DISTORTION_MODELS,
  DISTORTION_COEFFS,
  FRAME_COEFFS,
  coeffsForModel,
  isFisheyeModel,
  distortionOf,
} from '../../../src/core/sfm/distortion.js'
import { emptyFiducialCalibration } from '../../../src/core/sfm/fiducialModel.js'
import { centreToMarkPx } from '../../../src/core/sfm/pixelConvention.js'
import { filmScannerOf } from '../../../src/core/io/scanners.js'
import { exposureOf } from '../../../src/core/products/colourGains.js'
import { warpOf } from './shutter.js'

const MODELS = new Set(DISTORTION_MODELS.map((m) => m.id))
const FIXABLE = ['focal', 'cx', 'cy', ...DISTORTION_COEFFS]
// The frame's b1, b2 go with every lens but a fisheye.
const termsOf = (model) => (isFisheyeModel(model) ? coeffsForModel(model) : [...coeffsForModel(model), ...FRAME_COEFFS])

const number = (v, what) => {
  if (v == null) return null
  if (!Number.isFinite(v)) throw new TypeError(`${what} must be a number`)
  return v
}

// EXIF tags as an EXIF reader names them → the names the solver reads. A film scan's may
// describe the scanner, which says nothing about the photo (core/io/metadata.js).
function metaOf(tags, width, height) {
  const exif = tags && !filmScannerOf(tags.Make, tags.Model) ? tags : {}
  const unit = exif.FocalPlaneResolutionUnit
  return {
    width,
    height,
    focalLength35: exif.FocalLengthIn35mmFormat ?? exif.FocalLengthIn35mmFilm ?? null,
    focalLength: exif.FocalLength ?? null,
    focalPlaneXRes: exif.FocalPlaneXResolution ?? null,
    focalPlaneResUnit: { inches: 2, inch: 2, cm: 3, centimeters: 3, mm: 4 }[unit] ?? unit ?? null,
    make: exif.Make ?? null,
    model: exif.Model ?? null,
    orientation: tags?.Orientation ?? null,
    // The solver takes how fast a camera moved from these (core/sfm/rollingShutter.js).
    dateTime: exif.DateTimeOriginal ?? exif.CreateDate ?? exif.DateTimeDigitized ?? null,
    subSecTime: exif.SubSecTimeOriginal ?? exif.SubSecTime ?? null,
  }
}

/** What a photo's EXIF tags say of its exposure, which the products match colours by; null without. */
export function exposureOfTags(exif) {
  if (!exif || filmScannerOf(exif.Make, exif.Model)) return null
  // Some readers give the ISO as a list, and each its own name.
  const first = (v) => Number(Array.isArray(v) || ArrayBuffer.isView(v) ? v[0] : v) || null
  const found = exposureOf({
    exposureTime: first(exif.ExposureTime),
    iso: first(exif.ISO ?? exif.ISOSpeedRatings ?? exif.PhotographicSensitivity),
    fNumber: first(exif.FNumber),
  })
  return Object.values(found).some((v) => v > 0) ? found : null
}

/** A photo's camera data that two photos of one camera share: its EXIF tags but for the picture's own. */
export function sharedCameraData({ exif, ...camera }) {
  const { orientation: _, width: _w, height: _h, dateTime: _d, subSecTime: _s, ...tags } = metaOf(exif)
  return { ...camera, tags }
}

const TRANSFORMS = { conformal: 2, affine: 3, projective: 4 }

// A film camera's certificate as the app's sensor keeps one (core/sfm/fiducialModel.js). A
// mark's name is both its place on the scan and its place on the certificate.
function filmCalibration(film) {
  const { focal, principalPoint = [0, 0], marks, transform = 'affine' } = film
  if (!(focal > 0)) throw new TypeError('camera.film.focal is the focal length in millimetres')
  if (!Object.hasOwn(TRANSFORMS, transform))
    throw new RangeError(`camera.film.transform is ${Object.keys(TRANSFORMS).join(', ')}`)
  if (!Array.isArray(marks) || marks.length < 3) throw new TypeError('camera.film.marks needs at least three marks')
  for (const m of marks)
    if (m.name == null || !Number.isFinite(m.x) || !Number.isFinite(m.y))
      throw new TypeError('A mark of camera.film needs name, x and y (millimetres)')
  if (new Set(marks.map((m) => String(m.name))).size !== marks.length)
    throw new Error('Two marks of camera.film have the same name')
  return {
    ...emptyFiducialCalibration(focal),
    transform,
    slotMap: Object.fromEntries(marks.map((m) => [String(m.name), String(m.name)])),
    marks: marks.map((m) => ({ id: String(m.name), xMm: m.x, yMm: m.y })),
    ppxMm: principalPoint[0],
    ppyMm: principalPoint[1],
  }
}

/** A film scan's marks as the solver takes them; undefined for any other photo. */
export function fiducialInput(image) {
  const film = image.camera?.film
  if (!film) return undefined
  const names = new Set(film.marks.map((m) => String(m.name)))
  const marks = (image.fiducials ?? []).filter((m) => names.has(String(m.name)))
  const need = Math.max(3, TRANSFORMS[film.transform ?? 'affine'])
  if (marks.length < need)
    throw new Error(
      `The film scan "${image.id}" has ${marks.length} of its camera's fiducial marks and needs ${need}: ` +
        'add marks to its fiducials, or leave it out',
    )
  return marks.map((m) => {
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y))
      throw new TypeError(`A fiducial mark of "${image.id}" needs x and y`)
    return { slot: String(m.name), px: centreToMarkPx(m.x), py: centreToMarkPx(m.y) }
  })
}

export function cameraInput(camera, width, height) {
  const c = camera ?? {}
  if (c.film && [c.focal, c.cx, c.cy].some((v) => v != null))
    throw new TypeError('A film camera has its focal length and principal point in camera.film, in millimetres')
  const lens = c.lens ?? {}
  const model = lens.model ?? 'brown'
  if (!MODELS.has(model)) throw new RangeError(`Unknown lens model "${model}": use ${[...MODELS].join(', ')}`)
  for (const k of Object.keys(lens))
    if (k !== 'model' && !termsOf(model).includes(k)) throw new RangeError(`A ${model} lens has no term "${k}"`)
  const fixed = c.fixed === true ? FIXABLE : c.fixed || []
  for (const k of fixed) if (!FIXABLE.includes(k)) throw new RangeError(`Cannot fix "${k}": use ${FIXABLE.join(', ')}`)
  const focal = number(c.focal, 'camera.focal')
  if (focal != null && !(focal > 0)) throw new RangeError('camera.focal must be positive (pixels)')
  return {
    meta: metaOf(c.exif, width, height),
    sensor: {
      kind: c.film ? 'film' : 'digital',
      ...(c.film ? { fiducialCalibration: filmCalibration(c.film) } : {}),
      focal,
      focalUnit: 'px',
      cx: number(c.cx, 'camera.cx'),
      cy: number(c.cy, 'camera.cy'),
      // Each scan of one film camera has a size of its own.
      width: c.film ? null : width,
      height: c.film ? null : height,
      ...Object.fromEntries(DISTORTION_COEFFS.map((k) => [k, number(lens[k], `camera.lens.${k}`) ?? 0])),
      distortionModel: model,
      fixed: [...fixed],
    },
  }
}

/** A camera of the model as the operations take it, without its pixels. */
export const solvedCamera = (c) => ({
  uuid: String(c.id),
  name: c.name ?? String(c.id),
  R: c.R,
  t: c.t,
  K: c.K,
  dist: c.lens ? distortionOf(cameraInput({ lens: c.lens }, c.width, c.height).sensor) : null,
  width: c.width,
  height: c.height,
  // How a film scan lies on its film, by the two names the operations have for it.
  fid: c.film ?? null,
  fiducial: c.film ?? null,
  refraction: c.refraction ?? null,
  rs: warpOf(c),
  exposure: c.exposure ?? null,
})
