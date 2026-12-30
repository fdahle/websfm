// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// One turn of the assistant: the user's question, then as many requests as the model
// needs (it reads the log, the summary or the help through the tools, then answers),
// streamed as it writes. Provider-neutral: the requests and the message format are the
// provider's (core/assistant/providers/), the client is injected (the provider's SDK in
// the app, a fake in the tests).
//
// The history only ever grows by whole, finished turns: a turn that fails, is stopped or
// is declined leaves it as it was, so the next question is sent on a valid conversation.
//
// The history is provider-neutral, so the user can change the model, and the provider,
// in the middle of a conversation:
//   { role: 'user', text }
//   { role: 'assistant', text, toolCalls: [{ id, name, input }], native: { provider, message } }
//   { role: 'tool', results: [{ id, content, isError }] }
// `native` is the reply exactly as the provider gave it. Sent back to the same provider it
// goes unchanged, whatever the model: Anthropic wants its thinking blocks back as they came
// (it drops those another model cannot read) and refuses an edited history. To another
// provider the reply is rebuilt from its text and tool calls, the same way every time, so
// the conversation it sees never changes behind it (and its cache holds).
import { TOOLS, runTool } from './tools.js'

// A rebuilt tool call's id: entry and call number, nine letters and digits.
export const rebuiltId = (entry, call) => `h${String(entry).padStart(4, '0')}c${String(call).padStart(3, '0')}`

/**
 * The neutral history as `provider`'s messages. A tool call another provider made gets
 * an id this one takes, and its result the same id: `h<entry>c<call>`, nine letters and
 * digits (Mistral takes no other length; the rest take any letters and digits).
 */
export function providerMessages(provider, history) {
  const out = []
  let ids = null // the ids of the last assistant entry's calls, as this provider gets them
  history.forEach((h, i) => {
    if (h.role === 'user') out.push(provider.userMessage(h.text))
    else if (h.role === 'assistant') {
      if (h.native?.provider === provider.id) {
        ids = null
        out.push(h.native.message)
      } else {
        ids = new Map((h.toolCalls ?? []).map((c, j) => [c.id, rebuiltId(i, j)]))
        const toolCalls = (h.toolCalls ?? []).map((c) => ({ ...c, id: ids.get(c.id), input: c.input ?? {} }))
        out.push(provider.assistantMessage({ text: h.text ?? '', toolCalls }))
      }
    } else if (h.role === 'tool') {
      const results = ids ? h.results.map((r) => ({ ...r, id: ids.get(r.id) ?? r.id })) : h.results
      out.push(...[provider.toolResultsMessage(results)].flat())
    }
  })
  return out
}

// How much the tools' answers in the history may hold, in characters, before the oldest are
// shortened, and what they are shortened down to. Every answer stays in the conversation
// otherwise, for the whole chat: a few log reads and table reads would outgrow a small
// model's context, and every later question would fail until the chat is cleared. The
// latest turn is never shortened, and the shortening runs in steps (down to the lower
// figure), so the conversation the provider sees changes rarely and its cache holds.
export const HISTORY_TOOL_CHARS = 120_000
export const HISTORY_TOOL_KEEP = 60_000
export const SHORTENED_RESULT = '[Shortened to keep the conversation small. Call the tool again to read it.]'

/**
 * The history with the oldest tool answers shortened when, together, they hold more than
 * `max` characters: oldest first, down to `keep`; the last turn is left whole. A shortened
 * answer keeps its id, so the conversation stays valid for every provider.
 */
export function compactHistory(history, { max = HISTORY_TOOL_CHARS, keep = HISTORY_TOOL_KEEP } = {}) {
  const size = (r) => String(r.content ?? '').length
  let total = 0
  for (const h of history) if (h.role === 'tool') for (const r of h.results) total += size(r)
  if (total <= max) return history
  let lastUser = -1
  history.forEach((h, i) => {
    if (h.role === 'user') lastUser = i
  })
  return history.map((h, i) => {
    if (h.role !== 'tool' || i > lastUser || total <= keep) return h
    const results = h.results.map((r) => {
      if (total <= keep || size(r) <= SHORTENED_RESULT.length) return r
      total -= size(r) - SHORTENED_RESULT.length
      return { ...r, content: SHORTENED_RESULT }
    })
    return { ...h, results }
  })
}

// Requests in one turn, at most: a few reads and the answer. A model that keeps reading
// past this is stopped, and the user can ask it to go on.
export const MAX_STEPS = 8

/**
 * Run one turn. `history`: the finished turns, neutral (above);
 * `onEvent` receives
 *   { type: 'text', text }           a piece of the answer as it streams
 *   { type: 'tool', label, isError } a tool call, after it ran
 *   { type: 'fallback', from, to }   the model declined and another one answered
 * `decide(proposal, signal)`: the user's answer to a proposed command (its card's Run or
 * Dismiss), awaited before the turn goes on → the text the model gets as the tool's
 * result (what ran and how it went). It rejects when the turn is stopped. Without it,
 * the card is left to the user and the model hears that nothing has run yet.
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
  decide = null,
  signal,
  maxSteps = MAX_STEPS,
}) {
  const messages = [...providerMessages(provider, history), provider.userMessage(question)]
  // This turn, neutral: added to the history when it finishes.
  const turn = [{ role: 'user', text: question }]
  const keep = (r) =>
    turn.push({
      role: 'assistant',
      text: r.text ?? '',
      toolCalls: r.toolCalls,
      native: { provider: provider.id, message: r.assistant },
    })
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
      keep(r)
      continue
    }
    if (r.stop !== 'tool_use' || r.toolCalls.length === 0) {
      // A tool call cut off by the length limit has no result and would make the
      // conversation invalid: drop the turn. A cut-off answer is kept as it is.
      if (r.toolCalls.length) return { history, stop: r.stop, usage }
      keep(r)
      return { history: compactHistory([...history, ...turn]), stop: r.stop, usage }
    }

    messages.push(r.assistant)
    keep(r)
    const results = []
    for (const call of r.toolCalls) {
      const t = await runTool(call.name, call.input, sources)
      onEvent({
        type: 'tool',
        label: t.label,
        isError: t.isError,
        proposal: t.proposal ?? null,
        suggestion: t.suggestion ?? null,
      })
      // A proposal waits for the user's Run or Dismiss, and the model reads what came of it.
      const content = t.proposal && decide ? await decide(t.proposal, signal) : t.content
      results.push({ id: call.id, content, isError: t.isError })
    }
    // One message, or one per result (Chat Completions).
    messages.push(...[provider.toolResultsMessage(results)].flat())
    turn.push({ role: 'tool', results })
  }
  // Still reading after MAX_STEPS: keep what it read, so "go on" continues from there.
  return { history: compactHistory([...history, ...turn]), stop: 'max_steps', usage }
}
