// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant's proposed commands: checked against the console before the user sees
// them, shown as a card (never run by the assistant), and what the user did told back.
import { describe, it, expect } from 'vitest'
import {
  checkProposal,
  outcomeNote,
  proposalResultText,
  typedResultText,
  DISMISSED_TEXT,
  RESULT_LINES,
} from './proposals.js'
import { checkConsoleLine } from '../help/console.js'
import { runTool } from './tools.js'
import { runTurn } from './conversation.js'
import { render } from '../i18n/index.js'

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
const env = {
  state: () => READY,
  workflows: () => [{ id: 'w1', name: 'Full pipeline', blocks: [] }],
  items: (list) => ({ gcps: [{ id: 'g1', name: 'GCP 1' }] })[list] ?? [],
}

describe('checkProposal', () => {
  it('takes a line the console would run, as typed', () => {
    const plain = { removes: false, overwrites: false }
    expect(checkProposal('run dense minViews=3', env)).toEqual({ command: 'run dense minViews=3', ...plain })
    expect(checkProposal('› gcp disable "GCP 1"', env)).toEqual({ command: 'gcp disable "GCP 1"', ...plain })
  })

  it('marks a line that removes something, so its card asks before it runs', () => {
    expect(checkProposal('gcp remove "GCP 1"', env)).toMatchObject({ command: 'gcp remove "GCP 1"', removes: true })
    expect(checkProposal('matches remove', env).removes).toBe(true)
    expect(checkProposal('region clear', env).removes).toBe(true)
    expect(checkProposal('gcp enable "GCP 1"', env).removes).toBe(false)
  })

  it('marks a line that writes over what the user set, so its card asks too', () => {
    // A name or log line the assistant read could steer it to replace surveyed coordinates.
    expect(checkProposal('gcp set "GCP 1" z=12.5', env)).toMatchObject({ removes: false, overwrites: true })
    expect(checkProposal('region set 0 0 0 1 1 1', env).overwrites).toBe(true)
    expect(checkProposal('set sfm.minInliers 30', env).overwrites).toBe(true)
    expect(checkProposal('set default', env).overwrites).toBe(true)
    // Reading the tuning values, or an edit another command undoes, writes over nothing.
    for (const line of ['set', 'set sfm', 'gcp disable "GCP 1"', 'gcp role "GCP 1" check'])
      expect(checkProposal(line, env).overwrites, line).toBe(false)
  })

  it('refuses what would not run, and the help verbs, saying why', () => {
    expect(checkProposal('run dense wings=2', env).error).toMatch(/It would not run: .*no setting "wings"/)
    expect(checkProposal('delete everything', env).error).toMatch(/Unknown command/)
    expect(checkProposal('run dense', { ...env, state: () => ({}) }).error).toMatch(/It would not run/)
    for (const line of ['help', 'help run dense', 'clear', 'lang de'])
      expect(checkProposal(line, env).error, line).toMatch(/not a command to propose/)
  })
})

describe('outcomeNote', () => {
  it('tells what the user ran and dismissed, and nothing about the rest', () => {
    const note = outcomeNote([
      { command: 'run dense minViews=3', status: 'ran' },
      { command: 'filter cloud', status: 'dismissed' },
      { command: 'stats', status: 'pending' },
    ])
    expect(note).toContain('The user ran `run dense minViews=3`; its result is in the log.')
    expect(note).toContain('The user dismissed `filter cloud`; it did not run.')
    expect(note).not.toContain('stats')
    expect(outcomeNote([{ command: 'stats', status: 'pending' }])).toBe('')
  })
})

