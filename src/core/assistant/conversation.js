// One turn of the assistant: the user's question, then as many requests as the model
// needs (it reads the log, the summary or the help through the tools, then answers),
// streamed as it writes. Provider-neutral: the requests and the message format are the
// provider's (core/assistant/providers/), the client is injected (the provider's SDK in
// the app, a fake in the tests).
//
// The history only ever grows by whole, finished turns: a turn that fails, is stopped or
// is declined leaves it as it was, so the next question is sent on a valid conversation.
import { TOOLS, runTool } from './tools.js'

// Requests in one turn, at most: a few reads and the answer. A model that keeps reading
// past this is stopped, and the user can ask it to go on.
export const MAX_STEPS = 8

/**
 * Run one turn. `history`: the messages of the finished turns, in the provider's format;
 * `onEvent` receives
 *   { type: 'text', text }           a piece of the answer as it streams
 *   { type: 'tool', label, isError } a tool call, after it ran
 *   { type: 'fallback', from, to }   the model declined and another one answered
 * → { history, stop, usage }: the history with this turn (unchanged when it did not
 * finish), why it stopped ('end', 'refusal', 'max_tokens', 'max_steps') and the tokens
 * it used.
 */
export async function runTurn({
  provider,
  client,
  model,
  system,
  history = [],
  question,
  sources,
  onEvent = () => {},
  signal,
  maxSteps = MAX_STEPS,
}) {
  const messages = [...history, provider.userMessage(question)]
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  for (let step = 0; step < maxSteps; step++) {
    const r = await provider.step(client, {
      model,
      system,
      tools: TOOLS,
      messages,
      signal,
      onText: (text) => onEvent({ type: 'text', text }),
    })
    for (const k of Object.keys(usage)) usage[k] += r.usage?.[k] ?? 0
    for (const f of r.fallbacks ?? []) onEvent({ type: 'fallback', from: f.from, to: f.to })

    // Declined: the turn is not kept, so the user can ask another way.
    if (r.stop === 'refusal') return { history, stop: 'refusal', usage }
    // Paused by the API mid-turn: send it back as it is to go on.
    if (r.stop === 'pause') {
      messages.push(r.assistant)
      continue
    }
    if (r.stop !== 'tool_use' || r.toolCalls.length === 0) {
      // A tool call cut off by the length limit has no result and would make the
      // conversation invalid: drop the turn. A cut-off answer is kept as it is.
      if (r.toolCalls.length) return { history, stop: r.stop, usage }
      messages.push(r.assistant)
      return { history: messages, stop: r.stop, usage }
    }

    messages.push(r.assistant)
    const results = []
    for (const call of r.toolCalls) {
      const t = await runTool(call.name, call.input, sources)
      onEvent({ type: 'tool', label: t.label, isError: t.isError })
      results.push({ id: call.id, content: t.content, isError: t.isError })
    }
    // One message, or one per result (Chat Completions).
    messages.push(...[provider.toolResultsMessage(results)].flat())
  }
  // Still reading after MAX_STEPS: keep what it read, so "go on" continues from there.
  return { history: messages, stop: 'max_steps', usage }
}
