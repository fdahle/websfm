// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What each step of Sparse Reconstruction does to this project (ReconstructModal.vue):
// the one-line effects under its numbered steps. Each line is a message (core/i18n); its
// words are in core/i18n/<lang>/sparse.js.
import { msg, scoped } from '../i18n/msg.js'
import { resolveExistingCameras } from '../sfm/extendModel.js'

const S = scoped('sparse')

// Self-calibration's options, as the catalogue names their terms.
const TERMS = {
  'f': 'f',
  'f,cxcy': 'fc',
  'f,k1': 'fk1',
  'f,cxcy,k1,k2,k3': 'fck3',
  'f,cxcy,k1,k2,k3,k4': 'fck4',
  'f,cxcy,k1,k2,k3,p,b1,b2': 'fck3pb',
}

// project: { linkedImages (images in a usable matched pair), pairs (usable pairs),
// timedImages (images with a capture time), rigs (multispectral rigs: [{ label, bands,
// captures, reference }]), sensors, autoReason (why `auto` self-calibrates as it does here, or null),
// splits (the camera groups that may hold photos of more than one camera:
// [{ label, groups }], from core/sensors/splitSuggestions.js), control (the GCPs and
// camera positions the solve is held to, { gcps, positions }, or null when not known) }
// `splits` is the warning above the steps, '' when there is none.
// With `s.addToModel` (Add to the model), project also has { modelCameras, newImages,
// hasProducts }, and the effects describe adding the new images to the model.
export function sparseEffects(
  s,
  {
    linkedImages = 0,
    pairs = 0,
    timedImages = 0,
    rigs = [],
    sensors = 0,
    autoReason = null,
    modelCameras = 0,
    newImages = 0,
    splits = [],
    control = null,
  } = {},
) {
  const gates = { min: s.minMatchesForRegistration, px: s.reprjThreshold }
  if (s.addToModel) {
    return {
      register: S('effect.add.register', { n: newImages, cams: modelCameras, ...gates }),
      ba: s.baIterations > 0 ? S('effect.add.ba', { it: s.baIterations }) : S('effect.add.baOff'),
      calibration: S('effect.add.calibration'),
      rollingShutter: S('effect.add.rollingShutter'),
      cameraRig: S('effect.add.rig'),
      refraction: S('effect.add.refraction'),
    }
  }
  const ba = s.baIterations > 0
  let register = !pairs ? S('effect.register.noPairs') : S('effect.register.on', { n: linkedImages, pairs, ...gates })
  if (pairs && s.guidedMatching === 'on') register = S('effect.register.guided', { line: register })

  const per = sensors ? S('effect.sensors', { n: sensors }) : ''
  const v = s.refineIntrinsics
  let calibration = !ba
    ? S('effect.calibration.notUsed')
    : v === 'none'
      ? S('effect.calibration.none', { per })
      : v === 'auto'
        ? autoReason
          ? S('effect.calibration.reason', { per, reason: autoReason })
          : S('effect.calibration.auto', { per })
        : S('effect.calibration.solved', { per, terms: TERMS[v] ? S(`effect.terms.${TERMS[v]}`) : String(v) })
  if (unheldCalibration(s, control)) calibration = S('effect.calibration.loose', { line: calibration })

  const rollingShutter =
    s.rollingShutter !== 'on'
      ? S('effect.rollingShutter.off')
      : !ba
        ? S('effect.rollingShutter.notUsed')
        : timedImages < 3
          ? timedImages
            ? S('effect.rollingShutter.few', { n: timedImages })
            : S('effect.rollingShutter.none')
          : S('effect.rollingShutter.on', { n: timedImages })
  const rig = rigs[0]
  const cameraRig = !rig
    ? S('effect.rig.none')
    : s.cameraRig === 'off'
      ? S('effect.rig.off', { bands: rig.bands, label: rig.label })
      : S('effect.rig.on', {
          captures: rig.captures,
          label: rig.label,
          bands: rig.bands,
          reference: rig.reference || S('effect.rig.reference'),
          others: rigs.length > 1 ? S('effect.rig.others', { n: rigs.length - 1 }) : '',
        })
  const refraction =
    s.atmosphericRefraction === 'off'
      ? S('effect.refraction.off')
      : !ba
        ? S('effect.refraction.notUsed')
        : S('effect.refraction.on')
  return {
    register,
    ba: ba ? S('effect.ba.on', { it: s.baIterations }) : S('effect.ba.off'),
    calibration,
    rollingShutter,
    cameraRig,
    refraction,
    splits: splitWarning(splits),
  }
}

