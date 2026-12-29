// A caller's camera as the solver's EXIF record and sensor (core/sfm/reconstruction.js
// resolveK, core/sfm/distortion.js).
import {
  DISTORTION_MODELS,
  DISTORTION_COEFFS,
  FRAME_COEFFS,
  coeffsForModel,
  isFisheyeModel,
} from '../../../src/core/sfm/distortion.js'

const MODELS = new Set(DISTORTION_MODELS.map((m) => m.id))
const FIXABLE = ['focal', 'cx', 'cy', ...DISTORTION_COEFFS]
// The frame's b1, b2 go with every lens but a fisheye.
const termsOf = (model) => (isFisheyeModel(model) ? coeffsForModel(model) : [...coeffsForModel(model), ...FRAME_COEFFS])

const number = (v, what) => {
  if (v == null) return null
  if (!Number.isFinite(v)) throw new TypeError(`${what} must be a number`)
  return v
}

// EXIF tags as an EXIF reader names them → the names the solver reads.
function metaOf(exif = {}, width, height) {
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
    orientation: exif.Orientation ?? null,
  }
}

export function cameraInput(camera, width, height) {
  const c = camera ?? {}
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
      kind: 'digital',
      focal,
      focalUnit: 'px',
      cx: number(c.cx, 'camera.cx'),
      cy: number(c.cy, 'camera.cy'),
      width,
      height,
      ...Object.fromEntries(DISTORTION_COEFFS.map((k) => [k, number(lens[k], `camera.lens.${k}`) ?? 0])),
      distortionModel: model,
      fixed: [...fixed],
    },
  }
}
