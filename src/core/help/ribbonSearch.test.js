// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { ribbonPlaces, searchRibbon } from './ribbonSearch.js'
import { TABS, CAMERA_GROUP, labelText } from './ribbonTabs.js'

const plain = {
  tab: (l) => l,
  group: (l) => l,
  label: (c) => c.label ?? c.id,
  tip: (c) => c.tip ?? null,
}

const TABLE = [
  {
    id: 'recon',
    label: 'Reconstruct',
    groups: [
      {
        label: 'Dense',
        commands: [
          { id: 'depth', label: 'Depth\nMaps', tip: 'PatchMatch depth per photo' },
          { id: 'dense', label: 'Dense\nCloud' },
        ],
      },
      { label: 'Hidden', hidden: true, commands: [{ id: 'secret', label: 'Secret' }] },
    ],
  },
  {
    id: 'tools',
    label: 'Tools',
    groups: [
      {
        label: 'Mesh',
        commands: [
          {
            id: 'menu-mesh',
            label: 'Mesh',
            menu: [{ section: 'Edit' }, { id: 'clean', label: 'Clean mesh' }, { id: 'smooth', label: 'Smooth' }],
          },
        ],
      },
      {
        label: 'Cloud',
        commands: [
          { id: 'menu-cloud', label: 'Edit', menu: [{ id: 'filter', label: 'Filter' }] },
          {
            pair: [
              { id: 'size', label: 'Size', stepper: true },
              { id: 'geo', label: 'Geo-\nreference' },
            ],
          },
          { id: 'dense', label: 'Dense again' },
        ],
      },
    ],
  },
]

describe('ribbonPlaces', () => {
  const places = ribbonPlaces(TABLE, plain)
  const byId = Object.fromEntries(places.map((p) => [p.cmd.id, p]))

  it('names each command where the ribbon shows it, on one line', () => {
    expect(byId.depth).toMatchObject({ tabId: 'recon', label: 'Depth Maps', path: 'Reconstruct ▸ Dense' })
    expect(byId.geo.label).toBe('Georeference')
  })

  it('puts a menu row under its menu, or under its group when the menu is named as it', () => {
    expect(byId.filter.path).toBe('Tools ▸ Cloud ▸ Edit')
    expect(byId.clean.path).toBe('Tools ▸ Mesh')
  })

  it('leaves out sections, steppers, hidden groups and hidden commands, and keeps each id once', () => {
    expect(places.map((p) => p.cmd.id)).toEqual(['depth', 'dense', 'clean', 'smooth', 'filter', 'geo'])
    const shown = ribbonPlaces(TABLE, plain, (c) => c.id === 'smooth')
    expect(shown.map((p) => p.cmd.id)).not.toContain('smooth')
  })

  it('covers every command of the real ribbon that is not a stepper', () => {
    const tabs = TABS.map((t) => (t.id === 'view' ? { ...t, groups: [...t.groups, CAMERA_GROUP] } : t))
    const real = ribbonPlaces(tabs, { ...plain, label: labelText })
    const ids = new Set(real.map((p) => p.cmd.id))
    for (const t of tabs)
      for (const g of t.groups)
        for (const c of g.commands) {
          const leaves = c.pair ?? (c.menu ? c.menu.filter((r) => !r.section) : [c])
          for (const leaf of leaves) if (!leaf.stepper && !g.hidden) expect(ids.has(leaf.id), leaf.id).toBe(true)
        }
  })
})

describe('searchRibbon', () => {
  const places = ribbonPlaces(TABLE, plain)
  const ids = (q) => searchRibbon(places, q).map((p) => p.cmd.id)

  it('finds nothing for an empty query', () => {
    expect(ids('')).toEqual([])
    expect(ids('   ')).toEqual([])
  })

  it('ranks a label that starts with the query, then a word start, then the place or tip', () => {
    // 'dense' starts "Dense Cloud"; "Depth Maps" sits in Reconstruct ▸ Dense.
    expect(ids('dense')).toEqual(['dense', 'depth'])
    expect(ids('maps')).toEqual(['depth'])
    expect(ids('patchmatch')).toEqual(['depth'])
  })

  it('needs every word, in any field, and ignores case and accents', () => {
    expect(ids('mesh smooth')).toEqual(['smooth'])
    expect(ids('MESH clean')).toEqual(['clean'])
    expect(ids('géo')).toEqual(['geo'])
    expect(ids('mesh nothing')).toEqual([])
  })

  it('returns at most max places', () => {
    expect(searchRibbon(places, 'e', 2)).toHaveLength(2)
  })
})
