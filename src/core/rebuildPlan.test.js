// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { expect, it } from 'vitest'
import { REBUILD_ORDER, rebuildFacts, rebuildPlan, staysOutdated } from './rebuildPlan.js'
import { WORKFLOW_BLOCK_BY_ID } from './workflow.js'

it('rebuilds nothing when nothing is outdated', () => {
  expect(rebuildPlan({ outdated: [], depthMaps: 0 })).toEqual([])
})

it('after the sparse model changed: depth maps first, then each outdated product in order', () => {
  const outdated = [{ kind: 'ortho' }, { kind: 'dem' }, { kind: 'dense' }, { kind: 'mesh' }]
  expect(rebuildPlan({ outdated, depthMaps: 0, georeferenced: true })).toEqual([
    'compute-depth',
    'dense',
    'gen-mesh',
    'gen-dem',
    'gen-ortho',
  ])
})

it('Georeference first when a georeferenced product is outdated and the fit was dropped', () => {
  const outdated = [{ kind: 'dem', georeferenced: true }]
  expect(rebuildPlan({ outdated, georeferenced: false })).toEqual(['georeference', 'gen-dem'])
  expect(rebuildPlan({ outdated, georeferenced: true })).toEqual(['gen-dem'])
  // A product in the local frame needs no georeference.
  expect(rebuildPlan({ outdated: [{ kind: 'dem' }], georeferenced: false })).toEqual(['gen-dem'])
})

it('keeps current depth maps: only a dense cloud or orthophoto without them asks for new ones', () => {
  expect(rebuildPlan({ outdated: [{ kind: 'dense' }], depthMaps: 42 })).toEqual(['dense'])
  expect(rebuildPlan({ outdated: [{ kind: 'ortho' }], depthMaps: 0 })).toEqual(['compute-depth', 'gen-ortho'])
  expect(rebuildPlan({ outdated: [{ kind: 'dem' }, { kind: 'mesh' }], depthMaps: 0 })).toEqual(['gen-mesh', 'gen-dem'])
})

it('a product rebuilt from an outdated one that is left stays outdated, down the chain', () => {
  const outdated = [
    { id: 'd', kind: 'dense', name: 'Cloud', basedOn: ['s'] },
    { id: 'e', kind: 'dem', name: 'DEM', basedOn: ['d'] },
    { id: 'o', kind: 'ortho', name: 'Ortho', basedOn: ['e', 's'] },
  ]
  expect([...staysOutdated(outdated, ['dense', 'dem', 'ortho'])]).toEqual([])
  expect([...staysOutdated(outdated, ['dem', 'ortho'])]).toEqual([
    ['dem', 'Cloud'],
    ['ortho', 'Cloud'],
  ])
  expect([...staysOutdated(outdated, ['dense', 'ortho'])]).toEqual([['ortho', 'DEM']])
  expect([...staysOutdated(outdated, ['dense'])]).toEqual([])
})

it('names settings every rebuilt block really has', () => {
  for (const type of REBUILD_ORDER.filter((t) => t !== 'georeference')) {
    const spec = WORKFLOW_BLOCK_BY_ID.get(type)
    const keys = [...spec.fields, ...(spec.advanced ?? [])].map((f) => f.key)
    for (const sizeBy of ['gsd', 'px'])
      for (const key of rebuildFacts(type, { sizeBy })) expect(keys, `${type}.${key}`).toContain(key)
  }
})
