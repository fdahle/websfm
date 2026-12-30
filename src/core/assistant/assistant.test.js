// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { logDigest } from './logDigest.js'
import { searchHelp, readHelp } from './helpSearch.js'
import { TOOLS, checkToolInput, runTool } from './tools.js'
import { runTurn, providerMessages, MAX_STEPS, compactHistory, SHORTENED_RESULT } from './conversation.js'
import { requestParams, FALLBACK_BETA, anthropic } from './providers/anthropic.js'
import {
  PROVIDERS,
  assistantProvider,
  assistantModel,
  modelChoices,
  pickChoice,
  providerConfigured,
  sameServer,
} from './providers/index.js'
import { openai, custom, openrouter, ApiError } from './providers/openaiCompatible.js'
import { answerHtml } from './answerMarkdown.js'
import { systemPrompt } from './prompt.js'
import { parseGuideDoc, getAllGuideDocs } from '../help/guide.js'
import { getAllGlossaryEntries } from '../help/glossary.js'
import { ASSISTANT_DEFAULTS } from '../defaults.user.js'
import { render, msg } from '../i18n/index.js'
import { STORED_KEYS, PORTABLE_KEYS } from '../preferences.js'
import { readFileSync } from 'node:fs'
import { methodSections } from './methods.js'
import { tuningDigest } from './tuningDigest.js'
import { parseTuningHelp } from '../tuningHelp.js'
import { tuningEntries, TUNING_GROUPS } from '../help/consoleSettings.js'

const REPO = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, REPO), 'utf8')
const TUNING_HELP = parseTuningHelp(read('src/core/tuning.js'))
const tuningSource = (overrides = {}) => ({
  entries: tuningEntries(),
  help: TUNING_HELP,
  groups: TUNING_GROUPS,
  overrides,
})

const line = (level, source, message, extra = {}) => ({
  time: '10:00:00.000',
  level,
  source,
  message,
  channel: 'pipeline',
  ...extra,
})

describe('logDigest', () => {
  const entries = [
    line('info', 'Sparse', 'Sparse model: 40 of 42 cameras'),
    line('debug', 'Matching', 'pair a-b: 120 inliers'),
    line('warn', 'Matching', '3 pairs left out: too few inliers'),
    line('error', 'Dense', 'Depth maps failed: out of memory'),
    line('success', 'Sparse', 'Sparse model "Model 1" built'),
    line('info', 'Reconstruction', 'old line under a legacy source name'),
  ]

  it('leaves out debug lines unless asked, and keeps the order', () => {
    const r = logDigest(entries)
    expect(r.matched).toBe(5)
    expect(r.text).not.toContain('pair a-b')
    expect(r.text.indexOf('40 of 42')).toBeLessThan(r.text.indexOf('out of memory'))
    expect(logDigest(entries, { levels: ['debug'] }).text).toContain('pair a-b')
  })

  it('filters by source (today’s name covers legacy names), text and level', () => {
    expect(logDigest(entries, { source: 'sparse' }).matched).toBe(3)
    expect(logDigest(entries, { contains: 'MEMORY' }).matched).toBe(1)
    expect(logDigest(entries, { levels: ['warn', 'error'] }).matched).toBe(2)
    expect(logDigest(entries, { levels: ['nonsense'] }).matched).toBe(5) // unknown levels: the default
  })

  it('keeps the newest lines when cut by count or size', () => {
    const many = Array.from({ length: 500 }, (_, i) => line('info', 'Sparse', `line ${i}`))
    const r = logDigest(many, { last: 10 })
    expect(r.shown).toBe(10)
    expect(r.text).toContain('line 499')
    expect(r.text).not.toContain('line 489\n')
    const small = logDigest(many, { maxChars: 400 })
    expect(small.shown).toBeLessThan(500)
    expect(small.text).toContain('line 499')
    expect(small.text.length).toBeLessThan(600)
  })

  it('says so when nothing matches', () => {
    expect(logDigest([]).text).toMatch(/No log lines match/)
  })
})

const doc = (id, title, body, params = '') =>
  parseGuideDoc(`---\nid: ${id}\ntitle: ${title}\nsummary: About ${title}.\n---\n${body}\n${params}`)
const guide = [
  doc(
    'sparse',
    'Sparse Model',
    'Registers the cameras.',
    '## Min track length\n<!-- param: minTrack  default: 3 -->\nRaise it for cleaner points.',
  ),
  doc('dense', 'Dense Cloud', 'Fuses depth maps into a dense cloud.'),
]
const glossary = [
  {
    id: 'ransac',
    title: 'RANSAC',
    aliases: ['RANSAC', 'robust estimation'],
    summary: 'Robust fitting.',
    body: 'Samples minimal sets.',
  },
]

