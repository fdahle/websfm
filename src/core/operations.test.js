// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { OPERATIONS, getOperation, validateInput, consoleLine, isDestructive, editArgNames } from './operations.js'
import { RUN_BLOCKS, parseRunArgs, runStageHelp, stageName } from './help/consoleRun.js'
import { settingFields, workflowSettingKeys, resolveWorkflowSettings } from './workflow.js'
import { EDITS, parseEditArgs } from './help/consoleEdits.js'
import { TOOLS } from './assistant/tools.js'
import { splitArgs, checkConsoleLine } from './help/console.js'

const READY = {
  projectReady: true,
  imageCount: 3,
  kpImageCount: 3,
  matchCount: 2,
  sparseReady: true,
  depthMapCount: 3,
  cloudReady: true,
  denseReady: true,
  meshReady: true,
  sensorCount: 1,
  sceneType: 'aerial',
}

const runOp = (block) => OPERATIONS.find((o) => o.kind === 'run' && o.console.block === block.id)

// The settings a run line gives back, read as the console reads it.
function runLineSettings(line) {
  const tokens = splitArgs(line)
  expect(tokens[0]).toBe('run')
  const parsed = parseRunArgs(tokens.slice(1))
  expect(parsed.error).toBeUndefined()
  expect(parsed.stages).toHaveLength(1)
  return parsed.stages[0]
}

// Typed values for one field, valid and not, as a user or a model might send them.
function candidates(field) {
  if (field.type === 'number') {
    const out = ['3', '0.5', '-2', '1e3', 'x', '', 'Infinity', 'auto', 'AUTO']
    if (field.min != null) out.push(String(field.min), String(field.min - 1))
    if (field.max != null) out.push(String(field.max), String(field.max + 1))
    return out
  }
  if (field.type === 'boolean') return ['true', 'false', 'on', 'OFF', 'yes', 'maybe', '']
  if (field.type === 'select') return [...field.options.map(String), String(field.options[0]).toUpperCase(), 'nope']
  if (field.type === 'multi')
    return [field.options.join(','), String(field.options[0]), `${field.options[0]},nope`, '', field.options[1]]
  return ['abc', 'two words', '', 'it"s']
}

describe('operations: the list', () => {
  it('has one run per step the console runs, one edit per edit command, and the assistant’s reads', () => {
    expect(OPERATIONS.filter((o) => o.kind === 'run').map((o) => o.console.block)).toEqual(RUN_BLOCKS.map((b) => b.id))
    const edits = EDITS.flatMap((e) => Object.keys(e.actions).map((a) => `${e.noun} ${a}`))
    expect(OPERATIONS.filter((o) => o.kind === 'edit').map((o) => `${o.console.noun} ${o.console.action}`)).toEqual(
      edits,
    )
    const reads = OPERATIONS.filter((o) => o.kind === 'read').map((o) => o.id)
    const tools = TOOLS.map((t) => t.name)
    expect(reads.every((id) => tools.includes(id))).toBe(true)
    // The tools left out act in the chat: a proposal, a suggestion.
    expect(tools.filter((n) => !reads.includes(n))).toEqual(['propose_command', 'suggest_settings'])
  })

  it('names each operation uniquely, as a tool name every provider and WebMCP takes', () => {
    const ids = OPERATIONS.map((o) => o.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9_]{1,64}$/)
    expect(getOperation('run_dense').console.block).toBe('dense')
    expect(getOperation('edit_gcp_disable').console).toEqual({ verb: 'edit', noun: 'gcp', action: 'disable' })
    expect(getOperation('edit_fiducial_accept_above')).not.toBeNull()
    expect(getOperation('nope')).toBeNull()
  })

  it('gives every read a title of its own', () => {
    for (const o of OPERATIONS.filter((x) => x.kind === 'read')) expect(o.title).not.toBe(o.id)
  })

  it('is plain data, so a script gets it as it is', () => {
    expect(structuredClone(OPERATIONS)).toEqual(OPERATIONS)
    expect(JSON.parse(JSON.stringify(OPERATIONS))).toEqual(OPERATIONS)
  })

  it('names each edit argument once, a number or a choice by what it is', () => {
    for (const e of EDITS)
      for (const [action, spec] of Object.entries(e.actions)) {
        const names = editArgNames(e, action)
        expect(new Set(names).size, `${e.noun} ${action}`).toBe(names.length)
        for (const n of names) expect(n, `${e.noun} ${action}`).toMatch(/^[a-z][A-Za-z0-9]*$/)
        spec.args.forEach((a, i) => {
          if (/^(choice|number)\??$/.test(a)) expect(spec.names?.[i], `${e.noun} ${action} arg ${i}`).toBeTruthy()
        })
      }
  })
})

