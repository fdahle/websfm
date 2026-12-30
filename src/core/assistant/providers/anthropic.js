// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The assistant on Anthropic's API (Claude). One provider of core/assistant/providers/:
// it turns the generic turn of conversation.js into Anthropic's requests and its replies
// back into tool calls, and keeps the conversation in Anthropic's own message format,
// which no other code reads.
//
// The client is the official SDK's (@anthropic-ai/sdk), made by the composable, which
// loads the package on the first question; `step` only calls `client.beta.messages.stream`,
// so the tests pass a fake.

// `effort`: how long the model thinks before it answers. Medium is enough to read a log
// and a summary and explain them; it is also Claude Opus 5.5's and Haiku 5.5's own
// default, set here so every model is asked the same way.
// `fallbacks`: when the model declines a request for safety reasons, the API answers it
// with another model in the same call ('default' lets the API choose). Haiku 5.5 has no
// such fallback, so it is left out there.
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

// The longest answer, in tokens, one request may write. Answers are a few paragraphs;
// the room above that is for the model's thinking, which counts against it too.
export const MAX_TOKENS = 16000

const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', desc: 'assistant.model.opus', effort: 'medium', fallbacks: true },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    desc: 'assistant.model.sonnet',
    effort: 'medium',
    fallbacks: true,
  },
  {
    id: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    desc: 'assistant.model.haiku',
    effort: 'medium',
    fallbacks: false,
  },
]

// A generic tool ({ name, description, parameters }) as Anthropic takes it. Its input
// streams as the model writes it (`eager_input_streaming`); the API then does not check
// it against the schema, which tools.js checkToolInput does for every provider.
const toolDef = (t) => ({
  name: t.name,
  description: t.description,
  input_schema: t.parameters,
  eager_input_streaming: true,
})

/**
 * The request for one step of a turn: the model, the system prompt and tools (both
 * fixed, so the API can cache them), and the conversation so far.
 */
export function requestParams({ model, system, tools, messages }) {
  const m = MODELS.find((x) => x.id === model) ?? MODELS[0]
  return {
    model: m.id,
    max_tokens: MAX_TOKENS,
    system,
    tools: tools.map(toolDef),
    messages,
    thinking: { type: 'adaptive' },
    output_config: { effort: m.effort },
    // The system prompt, tools and earlier turns are the same on every request of a
    // conversation: cache them, so a follow-up question costs a fraction.
    cache_control: { type: 'ephemeral' },
    ...(m.fallbacks ? { betas: [FALLBACK_BETA], fallbacks: 'default' } : {}),
  }
}

// Anthropic's stop reasons, as conversation.js names them.
const STOPS = {
  end_turn: 'end',
  stop_sequence: 'end',
  tool_use: 'tool_use',
  pause_turn: 'pause',
  refusal: 'refusal',
  max_tokens: 'max_tokens',
}

export const anthropic = {
  id: 'anthropic',
  label: 'Anthropic',
  // Where the user makes a key, and whose privacy policy applies to what is sent.
  keysUrl: 'https://console.anthropic.com/settings/keys',
  keysSite: 'console.anthropic.com',
  privacyUrl: 'https://www.anthropic.com/legal/privacy',
  keyPlaceholder: 'sk-ant-…',
  needsKey: true,
  custom: false,
  models: MODELS,

  /** A client from the loaded SDK module. In the browser on purpose: the user's own key, sent from their machine. */
  createClient(sdk, apiKey) {
    return new sdk.default({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 })
  },

  userMessage: (text) => ({ role: 'user', content: text }),

  // Another provider's reply, rebuilt (conversation.js): its text and tool calls. An empty
  // text block is refused, so a reply of tool calls alone has none.
  assistantMessage: ({ text, toolCalls }) => {
    const content = [
      ...(text ? [{ type: 'text', text }] : []),
      ...toolCalls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input })),
    ]
    return { role: 'assistant', content: content.length ? content : [{ type: 'text', text: '…' }] }
  },

  // All of a step's results in one message, as the API expects for parallel calls.
  toolResultsMessage: (results) => ({
    role: 'user',
    content: results.map((r) => ({
      type: 'tool_result',
      tool_use_id: r.id,
      content: r.content,
      ...(r.isError ? { is_error: true } : {}),
    })),
  }),

  /**
   * One request, streamed. → { assistant: the reply to keep in the history exactly as it
   * came (thinking blocks included, as the API requires), toolCalls, stop, usage,
   * fallbacks: [{ from, to }] }
   */
  async step(client, { model, system, tools, messages, signal, onText }) {
    const stream = client.beta.messages.stream(requestParams({ model, system, tools, messages }), { signal })
    stream.on('text', (text) => onText(text))
    const message = await stream.finalMessage()
    const u = message.usage ?? {}
    return {
      assistant: { role: 'assistant', content: message.content },
      text: message.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join(''),
      toolCalls: message.content
        .filter((b) => b.type === 'tool_use')
        .map((b) => ({ id: b.id, name: b.name, input: b.input })),
      stop: STOPS[message.stop_reason] ?? 'end',
      usage: {
        input: u.input_tokens ?? 0,
        output: u.output_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
      },
      fallbacks: message.content
        .filter((b) => b.type === 'fallback')
        .map((b) => ({ from: b.from?.model, to: b.to?.model })),
    }
  },

  /**
   * What went wrong, in kinds the panel words (core/i18n assistant.error.*):
   * 'abort' | 'key' | 'permission' | 'rate' | 'busy' | 'offline' | 'request' | 'other'.
   */
  errorKind(err, sdk) {
    const A = sdk?.default
    if (err?.name === 'AbortError' || (A && err instanceof A.APIUserAbortError)) return 'abort'
    if (!A) return 'other'
    if (err instanceof A.AuthenticationError) return 'key'
    if (err instanceof A.PermissionDeniedError || err instanceof A.NotFoundError) return 'permission'
    if (err instanceof A.RateLimitError) return 'rate'
    if (err instanceof A.InternalServerError) return 'busy'
    if (err instanceof A.APIConnectionError) return 'offline'
    if (err instanceof A.BadRequestError) return 'request'
    return 'other'
  },

  /** The API's own words for an error, for 'request' and 'other'. */
  errorDetail: (err) => String(err?.error?.error?.message ?? err?.message ?? err),
}
