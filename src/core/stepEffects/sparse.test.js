// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { sparseEffects as effects, sparseShorts as shorts, sparseModeEffect as modeEffect } from './sparse.js'
import { RECONSTRUCT_DEFAULTS } from '../defaults.user.js'
import { render, renderAll } from '../i18n/index.js'

// The English the dialog shows (each line is a message).
const sparseEffects = (s, project) => renderAll(effects(s, project))
const sparseShorts = (s, project) => renderAll(shorts(s, project))
const sparseModeEffect = (s, project) => render(modeEffect(s, project))

const project = { linkedImages: 42, pairs: 300, sensors: 1, autoReason: null }

describe('sparseEffects', () => {
  it('names the images that can join and the registration gates', () => {
    const e = sparseEffects(RECONSTRUCT_DEFAULTS, project)
    expect(e.register).toMatch(/^42 images linked by 300 matched pairs can join the model/)
    expect(e.register).toContain(`at least ${RECONSTRUCT_DEFAULTS.minMatchesForRegistration} of its tie points`)
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, {}).register).toMatch(/^Match features first/)
  })

  it('says when guided matching searches the pairs again', () => {
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, project).register).not.toMatch(/searched again/)
    const on = { ...RECONSTRUCT_DEFAULTS, guidedMatching: 'on' }
    expect(sparseEffects(on, project).register).toMatch(/each pair is searched again/)
    expect(sparseEffects(on, {}).register).toMatch(/^Match features first/)
    expect(sparseShorts(on, project).register).toMatch(/ · guided$/)
    expect(sparseShorts(RECONSTRUCT_DEFAULTS, project).register).not.toMatch(/guided/)
  })

  it('ties self-calibration to bundle adjustment', () => {
    expect(sparseEffects({ ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'f' }, project).calibration).toBe(
      'Solved for each sensor (1 sensor): the focal length.',
    )
    const off = sparseEffects({ ...RECONSTRUCT_DEFAULTS, baIterations: 0 }, project)
    expect(off.ba).toMatch(/^Off/)
    expect(off.calibration).toMatch(/^Not used/)
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, { ...project, autoReason: 'EXIF only.' }).calibration).toMatch(
      /^This project \(1 sensor\): EXIF only\.$/,
    )
  })

  it('warns when solved distortion has nothing to hold the block to', () => {
    const none = { gcps: 0, positions: 0 }
    const radial = { ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'f,cxcy,k1,k2,k3' }
    const loose = sparseEffects(radial, { ...project, control: none })
    expect(loose.calibration).toMatch(/^Solved for each sensor .*radial k1–k3\. Nothing holds the block’s shape/)
    expect(sparseShorts(radial, { ...project, control: none }).calibration).toBe('f, cxcy, k1, k2, k3 · no control')
    expect(
      sparseEffects({ ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'auto' }, { ...project, control: none }).calibration,
    ).toContain('Nothing holds')
    // Any GCP or camera position holds it; a focal alone cannot bend the block; unknown control says nothing.
    for (const [settings, control] of [
      [radial, { gcps: 3, positions: 0 }],
      [radial, { gcps: 0, positions: 40 }],
      [{ ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'f' }, none],
      [{ ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'none' }, none],
      [{ ...radial, baIterations: 0 }, none],
      [radial, null],
    ]) {
      expect(sparseEffects(settings, { ...project, control }).calibration).not.toContain('Nothing holds')
      expect(sparseShorts(settings, { ...project, control }).calibration).not.toContain('no control')
    }
  })

  it('warns of a camera group that may hold photos of more than one camera', () => {
    const one = sparseEffects(
      { ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'f' },
      {
        ...project,
        splits: [{ label: 'Camera L', groups: 2 }],
      },
    )
    expect(one.calibration).toBe('Solved for each sensor (1 sensor): the focal length.')
    expect(one.splits).toBe(
      'Camera L may hold photos of 2 cameras, which would share one calibration: split it in Sensors first ' +
        '(right-click it, then Split camera group…).',
    )
    const two = sparseEffects(RECONSTRUCT_DEFAULTS, {
      ...project,
      splits: [
        { label: 'Camera L', groups: 2 },
        { label: 'Camera V', groups: 3 },
      ],
    })
    expect(two.splits).toMatch(/^Camera L and 1 other camera group may each hold .* split them in Sensors first/)
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, project).splits).toBe('')
  })

  it('describes adding images to the model', () => {
    const add = { ...RECONSTRUCT_DEFAULTS, addToModel: true }
    const e = sparseEffects(add, { ...project, modelCameras: 412, newImages: 38 })
    expect(e.register).toMatch(/^38 new images can join the model's 412 cameras\./)
    expect(e.ba).toMatch(/model's cameras hold them in place/)
    expect(e.calibration).toMatch(/^Off while adding images/)
  })
})

