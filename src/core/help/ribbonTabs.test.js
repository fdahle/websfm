// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { NEED_CHECKS, guardReason } from './commands.js'
import { icons } from '../../utils/icons.js'
import { getAllGuideDocs, getGuideDoc } from './guide.js'
import {
  TABS,
  SCENE_GROUP,
  CAMERA_GROUP,
  PRESENT_GROUP,
  MAP_GROUP,
  PICTURE_TAB,
  rasterTab,
  measureMenu,
  allGroups,
  leafCommands,
  menuReason,
  stepValue,
  RUN_SAFE_IDS,
} from './ribbonTabs.js'

const leaves = leafCommands(allGroups())

describe('ribbon tables', () => {
  it('only uses prerequisite keys the shared guard table knows', () => {
    for (const cmd of leaves) {
      for (const need of cmd.needs ?? []) expect(NEED_CHECKS, `${cmd.id}: ${need}`).toHaveProperty(need)
    }
  })

  it('has no legacy needsX flags left (the needs array is the one spelling)', () => {
    for (const cmd of leaves) {
      const legacy = Object.keys(cmd).filter((k) => /^needs[A-Z]/.test(k) && k !== 'needsSavedMeasurements')
      expect(legacy, cmd.id).toEqual([])
    }
  })

  it('uses only icons that exist', () => {
    for (const cmd of leaves) expect(icons, `${cmd.id}: ${cmd.icon}`).toHaveProperty(cmd.icon)
    for (const g of allGroups()) for (const c of g.commands) if (c.menu) expect(icons).toHaveProperty(c.icon)
  })

  it('gives every static-tab command a unique id', () => {
    const ids = leafCommands(TABS.flatMap((t) => t.groups)).map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps every menu usable: at least one real row, each row labelled and blurbed', () => {
    for (const g of allGroups()) {
      for (const c of g.commands) {
        if (!c.menu) continue
        const rows = c.menu.filter((m) => !m.section)
        expect(
          rows.some((r) => !r.disabled),
          c.id,
        ).toBe(true)
        for (const r of rows) {
          expect(r.label, r.id).toBeTruthy()
          expect(r.blurb, r.id).toBeTruthy()
        }
      }
    }
  })
})

describe('menuReason', () => {
  const menu = [{ section: 'A' }, { id: 'a', needs: ['dense'] }, { id: 'b', needs: ['mesh'] }]
  const reasonFor = (state) => (row) => guardReason(row.needs, state)

  it('is empty while any row is usable', () => {
    expect(menuReason(menu, reasonFor({ meshReady: true }))).toBe('')
  })

  it("reports the first row's reason when every row is blocked", () => {
    expect(menuReason(menu, reasonFor({}))).toBe('Build a dense cloud first')
  })
})

describe('stepValue', () => {
  const [points, cams] = SCENE_GROUP.commands.find((c) => c.pair?.[0].stepper).pair

  it('steps and clamps', () => {
    expect(stepValue(points, 3, 1)).toBe(4)
    expect(stepValue(points, 8, 1)).toBe(8)
    expect(stepValue(points, 1, -1)).toBe(1)
  })

  it('snaps fractional steps without float drift', () => {
    let v = 0.2
    for (let i = 0; i < 4; i++) v = stepValue(cams, v, 1)
    expect(v).toBe(1)
    expect(stepValue(cams, 1.05, 1)).toBe(1.2)
  })

  it('starts from min on a missing value', () => {
    expect(stepValue(points, undefined, 1)).toBe(2)
  })
})

