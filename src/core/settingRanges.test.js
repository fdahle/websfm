// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { SETTING_RANGES, RASTER_SIZE_RANGES, settingRange, rangeProblem, inputRange } from './settingRanges.js'
import { RUN_BLOCKS, readFieldValue } from './help/consoleRun.js'
import { settingFields } from './workflow.js'

// One range per number setting of a processing step (settingRanges.js): the dialog's
// field, `run`, the operation registry and a workflow's preflight all take it from the
// table, so a script or the assistant can send what the dialog accepts, and no more.

// The dialog each run block's settings come from (the guide's article is its op).
const DIALOG = {
  'mask-rules': 'images/AutoMaskModal',
  'image-quality': 'images/ImageQualityModal',
  'detect-features': 'pipeline/DetectFeaturesModal',
  'match-features': 'pipeline/MatchFeaturesModal',
  'reconstruct': 'pipeline/ReconstructModal',
  'gradual-selection': 'model/GradualSelectionModal',
  'compute-depth': 'pipeline/DepthMapsModal',
  'dense': 'pipeline/DenseModal',
  'gen-dem': 'products/DemModal',
  'gen-ortho': 'products/OrthoModal',
  'gen-mesh': 'mesh/MeshModal',
  'texture-mesh': 'mesh/TextureMeshModal',
  'filter-cloud': 'cloud/FilterCloudModal',
  'estimate-normals': 'cloud/NormalsModal',
  'align-icp': 'cloud/AlignIcpModal',
  'classify-ground': 'cloud/ClassifyGroundModal',
  'cloud-section': 'cloud/SectionModal',
  'clean-mesh': 'mesh/CleanMeshModal',
  'smooth-mesh': 'mesh/SmoothMeshModal',
  'decimate-mesh': 'mesh/DecimateMeshModal',
}
// Settings a run block types that no dialog field shows: the block's own.
const BLOCK_ONLY = new Set(['texture-mesh.decimateTo'])
// Settings a dialog shows in other inputs than its own key's, with the binding they carry:
// Masks types the strip on each of four sides, each bound to the block's one width.
const DRAWN_AS = { 'mask-rules.border': /v-bind="inputRange\(R\.border\)"/ }
// Fields the dialog draws in a shared component, with the table's entry it binds.
const SHARED = { 'gen-dem': ['gsd', 'longSide'], 'gen-ortho': ['gsd', 'longSide'] }

const numberFields = (block) => settingFields(block).filter((f) => f.type === 'number')
const source = (rel) => readFileSync(new URL(`../components/modals/${rel}.vue`, import.meta.url), 'utf8')

describe('settingRanges: the table', () => {
  it('gives every number setting of every run block a range, and the block takes it', () => {
    for (const block of RUN_BLOCKS) {
      for (const f of numberFields(block)) {
        const r = settingRange(block.id, f.key)
        for (const k of ['min', 'max', 'integer', 'off']) expect(f[k], `${block.id}.${f.key}.${k}`).toEqual(r[k])
      }
    }
  })

  it('names only settings the block types as numbers', () => {
    for (const [id, ranges] of Object.entries(SETTING_RANGES)) {
      const block = RUN_BLOCKS.find((b) => b.id === id)
      expect(block, id).toBeTruthy()
      const keys = new Set(numberFields(block).map((f) => f.key))
      for (const key of Object.keys(ranges)) expect(keys.has(key), `${id}.${key}`).toBe(true)
    }
  })

  it('holds every default inside its range', () => {
    for (const block of RUN_BLOCKS) {
      for (const f of numberFields(block)) {
        const def = block.settings[f.key]
        if (def == null) continue // auto: the run decides
        expect(rangeProblem(settingRange(block.id, f.key), def), `${block.id}.${f.key} = ${def}`).toBeNull()
      }
    }
  })

  it('keeps a variant inside the plain range, which `run` checks', () => {
    for (const [id, ranges] of Object.entries(SETTING_RANGES)) {
      for (const [key, range] of Object.entries(ranges)) {
        for (const name of Object.keys(range.variants ?? {})) {
          const v = settingRange(id, key, name)
          if (range.min != null) expect(v.min, `${id}.${key}.${name}`).toBeGreaterThanOrEqual(range.min)
          if (range.max != null) expect(v.max, `${id}.${key}.${name}`).toBeLessThanOrEqual(range.max)
        }
      }
    }
  })

  it('is well formed: bounds in order, a step on each, an off value outside the range', () => {
    for (const [id, ranges] of Object.entries(SETTING_RANGES)) {
      for (const [key, r] of Object.entries(ranges)) {
        const at = `${id}.${key}`
        if (r.min != null && r.max != null) expect(r.min, at).toBeLessThan(r.max)
        expect(r.step === 'any' || r.step > 0, `${at} step`).toBe(true)
        if (r.integer) expect(Number.isInteger(r.step), `${at}: a whole-number field steps by whole numbers`).toBe(true)
        if (r.off != null) expect(rangeProblem({ ...r, off: undefined }, r.off), `${at} off`).not.toBeNull()
      }
    }
  })

  it('throws on a setting it has no range for, so a typo cannot leave a field unchecked', () => {
    expect(() => settingRange('dense', 'minViewz')).toThrow(/No range for dense.minViewz/)
  })
})

