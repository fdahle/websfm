// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The AI providers the assistant can ask. Everything else of the assistant (the turn in
// conversation.js, the tools, the panel, Settings) works through this interface and never
// names a provider:
//
//   id, label                 'anthropic', 'Anthropic' (a company name, not translated)
//   keysUrl, keysSite         where the user makes an API key
//   privacyUrl                the policy that applies to what is sent
//   labelKey                  a catalogue key for the list, when the label is not a name
//   keyPlaceholder            what a key looks like, for the key field
//   needsKey                  false: a key is optional (a local server)
//   custom                    true: the user gives the server's address (baseUrl)
//   models                    [{ id, label, desc: catalogue key }], the first is the default;
//                             or null, and listModels({ apiKey, baseUrl, signal }) asks the
//                             API for them (openaiCompatible.js), and the user picks one
//   createClient(sdk, key, { baseUrl })
//                             a client: from the provider's SDK module, which the
//                             composable loads on the first question (composables/
//                             useAssistant.js SDK_LOADERS: a bundler needs each import
//                             written out), or none (sdk undefined) for a fetch adapter
//   userMessage(text)         the user's question as a message of the provider's format
//   assistantMessage({ text, toolCalls })
//                             another provider's reply in this one's format
//   toolResultsMessage(rs)    [{ id, content, isError }] as one message, or a list of them
//   step(client, { model, system, tools, messages, signal, onText })
//                             one streamed request → { assistant: the reply in the
//                             provider's format, text, toolCalls: [{ id, name, input }],
//                             stop: 'end'|'tool_use'|'pause'|'refusal'|'max_tokens',
//                             usage: { input, output, cacheRead, cacheWrite }, fallbacks }
//   errorKind(err, sdk)       'abort'|'key'|'permission'|'rate'|'busy'|'offline'|'request'|'other'
//   errorDetail(err)          the API's own words, shown for 'request' and 'other'
//
// The history is neutral (conversation.js), each reply kept as its provider gave it too,
// so the user can switch provider or model in the middle of a conversation. A new provider is a
// file beside anthropic.js, its entry here and, if it has one, its SDK loader in the
// composable; a provider on OpenAI's Chat Completions API is one call of
// openAICompatible(). assistant.test.js (providers) holds every entry to this interface.
import { anthropic } from './anthropic.js'
import { openai, gemini, mistral, openrouter, custom } from './openaiCompatible.js'

export const PROVIDERS = [anthropic, openai, gemini, mistral, openrouter, custom]

/** A provider by id, or the first (the default) when the id is unknown. */
export function assistantProvider(id) {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]
}

/**
 * A model of a provider by id, or the provider's first when the id is not one of its. A
 * provider without a fixed list takes any id the user chose ({ id, label: id }), and has
 * no model (null) before they chose one.
 */
export function assistantModel(provider, id) {
  if (!provider.models) return id ? { id, label: id } : null
  return provider.models.find((m) => m.id === id) ?? provider.models[0]
}

/**
 * Whether a provider can be asked: its server's address (Other) and its key, where it
 * needs one. `keys`: { providerId: key }.
 */
export function providerConfigured(p, { keys = {}, endpoint = '' } = {}) {
  if (p.custom && !endpoint) return false
  return !p.needsKey || !!keys[p.id]
}

/**
 * Whether two addresses of 'Other (OpenAI-compatible)' name the same server (scheme, host
 * and port). A key belongs to the server it was saved for: a change to another server
 * forgets it, so the old key is never sent to the new address (useAssistant.js
 * setEndpoint). An address that does not parse counts as another server.
 */
export function sameServer(a, b) {
  const origin = (u) => {
    try {
      return new URL(String(u ?? '').trim()).origin
    } catch {
      return null
    }
  }
  const x = origin(a)
  return x != null && x !== 'null' && x === origin(b)
}

/**
 * The models the chat's picker offers: every model of each provider that is set up, in
 * PROVIDERS order; for a provider whose list comes from its API, the models the user
 * added to the picker (`offered`: { providerId: [modelId] }).
 * → [{ provider, model: { id, label, desc? } }]
 */
export function modelChoices({ keys = {}, endpoint = '', offered = {} } = {}) {
  return PROVIDERS.filter((p) => providerConfigured(p, { keys, endpoint })).flatMap((p) =>
    (p.models ?? (offered[p.id] ?? []).map((id) => ({ id, label: id }))).map((model) => ({ provider: p, model })),
  )
}

/** The choice `{ provider, model }` (ids) among `choices`, or the first when it is not one; null when there is none. */
export function pickChoice(choices, { provider, model } = {}) {
  return (
    choices.find((c) => c.provider.id === provider && c.model.id === model) ??
    choices.find((c) => c.provider.id === provider) ??
    choices[0] ??
    null
  )
}
