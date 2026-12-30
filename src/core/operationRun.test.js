// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import { checkOperation, runOperation, operationForLine } from './operationRun.js'
import { OPERATIONS, consoleLine } from './operations.js'
import { runConsoleLine } from './help/console.js'
import { msg } from './i18n/msg.js'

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
  sceneType: 'aerial',
}
const GCPS = [
  { id: 'g1', name: 'GCP 1' },
  { id: 'g2', name: 'GCP 2' },
]

// A fake console environment (core/help/console.js) with what a run's result needs.
// Its log is one list; tapLog hands out what was logged after the tap.
function fakeEnv(over = {}) {
  const lines = []
  const env = {
    lines,
    log(message, level = 'info', source = 'Console') {
      lines.push({ time: '12:00:00.000', level, source, message, channel: 'pipeline' })
    },
    state: () => READY,
    items: (list) => (list === 'gcps' ? GCPS : []),
    workflows: () => [],
    startWorkflow: vi.fn(async () => true),
    workflowStatus: () => ({ running: false, pause: null }),
    workflowOutcome: () => ({ outcome: 'completed', error: null }),
    respond: vi.fn(),
    stopWorkflow: vi.fn(),
    edit: vi.fn(() => undefined),
    tapLog() {
      const from = lines.length
      return () => lines.slice(from)
    },
    readSources: {
      log: () => [{ time: '11:59:00.000', level: 'info', source: 'Sparse', message: 'Registered 3 of 3 images' }],
    },
  }
  return Object.assign(env, over)
}

describe('operationRun: check', () => {
  it('passes what the console would run now', () => {
    const r = checkOperation('run_dense', { minViews: '3' }, fakeEnv())
    expect(r.error).toBeUndefined()
    expect(r.value).toEqual({ minViews: 3 })
    expect(r.line).toBe('run dense minViews=3')
  })

  it('refuses with the console’s reason what the project cannot run yet', () => {
    const env = fakeEnv({ state: () => ({ ...READY, projectReady: false }) })
    expect(checkOperation('edit_gcp_disable', { gcps: ['GCP 1'] }, env).error).toBeTruthy()
  })

  it('refuses a step whose input the project lacks, as the workflow’s preflight words it', () => {
    const env = fakeEnv({ workflowState: () => ({ images: true, keypoints: true, matches: true, sparse: true }) })
    const r = checkOperation('run_dense', {}, env)
    expect(r.error).toMatch(/^Dense Model: needs depth maps/)
    const ready = fakeEnv({ workflowState: () => ({ sparse: true, depthMaps: true }) })
    expect(checkOperation('run_dense', {}, ready).error).toBeUndefined()
  })

  it('refuses a name the project does not have, as the console does', () => {
    expect(checkOperation('edit_gcp_disable', { gcps: ['GCP 9'] }, fakeEnv()).error).toMatch(/No GCP named "GCP 9"/)
  })

  it('refuses a run while a workflow or another run holds the app, but not an edit', () => {
    const running = fakeEnv({ workflowStatus: () => ({ running: true, pause: null }) })
    expect(checkOperation('run_dense', {}, running).error).toMatch(/already running/)
    expect(checkOperation('edit_gcp_disable', { gcps: ['GCP 1'] }, running).error).toBeUndefined()
    expect(checkOperation('run_dense', {}, fakeEnv({ busy: () => true })).error).toMatch(/Another run/)
  })

  it('refuses an invalid input before it reaches the project', () => {
    expect(checkOperation('run_dense', { minViews: 'many' }, fakeEnv()).error).toMatch(/number/)
    expect(checkOperation('nope', {}, fakeEnv()).error).toMatch(/Unknown operation/)
  })
})

