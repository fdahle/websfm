// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant's read tools beyond the log and the help: a dialog's settings, the
// project's tables, the console's reference and System info.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { settingsDigest, DIALOG_SETTINGS } from './settingsDigest.js'
import { projectTable } from './projectTables.js'
import { runTool, checkToolInput } from './tools.js'
import { getAllGuideDocs } from '../help/guide.js'
import { RUN_STAGES } from '../help/consoleRun.js'
import * as DEFAULTS from '../defaults.user.js'
import { render } from '../i18n/index.js'

const REPO = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, REPO), 'utf8')
const guide = getAllGuideDocs()

describe('read_settings', () => {
  it('lists the operations with settings, marking those with a saved run', () => {
    const r = settingsDigest({ guide, last: { 'dense-cloud': { minViews: 4 } } })
    expect(r.text).toMatch(/- dense-cloud: Build Dense Cloud \(\d+ settings; this project has its last run\)/)
    expect(r.text).toMatch(/- depth-maps: [^\n]*settings\)\n/)
    expect(r.text).not.toContain('- tutorial:')
  })

  it("gives each setting in the guide's order with the default the app runs with and the last run's value", () => {
    const last = { 'dense-cloud': { minViews: 4, auto: DEFAULTS.DENSE_FUSE_DEFAULTS.auto, mergeMode: 'old' } }
    const { text, title } = settingsDigest({ op: 'dense-cloud', guide, last })
    expect(title).toBe('Build Dense Cloud')
    const doc = guide.find((d) => d.id === 'dense-cloud')
    const keys = doc.order.filter((k) => doc.params.get(k).bound)
    const at = keys.map((k) => text.indexOf(`[${k}]`))
    expect(at.every((i) => i > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(text).toContain(`[minViews]: default ${DEFAULTS.DENSE_FUSE_DEFAULTS.minViews}; last run 4.`)
    // A saved value equal to the default is no change.
    expect(text).toMatch(/\[auto\]: default true\. /)
    // A saved value no guide section explains is still reported.
    expect(text).toContain('- mergeMode = old')
    // A section on a topic is a note, not a setting.
    expect(text).toContain("The guide's notes on it:\n- Geometric outlier filters: ")
    expect(text).toContain('\n- Cleaning the cloud: ')
    expect(text).not.toContain('[cleaning-the-cloud]')
    expect(text).toContain('`run dense key=value …`')
  })

  it("reads Detect Features' settings for the detector the last run used", () => {
    const sp = DEFAULTS.DETECT_DEFAULTS_BY_DETECTOR.superpoint
    const { text } = settingsDigest({
      op: 'detect-features',
      guide,
      last: { 'detect-features': { 'detector': 'superpoint', 'superpoint.maxKeypoints': 999 } },
    })
    expect(text).toContain(`[maxDim]: default ${sp.maxDim}.`)
    expect(text).toContain(`[maxKeypoints]: default ${sp.maxKeypoints}; last run 999.`)
    expect(text).not.toContain('superpoint.maxKeypoints =')
  })

  it('says when there is no project or no saved run, and refuses an unknown operation', () => {
    expect(settingsDigest({ op: 'dem', guide, last: null }).text).toContain('No project is open')
    expect(settingsDigest({ op: 'dem', guide, last: {} }).text).toContain('no saved run')
    expect(settingsDigest({ op: 'nope', guide, last: {} }).error).toBeTruthy()
  })

  it('knows every dialog that keeps its settings, with the defaults it opens on', () => {
    const files = execFileSync('git', ['ls-files', 'src/**/*.vue'], { cwd: REPO, encoding: 'utf8' }).trim().split('\n')
    const calls = files.flatMap((f) =>
      [...read(f).matchAll(/useDialogSettings\(\s*'([^']+)',\s*(\{\s*\.\.\.)?([A-Za-z_]+)/g)].map((m) => ({
        f,
        op: m[1],
        name: m[3],
      })),
    )
    expect(calls.length).toBeGreaterThan(10)
    for (const { f, op, name } of calls) {
      expect(DIALOG_SETTINGS[op], `${f}: ${op}`).toBeTruthy()
      if (/_DEFAULTS$/.test(name)) expect(DIALOG_SETTINGS[op].defaults, `${f}: ${op}`).toBe(DEFAULTS[name])
    }
    for (const [op, { stage }] of Object.entries(DIALOG_SETTINGS)) {
      expect(guide.find((d) => d.id === op)?.order.length, op).toBeGreaterThan(0)
      if (stage) expect(RUN_STAGES[stage], op).toBeTruthy()
    }
  })
})

const photo = (name, extra = {}) => ({
  name,
  sensor: 'Cam',
  enabled: true,
  width: 4000,
  height: 3000,
  kpCount: 8000,
  degree: 5,
  componentIndex: 0,
  masked: false,
  otherModel: null,
  inModel: true,
  nObs: 1500,
  rmsPx: 0.6,
  maxPx: 3,
  gps: true,
  ...extra,
})

