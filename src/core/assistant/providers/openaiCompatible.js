// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant on any API that speaks OpenAI's Chat Completions: OpenAI itself, Google
// Gemini, Mistral, OpenRouter (many companies' models behind one key) and a server the
// user names (a local Ollama or LM Studio, or another hosted service). One provider of
// core/assistant/providers/ per entry of the list in index.js, all made by
// openAICompatible() below.
//
// No SDK: the requests are plain fetch() with a streamed answer (server-sent events), so
// nothing is loaded for these providers, and any server that takes the same requests
// works. Only the fields every such server takes are sent: no token limit (OpenAI's
// reasoning models take another name for it), no stream options. Their model lists
// change too often to keep here, so the list is asked from the API (`listModels`) and the
// user picks one.

// A list from /models also holds models that cannot chat (embeddings, speech, images):
// left out by name. A model that can chat but has no tool calls fails on the first
// question, with the API's own reason.
const NOT_CHAT = /embed|whisper|tts|dall-e|gpt-image|imagen|veo|moderation|transcribe|realtime|audio|search|rerank|ocr/i

/** An error of the API, with its HTTP status and its own message. */
export class ApiError extends Error {
  constructor(status, detail) {
    super(detail || `HTTP ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

// The API's message in an error reply (OpenAI: { error: { message } }; others put it as
// { message } or { detail }, some as a list of them).
function errorText(body) {
  const e = Array.isArray(body) ? body[0] : body
  const m = e?.error?.message ?? e?.error ?? e?.message ?? e?.detail
  return typeof m === 'string' ? m : m ? JSON.stringify(m) : ''
}

async function fail(res) {
  let detail = ''
  try {
    const text = await res.text()
    try {
      detail = errorText(JSON.parse(text))
    } catch {
      detail = text.slice(0, 300)
    }
  } catch {
    /* no body */
  }
  throw new ApiError(res.status, detail)
}

/** The lines of a server-sent event stream, as they arrive. */
async function* sseData(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '')
      buf = buf.slice(nl + 1)
      if (line.startsWith('data:')) yield line.slice(5).trim()
    }
  }
  if (buf.startsWith('data:')) yield buf.slice(5).trim()
}

// Chat Completions' finish reasons, as conversation.js names them.
const STOPS = {
  stop: 'end',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
  length: 'max_tokens',
  content_filter: 'refusal',
}

const toolDef = (t) => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: t.parameters },
})

/** A tool call's arguments as an object; null when they are not JSON (tools.js then refuses them). */
function parseArgs(text) {
  try {
    const v = JSON.parse(text || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/** The base URL without a trailing slash. */
export const trimBase = (url) =>
  String(url ?? '')
    .trim()
    .replace(/\/+$/, '')

/**
 * A provider on a Chat Completions API. `def`: id, label, baseUrl (null: the user enters
 * it, `custom`), keysUrl, keysSite, privacyUrl, keyPlaceholder, needsKey (false: a key is
 * optional, as for a local server).
 */
export function openAICompatible(def) {
  const custom = !def.baseUrl
  const base = (client) => trimBase(custom ? client.baseUrl : def.baseUrl)
  const headers = (key) => ({
    'Content-Type': 'application/json',
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
  })

  return {
    keysUrl: null,
    keysSite: null,
    privacyUrl: null,
    keyPlaceholder: '',
    needsKey: true,
    ...def,
    custom,
    // Asked from the API: there is no fixed list (see the top of this file).
    models: null,

    /** No SDK: the "client" is what each request needs. `fetch` is the browser's, or a fake. */
    createClient: (_sdk, apiKey, { baseUrl, fetch: f } = {}) => ({
      apiKey,
      baseUrl,
      fetch: f ?? ((...a) => globalThis.fetch(...a)),
    }),

    userMessage: (text) => ({ role: 'user', content: text }),

    // Another provider's reply, rebuilt (conversation.js): its text and tool calls.
    assistantMessage: ({ text, toolCalls }) => ({
      role: 'assistant',
      content: text || null,
      ...(toolCalls.length
        ? {
            tool_calls: toolCalls.map((c) => ({
              id: c.id,
              type: 'function',
              function: { name: c.name, arguments: JSON.stringify(c.input) },
            })),
          }
        : {}),
    }),

    // One message per result, as Chat Completions expects; a failed look-up says so.
    toolResultsMessage: (results) =>
      results.map((r) => ({
        role: 'tool',
        tool_call_id: r.id,
        content: r.isError ? `Error: ${r.content}` : r.content,
      })),

    async step(client, { model, system, tools, messages, signal, onText }) {
      const res = await client.fetch(`${base(client)}/chat/completions`, {
        method: 'POST',
        headers: headers(client.apiKey),
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: system }, ...messages],
          tools: tools.map(toolDef),
          stream: true,
        }),
        signal,
      })
      if (!res.ok) await fail(res)

      let text = ''
      let finish = null
      let usage = null
      let ended = false
      const calls = [] // by the index the stream gives them
      for await (const data of sseData(res.body)) {
        if (data === '[DONE]') {
          ended = true
          break
        }
        let chunk
        try {
          chunk = JSON.parse(data)
        } catch {
          continue
        }
        if (chunk.error) throw new ApiError(0, errorText(chunk))
        if (chunk.usage) usage = chunk.usage
        const choice = chunk.choices?.[0]
        if (!choice) continue
        const d = choice.delta ?? {}
        if (typeof d.content === 'string' && d.content) {
          text += d.content
          onText(d.content)
        }
        for (const [i, tc] of (d.tool_calls ?? []).entries()) {
          // Some servers leave out `index` and send each call whole.
          const at = Number.isInteger(tc.index) ? tc.index : calls.length > i ? i : calls.length
          const c = (calls[at] ??= { id: '', name: '', args: '' })
          if (tc.id) c.id = tc.id
          if (tc.function?.name) c.name += tc.function.name
          if (tc.function?.arguments) c.args += tc.function.arguments
        }
        if (choice.finish_reason) finish = choice.finish_reason
      }

      // A stream that closed with neither [DONE] nor a finish reason was cut off (a proxy
      // or the server dropped it): not an answer to keep as if it were whole.
      if (!ended && finish == null) throw new ApiError(0, 'the connection closed before the answer was finished')
      const list = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}` }))
      let stop = STOPS[finish] ?? 'end'
      // Some servers end a step of tool calls with 'stop'.
      if (list.length && stop === 'end') stop = 'tool_use'
      return {
        text,
        assistant: {
          role: 'assistant',
          content: text || null,
          ...(list.length
            ? {
                tool_calls: list.map((c) => ({
                  id: c.id,
                  type: 'function',
                  function: { name: c.name, arguments: c.args || '{}' },
                })),
              }
            : {}),
        },
        toolCalls: list.map((c) => ({ id: c.id, name: c.name, input: parseArgs(c.args) })),
        stop,
        usage: {
          input: usage?.prompt_tokens ?? 0,
          output: usage?.completion_tokens ?? 0,
          cacheRead: usage?.prompt_tokens_details?.cached_tokens ?? 0,
          cacheWrite: 0,
        },
        fallbacks: [],
      }
    },

    /**
     * The models the key may use, from the API's /models: [{ id, label }], sorted, those
     * that cannot chat left out. Throws as `step` does.
     */
    async listModels({ apiKey, baseUrl, fetch: f = (...a) => globalThis.fetch(...a), signal } = {}) {
      const res = await f(`${trimBase(custom ? baseUrl : def.baseUrl)}/models`, {
        headers: headers(apiKey),
        signal,
      })
      if (!res.ok) await fail(res)
      const body = await res.json()
      const rows = Array.isArray(body) ? body : (body.data ?? body.models ?? [])
      const ids = rows
        // A list that says which models take tools (OpenRouter) keeps those alone.
        .filter((m) => !Array.isArray(m?.supported_parameters) || m.supported_parameters.includes('tools'))
        .map((m) => String(m?.id ?? m?.name ?? '').replace(/^models\//, ''))
        .filter((id) => id && !NOT_CHAT.test(id))
      return [...new Set(ids)].sort().map((id) => ({ id, label: id }))
    },

    errorKind(err) {
      if (err?.name === 'AbortError') return 'abort'
      if (err instanceof ApiError) {
        const s = err.status
        if (s === 401) return 'key'
        if (s === 403 || s === 404) return 'permission'
        if (s === 429) return 'rate'
        if (s >= 500) return 'busy'
        if (s >= 400) return 'request'
        return 'other'
      }
      // fetch() rejects with a TypeError when the server cannot be reached, or does not
      // allow requests from this page (CORS): the browser does not tell the two apart.
      if (err instanceof TypeError) return 'offline'
      return 'other'
    },

    errorDetail: (err) => String(err?.detail || err?.message || err),
  }
}

