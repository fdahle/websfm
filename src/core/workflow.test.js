// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  applyDialogPreset,
  blockOutputValid,
  createWorkflow,
  createWorkflowBlock,
  normalizeWorkflow,
  renameWorkflowBlock,
  resolveWorkflowSettings,
  updateWorkflowSetting,
  workflowPreflight,
} from './workflow.js'
import { workflowRecipeText } from './workflowRecipe.js'
import { render } from './i18n/index.js'
import {
  GROUND_DEFAULTS,
  CLASSIFY_DEFAULTS,
  IMAGE_QUALITY_DEFAULTS,
  GRADUAL_SELECTION_DEFAULTS,
  OPTIMIZE_CAMERAS_DEFAULTS,
} from './defaults.user.js'

// A workflow from [type, name?, settings?] rows.
function graph(rows, initialName = 'g') {
  const w = createWorkflow(initialName)
  w.blocks = rows.map(([type, name = '', settings = {}]) => {
    const b = createWorkflowBlock(type, name)
    b.settings = { ...b.settings, ...settings }
    return b
  })
  return w
}
const errorsOf = (items) => items.filter((x) => x.level === 'error').map((x) => render(x.message))

describe('workflow schema', () => {
  it('creates independent settings for each block', () => {
    const a = createWorkflowBlock('detect-features')
    const b = createWorkflowBlock('detect-features')
    a.settings.maxDim = 99
    expect(b.settings.maxDim).not.toBe(99)
  })

  it('drops unknown blocks and backfills defaults', () => {
    const w = normalizeWorkflow({
      name: 'Old',
      blocks: [
        { id: 'a', type: 'detect-features', settings: { maxDim: 1234 } },
        { id: 'b', type: 'removed-command' },
      ],
    })
    expect(w.blocks).toHaveLength(1)
    expect(w.blocks[0].settings.maxDim).toBe(1234)
    expect(w.blocks[0].settings.maxKeypoints).toBeGreaterThan(0)
  })

  it('validates dependencies through preceding outputs', () => {
    const good = createWorkflow('Sparse', ['detect-features', 'match-features', 'reconstruct'])
    expect(workflowPreflight(good, { images: true })).toEqual([])
    const bad = createWorkflow('Broken', ['match-features'])
    expect(workflowPreflight(bad, { images: true })[0]).toMatchObject({ level: 'error' })
  })

  it('marks interactive steps without treating them as errors', () => {
    const w = createWorkflow('Scale', ['scale-bars'])
    const result = workflowPreflight(w, { sparse: true })
    expect(result.some((x) => x.level === 'info')).toBe(true)
    expect(result.some((x) => x.level === 'error')).toBe(false)
  })

  it('starts empty and builds recipe text from user-added blocks', () => {
    const w = createWorkflow()
    expect(w.blocks).toEqual([])
    w.blocks.push(createWorkflowBlock('detect-features'))
    expect(workflowRecipeText(w)).toContain('detect-features')
  })

  it('does not offer input or export operations as workflow blocks', () => {
    expect(() => createWorkflowBlock('import-images')).toThrow('Unknown workflow block')
    expect(() => createWorkflowBlock('export-cloud')).toThrow('Unknown workflow block')
  })

  it('recognises reusable outputs', () => {
    expect(blockOutputValid('reconstruct', { sparse: true })).toBe(true)
    expect(blockOutputValid('gen-ortho', { ortho: false })).toBe(false)
  })

  it('resolves preset deltas and modal unit conversions', () => {
    expect(resolveWorkflowSettings('reconstruct', { preset: 'high' }).baIterations).toBe(60)
    expect(resolveWorkflowSettings('dense', { depthTolPct: 2 }, { memBudgetBytes: 123 }).depthTolRel).toBe(0.02)
    expect(resolveWorkflowSettings('gen-ortho', { depthTolRel: 3 }).depthTolRel).toBe(0.03)
    expect(resolveWorkflowSettings('gen-ortho', {}, { memBudgetBytes: 123 }).memBudgetBytes).toBe(123)
  })

  it('runs what the form shows: a chosen preset is written into the block, explicit values win', () => {
    const block = createWorkflowBlock('reconstruct').settings
    const high = updateWorkflowSetting(block, 'preset', 'high', 'reconstruct')
    expect(high.baIterations).toBe(60)
    expect(resolveWorkflowSettings('reconstruct', high).baIterations).toBe(60)
    // An edit after the preset keeps the other preset values and runs the edit.
    const edited = updateWorkflowSetting(high, 'baIterations', 40, 'reconstruct')
    expect(edited.preset).toBe('custom')
    expect(resolveWorkflowSettings('reconstruct', edited)).toMatchObject({ baIterations: 40, reprjThreshold: 3 })
    // An explicit value beside a named preset (a console `run`) wins over the preset.
    expect(resolveWorkflowSettings('reconstruct', { ...block, preset: 'high', baIterations: 45 }).baIterations).toBe(45)
    // Back to Medium restores the defaults the presets own.
    expect(updateWorkflowSetting(high, 'preset', 'medium', 'reconstruct').baIterations).toBe(30)
    // Mesh: the preset sets the triangle cap, an explicit cap wins.
    const mesh = createWorkflowBlock('gen-mesh').settings
    expect(resolveWorkflowSettings('gen-mesh', { ...mesh, preset: 'low' }).maxTriangles).toBe(250_000)
    expect(resolveWorkflowSettings('gen-mesh', { ...mesh, preset: 'low', maxTriangles: 500_000 }).maxTriangles).toBe(
      500_000,
    )
  })

  it('builds a DEM or orthophoto in the project CRS on a georeferenced project, and by the chosen size', () => {
    const dem = createWorkflowBlock('gen-dem').settings
    expect(resolveWorkflowSettings('gen-dem', dem, { georeferenced: true }).crs).toBe('project')
    expect(resolveWorkflowSettings('gen-dem', dem, { georeferenced: false }).crs).toBe('local')
    expect(resolveWorkflowSettings('gen-dem', { ...dem, crs: 'local' }, { georeferenced: true }).crs).toBe('local')
    const ortho = createWorkflowBlock('gen-ortho').settings
    expect(resolveWorkflowSettings('gen-ortho', ortho, { georeferenced: true }).crs).toBe('project')
    // Size by long side holds although a GSD is set (Rebuild Outdated carries the dialog's).
    const px = resolveWorkflowSettings('gen-dem', { ...dem, sizeBy: 'px', gsd: 0.05, longSide: 4000 })
    expect(px.longSide).toBe(4000)
    expect(px.gsd).toBeUndefined()
    expect(resolveWorkflowSettings('gen-dem', { ...dem, gsd: 0.05, longSide: 4000 }).gsd).toBe(0.05)
    expect(resolveWorkflowSettings('gen-dem', { ...dem, gsd: 0, longSide: 4000 }).longSide).toBe(4000)
    expect(resolveWorkflowSettings('gen-ortho', { ...ortho, sizeBy: 'px', gsd: 0.05, longSide: 3000 })).toMatchObject({
      gsd: 0,
      longSide: 3000,
    })
  })

  it('refuses a blank or negative number field before the run', () => {
    const wf = createWorkflow('t', ['reconstruct'])
    wf.blocks[0].settings.baIterations = null
    const items = workflowPreflight(wf, { matches: true })
    expect(items.some((x) => x.level === 'error' && /enter a value for .*iterations/i.test(render(x.message)))).toBe(
      true,
    )
    wf.blocks[0].settings.baIterations = -3
    expect(workflowPreflight(wf, { matches: true }).some((x) => /at least 0/.test(render(x.message)))).toBe(true)
    wf.blocks[0].settings.baIterations = 30
    expect(workflowPreflight(wf, { matches: true }).filter((x) => x.level === 'error')).toEqual([])
  })

  it('keeps existing matches unless the block replaces them', () => {
    const block = createWorkflowBlock('match-features').settings
    expect(resolveWorkflowSettings('match-features', block, {}).onlyNewPairs).toBe(true)
    expect(resolveWorkflowSettings('match-features', { ...block, overwrite: true }, {}).onlyNewPairs).toBe(false)
  })

  it('resolves automatic pairing per run, as the Match Features dialog opens', () => {
    const auto = createWorkflowBlock('match-features').settings
    expect(auto.strategy).toBe('auto')
    expect(resolveWorkflowSettings('match-features', auto, {}).strategy).toBe('exhaustive')
    expect(resolveWorkflowSettings('match-features', auto, { video: true }).strategy).toBe('sequential')
    expect(resolveWorkflowSettings('match-features', auto, { video: true, posedImageCount: 12 }).strategy).toBe(
      'preselect',
    )
    // A chosen pairing stands.
    expect(
      resolveWorkflowSettings('match-features', { ...auto, strategy: 'exhaustive' }, { video: true }).strategy,
    ).toBe('exhaustive')
  })

  it('resets detector-specific limits when switching to SuperPoint', () => {
    const sift = createWorkflowBlock('detect-features').settings
    const superpoint = updateWorkflowSetting(sift, 'detector', 'superpoint')
    expect(superpoint).toMatchObject({
      detector: 'superpoint',
      preset: 'medium',
      maxDim: 1600,
      maxKeypoints: 2048,
    })
    expect(superpoint.contrastThreshold).toBeUndefined()
  })

  it('maps custom detector settings to the safe default preset on a detector switch', () => {
    const superpoint = updateWorkflowSetting(
      {
        detector: 'sift',
        preset: 'custom',
        maxDim: 9999,
        maxKeypoints: 50000,
        overwrite: true,
      },
      'detector',
      'superpoint',
    )
    expect(superpoint).toMatchObject({ preset: 'medium', maxDim: 1600, maxKeypoints: 2048, overwrite: true })
  })

  it('textures a mesh once there is a mesh and a sparse model', () => {
    const wf = createWorkflow('t', ['gen-mesh', 'texture-mesh'])
    expect(workflowPreflight(wf, { dense: true, sparse: true }).filter((x) => x.level === 'error')).toEqual([])
    expect(
      workflowPreflight(createWorkflow('t', ['texture-mesh']), { sparse: true }).some((x) => x.level === 'error'),
    ).toBe(true)
    expect(blockOutputValid('texture-mesh', { texturedMesh: true })).toBe(true)
    const s = resolveWorkflowSettings(
      'texture-mesh',
      { ...wf.blocks[1].settings, maxScale: '0.5', decimateTo: 2e5 },
      { useGpu: true, memBudgetBytes: 1 },
    )
    expect(s).toMatchObject({ maxScale: 0.5, decimateTo: 200000, useGpu: true, memBudgetBytes: 1, unseen: 'colour' })
  })
})