describe('operations: schemas', () => {
  const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])
  const KEYS = new Set([
    'type',
    'properties',
    'required',
    'additionalProperties',
    'items',
    'enum',
    'minimum',
    'maximum',
    'minItems',
    'maxItems',
    'minLength',
    'minProperties',
    'default',
    'description',
  ])
  // A schema uses only these keywords, each with a value of its kind, all the way down.
  function wellFormed(s, path) {
    for (const k of Object.keys(s)) expect(KEYS.has(k), `${path}: keyword ${k}`).toBe(true)
    const types = [s.type].flat()
    for (const t of types) expect(TYPES.has(t), `${path}: type ${t}`).toBe(true)
    if (s.enum) {
      expect(s.enum.length, path).toBeGreaterThan(0)
      for (const v of s.enum) expect(types.includes(typeof v), `${path}: ${v} is a ${s.type}`).toBe(true)
    }
    if (s.properties) for (const [k, p] of Object.entries(s.properties)) wellFormed(p, `${path}.${k}`)
    for (const r of s.required ?? []) expect(s.properties?.[r], `${path}: required ${r}`).toBeTruthy()
    if (s.items) wellFormed(s.items, `${path}[]`)
    if (s.additionalProperties && typeof s.additionalProperties === 'object')
      wellFormed(s.additionalProperties, `${path}{}`)
  }

  it('is a well-formed object schema for every operation', () => {
    for (const o of OPERATIONS) {
      expect(o.inputSchema.type, o.id).toBe('object')
      wellFormed(o.inputSchema, o.id)
    }
  })

  // A run setting's label is what `help run <stage>` shows beside it and what a script or
  // the assistant reads as its schema's description: one missing prints "undefined".
  it('labels every setting of every run, in its schema and in `help run`', () => {
    for (const block of RUN_BLOCKS) {
      const op = runOp(block)
      for (const f of settingFields(block)) {
        expect(typeof f.label === 'string' && f.label.trim(), `${block.id}.${f.key} has no label`).toBeTruthy()
        expect(op.inputSchema.properties[f.key].description, `${op.id}.${f.key}`).toContain(f.label)
      }
      const help = runStageHelp(stageName(block.id))
      expect(help, block.id).not.toBeNull()
      for (const line of help) expect(line, `help run ${stageName(block.id)}`).not.toMatch(/\bundefined\b/)
    }
  })

  it('names as defaults what the step runs with, and those defaults are valid input', () => {
    for (const block of RUN_BLOCKS) {
      const op = runOp(block)
      const defaults = Object.fromEntries(
        Object.entries(op.inputSchema.properties)
          .filter(([, p]) => 'default' in p)
          .map(([k, p]) => [k, p.default]),
      )
      for (const [k, v] of Object.entries(defaults)) expect(v, `${op.id}.${k}`).toEqual(block.settings[k])
      const r = validateInput(op.id, defaults)
      expect(r.error, op.id).toBeUndefined()
      expect(r.value).toEqual(defaults)
    }
  })
})