// useCommandDispatch's handleCommand is a lookup table plus a switch; read the ids
// it handles from the source, so a ribbon button with no handler (or a handler
// nothing can reach any more) fails here instead of silently doing nothing.
function dispatchedIds() {
  // Dedented one level: the tables and the switch sit inside the composable.
  const src = readFileSync(new URL('../../composables/useCommandDispatch.js', import.meta.url), 'utf8').replace(
    /^ {2}/gm,
    '',
  )
  const block = (start, end = '\n}') => {
    const i = src.indexOf(start)
    expect(i, start).toBeGreaterThan(-1)
    return src.slice(i, src.indexOf(end, i))
  }
  const all = (text, re) => [...text.matchAll(re)].map((m) => m[1])
  const dispatch = block('function handleCommand(')
  return {
    ids: new Set([
      ...all(block('const MODAL_COMMANDS'), /^\s*'([^']+)':/gm),
      ...all(block('const EVAL_SECTIONS'), /^\s*'([^']+)':/gm),
      ...all(block('const FILTER_DEEP_LINKS'), /'([^']+)':/g),
      ...all(block('const TOOL_MODALS', '\n])'), /'([^']+)'/g),
      ...all(dispatch, /case '([^']+)'/g),
      ...all(dispatch, /(?<![\w.])id === '([^']+)'/g),
    ]),
    prefixes: all(dispatch, /id\.startsWith\('([^']+)'\)/g),
  }
}

describe('command dispatch', () => {
  const { ids, prefixes } = dispatchedIds()
  const handled = (id) => ids.has(id) || prefixes.some((p) => id.startsWith(p))
  const ribbon = leafCommands([
    ...allGroups(),
    ...rasterTab({ kind: 'dem', imported: true }).groups,
    ...rasterTab({ kind: 'ortho', imported: false }).groups,
  ]).filter((c) => !c.disabled)
  for (const row of measureMenu()) if (row.id && !row.disabled) ribbon.push(row)

  it('handles every enabled ribbon command', () => {
    expect(ribbon.map((c) => c.id).filter((id) => !handled(id))).toEqual([])
  })

  it('handles no command id that nothing dispatches', async () => {
    const { COMMANDS } = await import('./commands.js')
    const reachable = new Set([
      ...ribbon.map((c) => c.id),
      ...COMMANDS.map((c) => c.dispatch),
      // Emitted outside the ribbon tables: Ribbon.vue's project button, the
      // image tab's own GCP-edit toggle, the map's right-click on a footprint, and
      // the console's `view save` / `view go` / `view through` (useConsoleEnv.js).
      'open-project-picker',
      'img-gcp-edit',
      'remove-footprints',
      'view-save',
      'view-go',
      'view-through',
    ])
    expect([...ids].filter((id) => !reachable.has(id))).toEqual([])
  })
})

describe('console parity', () => {
  it('every console command dispatches a ribbon command id (or an App-level verb)', async () => {
    const { COMMANDS } = await import('./commands.js')
    const ribbonIds = new Set(leaves.map((c) => c.id))
    // Verbs App.vue handles that are not ribbon buttons.
    const appOnly = new Set(['view-viewer', 'view-map', 'toggle-theme'])
    // A ribbon command opened on one of its choices: 'import-sfm:colmap'.
    const onChoice = (d) => d.includes(':') && ribbonIds.has(d.slice(0, d.indexOf(':')))
    for (const cmd of COMMANDS) {
      if (!cmd.verb)
        expect(ribbonIds.has(cmd.dispatch) || appOnly.has(cmd.dispatch) || onChoice(cmd.dispatch), cmd.dispatch).toBe(
          true,
        )
    }
  })

  it('makes every enabled ribbon command typeable, by its id at least', async () => {
    const { getCommand } = await import('./commands.js')
    const missing = leaves.filter((c) => !c.disabled && getCommand(c.id)?.dispatch !== c.id)
    expect(missing.map((c) => c.id)).toEqual([])
  })
})