describe('quality gates and jumps', () => {
  const sparse = [['detect-features'], ['match-features'], ['reconstruct']]

  it('accepts a gate on a metric an earlier block produces', () => {
    const w = graph([...sparse, ['gate', '', { metric: 'reprojMedianPx', op: '<', threshold: 1 }]])
    expect(errorsOf(workflowPreflight(w, { images: true }))).toEqual([])
  })

  it('refuses a gate whose metric no earlier block produces', () => {
    const w = graph([...sparse, ['gate', '', { metric: 'depthCoveragePct', op: '>=', threshold: 50 }]])
    expect(errorsOf(workflowPreflight(w, { images: true }))[0]).toMatch(/Depth-map coverage is measured on depth maps/)
    // …but the project may already have it.
    expect(errorsOf(workflowPreflight(w, { images: true, depthMaps: true }))).toEqual([])
  })

  it('refuses unknown metrics, missing thresholds and unknown actions', () => {
    const w = graph([['gate', '', { metric: 'nope', threshold: null, onFail: 'explode' }]])
    const errors = errorsOf(workflowPreflight(w, {})).join('\n')
    expect(errors).toMatch(/unknown metric/)
    expect(errors).toMatch(/set a threshold/)
    expect(errors).toMatch(/unknown failure action/)
  })

  it('validates branch targets: present, named, forward only', () => {
    const missing = graph([...sparse, ['gate', '', { onFail: 'branch', failTarget: '' }]])
    expect(errorsOf(workflowPreflight(missing, { images: true }))[0]).toMatch(/choose where/)
    const dangling = graph([...sparse, ['gate', '', { onFail: 'branch', failTarget: 'hq' }]])
    expect(errorsOf(workflowPreflight(dangling, { images: true }))[0]).toMatch(/no block is named “hq”/)
    const backward = graph([
      ['detect-features'],
      ['match-features'],
      ['reconstruct', 'sparse'],
      ['gate', '', { onFail: 'branch', failTarget: 'sparse' }],
    ])
    expect(errorsOf(workflowPreflight(backward, { images: true }))[0]).toMatch(/Jumps only go forward/)
    const toEnd = graph([...sparse, ['gate', '', { onFail: 'branch', failTarget: 'end' }]])
    expect(errorsOf(workflowPreflight(toEnd, { images: true }))).toEqual([])
  })

  it('refuses duplicate and unusable names', () => {
    const w = graph([
      ['detect-features', 'a'],
      ['match-features', 'a'],
      ['reconstruct', 'end'],
    ])
    const errors = errorsOf(workflowPreflight(w, { images: true }))
    expect(errors.some((m) => /already named “a”/.test(m))).toBe(true)
    expect(errors.some((m) => /not a usable name/.test(m))).toBe(true)
  })

  it('requires an output on every path that reaches a block', () => {
    // The pass path jumps over Depth Maps straight to Dense Model.
    const w = graph([
      ...sparse,
      ['gate', '', { metric: 'registeredPct', onFail: 'branch', failTarget: 'depth', passTarget: 'fuse' }],
      ['compute-depth', 'depth'],
      ['dense', 'fuse'],
    ])
    expect(errorsOf(workflowPreflight(w, { images: true }))).toEqual(['Dense Model (fuse): needs depth maps'])
    // A diamond whose both arms produce depth maps is fine.
    const diamond = graph([
      ...sparse,
      ['gate', '', { metric: 'registeredPct', onFail: 'branch', failTarget: 'hq' }],
      ['compute-depth'],
      ['goto', '', { target: 'fuse' }],
      ['compute-depth', 'hq', { quality: 'high' }],
      ['dense', 'fuse'],
    ])
    expect(errorsOf(workflowPreflight(diamond, { images: true }))).toEqual([])
  })

  it('warns about blocks no path reaches', () => {
    const w = graph([['goto', '', { target: 'end' }], ['detect-features']])
    expect(render(workflowPreflight(w, { images: true }).find((x) => x.level === 'warning')?.message)).toMatch(
      /never runs/,
    )
    const stop = graph([
      ['gate', '', { metric: 'sparsePoints', onFail: 'stop', passTarget: 'end' }],
      ['detect-features'],
    ])
    expect(
      workflowPreflight(stop, { sparse: true, images: true }).some((x) => /never runs/.test(render(x.message))),
    ).toBe(true)
  })

  it('checks partial runs from the selected block', () => {
    const w = graph([...sparse, ['gate', '', { metric: 'reprojMedianPx' }]])
    expect(errorsOf(workflowPreflight(w, { images: true }, { fromIndex: 3 }))[0]).toMatch(/measured on a sparse model/)
    expect(errorsOf(workflowPreflight(w, { sparse: true }, { fromIndex: 3 }))).toEqual([])
  })

  it('resets op and threshold when the metric changes', () => {
    const s = createWorkflowBlock('gate').settings
    expect(updateWorkflowSetting({ ...s, threshold: 3 }, 'metric', 'reprojMedianPx')).toMatchObject({
      op: '<',
      threshold: 1,
    })
    expect(updateWorkflowSetting(s, 'metric', 'depthCoveragePct')).toMatchObject({ op: '>=', threshold: 50 })
  })

  it('renames a block and every jump that points at it', () => {
    const w = graph([
      ['gate', '', { onFail: 'branch', failTarget: 'hq', passTarget: 'hq' }],
      ['goto', '', { target: 'hq' }],
      ['reconstruct', 'hq'],
    ])
    const blocks = renameWorkflowBlock(w, w.blocks[2].id, 'better')
    expect(blocks[2].name).toBe('better')
    expect(blocks[0].settings).toMatchObject({ failTarget: 'better', passTarget: 'better' })
    expect(blocks[1].settings.target).toBe('better')
  })
})