describe('settingRanges: checking a value', () => {
  it('reads whole numbers, bounds and the off value as the dialog does', () => {
    const holes = settingRange('clean-mesh', 'maxHoleEdges')
    expect(rangeProblem(holes, 0)).toBeNull() // off
    expect(rangeProblem(holes, 2)).toEqual({ code: 'min', min: 3 })
    expect(rangeProblem(holes, 3.5)).toEqual({ code: 'integer' })
    expect(rangeProblem(settingRange('dense', 'minViews'), 9)).toEqual({ code: 'max', max: 8 })
    expect(rangeProblem(settingRange('smooth-mesh', 'mu'), -0.5)).toBeNull()
  })

  it('makes `run` refuse what the dialog refuses, with the same reason', () => {
    const field = (id, key) => numberFields(RUN_BLOCKS.find((b) => b.id === id)).find((f) => f.key === key)
    expect(readFieldValue(field('detect-features', 'tileSize'), '300.5').error).toBe('tileSize is a whole number')
    expect(readFieldValue(field('clean-mesh', 'maxHoleEdges'), '0')).toEqual({ value: 0 })
    expect(readFieldValue(field('clean-mesh', 'maxHoleEdges'), '2').error).toBe(
      'maxHoleEdges is at least 3 (or 0: off)',
    )
    expect(readFieldValue(field('compute-depth', 'minConsistent'), '0')).toEqual({ value: 0 })
    expect(readFieldValue(field('estimate-normals', 'k'), '5').error).toBe('k is at least 6')
  })

  it('gives an input only the attributes the range has', () => {
    expect(inputRange(settingRange('detect-features', 'tileSize'))).toEqual({ min: 256, max: 4096, step: 64 })
    expect(inputRange(settingRange('smooth-mesh', 'mu'))).toEqual({ max: 0, step: 0.01 })
    expect(inputRange(settingRange('detect-features', 'maxKeypoints', 'learned'))).toEqual({ min: 128, step: 128 })
  })
})

// The dialogs read the table: an input bound to one of these settings takes its
// attributes from `inputRange(…)`, and the check that keeps Run disabled spreads the range,
// rather than either writing a number of its own.
describe('settingRanges: the dialogs bind the table', () => {
  // The <input> tags bound to `key` (by v-model or id).
  const inputsOf = (src, key) =>
    [...src.matchAll(/<input\b[^>]*>/gs)]
      .map((m) => m[0])
      .filter((tag) => new RegExp(`(id="${key}"|v-model(\\.number)?="[^"]*\\b${key}")`).test(tag))
  // The body of `key: { … }` in the dialog's checkNumberFields rules, or null.
  function ruleOf(src, key) {
    const re = new RegExp(`\\b${key}: \\{`, 'g')
    let m
    while ((m = re.exec(src))) {
      let i = m.index + m[0].length,
        depth = 1
      for (; depth; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0
      const body = src.slice(m.index + m[0].length, i - 1)
      if (/\blabel\b/.test(body)) return body
    }
    return null
  }

  for (const [id, rel] of Object.entries(DIALOG)) {
    it(`${rel.split('/')[1]} takes ${id}'s ranges from the table`, () => {
      const src = source(rel)
      for (const key of Object.keys(SETTING_RANGES[id])) {
        if (BLOCK_ONLY.has(`${id}.${key}`)) continue
        if (DRAWN_AS[`${id}.${key}`]) {
          expect(src, `${id}.${key}`).toMatch(DRAWN_AS[`${id}.${key}`])
          continue
        }
        const inputs = inputsOf(src, key)
        if (SHARED[id]?.includes(key)) expect(inputs, `${id}.${key}: drawn by the shared field`).toEqual([])
        else expect(inputs.length, `${id}.${key}: an input in ${rel}`).toBeGreaterThan(0)
        for (const tag of inputs) {
          expect(tag, `${id}.${key}`).toMatch(/v-bind="inputRange\(/)
          expect(tag, `${id}.${key}: a range of its own`).not.toMatch(/\s(min|max|step)="/)
        }
        const rule = ruleOf(src, key)
        if (rule == null) continue // no Run check (a workbench, or a dialog that clamps)
        expect(rule, `${id}.${key}: the rule spreads its range`).toMatch(/\.\.\.(R\.|\(|[a-z]\w*Keypoints)/)
        expect(rule, `${id}.${key}: a bound of its own`).not.toMatch(/\b(min|max): -?[\d.]+/)
      }
    })
  }

  it("RasterSizeField takes the raster products' size ranges from the table", () => {
    const src = readFileSync(new URL('../components/modals/ui/RasterSizeField.vue', import.meta.url), 'utf8')
    for (const key of Object.keys(RASTER_SIZE_RANGES)) {
      const tags = inputsOf(src, key)
      expect(tags.length, key).toBe(1)
      expect(tags[0]).toMatch(new RegExp(`v-bind="inputRange\\(R\\.${key}\\)"`))
      expect(tags[0]).not.toMatch(/\s(min|max|step)="/)
    }
  })
})