describe('searchHelp and readHelp', () => {
  it('ranks a title match over a body match, and finds aliases', () => {
    const hits = searchHelp('dense cloud', { guide, glossary })
    expect(hits[0].id).toBe('dense')
    expect(searchHelp('robust estimation', { guide, glossary })[0].id).toBe('ransac')
    expect(searchHelp('track length', { guide, glossary })[0].id).toBe('sparse')
    expect(searchHelp('', { guide, glossary })).toEqual([])
    expect(searchHelp('zzz', { guide, glossary })).toEqual([])
  })

  it('reads a Guide article with each setting and its default', () => {
    const r = readHelp('sparse', { guide, glossary })
    expect(r.kind).toBe('guide')
    expect(r.text).toContain('## Min track length (default: 3)')
    expect(r.text).toContain('Raise it for cleaner points.')
    expect(readHelp('ransac', { guide, glossary }).text).toContain('Samples minimal sets.')
    expect(readHelp('nope', { guide, glossary })).toBeNull()
  })

  it('cuts a long document and says so', () => {
    const long = [doc('long', 'Long', 'word '.repeat(5000))]
    const r = readHelp('long', { guide: long }, 1000)
    expect(r.text.length).toBeLessThan(1100)
    expect(r.text).toContain('cut here')
  })

  it('finds the real help for common questions', () => {
    const help = { guide: getAllGuideDocs(), glossary: getAllGlossaryEntries() }
    const ids = searchHelp('depth maps', help).map((h) => h.id)
    expect(ids).toContain('depth-maps')
    expect(searchHelp('bundle adjustment', help).length).toBeGreaterThan(0)
  })
})

describe('tools', () => {
  it('every tool has a description and an object schema that admits no other fields', () => {
    for (const t of TOOLS) {
      expect(t.description.length).toBeGreaterThan(20)
      expect(t.parameters.type).toBe('object')
      expect(t.parameters.additionalProperties).toBe(false)
    }
  })

  it('takes an optional field sent as null as left out', () => {
    expect(checkToolInput('read_log', { source: null, last: 20 })).toEqual({ value: { last: 20 } })
  })

  it('checks inputs against the schema', () => {
    expect(checkToolInput('read_log', {}).value).toEqual({})
    expect(checkToolInput('read_log', { levels: ['warn'], source: 'Dense', last: 50 }).value).toBeTruthy()
    expect(checkToolInput('read_log', { source: 'Nowhere' }).error).toBeTruthy()
    expect(checkToolInput('read_log', { levels: ['loud'] }).error).toBeTruthy()
    expect(checkToolInput('read_log', { last: 0 }).error).toBeTruthy()
    expect(checkToolInput('read_log', { last: 2.5 }).error).toBeTruthy()
    expect(checkToolInput('read_log', { extra: 1 }).error).toBeTruthy()
    expect(checkToolInput('search_help', {}).error).toBeTruthy()
    expect(checkToolInput('search_help', { query: 7 }).error).toBeTruthy()
    expect(checkToolInput('delete_project', {}).error).toBeTruthy()
    expect(checkToolInput('read_help', null).error).toBeTruthy()
  })

  const sources = {
    log: () => [line('warn', 'Matching', '3 pairs left out')],
    summary: async () => '# Summary\n42 photos',
    help: async () => ({ guide, glossary }),
    tuning: async () => tuningSource(),
  }

  it('runs each tool on the sources and labels the call for the chat', async () => {
    const log = await runTool('read_log', {}, sources)
    expect(log.content).toContain('3 pairs left out')
    expect(render(log.label)).toBe('Read 1 log line')
    const sum = await runTool('project_summary', {}, sources)
    expect(sum.content).toContain('42 photos')
    const found = await runTool('search_help', { query: 'dense' }, sources)
    expect(found.content).toContain('dense (guide)')
    const read = await runTool('read_help', { id: 'dense' }, sources)
    expect(read.content).toContain('Fuses depth maps')
    expect(render(read.label)).toBe('Read the help: Dense Cloud')
  })

  it('returns an error to the model rather than throwing', async () => {
    const bad = await runTool('read_help', { id: 'nope' }, sources)
    expect(bad.isError).toBe(true)
    const failing = await runTool(
      'project_summary',
      {},
      {
        ...sources,
        summary: async () => {
          throw new Error('no project')
        },
      },
    )
    expect(failing.isError).toBe(true)
    expect(failing.content).toContain('no project')
    expect((await runTool('read_log', { last: -1 }, sources)).isError).toBe(true)
  })
})