describe('read_project_data', () => {
  const photos = [
    photo('IMG_10.jpg', { rmsPx: 0.9 }),
    photo('IMG_2.jpg', { rmsPx: 1.4 }),
    photo('IMG_3.jpg', { inModel: false, degree: 0, nObs: null, rmsPx: null }),
    photo('IMG_4.jpg', { inModel: false, enabled: false }),
  ]

  it('says why a photo is not in the model', () => {
    const { text, rows } = projectTable('photos', { photos }, { filter: 'unregistered' })
    expect(rows).toBe(2)
    expect(text).toContain('2 photos unregistered (of 4; 2 in the sparse model)')
    expect(text).toContain('no: no accepted pairs')
    expect(text).toContain('no: disabled')
    expect(text).not.toContain('IMG_10')
  })

  it('sorts by name as a person counts, or by the largest error first', () => {
    const byName = projectTable('photos', { photos }, {})
      .text.split('\n')
      .slice(2)
      .map((l) => l.split('\t')[0])
    expect(byName).toEqual(['IMG_2.jpg', 'IMG_3.jpg', 'IMG_4.jpg', 'IMG_10.jpg'])
    const worst = projectTable('photos', { photos }, { sort: 'residual', filter: 'registered' }).text.split('\n')
    expect(worst[2]).toMatch(/^IMG_2\.jpg\t.*\t1\.40\t3\.0$/)
  })

  it('pages a long table and keeps whole rows when it cuts', () => {
    const many = Array.from({ length: 30 }, (_, i) => photo(`P${i}.jpg`))
    const first = projectTable('photos', { photos: many }, { limit: 10 })
    expect(first.rows).toBe(10)
    expect(first.text).toContain('Rows 1–10; ask with offset 10 for the next.')
    const second = projectTable('photos', { photos: many }, { limit: 10, offset: 10 })
    expect(second.text).toContain('Rows 11–20')
    const cut = projectTable('photos', { photos: many }, { limit: 30, maxChars: 600 })
    expect(cut.rows).toBeLessThan(30)
    expect(
      cut.text
        .split('\n')
        .slice(2)
        .every((l) => l.split('\t').length === 10),
    ).toBe(true)
  })

  it('gives sensors and GCPs with their units, and no residuals before georeferencing', () => {
    const s = projectTable('sensors', {
      sensors: [
        {
          label: 'Cam',
          width: 4000,
          height: 3000,
          photos: 4,
          registered: 2,
          nominalFx: 3000,
          refinedFx: 3030.25,
          deltaPct: 1.01,
        },
      ],
    })
    expect(s.text).toContain('Cam\t4000×3000\t4\t2\t—\t—\t3,000.0\t3,030.3\t1.01')
    const gcps = [
      {
        name: 'G1',
        role: 'check',
        marks: 3,
        views: 3,
        dx: 0.01,
        dy: -0.02,
        dz: 0.05,
        dTotal: 0.055,
        reprojPx: 0.8,
        normalized: 1.2,
        looTotal: null,
      },
    ]
    const g = projectTable('gcps', { gcps, georeferenced: true, crsUnit: 'ft' })
    expect(g.text).toContain('in ft')
    expect(g.text).toContain('G1\tcheck\tyes\t3\t3\t0.010\t-0.020\t0.050\t0.055\t0.80\t1.20σ\t—')
    expect(projectTable('gcps', { gcps: [], georeferenced: false }).text).toContain('not georeferenced')
  })
})

describe('the read tools in a turn', () => {
  const sources = {
    help: async () => ({ guide, glossary: [], methods: [] }),
    dialogs: async () => ({ 'depth-maps': { maxSources: 6 } }),
    projectData: async () => ({ photos: [photo('A.jpg'), photo('B.jpg')] }),
    system: async () => 'WebSfM 1.2.0\nGPU: Test GPU',
  }

  it('runs each and labels the call for the chat', async () => {
    const s = await runTool('read_settings', { operation: 'depth-maps' }, sources)
    expect(s.content).toContain('last run 6')
    expect(render(s.label)).toMatch(/^Read the settings: /)
    expect(render((await runTool('read_settings', {}, sources)).label)).toBe('Listed the dialogs with settings')
    const p = await runTool('read_project_data', { table: 'photos', sort: 'residual' }, sources)
    expect(render(p.label)).toBe('Read 2 photo rows')
    const c = await runTool('console_help', { topic: 'run dense' }, sources)
    expect(c.content).toContain('minViews')
    expect(render(c.label)).toBe('Read the console’s help on “run dense”')
    expect((await runTool('console_help', {}, sources)).content).toMatch(/^Commands/)
    expect((await runTool('console_help', { topic: 'fly' }, sources)).isError).toBe(true)
    const sys = await runTool('system_info', {}, sources)
    expect(sys.content).toContain('Test GPU')
  })

  it('checks a table request against its schema', () => {
    expect(checkToolInput('read_project_data', {}).error).toBeTruthy()
    expect(checkToolInput('read_project_data', { table: 'cameras' }).error).toBeTruthy()
    expect(checkToolInput('read_project_data', { table: 'photos', limit: 501 }).error).toBeTruthy()
    expect(checkToolInput('read_project_data', { table: 'photos', offset: -1 }).error).toBeTruthy()
    expect(checkToolInput('read_project_data', { table: 'gcps', contains: 'G' }).value).toBeTruthy()
  })
})
