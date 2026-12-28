// A caller's camera as the solver's EXIF record and sensor (core/sfm/reconstruction.js
// resolveK, core/sfm/distortion.js).
import { DISTORTION_MODELS, DISTORTION_COEFFS, coeffsForModel } from '../../../src/core/sfm/distortion.js'

const MODELS = new Set(DISTORTION_MODELS.map((m) => m.id))
// The frame's affinity terms stay out of the interface: COLMAP cannot store both.
const LENS_KEYS = DISTORTION_COEFFS.filter((k) => k !== 'b1' && k !== 'b2')
const FIXABLE = ['focal', 'cx', 'cy', ...LENS_KEYS]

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
    if (k !== 'model' && !coeffsForModel(model).includes(k)) throw new RangeError(`A ${model} lens has no term "${k}"`)
  const fixed = c.fixed === true ? FIXABLE : (c.fixed ?? [])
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
      ...Object.fromEntries(LENS_KEYS.map((k) => [k, number(lens[k], `camera.lens.${k}`) ?? 0])),
      distortionModel: model,
      fixed: [...fixed],
    },
  }
}