describe('operations: a run takes every setting of its dialog', () => {
  it('types each advanced setting the block keeps, and accepts its default', () => {
    for (const block of RUN_BLOCKS) {
      for (const field of block.advanced ?? []) {
        const label = `${block.id} ${field.key}`
        expect(workflowSettingKeys(block.id).has(field.key), label).toBe(true)
        expect(
          block.fields.some((f) => f.key === field.key),
          label,
        ).toBe(false)
        const def = block.settings[field.key]
        if (def === undefined) continue // another detector's setting
        const r = validateInput(runOp(block).id, { [field.key]: def })
        expect(r.error, label).toBeUndefined()
      }
    }
  })

  // Blocks moved onto the shared path (the bench calls them through the registry) type
  // every setting their dialog has; a new one there needs a field or an advanced field.
  it('leaves no setting of the blocks the bench runs untyped', () => {
    const UNTYPED = { 'match-features': ['onlyNewPairs'] } // set from overwrite, never typed
    for (const id of [
      'detect-features',
      'match-features',
      'reconstruct',
      'compute-depth',
      'dense',
      'gen-dem',
      'gen-ortho',
      'gen-mesh',
      'texture-mesh',
      'decimate-mesh',
    ]) {
      const block = RUN_BLOCKS.find((b) => b.id === id)
      const typed = new Set(settingFields(block).map((f) => f.key))
      const untyped = [...workflowSettingKeys(id)].filter((k) => !typed.has(k) && !UNTYPED[id]?.includes(k))
      expect(untyped, id).toEqual([])
    }
  })

  it('reads an advanced setting typed in a line: Detect Features ▸ Tiling', () => {
    expect(parseRunArgs(['detect', 'tiling=auto', 'contrastThreshold=0.0067']).stages[0].settings).toEqual({
      tiling: 'auto',
      contrastThreshold: 0.0067,
    })
    expect(parseRunArgs(['detect', 'tiling=on']).error).toMatch(/tiling is one of off, auto, manual/)
    expect(parseRunArgs(['match', 'minOverlap=0']).error).toMatch(/minOverlap is at least 1/)
    expect(parseRunArgs(['sparse', 'rollingShutter=off']).stages[0].settings).toEqual({ rollingShutter: 'off' })
    // A blank field in the dialog (the run decides) is `auto`; 0 stays a number (off).
    expect(parseRunArgs(['depth', 'minConsistent=auto', 'bestK=4']).stages[0].settings).toEqual({
      minConsistent: null,
      bestK: 4,
    })
    expect(parseRunArgs(['depth', 'minConsistent=0']).stages[0].settings).toEqual({ minConsistent: 0 })
    expect(consoleLine('run_depth', { minConsistent: null })).toBe('run depth minConsistent=auto')
    expect(parseRunArgs(['depth', 'window=auto']).error).toMatch(/window is a number$/)
    expect(parseRunArgs(['dense', 'step=2', 'maxIncidenceDeg=90']).stages[0].settings).toEqual({
      step: 2,
      maxIncidenceDeg: 90,
    })
    expect(parseRunArgs(['dense', 'step=9']).error).toMatch(/step is at most 8/)
    // Build DEM ▸ Points ▸ Classes…: a comma list of the classes the dialog offers.
    expect(parseRunArgs(['dem', 'points=classes', 'classes=2,6']).stages[0].settings).toEqual({
      points: 'classes',
      classes: [2, 6],
    })
    expect(parseRunArgs(['dem', 'classes=7']).error).toMatch(/classes takes 1,2,3,4,5,6/)
    expect(consoleLine('run_dem', { classes: [2, 6] })).toBe('run dem classes=2,6')
    expect(validateInput('run_dem', { classes: [2, 9] }).error).toMatch(/classes/)
    expect(parseRunArgs(['ortho', 'maxCost=0', 'seamWidth=2']).stages[0].settings).toEqual({ maxCost: 0, seamWidth: 2 })
    expect(parseRunArgs(['mesh', 'tiles=off', 'leafSpacings=65']).error).toMatch(/leafSpacings is at most 64/)
    const texture = parseRunArgs(['texture', 'smoothness=1.5', 'useMasks=off', 'photoConsistency=on'])
    expect(texture.stages[0].settings).toEqual({ smoothness: 1.5, useMasks: false, photoConsistency: true })
    // The run gets them as the dialog sends them.
    expect(resolveWorkflowSettings('texture-mesh', texture.stages[0].settings)).toMatchObject({
      smoothness: 1.5,
      useMasks: false,
      photoConsistency: true,
    })
    expect(parseRunArgs(['texture', 'smoothness=6']).error).toMatch(/smoothness is at most 5/)
    expect(parseRunArgs(['decimate', 'targetMode=count', 'targetTriangles=50000']).stages[0].settings).toEqual({
      targetMode: 'count',
      targetTriangles: 50000,
    })
  })
})