describe('providers', () => {
  it('default to a provider and model they have, and fall back on an unknown id', () => {
    const p = assistantProvider(ASSISTANT_DEFAULTS.provider)
    expect(p.id).toBe(ASSISTANT_DEFAULTS.provider)
    expect(assistantModel(p, ASSISTANT_DEFAULTS.model).id).toBe(ASSISTANT_DEFAULTS.model)
    expect(assistantModel(p, 'gone-model').id).toBe(p.models[0].id)
    expect(assistantProvider('gone-provider')).toBe(PROVIDERS[0])
  })

  it('each have everything the assistant reads of a provider', () => {
    for (const p of PROVIDERS) {
      expect(p.id).toMatch(/^[a-z][a-z0-9-]*$/)
      expect(p.label).toBeTruthy()
      if (p.labelKey) expect(render(msg(p.labelKey))).not.toBe(p.labelKey)
      // A hosted provider says where to make a key and whose policy applies; a server
      // the user names has neither.
      if (p.custom) expect([p.keysUrl, p.privacyUrl, p.needsKey]).toEqual([null, null, false])
      else {
        for (const url of [p.keysUrl, p.privacyUrl]) expect(url).toMatch(/^https:\/\//)
        expect(p.keysSite).toBeTruthy()
        expect(p.needsKey).toBe(true)
      }
      if (p.models) {
        expect(p.models.length).toBeGreaterThan(0)
        for (const m of p.models) {
          expect(m.id && m.label).toBeTruthy()
          expect(render(msg(m.desc))).not.toBe(m.desc) // a catalogue key that resolves
        }
      } else expect(typeof p.listModels).toBe('function')
      for (const fn of [
        'createClient',
        'userMessage',
        'assistantMessage',
        'toolResultsMessage',
        'step',
        'errorKind',
        'errorDetail',
      ])
        expect(typeof p[fn]).toBe('function')
    }
    expect(new Set(PROVIDERS.map((x) => x.id)).size).toBe(PROVIDERS.length)
  })

  it('take any model the user chose where the list comes from the API, and none before', () => {
    expect(assistantModel(openai, 'gpt-x')).toEqual({ id: 'gpt-x', label: 'gpt-x' })
    expect(assistantModel(openai, '')).toBeNull()
  })

  it('reads an error it cannot place as "other", and a user abort as "abort"', () => {
    for (const p of PROVIDERS) {
      expect(p.errorKind(new Error('x'), null)).toBe('other')
      expect(p.errorKind(Object.assign(new Error('x'), { name: 'AbortError' }), null)).toBe('abort')
      expect(p.errorDetail(new Error('boom'))).toContain('boom')
    }
  })
})

describe('Anthropic requests', () => {
  it('write the tools in Anthropic’s form', () => {
    const p = requestParams({ model: 'claude-opus-5-5', system: 's', tools: TOOLS, messages: [] })
    expect(p.tools[0]).toMatchObject({ name: TOOLS[0].name, input_schema: TOOLS[0].parameters })
  })

  it('ask every model with adaptive thinking, an effort and caching, and never a thinking budget', () => {
    for (const m of anthropic.models) {
      const p = requestParams({ model: m.id, system: 's', tools: TOOLS, messages: [] })
      expect(p.thinking).toEqual({ type: 'adaptive' })
      expect(p.output_config.effort).toBeTruthy()
      expect(p.cache_control).toEqual({ type: 'ephemeral' })
      expect(p).not.toHaveProperty('temperature')
      expect(p).not.toHaveProperty('tool_choice') // forced tool use is refused by these models
    }
  })

  it('asks for a fallback on a declined request where the model has one', () => {
    const opus = requestParams({ model: 'claude-opus-5-5', system: 's', tools: [], messages: [] })
    expect(opus.betas).toEqual([FALLBACK_BETA])
    expect(opus.fallbacks).toBe('default')
    const haiku = requestParams({ model: 'claude-haiku-5-5', system: 's', tools: [], messages: [] })
    expect(haiku).not.toHaveProperty('fallbacks')
    expect(haiku).not.toHaveProperty('betas')
  })
})

// A provider that is not Anthropic, with its own message format: the turn must work the
// same through it (conversation.js names no provider).
function fakeProvider(steps) {
  const sent = []
  return {
    id: 'fake',
    sent,
    userMessage: (text) => ({ who: 'person', text }),
    assistantMessage: ({ text, toolCalls }) => ({ who: 'model', rebuilt: true, text, toolCalls }),
    toolResultsMessage: (rs) => ({ who: 'tools', rs }),
    async step(_client, { messages, onText }) {
      sent.push(messages.slice())
      const s = steps.shift()
      if (s.text) onText(s.text)
      return {
        assistant: { who: 'model', s },
        text: s.text ?? '',
        toolCalls: s.calls ?? [],
        stop: s.stop,
        usage: { output: 1 },
      }
    },
  }
}

describe('runTurn through any provider', () => {
  it('runs a tool call, sends its result in the provider’s format and keeps the turn', async () => {
    const provider = fakeProvider([
      { stop: 'tool_use', calls: [{ id: 'c1', name: 'search_help', input: { query: 'dense' } }] },
      { stop: 'end', text: 'Read the Dense Cloud guide.' },
    ])
    const events = []
    const r = await runTurn({
      provider,
      client: null,
      model: 'm',
      system: 's',
      question: 'q',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(r.stop).toBe('end')
    expect(provider.sent[1][0]).toEqual({ who: 'person', text: 'q' })
    expect(provider.sent[1][2].who).toBe('tools')
    expect(provider.sent[1][2].rs[0]).toMatchObject({ id: 'c1', isError: false })
    expect(r.history).toHaveLength(4)
    expect(r.usage.output).toBe(2)
    expect(events.some((e) => e.type === 'text')).toBe(true)
  })
})

// A fetch that answers each request from a script, as a server-sent event stream cut into
// uneven pieces (a chunk can end mid-line, as on the network).
function fakeFetch(replies) {
  const requests = []
  const f = async (url, init) => {
    requests.push({ url, init, body: init?.body ? JSON.parse(init.body) : null })
    const r = replies.shift()
    if (r instanceof Error) throw r
    if (r.status) return { ok: false, status: r.status, text: async () => JSON.stringify(r.body ?? {}) }
    if (r.json) return { ok: true, status: 200, json: async () => r.json }
    const wire = r.chunks.map((c) => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join('')
    const bytes = new TextEncoder().encode(wire)
    let at = 0
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            if (at >= bytes.length) return { done: true }
            const piece = bytes.slice(at, at + 7)
            at += 7
            return { value: piece, done: false }
          },
        }),
      },
    }
  }
  f.requests = requests
  return f
}
const delta = (d, finish = null) => ({ choices: [{ index: 0, delta: d, finish_reason: finish }] })

