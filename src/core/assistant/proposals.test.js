// The assistant's proposed commands: checked against the console before the user sees
// them, shown as a card (never run by the assistant), and what the user did told back.
import { describe, it, expect } from 'vitest'
import { checkProposal, outcomeNote } from './proposals.js'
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
    expect(checkProposal('run dense minViews=3', env)).toEqual({ command: 'run dense minViews=3', removes: false })
    expect(checkProposal('› gcp disable "GCP 1"', env)).toEqual({ command: 'gcp disable "GCP 1"', removes: false })
  })

  it('marks a line that removes something, so its card asks before it runs', () => {
    expect(checkProposal('gcp remove "GCP 1"', env)).toEqual({ command: 'gcp remove "GCP 1"', removes: true })
    expect(checkProposal('matches remove', env).removes).toBe(true)
    expect(checkProposal('region clear', env).removes).toBe(true)
    expect(checkProposal('gcp enable "GCP 1"', env).removes).toBe(false)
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
    expect(r.proposal).toEqual({ command: 'run dense minViews=3', reason: 'Cleaner cloud.', removes: false })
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
    })
    expect(r.history.find((h) => h.role === 'tool').results[0].content).toMatch(/has not run/)
  })
})