describe('operations: a run takes what the console takes', () => {
  it('accepts a setting exactly when `run` does, with the same value', () => {
    for (const block of RUN_BLOCKS) {
      const op = runOp(block)
      for (const field of settingFields(block))
        for (const raw of candidates(field)) {
          const ours = validateInput(op.id, { [field.key]: raw })
          const theirs = parseRunArgs([op.console.stage, `${field.key}=${raw}`])
          const label = `${op.id} ${field.key}=${raw}`
          expect(!!ours.error, label).toBe(!!theirs.error)
          if (!ours.error) expect(ours.value, label).toEqual(theirs.stages[0].settings)
        }
    }
  })

  it('writes a line that reads back to the same settings, for typed values too', () => {
    for (const block of RUN_BLOCKS) {
      const op = runOp(block)
      for (const field of settingFields(block))
        for (const raw of candidates(field)) {
          const ours = validateInput(op.id, { [field.key]: raw })
          if (ours.error) continue
          const line = consoleLine(op.id, ours.value)
          const stage = runLineSettings(line)
          expect(stage.id, line).toBe(block.id)
          expect(stage.settings, line).toEqual(ours.value)
          // The typed value (a number, a boolean, a list) gives the same as its text.
          expect(validateInput(op.id, ours.value).value, line).toEqual(ours.value)
          expect(checkConsoleLine(line, { state: () => READY }).error, line).toBeUndefined()
        }
    }
  })

  it('writes the console’s own words', () => {
    expect(consoleLine('run_dense', { minViews: 3, removeIsolated: false })).toBe(
      'run dense minViews=3 removeIsolated=false',
    )
    expect(consoleLine('run_filter', { methods: ['sor', 'voxel'] })).toBe('run filter methods=sor,voxel')
    expect(consoleLine('run_icp', { reference: 'Lidar 2024' })).toBe('run icp "reference=Lidar 2024"')
    expect(consoleLine('run_sparse')).toBe('run sparse')
  })

  it('takes a key in any case and a model’s empty optional value as left out', () => {
    expect(validateInput('run_dense', { MINVIEWS: '4', position: null }).value).toEqual({ minViews: 4 })
  })

  it('refuses what the console cannot read', () => {
    expect(validateInput('run_dense', { minViwes: 3 }).error).toMatch(/no setting "minViwes".*minViews/)
    expect(validateInput('run_dense', { minViews: [3] }).error).toMatch(/single value/)
    expect(validateInput('run_dense', { minViews: { a: 1 } }).error).toBeTruthy()
    expect(validateInput('run_icp', { reference: 'a"b\'c' }).error).toMatch(/console line/)
    expect(validateInput('run_icp', { reference: 'two\nlines' }).error).toMatch(/console line/)
    expect(validateInput('run_dense', [1]).error).toMatch(/object/)
    expect(validateInput('run_nope', {}).error).toMatch(/Unknown operation/)
    expect(() => consoleLine('run_dense', { minViews: 'x' })).toThrow(/number/)
  })
})