// The providers on this API that WebSfM names. Their keys pages and policies: what the
// user reads before making a key.
export const openai = openAICompatible({
  id: 'openai',
  label: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  keysUrl: 'https://platform.openai.com/api-keys',
  keysSite: 'platform.openai.com',
  privacyUrl: 'https://openai.com/policies/privacy-policy/',
  keyPlaceholder: 'sk-…',
})

export const gemini = openAICompatible({
  id: 'gemini',
  label: 'Google Gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  keysUrl: 'https://aistudio.google.com/apikey',
  keysSite: 'aistudio.google.com',
  privacyUrl: 'https://ai.google.dev/gemini-api/terms',
  keyPlaceholder: 'AIza…',
})

export const mistral = openAICompatible({
  id: 'mistral',
  label: 'Mistral AI',
  baseUrl: 'https://api.mistral.ai/v1',
  keysUrl: 'https://console.mistral.ai/api-keys',
  keysSite: 'console.mistral.ai',
  privacyUrl: 'https://mistral.ai/terms#privacy-policy',
})

export const openrouter = openAICompatible({
  id: 'openrouter',
  label: 'OpenRouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  keysUrl: 'https://openrouter.ai/settings/keys',
  keysSite: 'openrouter.ai',
  privacyUrl: 'https://openrouter.ai/privacy',
  keyPlaceholder: 'sk-or-…',
})

// A server the user names: its address in Settings, a key only if it asks for one.
export const custom = openAICompatible({
  id: 'custom',
  label: 'OpenAI-compatible',
  // "Other (OpenAI-compatible)" in the provider list, in the user's language.
  labelKey: 'assistant.provider.custom',
  baseUrl: null,
  needsKey: false,
})