describe('one home per tool', () => {
  const tabLeaves = (id) => leafCommands(TABS.find((t) => t.id === id).groups)
  const toolIds = new Set(tabLeaves('tools').map((c) => c.id))
  // Modes and measuring tools: everything that runs in a view.
  const isTool = (c) =>
    !!(
      c.measureTool ||
      [
        'img-mask-edit',
        'edit-gcps',
        'digitize-3d',
        'view-select-rect',
        'view-select-lasso',
        'set-region',
        'orient-model',
        'align-points',
      ].includes(c.id)
    )

  // The two modes that live with their object or their stage, not in Tools.
  const HOMES = {
    'img-mask-edit': PICTURE_TAB.groups.find((g) => g.label === 'Edit'),
    'edit-gcps': TABS.find((t) => t.id === 'reconstruct').groups.find((g) => g.label === 'Georeferencing'),
  }

  it('keeps every other tool in the Tools tab and none in View or a contextual tab', () => {
    const elsewhere = leafCommands([
      ...TABS.filter((t) => t.id !== 'tools').flatMap((t) => t.groups),
      CAMERA_GROUP,
      PRESENT_GROUP,
      SCENE_GROUP,
      MAP_GROUP,
      ...PICTURE_TAB.groups,
      ...rasterTab({ kind: 'dem', imported: true }).groups,
      ...rasterTab({ kind: 'ortho', imported: false }).groups,
    ])
    // Digitize 3D, a mode of the photo in front, is offered on the Picture tab too.
    expect(elsewhere.filter((c) => isTool(c) && !(c.id in HOMES)).map((c) => c.id)).toEqual(['digitize-3d'])
    expect(leafCommands(PICTURE_TAB.groups).some((c) => c.id === 'digitize-3d')).toBe(true)
    for (const id of ['view-select-rect', 'digitize-3d', 'measure-length', 'measure-volume', 'mesh-measure'])
      expect(toolIds.has(id), id).toBe(true)
  })

  it('puts Edit Mask on the Picture tab and Edit GCPs in Georeferencing, once each (Edit GCPs also as the object in front)', () => {
    const all = leafCommands([
      ...TABS.flatMap((t) => t.groups),
      CAMERA_GROUP,
      PRESENT_GROUP,
      SCENE_GROUP,
      MAP_GROUP,
      ...PICTURE_TAB.groups,
      ...rasterTab({ kind: 'dem', imported: true }).groups,
      ...rasterTab({ kind: 'ortho', imported: false }).groups,
    ])
    for (const [id, group] of Object.entries(HOMES)) {
      expect(
        leafCommands([group]).map((c) => c.id),
        id,
      ).toContain(id)
      if (id !== 'edit-gcps') expect(all.filter((c) => c.id === id).length, id).toBe(1)
    }
    // Edit GCPs also on the photo in front and an imported reference raster's tab, the
    // same command with the same checks; never on a computed product's tab.
    const pick = (c) => ({ id: c.id, needs: c.needs, activeKey: c.activeKey, guide: c.guide })
    const home = leafCommands([HOMES['edit-gcps']]).find((c) => c.id === 'edit-gcps')
    const at = (groups) => leafCommands(groups).filter((c) => c.id === 'edit-gcps')
    expect(at(PICTURE_TAB.groups).map(pick)).toEqual([pick(home)])
    expect(at(rasterTab({ kind: 'ortho', imported: true }).groups).map(pick)).toEqual([pick(home)])
    expect(at(rasterTab({ kind: 'ortho', imported: false }).groups)).toEqual([])
    expect(all.filter((c) => c.id === 'edit-gcps').length).toBe(3)
  })

  it('greys DEM-only measuring instead of hiding it, and keeps the menu the same on the map', () => {
    const rows = measureMenu()
    expect(rows.filter((r) => r.demOnly).map((r) => r.id)).toEqual(['measure-profile', 'measure-volume'])
    // The raster to measure is picked in the measuring window, not in the ribbon.
    expect(rows.some((r) => r.id?.startsWith('measure-target:'))).toBe(false)
  })

  it('offers the same object actions on a computed and an imported raster tab', () => {
    const ids = (r) =>
      leafCommands(rasterTab(r).groups)
        .map((c) => c.id)
        .filter((id) => !id.startsWith('raster-fit') && !id.startsWith('raster-zoom'))
    expect(ids({ kind: 'dem', imported: false })).toEqual([
      'gen-dem',
      'export-dem',
      'raster-symbology',
      'raster-toggle-map',
      'raster-remove',
    ])
    expect(ids({ kind: 'ortho', imported: false })).toEqual([
      'gen-ortho',
      'export-ortho',
      'raster-symbology',
      'raster-toggle-map',
      'raster-remove',
    ])
    expect(ids({ kind: 'dem', imported: true })).toEqual([
      'raster-download',
      'raster-style',
      'raster-toggle-map',
      'raster-remove',
      'edit-gcps',
    ])
  })

  it("gives the raster tab's Rebuild / Export the Reconstruct / Export tabs' own checks", () => {
    const pick = (c) => ({ id: c.id, needs: c.needs, aerialOnly: c.aerialOnly })
    const byId = new Map([...tabLeaves('reconstruct'), ...tabLeaves('export')].map((c) => [c.id, pick(c)]))
    for (const kind of ['dem', 'ortho']) {
      for (const c of leafCommands(rasterTab({ kind, imported: false }).groups)) {
        if (byId.has(c.id)) expect(pick(c), c.id).toEqual(byId.get(c.id))
      }
    }
  })
})