// Self-calibration that solves lens distortion with nothing to hold the block to: no GCP
// and no camera position. Over flat ground the radial terms then trade with a bend of the
// whole block. Unknown control (null) is not warned of.
function unheldCalibration(s, control) {
  if (!control || control.gcps > 0 || control.positions > 0) return false
  if (!(s.baIterations > 0) || s.addToModel) return false
  const v = s.refineIntrinsics
  return v === 'auto' || /k1/.test(v ?? '')
}

// The steps' short facts for the dialog's step chain (≤ SHORT_MAX characters).
export function sparseShorts(
  s,
  { linkedImages = 0, pairs = 0, timedImages = 0, rigs = [], newImages = 0, control = null } = {},
) {
  const ba = s.baIterations > 0
  const off = msg('common.off')
  if (s.addToModel)
    return {
      register: S('short.add.register', { n: newImages }),
      ba: ba ? S('short.add.ba') : off,
      calibration: S('short.add.calibration'),
      rollingShutter: off,
      cameraRig: off,
      refraction: off,
    }
  const v = s.refineIntrinsics
  const cal = !ba ? S('short.notUsed') : v === 'none' ? off : v === 'auto' ? S('short.auto') : v.replace(/,/g, ', ')
  return {
    register: !pairs
      ? S('short.matchFirst')
      : s.guidedMatching === 'on'
        ? S('short.guided', { line: S('short.register', { n: linkedImages, px: s.reprjThreshold }) })
        : S('short.register', { n: linkedImages, px: s.reprjThreshold }),
    ba: ba ? S('short.ba', { n: s.baIterations }) : off,
    calibration: unheldCalibration(s, control) ? S('short.noControl', { cal }) : cal,
    rollingShutter: s.rollingShutter !== 'on' ? off : timedImages < 3 ? S('short.noTimes') : S('short.readout'),
    cameraRig: !rigs.length
      ? S('short.noRig')
      : s.cameraRig === 'off'
        ? off
        : S('short.captures', { n: rigs[0].captures }),
    refraction: s.atmosphericRefraction === 'off' ? off : !ba ? S('short.notUsed') : S('short.corrected'),
  }
}

// A camera group with photos of more than one camera gets one calibration for all of
// them, whatever self-calibration does.
function splitWarning(splits) {
  if (!splits.length) return ''
  const [first, ...rest] = splits
  return rest.length
    ? S('effect.splits.many', { label: first.label, n: rest.length })
    : S('effect.splits.one', { label: first.label, groups: first.groups })
}

// The mode line above the steps: what Add to the model or Rebuild does to this project.
//   project: { modelCameras, newImages, hasProducts, blocker (extensionBlocker, or null) }
export function sparseModeEffect(s, { modelCameras = 0, newImages = 0, hasProducts = false, blocker = null } = {}) {
  const products = hasProducts ? 'yes' : 'no'
  if (!s.addToModel) return modelCameras ? S('effect.mode.replace', { n: modelCameras, products }) : ''
  if (blocker) return S('effect.mode.blocked', { why: blocker })
  const mode = resolveExistingCameras(s.existingCameras, { hasProducts })
  const auto = s.existingCameras === 'auto' ? 'yes' : 'no'
  return S(mode === 'fixed' ? 'effect.mode.fixed' : 'effect.mode.refined', {
    n: newImages,
    cams: modelCameras,
    products,
    auto,
  })
}