describe('sparseModeEffect', () => {
  const p = { modelCameras: 412, newImages: 38 }
  it('says what Auto chose and why', () => {
    expect(sparseModeEffect({ addToModel: true, existingCameras: 'auto' }, { ...p, hasProducts: true })).toBe(
      '38 new images join the model; its 412 cameras stay where they are, so depth maps, clouds and rasters ' +
        'built from them stay current (Auto: something was built from them).',
    )
    expect(sparseModeEffect({ addToModel: true, existingCameras: 'auto' }, p)).toBe(
      '38 new images join the model, then Optimize cameras refines every camera with them ' +
        '(Auto: nothing was built from the model yet).',
    )
    expect(sparseModeEffect({ addToModel: true, existingCameras: 'refined' }, { ...p, hasProducts: true })).toMatch(
      /depth maps and the georeference are retired/,
    )
  })
  it('names a blocker, and what a rebuild replaces', () => {
    expect(sparseModeEffect({ addToModel: true }, { ...p, blocker: 'there is no sparse model yet' })).toBe(
      'Cannot add: there is no sparse model yet.',
    )
    expect(sparseModeEffect({ addToModel: false }, { ...p, hasProducts: true })).toMatch(
      /^A new model from every image replaces the one with 412 cameras; depth maps and the georeference are retired, and what was built is kept, marked outdated/,
    )
    expect(sparseModeEffect({ addToModel: false }, { ...p, hasProducts: false })).toMatch(
      /georeference, if any, are retired/,
    )
  })
})

describe('rolling shutter effect', () => {
  const on = { ...RECONSTRUCT_DEFAULTS, rollingShutter: 'on' }
  it('says what the readout model takes its motion from, or why it cannot', () => {
    expect(sparseEffects({ ...RECONSTRUCT_DEFAULTS, rollingShutter: 'off' }, project).rollingShutter).toMatch(
      /^Off: every row/,
    )
    expect(sparseEffects(on, { ...project, timedImages: 42 }).rollingShutter).toBe(
      "42 images with a capture time: each camera's motion is taken from the photos taken just before and " +
        'after it, and each camera group gets a readout time, kept where it lowers the error.',
    )
    expect(sparseEffects(on, { ...project, timedImages: 1 }).rollingShutter).toMatch(/only 1 image has a capture time/)
    expect(sparseEffects({ ...on, baIterations: 0 }, project).rollingShutter).toMatch(/^Not used/)
    expect(sparseEffects({ ...on, addToModel: true }, project).rollingShutter).toMatch(/^Off while adding images/)
  })
})

describe('atmospheric refraction effect', () => {
  it('says when the correction is made, or why not', () => {
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, project).refraction).toMatch(
      /^Once GCPs or camera positions place the model, .* ray by ray, oblique photos up to the horizon; drone photos are left as they are\.$/,
    )
    expect(sparseShorts(RECONSTRUCT_DEFAULTS, project).refraction).toBe('corrected')
    const off = { ...RECONSTRUCT_DEFAULTS, atmosphericRefraction: 'off' }
    expect(sparseEffects(off, project).refraction).toMatch(/^Off: every ray is taken as straight/)
    expect(sparseShorts(off, project).refraction).toBe('off')
    expect(sparseEffects({ ...RECONSTRUCT_DEFAULTS, baIterations: 0 }, project).refraction).toMatch(/^Not used/)
    expect(sparseEffects({ ...RECONSTRUCT_DEFAULTS, addToModel: true }, project).refraction).toMatch(
      /^Off while adding images/,
    )
  })
})

describe('camera rig effect', () => {
  const rigs = [{ label: 'MicaSense Altum-PT', bands: 7, captures: 556, reference: 'Green' }]
  it('says how a multispectral capture is solved, or that there is none', () => {
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, project).cameraRig).toMatch(/^No multispectral camera/)
    expect(sparseEffects(RECONSTRUCT_DEFAULTS, { ...project, rigs }).cameraRig).toBe(
      '556 MicaSense Altum-PT captures: the 7 band photos of a capture share one pose, each band at its lens ' +
        "offset to Green, refined from the photos; a band that matches nothing (thermal) takes its capture's pose.",
    )
    expect(sparseEffects({ ...RECONSTRUCT_DEFAULTS, cameraRig: 'off' }, { ...project, rigs }).cameraRig).toBe(
      'Off: each of the 7 band photos of a MicaSense Altum-PT capture gets a pose of its own.',
    )
    expect(sparseEffects({ ...RECONSTRUCT_DEFAULTS, addToModel: true }, project).cameraRig).toMatch(/^Off while adding/)
  })
})

describe('in German', () => {
  it('words the effects, the short facts and the mode line from the German catalogue', () => {
    const de = renderAll(effects(RECONSTRUCT_DEFAULTS, project), 'de')
    expect(de.register).toMatch(/^42 Bilder, verbunden durch 300 gematchte Paare, können ins Modell kommen/)
    expect(renderAll(effects({ ...RECONSTRUCT_DEFAULTS, refineIntrinsics: 'f' }, project), 'de').calibration).toBe(
      'Für jeden Sensor gelöst (1 Sensor): die Brennweite.',
    )
    expect(renderAll(shorts(RECONSTRUCT_DEFAULTS, project), 'de').register).toMatch(/^42 Bilder · /)
    const add = { ...RECONSTRUCT_DEFAULTS, addToModel: true, existingCameras: 'fixed' }
    expect(render(modeEffect(add, { modelCameras: 1, newImages: 1 }), 'de')).toBe(
      '1 neues Bild kommt ins Modell; seine 1 Kamera bleibt, wo sie ist.',
    )
  })
})
