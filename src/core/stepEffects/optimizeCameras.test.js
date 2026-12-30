// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { optimizeCamerasEffects } from './optimizeCameras.js'
import { render } from '../i18n/index.js'

const refine = (s, project) => render(optimizeCamerasEffects(s, project).refine)

describe('optimizeCamerasEffects', () => {
  it('words what is refined', () => {
    expect(refine({ refine: 'f' }, { cameras: 12, points: 3000, gcps: 1 })).toMatch(
      /^Bundle adjustment of 12 cameras and 3,000 points, the focal length free .* held to 1 control point/,
    )
    expect(refine({ refine: 'f,cxcy' })).toMatch(/focal length and principal point free/)
    expect(refine({ refine: 'f,cxcy' })).not.toMatch(/held to/)
    expect(refine({ refine: 'f,cxcy' })).toMatch(/distortion stays as calibrated\.$/)
    expect(refine({ refine: 'full' })).toMatch(
      /focal length, principal point and lens \(k1–k3, p1, p2.*the solved lens replaces the calibrated one\.$/,
    )
  })
  it('words it in German too', () => {
    const de = render(optimizeCamerasEffects({ refine: 'f' }, { cameras: 12, points: 3000, gcps: 2 }).refine, 'de')
    expect(de).toBe(
      'Bündelausgleichung von 12 Kameras und 3.000 Punkten, frei und je Sensor gemeinsam: Brennweite; ' +
        'gehalten an 2 GCPs, wo sie sich eignen; die Verzeichnung bleibt wie kalibriert.',
    )
  })
})