describe('propose_command', () => {
  const sources = { console: () => env }

  it('hands the chat a card and tells the model nothing ran', async () => {
    const r = await runTool('propose_command', { command: 'run dense minViews=3', reason: ' Cleaner cloud. ' }, sources)
    expect(r.isError).toBe(false)
    expect(r.proposal).toEqual({
      command: 'run dense minViews=3',
      reason: 'Cleaner cloud.',
      removes: false,
      overwrites: false,
    })
    expect(r.content).toMatch(/has not run/)
    expect(r.label).toBeNull()
  })

  it('returns a refusal to the model, and a line to the chat', async () => {
    const r = await runTool('propose_command', { command: 'fly', reason: 'x' }, sources)
    expect(r.isError).toBe(true)
    expect(r.proposal).toBeUndefined()
    expect(render(r.label)).toBe('A proposed command was not valid')
    expect((await runTool('propose_command', { command: 'stats' }, sources)).isError).toBe(true)
  })

  it('reaches the chat through the turn, and the turn goes on', async () => {
    const steps = [
      {
        stop: 'tool_use',
        calls: [{ id: 'c1', name: 'propose_command', input: { command: 'run dense', reason: 'Next step.' } }],
      },
      { stop: 'end', text: 'Click Run to build the dense cloud.' },
    ]
    const provider = {
      id: 'fake',
      userMessage: (text) => ({ text }),
      assistantMessage: (m) => m,
      toolResultsMessage: (rs) => ({ rs }),
      async step() {
        const s = steps.shift()
        return { assistant: s, text: s.text ?? '', toolCalls: s.calls ?? [], stop: s.stop, usage: {} }
      },
    }
    const events = []
    const r = await runTurn({
      provider,
      model: 'm',
      system: 's',
      question: 'q',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(r.stop).toBe('end')
    expect(events.find((e) => e.type === 'tool').proposal).toEqual({
      command: 'run dense',
      reason: 'Next step.',
      removes: false,
      overwrites: false,
    })
    expect(r.history.find((h) => h.role === 'tool').results[0].content).toMatch(/has not run/)
  })
})

// A provider that proposes `run dense`, then answers from what the proposal's result said.
function proposingProvider() {
  const seen = []
  const steps = [
    {
      stop: 'tool_use',
      calls: [{ id: 'c1', name: 'propose_command', input: { command: 'run dense', reason: 'Next step.' } }],
    },
    { stop: 'end', text: 'Done.' },
  ]
  return {
    seen,
    id: 'fake',
    userMessage: (text) => ({ text }),
    assistantMessage: (m) => m,
    toolResultsMessage: (rs) => ({ rs }),
    async step(_c, { messages }) {
      seen.push(messages.at(-1))
      const s = steps.shift()
      return { assistant: s, text: s.text ?? '', toolCalls: s.calls ?? [], stop: s.stop, usage: {} }
    },
  }
}

describe('a proposal the turn waits for', () => {
  const sources = { console: () => env }
  const base = { model: 'm', system: 's', question: 'q', sources }

  it('goes on only once the user decided, and the model reads what came of it', async () => {
    const provider = proposingProvider()
    let settle
    const decided = []
    const turn = runTurn({
      ...base,
      provider,
      decide: (proposal) =>
        new Promise((resolve) => {
          decided.push(proposal)
          settle = resolve
        }),
    })
    await new Promise((r) => setTimeout(r, 0))
    // Waiting at the card: one request so far.
    expect(provider.seen).toHaveLength(1)
    expect(decided).toEqual([{ command: 'run dense', reason: 'Next step.', removes: false, overwrites: false }])
    settle('The user ran it; it finished in 12.5 s.')
    const r = await turn
    expect(r.stop).toBe('end')
    expect(provider.seen).toHaveLength(2)
    expect(provider.seen[1].rs[0].content).toBe('The user ran it; it finished in 12.5 s.')
    expect(r.history.find((h) => h.role === 'tool').results[0].content).toMatch(/finished in 12.5 s/)
  })

  it('tells the model a dismissed card did not run, and the turn goes on', async () => {
    const provider = proposingProvider()
    const r = await runTurn({ ...base, provider, decide: async () => DISMISSED_TEXT })
    expect(r.stop).toBe('end')
    expect(provider.seen[1].rs[0].content).toBe('The user dismissed it; it did not run.')
  })

  it('ends without keeping the turn when stopped at the card', async () => {
    const provider = proposingProvider()
    const controller = new AbortController()
    const turn = runTurn({
      ...base,
      provider,
      history: [],
      signal: controller.signal,
      decide: (_p, signal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError'))),
        ),
    })
    await new Promise((r) => setTimeout(r, 0))
    controller.abort()
    await expect(turn).rejects.toThrow('Stopped')
    expect(provider.seen).toHaveLength(1)
  })
})

describe('what the model reads of a proposal', () => {
  const line = (i, level = 'info') => ({
    time: `12:00:${String(i).padStart(2, '0')}.000`,
    level,
    source: 'Dense',
    message: `line ${i}`,
  })

  it('says how a step ended, then its last log lines', () => {
    const ok = proposalResultText({ ok: true, seconds: 312.4, log: [line(1), line(2, 'success')] })
    expect(ok.split('\n')).toEqual([
      'The user ran it; it finished in 312.4 s.',
      'What it logged:',
      '12:00:01.000  Dense  info  line 1',
      '12:00:02.000  Dense  success  line 2',
    ])
    const long = Array.from({ length: RESULT_LINES + 5 }, (_, i) => line(i))
    const text = proposalResultText({
      ok: false,
      cancelled: false,
      reason: 'Dense Model failed: out of memory',
      seconds: 3,
      log: long,
    })
    expect(text).toMatch(/^The user ran it; it did not finish: Dense Model failed: out of memory\n/)
    expect(text).toContain(`(the last ${RESULT_LINES} of ${RESULT_LINES + 5})`)
    expect(text).not.toContain('line 4\n')
    expect(text).toContain(`line ${RESULT_LINES + 4}`)
    expect(proposalResultText({ ok: false, cancelled: true, seconds: 8, log: [] })).toBe(
      'The user ran it, and it was stopped after 8 s.',
    )
    expect(proposalResultText({ ok: true, seconds: 0, message: 'Already disabled', log: [] })).toBe(
      'The user ran it; it finished in 0 s. The console replied: Already disabled',
    )
  })

  it('says what a line typed into the console did, by its kind', () => {
    const cmd = (l) => checkConsoleLine(l, env).cmd
    expect(typedResultText(cmd('dense'))).toMatch(/menu command.*dialog's Run/)
    expect(typedResultText(cmd('run workflow "Full pipeline"'))).toMatch(/runs on as a workflow/)
    expect(typedResultText(cmd('run detect match'))).toMatch(/runs on as a workflow/)
    const replied = typedResultText(cmd('stats'), [
      { level: 'info', message: '› stats' },
      { level: 'info', message: 'Images: 3' },
    ])
    expect(replied).toBe('The user ran it. The console replied:\ninfo  Images: 3')
    expect(typedResultText(cmd('stats'), [{ level: 'info', message: '› stats' }])).toBe('The user ran it.')
  })
})
