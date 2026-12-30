// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Suggested settings for an open dialog: each change checked against what the dialog
// takes before the user sees it; the ticked ones become the patch Apply fills in.
import { describe, it, expect } from 'vitest'
import { checkSuggestion, suggestionPatch, suggestionOutcomes } from './suggestions.js'
import { DIALOG_SETTINGS } from './settingsDigest.js'
import { DEPTHMAP_DEFAULTS, DENSE_FUSE_DEFAULTS, FILTER_CLOUD_DEFAULTS } from '../defaults.user.js'
import { runTool, checkToolInput } from './tools.js'
import { getAllGuideDocs } from '../help/guide.js'
import { render } from '../i18n/index.js'

const dialog = (op, settings = {}) => {
  const defaults = DIALOG_SETTINGS[op].defaults
  return { op, defaults, settings: { ...defaults, ...settings }, labels: { minViews: 'Min consistent views' } }
}

describe('checkSuggestion', () => {
  it('turns typed values into the kind the dialog holds, with the label and both values', () => {
    const r = checkSuggestion(
      [
        { key: 'minViews', value: '3', reason: 'Most points are seen by four photos.' },
        { key: 'removeIsolated', value: 'off', reason: 'Keep the wires.' },
      ],
      dialog('dense-cloud'),
    )
    expect(r.rows).toEqual([
      {
        key: 'minViews',
        label: 'Min consistent views',
        from: DENSE_FUSE_DEFAULTS.minViews,
        to: 3,
        reason: 'Most points are seen by four photos.',
      },
      { key: 'removeIsolated', label: 'removeIsolated', from: true, to: false, reason: 'Keep the wires.' },
    ])
    expect(suggestionPatch(r.rows)).toEqual({ minViews: 3, removeIsolated: false })
  })

  it("holds a select to its options and a number to its range, from the dialog's run stage", () => {
    const bad = checkSuggestion([{ key: 'quality', value: 'extreme', reason: '' }], dialog('depth-maps'))
    expect(bad.error).toMatch(/quality: is one of low, medium, high, ultra/)
    expect(checkSuggestion([{ key: 'maxSources', value: '0' }], dialog('depth-maps')).error).toMatch(/at least 1/)
    const ok = checkSuggestion([{ key: 'quality', value: 'HIGH' }], dialog('depth-maps'))
    expect(ok.rows[0]).toMatchObject({ from: DEPTHMAP_DEFAULTS.quality, to: 'high' })
  })

  it('holds a select of a dialog without a run stage to the options it lists', () => {
    const bad = checkSuggestion([{ key: 'calibration', value: 'sunlight' }], dialog('reflectance-map'))
    expect(bad.error).toMatch(/calibration: is one of auto, panel\+dls, panel, dls, radiance/)
    const ok = checkSuggestion([{ key: 'calibration', value: 'panel' }], dialog('reflectance-map'))
    expect(ok.rows[0].to).toBe('panel')
  })

  it('reads Auto for a setting whose default is Auto, and a number for it', () => {
    expect(DEPTHMAP_DEFAULTS.maxDim).toBeNull()
    expect(checkSuggestion([{ key: 'maxDim', value: '2000' }], dialog('depth-maps')).rows[0].to).toBe(2000)
    const back = checkSuggestion([{ key: 'maxDim', value: 'auto' }], dialog('depth-maps', { maxDim: 1500 }))
    expect(back.rows[0]).toMatchObject({ from: 1500, to: null })
  })

  it('takes a list as a comma list, each item one of the options', () => {
    const r = checkSuggestion([{ key: 'methods', value: 'voxel, sor' }], dialog('filter-cloud'))
    expect(r.rows[0]).toMatchObject({ from: FILTER_CLOUD_DEFAULTS.methods, to: ['voxel', 'sor'] })
    expect(checkSuggestion([{ key: 'methods', value: 'magic' }], dialog('filter-cloud')).error).toBeTruthy()
  })

  it("names Detect Features' settings by the detector the dialog has", () => {
    const r = checkSuggestion(
      [{ key: 'maxKeypoints', value: '4096' }],
      dialog('detect-features', { detector: 'superpoint' }),
    )
    expect(r.rows[0].key).toBe('superpoint.maxKeypoints')
  })

  it('refuses an unknown setting, and leaves out what the dialog already holds', () => {
    expect(checkSuggestion([{ key: 'wings', value: '2' }], dialog('dense-cloud')).error).toMatch(
      /"wings" is not a setting/,
    )
    const r = checkSuggestion(
      [
        { key: 'minViews', value: String(DENSE_FUSE_DEFAULTS.minViews) },
        { key: 'removeIsolated', value: 'false' },
      ],
      dialog('dense-cloud'),
    )
    expect(r.rows.map((x) => x.key)).toEqual(['removeIsolated'])
    expect(r.unchanged).toEqual(['minViews'])
    expect(
      checkSuggestion([{ key: 'minViews', value: String(DENSE_FUSE_DEFAULTS.minViews) }], dialog('dense-cloud')).error,
    ).toMatch(/already holds/)
  })
})