describe('OpenAI-compatible providers', () => {
  it('fails an answer whose stream closed before it ended, rather than keep it as whole', async () => {
    const f = fakeFetch([{ chunks: [delta({ content: 'The dense cl' })] }])
    const client = openai.createClient(undefined, 'sk-test', { fetch: f })
    const run = runTurn({ provider: openai, client, model: 'gpt-x', system: 's', question: 'q', sources })
    await expect(run).rejects.toThrow(/closed before the answer was finished/)
    // A server that ends with a finish reason but no [DONE] is whole.
    const g = fakeFetch([{ chunks: [delta({ content: 'Done.' }, 'stop')] }])
    const r = await runTurn({
      provider: openai,
      client: openai.createClient(undefined, 'k', { fetch: g }),
      model: 'gpt-x',
      system: 's',
      question: 'q',
      sources,
    })
    expect(r.stop).toBe('end')
  })

  it('stream a tool call given in pieces, run it, and send its result as a tool message', async () => {
    const f = fakeFetch([
      {
        chunks: [
          delta({
            role: 'assistant',
            tool_calls: [{ index: 0, id: 'call_a', function: { name: 'search_', arguments: '' } }],
          }),
          delta({ tool_calls: [{ index: 0, function: { name: 'help', arguments: '{"que' } }] }),
          delta({ tool_calls: [{ index: 0, function: { arguments: 'ry":"dense"}' } }] }),
          delta({}, 'tool_calls'),
          '[DONE]',
        ],
      },
      {
        chunks: [
          delta({ content: 'Read the ' }),
          delta({ content: 'Dense Cloud guide.' }, 'stop'),
          { choices: [], usage: { prompt_tokens: 50, completion_tokens: 7 } },
          '[DONE]',
        ],
      },
    ])
    const client = openai.createClient(undefined, 'sk-test', { fetch: f })
    const events = []
    const r = await runTurn({
      provider: openai,
      client,
      model: 'gpt-x',
      system: 'the prompt',
      question: 'q',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(r.stop).toBe('end')
    expect(f.requests[0].url).toBe('https://api.openai.com/v1/chat/completions')
    expect(f.requests[0].init.headers.Authorization).toBe('Bearer sk-test')
    const first = f.requests[0].body
    expect(first).toMatchObject({ model: 'gpt-x', stream: true })
    expect(first.messages[0]).toEqual({ role: 'system', content: 'the prompt' })
    expect(first.tools[0]).toEqual({
      type: 'function',
      function: { name: TOOLS[0].name, description: TOOLS[0].description, parameters: TOOLS[0].parameters },
    })
    // Only what every such server takes.
    for (const k of ['max_tokens', 'stream_options', 'temperature']) expect(first).not.toHaveProperty(k)
    const second = f.requests[1].body.messages
    expect(second[2]).toMatchObject({
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'call_a', type: 'function', function: { name: 'search_help', arguments: '{"query":"dense"}' } },
      ],
    })
    expect(second[3]).toMatchObject({ role: 'tool', tool_call_id: 'call_a' })
    expect(
      events
        .filter((e) => e.type === 'text')
        .map((e) => e.text)
        .join(''),
    ).toBe('Read the Dense Cloud guide.')
    expect(events.find((e) => e.type === 'tool').isError).toBe(false)
    expect(r.history.at(-1)).toEqual({
      role: 'assistant',
      text: 'Read the Dense Cloud guide.',
      toolCalls: [],
      native: { provider: 'openai', message: { role: 'assistant', content: 'Read the Dense Cloud guide.' } },
    })
    expect(r.usage).toMatchObject({ input: 50, output: 7 })
  })

  it('take tool calls sent whole without an index or id, and a step of them that ends in "stop"', async () => {
    const f = fakeFetch([
      {
        chunks: [
          delta(
            {
              tool_calls: [
                { function: { name: 'project_summary', arguments: '{}' } },
                { function: { name: 'read_log', arguments: 'not json' } },
              ],
            },
            'stop',
          ),
          '[DONE]',
        ],
      },
      { chunks: [delta({ content: 'ok' }, 'stop'), '[DONE]'] },
    ])
    const events = []
    const r = await runTurn({
      provider: openai,
      client: openai.createClient(undefined, 'k', { fetch: f }),
      model: 'm',
      system: 's',
      question: 'q',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(r.stop).toBe('end')
    const msgs = f.requests[1].body.messages
    expect(msgs[2].tool_calls.map((c) => c.id)).toEqual(['call_0', 'call_1'])
    // Arguments that are not JSON reach the model as a failed look-up, not a crash.
    expect(msgs[4]).toMatchObject({ role: 'tool', tool_call_id: 'call_1' })
    expect(msgs[4].content).toMatch(/^Error: /)
    expect(events.filter((e) => e.type === 'tool').map((e) => e.isError)).toEqual([false, true])
  })

  it('send to the server the user named, without a key when there is none', async () => {
    const f = fakeFetch([{ chunks: [delta({ content: 'hi' }, 'stop'), '[DONE]'] }])
    const client = custom.createClient(undefined, '', { baseUrl: 'http://localhost:11434/v1/', fetch: f })
    await custom.step(client, { model: 'llama', system: 's', tools: TOOLS, messages: [], onText: () => {} })
    expect(f.requests[0].url).toBe('http://localhost:11434/v1/chat/completions')
    expect(f.requests[0].init.headers).not.toHaveProperty('Authorization')
  })

  it('read the API’s error and place it', async () => {
    const f = fakeFetch([{ status: 401, body: { error: { message: 'Incorrect API key provided' } } }])
    const err = await openai
      .step(openai.createClient(undefined, 'bad', { fetch: f }), {
        model: 'm',
        system: 's',
        tools: [],
        messages: [],
        onText: () => {},
      })
      .catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(openai.errorKind(err)).toBe('key')
    expect(openai.errorDetail(err)).toBe('Incorrect API key provided')
    const kind = (status) => openai.errorKind(new ApiError(status, ''))
    expect([403, 404, 429, 400, 422, 500, 503].map(kind)).toEqual([
      'permission',
      'permission',
      'rate',
      'request',
      'request',
      'busy',
      'busy',
    ])
    // fetch() rejects with a TypeError when the server is down or refuses this page (CORS).
    expect(openai.errorKind(new TypeError('Failed to fetch'))).toBe('offline')
  })

  it('list the models that can chat and take tools, sorted', async () => {
    const f = fakeFetch([
      {
        json: {
          data: [
            { id: 'gpt-b' },
            { id: 'text-embedding-3' },
            { id: 'whisper-1' },
            { id: 'gpt-a' },
            { id: 'models/gemini-x' },
          ],
        },
      },
      {
        json: {
          data: [
            { id: 'vendor/with-tools', supported_parameters: ['tools', 'temperature'] },
            { id: 'vendor/no-tools', supported_parameters: ['temperature'] },
          ],
        },
      },
    ])
    expect((await openai.listModels({ apiKey: 'k', fetch: f })).map((m) => m.id)).toEqual([
      'gemini-x',
      'gpt-a',
      'gpt-b',
    ])
    expect(f.requests[0].url).toBe('https://api.openai.com/v1/models')
    expect((await openrouter.listModels({ apiKey: 'k', fetch: f })).map((m) => m.id)).toEqual(['vendor/with-tools'])
  })
})

// A client that answers from a script: each request gets the next reply in turn.
function fakeClient(replies) {
  const requests = []
  return {
    requests,
    beta: {
      messages: {
        stream(params, opts) {
          requests.push({ params: structuredClone(params), opts })
          const reply = replies.shift()
          const handlers = []
          return {
            on(ev, fn) {
              if (ev === 'text') handlers.push(fn)
            },
            async finalMessage() {
              if (reply instanceof Error) throw reply
              for (const b of reply.content) if (b.type === 'text') handlers.forEach((fn) => fn(b.text))
              return { usage: { input_tokens: 10, output_tokens: 5 }, ...reply }
            },
          }
        },
      },
    },
  }
}
const toolUse = (id, name, input = {}) => ({ type: 'tool_use', id, name, input })
const text = (t) => ({ type: 'text', text: t })
const sources = {
  log: () => [line('error', 'Dense', 'Depth maps failed: out of memory')],
  summary: async () => 'summary',
  help: async () => ({ guide, glossary }),
  tuning: async () => tuningSource(),
}

describe('runTurn', () => {
  it('runs the tools the model asks for, then streams its answer', async () => {
    const client = fakeClient([
      {
        stop_reason: 'tool_use',
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          toolUse('t1', 'read_log', { levels: ['error'] }),
        ],
      },
      { stop_reason: 'end_turn', content: [text('The depth maps ran out of memory.')] },
    ])
    const events = []
    const r = await runTurn({
      provider: anthropic,
      client,
      model: 'claude-opus-5-5',
      system: 's',
      question: 'What failed?',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(r.stop).toBe('end')
    expect(events.filter((e) => e.type === 'tool')).toHaveLength(1)
    expect(
      events
        .filter((e) => e.type === 'text')
        .map((e) => e.text)
        .join(''),
    ).toContain('out of memory')
    // The second request carries the first reply unchanged (thinking included) and the
    // tool's result, in one user message.
    const second = client.requests[1].params.messages
    expect(second[1]).toEqual({
      role: 'assistant',
      content: [{ type: 'thinking', thinking: '', signature: 'sig' }, toolUse('t1', 'read_log', { levels: ['error'] })],
    })
    expect(second[2].role).toBe('user')
    expect(second[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' })
    expect(second[2].content[0].content).toContain('out of memory')
    expect(r.history).toHaveLength(4)
    expect(r.usage.output).toBe(10)
  })

  it('sends every request with the same system prompt and tools, so they cache', async () => {
    const client = fakeClient([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'project_summary')] },
      { stop_reason: 'end_turn', content: [text('ok')] },
    ])
    await runTurn({ provider: anthropic, client, model: 'claude-opus-5-5', system: 'S', question: 'q', sources })
    const [a, b] = client.requests.map((r) => r.params)
    expect(a.system).toBe(b.system)
    expect(a.tools).toEqual(b.tools)
  })

  it('answers a bad tool input with an error result instead of running it', async () => {
    const client = fakeClient([
      { stop_reason: 'tool_use', content: [toolUse('t1', 'read_log', { source: 'Nowhere' })] },
      { stop_reason: 'end_turn', content: [text('ok')] },
    ])
    const events = []
    await runTurn({
      provider: anthropic,
      client,
      model: 'claude-opus-5-5',
      system: 's',
      question: 'q',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(client.requests[1].params.messages[2].content[0].is_error).toBe(true)
    expect(events.find((e) => e.type === 'tool').isError).toBe(true)
  })

  it('keeps the history unchanged when the turn is declined, fails or is cut mid tool call', async () => {
    const history = [
      { role: 'user', text: 'hi' },
      {
        role: 'assistant',
        text: 'hello',
        toolCalls: [],
        native: { provider: 'anthropic', message: { role: 'assistant', content: [text('hello')] } },
      },
    ]
    const refused = await runTurn({
      provider: anthropic,
      client: fakeClient([{ stop_reason: 'refusal', content: [] }]),
      model: 'claude-opus-5-5',
      system: 's',
      history,
      question: 'q',
      sources,
    })
    expect(refused.stop).toBe('refusal')
    expect(refused.history).toBe(history)
    await expect(
      runTurn({
        provider: anthropic,
        client: fakeClient([new Error('offline')]),
        model: 'claude-opus-5-5',
        system: 's',
        history,
        question: 'q',
        sources,
      }),
    ).rejects.toThrow('offline')
    const cut = await runTurn({
      provider: anthropic,
      client: fakeClient([{ stop_reason: 'max_tokens', content: [toolUse('t1', 'read_log')] }]),
      model: 'claude-opus-5-5',
      system: 's',
      history,
      question: 'q',
      sources,
    })
    expect(cut.history).toBe(history)
    const cutAnswer = await runTurn({
      provider: anthropic,
      client: fakeClient([{ stop_reason: 'max_tokens', content: [text('long…')] }]),
      model: 'claude-opus-5-5',
      system: 's',
      history,
      question: 'q',
      sources,
    })
    expect(cutAnswer.history).toHaveLength(4)
  })

  it('stops a model that keeps reading after MAX_STEPS requests', async () => {
    const replies = Array.from({ length: MAX_STEPS + 2 }, (_, i) => ({
      stop_reason: 'tool_use',
      content: [toolUse(`t${i}`, 'project_summary')],
    }))
    const client = fakeClient(replies)
    const r = await runTurn({
      provider: anthropic,
      client,
      model: 'claude-opus-5-5',
      system: 's',
      question: 'q',
      sources,
    })
    expect(r.stop).toBe('max_steps')
    expect(client.requests).toHaveLength(MAX_STEPS)
  })

  it('reports a fallback to another model', async () => {
    const client = fakeClient([
      {
        stop_reason: 'end_turn',
        content: [{ type: 'fallback', from: { model: 'a' }, to: { model: 'b' } }, text('ok')],
      },
    ])
    const events = []
    await runTurn({
      provider: anthropic,
      client,
      model: 'claude-opus-5-5',
      system: 's',
      question: 'q',
      sources,
      onEvent: (e) => events.push(e),
    })
    expect(events).toContainEqual({ type: 'fallback', from: 'a', to: 'b' })
  })
})

// The user changes the model, and the provider, in the middle of a conversation
// (conversation.js): each provider is sent the replies it gave as they came, and the
// others' rebuilt, the same way every time.
describe('compactHistory', () => {
  const turn = (n, chars) => [
    { role: 'user', text: `q${n}` },
    { role: 'assistant', text: '', toolCalls: [{ id: `c${n}`, name: 'read_log', input: {} }] },
    { role: 'tool', results: [{ id: `c${n}`, content: 'x'.repeat(chars), isError: false }] },
    { role: 'assistant', text: `a${n}`, toolCalls: [] },
  ]
  const toolChars = (h) =>
    h.filter((e) => e.role === 'tool').reduce((s, e) => s + e.results.reduce((t, r) => t + r.content.length, 0), 0)

  it('leaves a history under the limit as it is', () => {
    const h = [...turn(1, 100), ...turn(2, 100)]
    expect(compactHistory(h, { max: 1000, keep: 500 })).toBe(h)
  })

  it('shortens the oldest answers down to the lower figure, never the last turn', () => {
    const h = [...turn(1, 400), ...turn(2, 400), ...turn(3, 400)]
    const out = compactHistory(h, { max: 1000, keep: 500 })
    // Both older answers go; the last turn's stays whole, even above the lower figure.
    expect(toolChars(out)).toBe(400 + 2 * SHORTENED_RESULT.length)
    expect(out[2].results[0].content).toBe(SHORTENED_RESULT)
    expect(out[6].results[0].content).toBe(SHORTENED_RESULT)
    expect(out[10].results[0].content).toHaveLength(400)
    // Ids, roles and the rest of the conversation are untouched, so it stays valid.
    expect(out.map((e) => e.role)).toEqual(h.map((e) => e.role))
    expect(out[2].results[0].id).toBe('c1')
    expect(out[3]).toBe(h[3])
  })

  it('does not shorten again until the limit is passed once more', () => {
    const once = compactHistory([...turn(1, 400), ...turn(2, 400), ...turn(3, 400)], { max: 1000, keep: 500 })
    const next = [...once, ...turn(4, 300)]
    expect(compactHistory(next, { max: 1000, keep: 500 })).toBe(next)
  })
})

describe('a conversation across models and providers', () => {
  const opusTurn = () =>
    fakeClient([
      {
        stop_reason: 'tool_use',
        content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, toolUse('toolu_1', 'project_summary')],
      },
      { stop_reason: 'end_turn', content: [text('The model looks good.')] },
    ])

  it('keeps every reply as its provider gave it, and sends it unchanged to another model of that provider', async () => {
    const first = await runTurn({
      provider: anthropic,
      client: opusTurn(),
      model: 'claude-opus-5-5',
      system: 's',
      question: 'How did it go?',
      sources,
    })
    expect(first.history.map((h) => h.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    expect(first.history[1]).toMatchObject({ text: '', toolCalls: [{ id: 'toolu_1', name: 'project_summary' }] })
    expect(first.history[3].text).toBe('The model looks good.')

    const client = fakeClient([{ stop_reason: 'end_turn', content: [text('ok')] }])
    await runTurn({
      provider: anthropic,
      client,
      model: 'claude-haiku-5-5',
      system: 's',
      history: first.history,
      question: 'And now?',
      sources,
    })
    const sent = client.requests[0].params.messages
    expect(sent[1]).toEqual(first.history[1].native.message) // thinking block and signature included
    expect(sent[1].content[0]).toEqual({ type: 'thinking', thinking: '', signature: 'sig-1' })
    expect(sent[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1' })
    expect(sent.at(-1)).toEqual({ role: 'user', content: 'And now?' })
  })

  it('rebuilds another provider’s replies, with tool call ids it takes, and back again', async () => {
    const first = await runTurn({
      provider: anthropic,
      client: opusTurn(),
      model: 'claude-opus-5-5',
      system: 's',
      question: 'How did it go?',
      sources,
    })
    const f = fakeFetch([
      {
        chunks: [
          delta({ tool_calls: [{ index: 0, id: 'call:odd/id', function: { name: 'read_log', arguments: '{}' } }] }),
          delta({}, 'tool_calls'),
          '[DONE]',
        ],
      },
      { chunks: [delta({ content: 'No warnings.' }, 'stop'), '[DONE]'] },
    ])
    const second = await runTurn({
      provider: openai,
      client: openai.createClient(undefined, 'k', { fetch: f }),
      model: 'gpt-x',
      system: 's',
      history: first.history,
      question: 'Any warnings?',
      sources,
    })
    // Anthropic's turn, as OpenAI takes it: no thinking, its call under a new id, and the
    // result under the same id.
    const toOpenAI = f.requests[0].body.messages.slice(1)
    expect(toOpenAI[0]).toEqual({ role: 'user', content: 'How did it go?' })
    expect(toOpenAI[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'h0001c000', type: 'function', function: { name: 'project_summary', arguments: '{}' } }],
    })
    expect(toOpenAI[2]).toMatchObject({ role: 'tool', tool_call_id: 'h0001c000' })
    expect(toOpenAI[3]).toEqual({ role: 'assistant', content: 'The model looks good.' })

    // Back to Anthropic: its own replies unchanged, OpenAI's rebuilt as text and tool_use.
    const msgs = providerMessages(anthropic, second.history)
    expect(msgs[1]).toEqual(first.history[1].native.message)
    const rebuilt = msgs[5]
    expect(rebuilt).toEqual({ role: 'assistant', content: [toolUse('h0005c000', 'read_log', {})] })
    expect(msgs[6].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'h0005c000' })
    expect(msgs[7]).toEqual({ role: 'assistant', content: [text('No warnings.')] })
    for (const m of msgs)
      for (const b of Array.isArray(m.content) ? m.content : [])
        if (b.type === 'tool_use') expect(b.id).toMatch(/^[a-zA-Z0-9_-]+$/)
    // The same every time, so the provider's cache of the conversation holds.
    expect(providerMessages(anthropic, second.history)).toEqual(msgs)
  })

  it('never sends Anthropic an empty text block', () => {
    expect(anthropic.assistantMessage({ text: '', toolCalls: [] }).content).toEqual([text('…')])
    expect(anthropic.assistantMessage({ text: '', toolCalls: [{ id: 'a', name: 'n', input: {} }] }).content).toEqual([
      toolUse('a', 'n', {}),
    ])
  })
})

describe('the chat’s model picker', () => {
  const anthropicIds = anthropic.models.map((m) => m.id)

  it('offers the models of every provider that is set up, and nothing before', () => {
    expect(modelChoices({})).toEqual([])
    const both = modelChoices({ keys: { anthropic: 'a', openai: 'o' }, offered: { openai: ['gpt-x', 'gpt-y'] } })
    expect(both.map((c) => `${c.provider.id}:${c.model.id}`)).toEqual([
      ...anthropicIds.map((id) => `anthropic:${id}`),
      'openai:gpt-x',
      'openai:gpt-y',
    ])
    // A provider with a key but no model added offers none.
    expect(modelChoices({ keys: { mistral: 'm' } })).toEqual([])
  })

  it('takes a server without a key, but not without its address', () => {
    expect(providerConfigured(custom, {})).toBe(false)
    expect(providerConfigured(custom, { endpoint: 'http://localhost:11434/v1' })).toBe(true)
    expect(providerConfigured(openai, { endpoint: 'x' })).toBe(false)
  })

  it("keeps a server's key only while the address names the same server", () => {
    expect(sameServer('http://localhost:11434/v1', 'http://localhost:11434/api/v1')).toBe(true)
    expect(sameServer('http://localhost:11434/v1', 'http://localhost:8080/v1')).toBe(false)
    expect(sameServer('https://llm.example.org/v1', 'https://evil.example.com/v1')).toBe(false)
    expect(sameServer('http://host/v1', 'https://host/v1')).toBe(false)
    // An empty or broken address is never the same server.
    expect(sameServer('', 'http://localhost:11434/v1')).toBe(false)
    expect(sameServer('not a url', 'not a url')).toBe(false)
  })

  it('keeps the choice while it is offered, and falls back when its key is gone', () => {
    const choices = modelChoices({ keys: { anthropic: 'a', openai: 'o' }, offered: { openai: ['gpt-x'] } })
    expect(pickChoice(choices, { provider: 'openai', model: 'gpt-x' }).model.id).toBe('gpt-x')
    expect(pickChoice(choices, { provider: 'anthropic', model: 'gone' }).model.id).toBe(anthropicIds[0])
    const onlyAnthropic = modelChoices({ keys: { anthropic: 'a' } })
    expect(pickChoice(onlyAnthropic, { provider: 'openai', model: 'gpt-x' }).provider.id).toBe('anthropic')
    expect(pickChoice([], { provider: 'openai' })).toBeNull()
  })
})

describe('answerHtml', () => {
  it('renders Markdown', () => {
    expect(answerHtml('**bold** and `code`')).toContain('<strong>bold</strong>')
    expect(answerHtml('- a\n- b')).toContain('<li>a</li>')
  })

  it('shows raw HTML as text', () => {
    const html = answerHtml('<script>alert(1)</script> <img src=x onerror=alert(1)>')
    expect(html).not.toMatch(/<script|<img/i)
    expect(html).toContain('&lt;script&gt;')
  })

  it('never loads an image', () => {
    const html = answerHtml('![secret](https://evil.example/x.png?q=data)')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('evil.example')
    expect(html).toContain('secret')
  })

  it('keeps web links and help links, and drops any other scheme', () => {
    expect(answerHtml('[site](https://websfm.app)')).toContain('href="https://websfm.app"')
    expect(answerHtml('[Sparse](guide:sparse-reconstruction)')).toContain('data-guide-id="sparse-reconstruction"')
    expect(answerHtml('[RANSAC](help:ransac)')).toContain('data-help-id="ransac"')
    const bad = answerHtml('[click](javascript:alert(1))')
    expect(bad).not.toContain('javascript:')
    expect(bad).toContain('click')
    expect(answerHtml('[x](guide:"><b>)')).not.toContain('<b>')
  })
})

describe('systemPrompt', () => {
  it('names the language to answer in, and is otherwise the same text', () => {
    expect(systemPrompt({ lang: 'de' })).toContain('Answer in German')
    expect(systemPrompt({ lang: 'xx' })).toContain('Answer in English')
    expect(systemPrompt({ lang: 'en' }).replace('English', 'German')).toBe(systemPrompt({ lang: 'de' }))
  })

  it('names only tools that exist', () => {
    const named = systemPrompt().match(/\b[a-z]+_[a-z]+\b/g)
    for (const n of named) expect(TOOLS.map((t) => t.name)).toContain(n)
  })
})

describe('where the assistant keeps its settings', () => {
  it('never carries the API key or the switch in a settings export', () => {
    expect(STORED_KEYS['websfm.assistant.keys']).toBe('machine')
    expect(STORED_KEYS['websfm.assistant.enabled']).toBe('machine')
    expect(PORTABLE_KEYS).not.toContain('websfm.assistant.keys')
    expect(PORTABLE_KEYS).not.toContain('websfm.assistant.enabled')
    expect(STORED_KEYS['websfm.assistant.endpoint']).toBe('machine')
  })

  it('is off by default', () => {
    expect(ASSISTANT_DEFAULTS.enabled).toBe(false)
  })
})

describe('methodSections', () => {
  const md =
    '# Title\nintro\n## Contents\n- a\n## 1. Pipeline\nOverview text.\n### 1.1 Detail\nDetail text.\n## 2. Empty\n### 2.1 Only\nOnly text.\n'
  it('makes a section of each ### and of a ## chapter’s own text, without the contents', () => {
    const s = methodSections(md)
    expect(s.map((x) => x.id)).toEqual(['methods-1-pipeline', 'methods-1-1-detail', 'methods-2-1-only'])
    expect(s[1].title).toBe('1.1 Detail (1. Pipeline)')
    expect(s[1].body).toBe('Detail text.')
  })

  it('splits the real methods document, and the search finds its sections', () => {
    const methods = methodSections(read('docs/METHODS.md'))
    expect(methods.length).toBeGreaterThan(40)
    expect(new Set(methods.map((m) => m.id)).size).toBe(methods.length)
    expect(methods.find((m) => /Bundle adjustment/.test(m.title))).toBeTruthy()
    const hits = searchHelp('bundle adjustment', { methods })
    expect(hits[0].kind).toBe('methods')
    const doc = readHelp(hits[0].id, { methods })
    expect(doc.text).toMatch(/^# .*\(Methods\)/)
  })
})

describe('tuningDigest', () => {
  it('says when every value is at its default, and finds values by their words', () => {
    const all = tuningDigest(tuningSource())
    expect(all).toMatch(/All \d+ internal values are at their defaults/)
    const e = tuningEntries()[0]
    const found = tuningDigest({ ...tuningSource(), query: e.path[e.path.length - 1] })
    expect(found).toContain(`- ${e.key} = `)
  })

  it('lists a changed value with its default, whatever the query', () => {
    const e = tuningEntries().find((x) => typeof x.def === 'number' && x.path.length === 1)
    expect(e).toBeTruthy()
    const overrides = { [e.group]: { [e.path[0]]: e.def + 1 } }
    const text = tuningDigest({ ...tuningSource(overrides), query: 'zzzz-nothing' })
    expect(text).toContain(`${e.key} = ${e.def + 1} (CHANGED; default ${e.def})`)
    expect(text).toContain('No internal value matches')
    // Set back to its default: not changed.
    expect(tuningDigest(tuningSource({ [e.group]: { [e.path[0]]: e.def } }))).toMatch(/at their defaults/)
  })

  it('runs as a tool, and checks its input', async () => {
    const r = await runTool('read_tuning', { query: 'ratio' }, { tuning: async () => tuningSource() })
    expect(r.isError).toBe(false)
    expect(render(r.label)).toBe('Read the internal tuning values')
    expect((await runTool('read_tuning', { changed_only: 'yes' }, {})).isError).toBe(true)
  })
})

describe('systemPrompt with the word list', () => {
  it('appends docs/terms.md when given, and stays the same without it', () => {
    const terms = read('docs/terms.md')
    expect(systemPrompt({ terms })).toContain('**Sensor**')
    expect(systemPrompt()).not.toContain('**Sensor**')
  })
})