describe('operations: an edit is its console command', () => {
  // A value for each argument: names with spaces and quotes, an option in another case.
  function sample(op) {
    const e = EDITS.find((x) => x.noun === op.console.noun)
    const spec = e.actions[op.console.action]
    const input = {}
    editArgNames(e, op.console.action).forEach((name, i) => {
      const kind = spec.args[i].replace(/\?$/, '')
      input[name] = {
        item: `${name} one`,
        gcp: `GCP ${name}`,
        image: 'IMG 0003.JPG',
        items: [`${name} one`, "O'Brien"],
        images: ['IMG 0001.JPG', 'IMG_0002.JPG'],
        name: 'New "quoted" name',
        number: 2.5,
        numbers6: [0, 1, 2, 3, 4, 5],
        choice: spec.options?.at(-1).toUpperCase(),
        fields: { focalMm: 35, label: 'two words', enabled: true, x: '' },
      }[kind]
    })
    return { e, spec, input }
  }

  // Every name in an input, as the project's lists would hold them.
  const listsOf = (input) => {
    const names = Object.values(input)
      .flat()
      .filter((v) => typeof v === 'string')
    return () => names.map((name, i) => ({ id: i + 1, name }))
  }

  it('writes a line the console runs, reading back to the same arguments', () => {
    for (const op of OPERATIONS.filter((o) => o.kind === 'edit')) {
      const { e, spec, input } = sample(op)
      const r = validateInput(op.id, input)
      expect(r.error, op.id).toBeUndefined()
      const line = consoleLine(op.id, input)
      const items = listsOf(input)
      const check = checkConsoleLine(line, { state: () => READY, items })
      expect(check.error, line).toBeUndefined()
      expect(check.cmd.edit, line).toEqual({ noun: e.noun, action: op.console.action })
      const rest = splitArgs(line).slice(2)
      const parsed = parseEditArgs(e, op.console.action, rest, items)
      expect(parsed.error, line).toBeUndefined()
      // The parser gives the named objects; compare by their names.
      const back = parsed.args.map((a) => (Array.isArray(a) && a[0]?.name ? a.map((x) => x.name) : (a?.name ?? a)))
      const names = editArgNames(e, op.console.action)
      expect(back, line).toEqual(names.map((n) => r.value[n]))
      expect(spec.args.length, line).toBe(names.length)
    }
  })

  it('leaves an optional argument out of the line', () => {
    expect(consoleLine('edit_gcp_add', { name: 'GCP 7' })).toBe('gcp add "GCP 7"')
    expect(consoleLine('edit_gcp_add', { name: 'GCP 7', role: 'CHECK' })).toBe('gcp add "GCP 7" check')
    expect(consoleLine('edit_group_create', { name: 'Strip 1', images: [] })).toBe('group create "Strip 1"')
    expect(consoleLine('edit_scalebar_add', { from: 'A', to: 'B', length: 2.5, unit: 'cm' })).toBe(
      'scalebar add A B 2.5 cm',
    )
    expect(consoleLine('edit_region_set', { box: [0, 0, 0, 1, 1, '1.5'] })).toBe('region set 0 0 0 1 1 1.5')
  })

  it('takes one name where it takes several', () => {
    expect(validateInput('edit_gcp_disable', { gcps: 'GCP 3' }).value).toEqual({ gcps: ['GCP 3'] })
  })

  it('refuses a missing, unknown or mistyped argument', () => {
    expect(validateInput('edit_gcp_disable', {}).error).toMatch(/"gcps" is required/)
    expect(validateInput('edit_gcp_disable', { gcps: [] }).error).toMatch(/required/)
    expect(validateInput('edit_gcp_disable', { gcp: ['x'] }).error).toMatch(/no argument "gcp".*gcps/)
    expect(validateInput('edit_gcp_role', { gcp: 'A', role: 'boss' }).error).toMatch(/one of control/)
    expect(validateInput('edit_image_rename', { image: 'a', name: '  ' }).error).toMatch(/empty/)
    expect(validateInput('edit_region_set', { box: [1, 2, 3] }).error).toMatch(/6 numbers/)
    expect(validateInput('edit_sensor_set', { sensor: 'S', fields: {} }).error).toMatch(/key: value/)
    expect(validateInput('edit_sensor_set', { sensor: 'S', fields: { '1x': 2 } }).error).toMatch(/field key/)
    expect(validateInput('edit_sensor_film', { sensor: 'S', widthMm: 'wide' }).error).toMatch(/a number/)
  })
})

describe('operations: reads and what an operation changes', () => {
  it('checks a read as the assistant checks its tool', () => {
    expect(validateInput('read_log', { last: 50 }).value).toEqual({ last: 50 })
    expect(validateInput('read_log', { last: 0 }).error).toBeTruthy()
    expect(validateInput('project_summary').value).toEqual({})
    expect(() => consoleLine('read_log', {})).not.toThrow()
    expect(consoleLine('read_log', {})).toBeNull()
  })

  it('marks reads read-only and edits that take something out destructive', () => {
    for (const o of OPERATIONS) expect(o.readOnly).toBe(o.kind === 'read')
    expect(isDestructive('edit_gcp_remove', { gcps: ['A'] })).toBe(true)
    expect(isDestructive('edit_matches_remove')).toBe(true)
    expect(isDestructive('edit_mask_clear', { images: ['a'] })).toBe(true)
    expect(isDestructive('edit_gcp_disable', { gcps: ['A'] })).toBe(false)
    expect(isDestructive('read_log')).toBe(false)
  })

  it('counts a run that replaces keypoints, matches or the main product as destructive', () => {
    expect(isDestructive('run_detect', { overwrite: true })).toBe(true)
    expect(isDestructive('run_dense', { replaceMain: true })).toBe(true)
    expect(isDestructive('run_dense', { replaceMain: 'on' })).toBe(true)
    expect(isDestructive('run_dense', { replaceMain: false })).toBe(false)
    expect(isDestructive('run_dense', {})).toBe(false)
  })
})