describe('suggestionOutcomes', () => {
  it('says what the user applied or discarded, and nothing of the rest', () => {
    const rows = [{ key: 'a' }, { key: 'b' }]
    const lines = suggestionOutcomes([
      { title: 'Build Dense Cloud', status: 'applied', rows, applied: ['a'] },
      { title: 'Build DEM', status: 'discarded', rows, applied: [] },
      { title: 'Build Mesh', status: 'pending', rows, applied: [] },
    ])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/applied 1 of the 2 settings you suggested to Build Dense Cloud \(a\)/)
    expect(lines[1]).toMatch(/discarded the settings you suggested for Build DEM/)
  })
})

describe('suggest_settings and read_settings on an open dialog', () => {
  const open = {
    ...dialog('dense-cloud', { minViews: 4 }),
    title: 'Build Dense Cloud',
    effects: [{ title: 'Fuse', long: '212 depth maps fused at full density' }],
  }
  const sources = {
    help: async () => ({ guide: getAllGuideDocs(), glossary: [], methods: [] }),
    dialogs: async () => ({}),
    openDialog: async (op) => (op === 'dense-cloud' ? open : null),
  }

  it('reads what the open dialog holds and what its steps will do', async () => {
    const r = await runTool('read_settings', { operation: 'dense-cloud' }, sources)
    expect(r.content).toContain('; the open dialog holds 4.')
    expect(r.content).toContain('- Fuse: 212 depth maps fused at full density')
  })

  it('hands the dialog its card, checked, and refuses a dialog that is not open', async () => {
    const changes = [{ key: 'minViews', value: 3, reason: 'Two to three photos see most ground.' }]
    const r = await runTool('suggest_settings', { operation: 'dense-cloud', changes }, sources)
    expect(r.isError).toBe(false)
    expect(r.label).toBeNull()
    expect(r.suggestion).toMatchObject({ op: 'dense-cloud', title: 'Build Dense Cloud' })
    expect(r.suggestion.rows[0]).toMatchObject({ key: 'minViews', from: 4, to: 3 })
    const shut = await runTool('suggest_settings', { operation: 'dem', changes }, sources)
    expect(shut.isError).toBe(true)
    expect(render(shut.label)).toBe('Suggested settings were not valid')
  })

  it('checks the list of changes against its schema', () => {
    const ok = { operation: 'dem', changes: [{ key: 'a', value: ['x', 'y'], reason: 'r' }] }
    expect(checkToolInput('suggest_settings', ok).value).toBeTruthy()
    expect(checkToolInput('suggest_settings', { operation: 'dem', changes: [] }).error).toBeTruthy()
    expect(
      checkToolInput('suggest_settings', { operation: 'dem', changes: [{ key: 'a', value: '1' }] }).error,
    ).toBeTruthy()
    expect(
      checkToolInput('suggest_settings', { operation: 'dem', changes: [{ key: 'a', value: '1', reason: 'r', x: 1 }] })
        .error,
    ).toBeTruthy()
    expect(checkToolInput('suggest_settings', { operation: 'dem', changes: ['minViews=3'] }).error).toBeTruthy()
  })
})