describe('operationRun: a run', () => {
  it('waits for the workflow to finish and answers with its log lines', async () => {
    let finish
    const env = fakeEnv({
      startWorkflow: vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      ),
    })
    let done = false
    const pending = runOperation('run_dense', { minViews: 3 }, env).then((r) => ((done = true), r))
    await Promise.resolve()
    await Promise.resolve()
    expect(done).toBe(false)
    env.log('Fusion: 12 depth maps', 'debug', 'Dense')
    env.log('Dense cloud "Dense cloud 2": 41,233 points from 12 depth maps in 3.1 s', 'success', 'Dense')
    finish(true)
    const r = await pending
    expect(done).toBe(true)
    expect(r.ok).toBe(true)
    expect(r.cancelled).toBe(false)
    expect(r.console).toBe('run dense minViews=3')
    expect(typeof r.seconds).toBe('number')
    // The record, without the debug line; the line that says what runs is logged before.
    expect(r.log.map((l) => [l.level, l.source])).toEqual([['success', 'Dense']])
    expect(r.log[0]).toEqual({
      time: '12:00:00.000',
      level: 'success',
      source: 'Dense',
      message: expect.stringMatching(/^Dense cloud/),
    })
    expect(env.lines[0].message).toBe('Script › run dense minViews=3')
  })

  it('runs the workflow the console’s `run` builds, going on past warnings', async () => {
    const env = fakeEnv()
    await runOperation('run_dense', { minViews: 3, removeIsolated: false }, env)
    const ours = env.startWorkflow.mock.calls[0][0]
    const typed = fakeEnv()
    runConsoleLine('run dense minViews=3 removeIsolated=false', typed)
    const theirs = typed.startWorkflow.mock.calls[0][0]
    const strip = (w) => ({
      ...w,
      id: null,
      name: null,
      createdAt: null,
      updatedAt: null,
      blocks: w.blocks.map((b) => ({ ...b, id: null })),
    })
    expect(strip(ours)).toEqual({ ...strip(theirs), defaults: { ...theirs.defaults, warningPolicy: 'continue' } })
    expect(ours.blocks.map((b) => b.type)).toEqual(['dense'])
    expect(ours.blocks[0].settings).toMatchObject({ minViews: 3, removeIsolated: false })
    expect(ours.defaults.reusePolicy).toBe('rerun')
  })

  it('names who asked in the log', async () => {
    const env = fakeEnv()
    await runOperation('run_sparse', {}, env, { via: 'assistant' })
    expect(env.lines[0].message).toBe('Assistant › run sparse')
  })

  it('says why when the runner refuses the run at its start, and clears the runner’s notice', async () => {
    // The project changed between the check and the start: the runner's own preflight blocks.
    let started = false
    const env = fakeEnv({
      startWorkflow: vi.fn(async () => ((started = true), false)),
      workflowStatus: () => ({
        running: false,
        pause: started
          ? {
              kind: 'blocked',
              message: msg('workflowBuilder.check.requires', { block: 'Dense Model', needs: 'depth maps' }),
            }
          : null,
      }),
    })
    const r = await runOperation('run_dense', {}, env)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('Dense Model: needs depth maps')
    expect(env.respond).toHaveBeenCalledWith('dismiss')
    expect(r.log.at(-1)).toMatchObject({ level: 'error', message: `Workflow blocked: ${r.reason}` })
  })

  it('reports a stopped run as cancelled and a failed one with its error', async () => {
    const stopped = fakeEnv({
      startWorkflow: vi.fn(async () => false),
      workflowOutcome: () => ({ outcome: 'stopped', error: null }),
    })
    expect(await runOperation('run_dense', {}, stopped)).toMatchObject({ ok: false, cancelled: true })
    const failed = fakeEnv({
      startWorkflow: vi.fn(async () => false),
      workflowOutcome: () => ({ outcome: 'failed', error: 'Dense Model did not complete' }),
    })
    expect(await runOperation('run_dense', {}, failed)).toMatchObject({
      ok: false,
      cancelled: false,
      reason: 'Dense Model did not complete',
    })
  })

  it('starts nothing when the check refuses', async () => {
    const env = fakeEnv({ workflowStatus: () => ({ running: true, pause: null }) })
    const onStart = vi.fn()
    const r = await runOperation('run_dense', {}, env, { onStart })
    expect(r).toMatchObject({ ok: false, cancelled: false, console: null, log: [] })
    expect(r.reason).toMatch(/already running/)
    expect(env.startWorkflow).not.toHaveBeenCalled()
    expect(env.lines).toEqual([])
    // A refused call does not claim the run another caller holds.
    expect(onStart).not.toHaveBeenCalled()
  })

  it('says it starts once the check passed, before the run', async () => {
    const env = fakeEnv()
    const onStart = vi.fn(() => expect(env.startWorkflow).not.toHaveBeenCalled())
    await runOperation('run_dense', {}, env, { onStart })
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(env.startWorkflow).toHaveBeenCalled()
  })

  it('turns a throw into a failed result', async () => {
    const env = fakeEnv({
      startWorkflow: vi.fn(async () => {
        throw new Error('worker lost')
      }),
    })
    expect(await runOperation('run_dense', {}, env)).toMatchObject({
      ok: false,
      reason: 'Dense Model failed: worker lost',
    })
  })
})