describe('View tab toggles', () => {
  // A 3D or map toggle shows as on only when Ribbon.vue answers its key from the view
  // state (VIEW_KEYS) and useViewState provides it; a key missing from either falls
  // through to the image view's state, and the button never lights up.
  const ribbon = readFileSync(new URL('../../components/layout/Ribbon.vue', import.meta.url), 'utf8')
  const viewKeys = new Set(
    [...ribbon.match(/const VIEW_KEYS = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]),
  )
  const viewState = readFileSync(new URL('../../composables/useViewState.js', import.meta.url), 'utf8')
  const provided = new Set(
    [...viewState.match(/ribbonViewState = computed\(\(\) => \(\{([\s\S]*?)\}\)\)/)[1].matchAll(/^\s*(\w+):/gm)].map(
      (m) => m[1],
    ),
  )
  it('answers every 3D and map toggle from the view state', () => {
    const keys = leafCommands([CAMERA_GROUP, PRESENT_GROUP, SCENE_GROUP, MAP_GROUP])
      .map((c) => c.activeKey)
      .filter(Boolean)
    expect(keys.filter((k) => !viewKeys.has(k))).toEqual([])
    expect(keys.filter((k) => !provided.has(k))).toEqual([])
  })
})

describe('guide links', () => {
  // `guide` names the article that explains a command (docs/features.md links it).
  const linked = new Set(leaves.map((c) => c.guide).filter(Boolean))

  it('every guide id is an article', () => {
    for (const c of leaves) if (c.guide) expect(getGuideDoc(c.guide), `${c.id} → guide:${c.guide}`).not.toBeNull()
  })

  it('every article outside Start here is linked from a command', () => {
    const orphans = getAllGuideDocs()
      .filter((d) => d.category !== 'Start here' && !linked.has(d.id))
      .map((d) => d.id)
    expect(orphans).toEqual([])
  })
})

describe('commands usable during a run', () => {
  it('names only ribbon commands, and none that starts a run or edits the project', () => {
    const ids = new Set(leafCommands(allGroups()).map((c) => c.id))
    for (const g of allGroups()) for (const c of g.commands) if (c.menu) ids.add(c.id)
    expect([...RUN_SAFE_IDS].filter((id) => !ids.has(id))).toEqual([])
    // Spot checks: steps, imports, exports and edits wait.
    for (const id of ['reconstruct', 'dense', 'import-images', 'export-cloud', 'open-settings', 'view-toggle-replay'])
      expect(RUN_SAFE_IDS.has(id)).toBe(false)
  })
})