describe('tool blocks', () => {
  it('need a dense cloud or a mesh, and always run', () => {
    expect(errorsOf(workflowPreflight(graph([['filter-cloud']]), {}))).toEqual([
      'Filter Point Cloud: needs a dense cloud',
    ])
    expect(
      errorsOf(
        workflowPreflight(graph([['gen-mesh'], ['clean-mesh'], ['decimate-mesh'], ['texture-mesh']]), {
          dense: true,
          sparse: true,
        }),
      ),
    ).toEqual([])
    expect(blockOutputValid('filter-cloud', { dense: true })).toBe(false)
  })

  it('build the requests their dialogs emit', () => {
    const f = resolveWorkflowSettings(
      'filter-cloud',
      { ...createWorkflowBlock('filter-cloud').settings, preset: 'strong' },
      { mergeCell: 0.02 },
    )
    expect(f).toMatchObject({
      methods: ['isolated', 'sor'],
      sor: { stdRatio: 1 },
      voxel: { cell: 0.02 },
      range: { zMin: null },
    })
    const d = createWorkflowBlock('decimate-mesh').settings
    expect(resolveWorkflowSettings('decimate-mesh', d)).toEqual({ targetRatio: 0.25, preserveBoundary: true })
    expect(resolveWorkflowSettings('decimate-mesh', { ...d, targetMode: 'count', targetTriangles: 1e5 })).toEqual({
      targetTriangles: 100000,
      preserveBoundary: true,
    })
    expect(
      resolveWorkflowSettings('clean-mesh', { ...createWorkflowBlock('clean-mesh').settings, maxHoleEdges: -1 })
        .maxHoleEdges,
    ).toBe(0)
    expect(resolveWorkflowSettings('align-icp', { reference: ' scan ', maxDistance: 0 })).toMatchObject({
      reference: 'scan',
      maxDistance: 0,
    })
  })

  it('Classify Points and Section build the requests their dialogs emit', () => {
    const c = resolveWorkflowSettings('classify-ground', createWorkflowBlock('classify-ground').settings, {
      memBudgetBytes: 1e9,
    })
    expect(c).toEqual({ ...GROUND_DEFAULTS, aboveGround: { ...CLASSIFY_DEFAULTS }, memBudgetBytes: 1e9 })
    expect(resolveWorkflowSettings('classify-ground', { rigidness: '3', vegetation: false }).rigidness).toBe(3)
    expect(resolveWorkflowSettings('cloud-section', createWorkflowBlock('cloud-section').settings)).toEqual({
      line: [0, 0, 0, 0],
      thickness: 0,
      extend: false,
      download: 'none',
    })
    expect(
      resolveWorkflowSettings('cloud-section', { ax: 1, ay: 2, bx: 3, by: 'x', thickness: 0.5, download: 'csv' }),
    ).toEqual({ line: [1, 2, 3, 0], thickness: 0.5, extend: false, download: 'csv' })
  })

  it('Image quality, Gradual selection and Optimize cameras run with their dialogs’ defaults', () => {
    expect(resolveWorkflowSettings('image-quality', createWorkflowBlock('image-quality').settings)).toEqual({
      rescore: false,
      minRelative: IMAGE_QUALITY_DEFAULTS.minRelative,
      group: true,
    })
    expect(resolveWorkflowSettings('gradual-selection', createWorkflowBlock('gradual-selection').settings)).toEqual(
      GRADUAL_SELECTION_DEFAULTS,
    )
    expect(resolveWorkflowSettings('optimize-cameras', createWorkflowBlock('optimize-cameras').settings)).toEqual(
      OPTIMIZE_CAMERAS_DEFAULTS,
    )
  })

  it('the model edits need a sparse model, Image quality photos, and each takes only its range', () => {
    expect(errorsOf(workflowPreflight(graph([['gradual-selection'], ['optimize-cameras']]), { images: true }))).toEqual(
      [expect.stringMatching(/sparse/i), expect.stringMatching(/sparse/i)],
    )
    expect(errorsOf(workflowPreflight(graph([['gradual-selection'], ['optimize-cameras']]), { sparse: true }))).toEqual(
      [],
    )
    expect(errorsOf(workflowPreflight(graph([['image-quality']]), {}))).toHaveLength(1)
    expect(errorsOf(workflowPreflight(graph([['image-quality']]), { images: true }))).toEqual([])
    const bad = graph([
      ['image-quality', '', { minRelative: 2 }],
      ['gradual-selection', '', { threshold: -1 }],
    ])
    expect(errorsOf(workflowPreflight(bad, { images: true, sparse: true }))).toHaveLength(2)
  })

  it('Masks (rules) sends the dialog’s request, the strip on all four sides, and checks its rules', () => {
    const req = resolveWorkflowSettings('mask-rules', { edges: 'strip', border: 25, text: true })
    expect(req.sides).toEqual({ top: 25, right: 25, bottom: 25, left: 25 })
    expect(req).toMatchObject({ edges: 'strip', text: true, existing: 'merge' })
    expect(req.border).toBeUndefined()
    const errs = (settings, state = { images: true }) =>
      errorsOf(workflowPreflight(graph([['mask-rules', '', settings]]), state))
    expect(errs({})).toEqual([expect.stringMatching(/turn on at least one rule/)])
    expect(errs({ edges: 'strip', border: 0 })).toEqual([expect.stringMatching(/turn on at least one rule/)])
    expect(errs({ edges: 'frame' })).toEqual([])
    expect(errs({ colour: 'pick', colourPick: 'white' })).toEqual([expect.stringMatching(/#rrggbb/)])
    expect(errs({ colour: 'pick', colourPick: '#ff00aa' })).toEqual([])
    expect(errs({ object: 'model' })).toEqual([expect.stringMatching(/sparse/i)])
    expect(errs({ object: 'model' }, { images: true, sparse: true })).toEqual([])
    expect(errs({ edges: 'strip', border: -2, text: true })).toEqual([expect.stringMatching(/at least 0/)])
  })

  it('ICP needs a named reference', () => {
    expect(errorsOf(workflowPreflight(graph([['align-icp']]), { dense: true }))[0]).toMatch(/name the reference/)
    expect(errorsOf(workflowPreflight(graph([['align-icp', '', { reference: 'scan' }]]), { dense: true }))).toEqual([])
  })

  it('normalisation keeps only known settings', () => {
    const w = normalizeWorkflow({
      blocks: [{ type: 'smooth-mesh', settings: { iterations: 3, bogus: 1, lambda: Infinity } }],
    })
    expect(w.blocks[0].settings).toMatchObject({ iterations: 3, lambda: null })
    expect('bogus' in w.blocks[0].settings).toBe(false)
  })
})

describe('a block from a dialog preset', () => {
  it('takes the preset over the defaults and runs it as Custom', () => {
    const block = createWorkflowBlock('reconstruct')
    const { settings, applied } = applyDialogPreset('reconstruct', block.settings, {
      name: 'tight',
      settings: { reprjThreshold: 2.5 },
    })
    expect(applied).toEqual(['reprjThreshold'])
    expect(settings.preset).toBe('custom')
    expect(resolveWorkflowSettings('reconstruct', settings).reprjThreshold).toBe(2.5)
  })

  it('starts from the defaults, not from what the block held', () => {
    const block = createWorkflowBlock('dense')
    const edited = { ...block.settings, minViews: 7 }
    const { settings } = applyDialogPreset('dense', edited, { name: 'p', settings: {} })
    expect(settings.minViews).toBe(block.settings.minViews)
  })

  it("keeps the block's own settings", () => {
    const block = createWorkflowBlock('match-features')
    const own = { ...block.settings, overwrite: !block.settings.overwrite }
    const { settings } = applyDialogPreset('match-features', own, { name: 'p', settings: { ratioThreshold: 0.7 } })
    expect(settings.overwrite).toBe(own.overwrite)
    expect(settings.ratioThreshold).toBe(0.7)
  })

  it('leaves out a value of the wrong kind or an unknown key', () => {
    const block = createWorkflowBlock('reconstruct')
    const { settings, applied, dropped } = applyDialogPreset('reconstruct', block.settings, {
      name: 'p',
      settings: { reprjThreshold: 'two', noSuchKey: 1 },
    })
    expect(applied).toEqual([])
    expect(dropped.sort()).toEqual(['noSuchKey', 'reprjThreshold'])
    expect(settings.reprjThreshold).toBe(block.settings.reprjThreshold)
    expect(settings.preset).toBe(block.settings.preset)
  })

  it("takes Detect Features' detector and that detector's own settings", () => {
    const block = createWorkflowBlock('detect-features')
    const { settings, applied } = applyDialogPreset('detect-features', block.settings, {
      name: 'learned',
      settings: { 'detector': 'aliked', 'aliked.maxKeypoints': 1234, 'sift.maxDim': 999 },
    })
    expect(settings.detector).toBe('aliked')
    expect(settings.maxKeypoints).toBe(1234)
    expect(applied).toEqual(['maxKeypoints'])
    expect(resolveWorkflowSettings('detect-features', settings).maxKeypoints).toBe(1234)
  })

  it('changes nothing for a block no dialog presets', () => {
    const block = createWorkflowBlock('estimate-normals')
    const out = applyDialogPreset('estimate-normals', block.settings, { name: 'p', settings: { a: 1 } })
    expect(out.settings).toBe(block.settings)
    expect(out.applied).toEqual([])
  })
})
