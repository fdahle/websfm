// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { rebuildEffects } from './rebuild.js'
import { render } from '../i18n/index.js'
import { msg } from '../i18n/msg.js'
import { SHORT_MAX } from './format.js'

const dense = {
  id: 'd',
  kind: 'dense',
  name: 'Dense cloud',
  reason: msg('productStatus.outdated.sparseChanged'),
  basedOn: ['s'],
}
const dem = { id: 'e', kind: 'dem', name: 'DEM', reason: null, basedOn: ['d'] }
const types = ['georeference', 'compute-depth', 'dense', 'gen-dem']
const long = (e, k, lang) => render(e[k].long, lang)

describe('rebuildEffects', () => {
  it('says why a product is outdated, and which steps it needs first', () => {
    const e = rebuildEffects(types, { outdated: [dense, dem], picked: ['dense', 'dem'], needed: types })
    expect(long(e, 'dense')).toBe('"Dense cloud" is outdated: the sparse model has changed since it was built.')
    expect(long(e, 'gen-dem')).toBe('"DEM" is outdated.')
    expect(long(e, 'georeference')).toMatch(/Georeference the model first/)
    expect(render(e['compute-depth'].short)).toBe('needed first')
  })

  it('says a product rebuilt from one left outdated stays outdated', () => {
    const e = rebuildEffects(types, { outdated: [dense, dem], picked: ['dem'], needed: ['gen-dem'] })
    expect(long(e, 'dense')).toMatch(/^Off: "Dense cloud" stays as it is/)
    expect(long(e, 'gen-dem')).toMatch(/still be outdated.*"Dense cloud"/)
    expect(long(e, 'compute-depth')).toBe('Not needed for the products chosen.')
  })

  it('keeps every short fact within SHORT_MAX, in English and German', () => {
    for (const lang of ['en', 'de'])
      for (const picked of [[], ['dem'], ['dense', 'dem']])
        for (const needed of [[], types])
          for (const e of Object.values(rebuildEffects(types, { outdated: [dense, dem], picked, needed })))
            expect(render(e.short, lang).length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
