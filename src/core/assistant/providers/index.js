// The AI providers the assistant can ask. Everything else of the assistant (the turn in
// conversation.js, the tools, the panel, Settings) works through this interface and never
// names a provider:
//
//   id, label                 'anthropic', 'Anthropic' (a company name, not translated)
//   keysUrl, keysSite         where the user makes an API key
//   privacyUrl                the policy that applies to what is sent
//   keyPlaceholder            what a key looks like, for the key field
//   models                    [{ id, label, desc: catalogue key }], the first is the default
//   createClient(sdk, key)    a client from the provider's SDK module, which the composable
//                             loads on the first question (composables/useAssistant.js
//                             SDK_LOADERS: a bundler needs each import written out)
//   userMessage(text)         the user's question as a message of the provider's format
//   toolResultsMessage(rs)    [{ id, content, isError }] as one message
//   step(client, { model, system, tools, messages, signal, onText })
//                             one streamed request → { assistant, toolCalls: [{ id, name,
//                             input }], stop: 'end'|'tool_use'|'pause'|'refusal'|'max_tokens',
//                             usage: { input, output, cacheRead, cacheWrite }, fallbacks }
//   errorKind(err, sdk)       'abort'|'key'|'permission'|'rate'|'busy'|'offline'|'request'|'other'
//   errorDetail(err)          the API's own words, shown for 'request' and 'other'
//
// The history is in the provider's own format and only its adapter reads it, so a
// conversation is not carried over when the user switches provider. A new provider is a
// file beside anthropic.js, its entry here and its SDK loader in the composable;
// assistant.test.js (providers) holds every entry to this interface.
import { anthropic } from './anthropic.js'

export const PROVIDERS = [anthropic]

/** A provider by id, or the first (the default) when the id is unknown. */
export function assistantProvider(id) {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]
}

/** A model of a provider by id, or the provider's first when the id is not one of its. */
export function assistantModel(provider, id) {
  return provider.models.find((m) => m.id === id) ?? provider.models[0]
}