describe('operationRun: an edit and a read', () => {
  it('makes the edit by the store call the console line makes, with the named objects', async () => {
    const env = fakeEnv()
    const r = await runOperation('edit_gcp_disable', { gcps: ['GCP 2'] }, env)
    expect(r).toMatchObject({ ok: true, console: 'gcp disable "GCP 2"' })
    const typed = fakeEnv()
    runConsoleLine('gcp disable "GCP 2"', typed)
    expect(env.edit.mock.calls).toEqual(typed.edit.mock.calls)
    expect(env.edit.mock.calls[0][2][0][0]).toMatchObject({ id: 'g2', name: 'GCP 2' })
  })

  it('reports a refusal from the store as a failure, a reply as the message', async () => {
    const refused = fakeEnv({ edit: vi.fn(() => ({ text: 'A GCP takes x=, y=, z=', level: 'error' })) })
    const r = await runOperation('edit_gcp_set', { gcp: 'GCP 1', fields: { q: 1 } }, refused)
    expect(r).toMatchObject({ ok: false, reason: 'A GCP takes x=, y=, z=' })
    expect(r.log.at(-1)).toMatchObject({ level: 'error', message: 'A GCP takes x=, y=, z=' })
    const replied = fakeEnv({ edit: vi.fn(() => 'Already disabled') })
    expect(await runOperation('edit_gcp_disable', { gcps: ['GCP 1'] }, replied)).toMatchObject({
      ok: true,
      message: 'Already disabled',
    })
  })

  it('answers a read with its text, and logs nothing', async () => {
    const env = fakeEnv()
    const onStart = vi.fn()
    const r = await runOperation('read_log', { last: 10 }, env, { onStart })
    expect(onStart).not.toHaveBeenCalled()
    expect(r.ok).toBe(true)
    expect(r.text).toMatch(/Registered 3 of 3 images/)
    expect(r.console).toBeNull()
    expect(env.lines).toEqual([])
    expect((await runOperation('read_log', { last: 0 }, env)).ok).toBe(false)
  })
})

describe('operationRun: a console line as an operation', () => {
  it('reads back the operation and input a line was written from', () => {
    const cases = [
      ['run_dense', { minViews: 3, removeIsolated: false }],
      ['run_filter', { methods: ['sor', 'voxel'] }],
      ['run_sparse', {}],
      ['edit_gcp_disable', { gcps: ['GCP 1', 'GCP 2'] }],
      ['edit_gcp_role', { gcp: 'GCP 2', role: 'check' }],
      ['edit_gcp_add', { name: 'GCP 7' }],
      ['edit_region_set', { box: [0, 1, 2, 3, 4, 5] }],
    ]
    for (const [id, input] of cases)
      expect(operationForLine(consoleLine(id, input), fakeEnv()), id).toEqual({ id, input })
  })

  it('gives the whole name for one the console finds by its start', () => {
    expect(operationForLine('gcp disable "gcp 2"', fakeEnv())).toEqual({
      id: 'edit_gcp_disable',
      input: { gcps: ['GCP 2'] },
    })
  })

  it('finds an operation for each step `run` takes alone', () => {
    for (const op of OPERATIONS.filter((o) => o.kind === 'run'))
      expect(operationForLine(`run ${op.console.stage}`, fakeEnv())?.id, op.id).toBe(op.id)
  })

  it('is none for a menu command, a workflow, several stages, another verb or a line that would not run', () => {
    for (const line of [
      'dense',
      'run workflow "Full pipeline"',
      'run detect match',
      'stats',
      'run dense wings=2',
      'gcp disable "GCP 9"',
    ])
      expect(operationForLine(line, fakeEnv()), line).toBeNull()
  })
})
