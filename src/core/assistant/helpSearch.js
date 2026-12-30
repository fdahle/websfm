// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The help as the assistant reads it (its search_help and read_help tools): the Guide's
// articles (src/guide/, core/help/guide.js), the glossary's entries (src/glossary/,
// core/help/glossary.js) and the sections of the methods document (docs/METHODS.md,
// core/assistant/methods.js). Pure: the parsed documents come in, so the tests pass their
// own.

// About 3,000 tokens: one long Guide article whole.
export const MAX_HELP_CHARS = 12000
const MAX_RESULTS = 8

// Words of two letters or more, lower case; a few that match everywhere are left out.
const STOP = new Set(['the', 'and', 'for', 'with', 'how', 'what', 'why', 'does', 'can', 'are', 'not', 'from', 'this'])
function words(text) {
  return [
    ...new Set(
      String(text ?? '')
        .toLowerCase()
        .match(/[\p{L}\p{N}]{2,}/gu) ?? [],
    ),
  ].filter((w) => !STOP.has(w))
}

function count(hay, w) {
  let n = 0
  for (let i = hay.indexOf(w); i !== -1; i = hay.indexOf(w, i + w.length)) n++
  return n
}

// A document's fields, lower case, each with a weight: a word in the title counts most.
function guideFields(d) {
  const params = d.order.map((k) => d.params.get(k))
  return [
    [d.title, 6],
    [d.summary, 3],
    [params.map((p) => p.label).join(' '), 3],
    [d.intro, 1],
    [params.map((p) => p.body).join(' '), 1],
  ].map(([t, w]) => [String(t).toLowerCase(), w])
}
function glossaryFields(e) {
  return [
    [e.title, 6],
    [e.aliases.join(' '), 4],
    [e.summary, 3],
    [e.body, 1],
  ].map(([t, w]) => [String(t).toLowerCase(), w])
}

function methodFields(m) {
  return [
    [m.title, 6],
    [m.body, 1],
  ].map(([t, w]) => [String(t).toLowerCase(), w])
}

function score(fields, ws) {
  let s = 0
  let hit = 0
  for (const w of ws) {
    let wHit = false
    for (const [text, weight] of fields) {
      // Body text counts each repeat a little, up to a few: a long article must not win
      // on length alone.
      const n = Math.min(count(text, w), weight === 1 ? 4 : 1)
      if (n) {
        s += n * weight
        wHit = true
      }
    }
    if (wHit) hit++
  }
  // A document that holds more of the words beats one that repeats one of them.
  return hit ? s * hit : 0
}

/**
 * The help that best matches a query: [{ kind: 'guide'|'glossary'|'methods', id, title,
 * summary }], best first, at most `limit`.
 */
export function searchHelp(query, { guide = [], glossary = [], methods = [] } = {}, limit = MAX_RESULTS) {
  const ws = words(query)
  if (!ws.length) return []
  const scored = [
    ...guide.map((d) => ({ kind: 'guide', d, s: score(guideFields(d), ws) })),
    ...glossary.map((d) => ({ kind: 'glossary', d, s: score(glossaryFields(d), ws) })),
    ...methods.map((d) => ({ kind: 'methods', d, s: score(methodFields(d), ws) })),
  ]
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.d.title.localeCompare(b.d.title))
    .slice(0, limit)
    .map(({ kind, d }) => ({ kind, id: d.id, title: d.title, summary: d.summary }))
}

function clip(text, max) {
  return text.length <= max ? text : `${text.slice(0, max)}\n\n[… cut here: the rest is longer than one read]`
}

/**
 * One help document as markdown, by id: a Guide article (its introduction and a section
 * per setting, with the default), a glossary entry or a section of the methods document.
 * → { kind, title, text } | null
 */
export function readHelp(id, { guide = [], glossary = [], methods = [] } = {}, maxChars = MAX_HELP_CHARS) {
  const d = guide.find((x) => x.id === id)
  if (d) {
    const sections = d.order.map((k) => {
      const p = d.params.get(k)
      const def = p.defaultText ? ` (default: ${p.defaultText})` : ''
      return `## ${p.label}${def}\n${p.body}`
    })
    const text = [`# ${d.title} (Guide)`, d.summary, d.intro, ...sections].filter(Boolean).join('\n\n')
    return { kind: 'guide', title: d.title, text: clip(text, maxChars) }
  }
  const e = glossary.find((x) => x.id === id)
  if (e) {
    const text = [`# ${e.title} (Glossary)`, e.summary, e.body].filter(Boolean).join('\n\n')
    return { kind: 'glossary', title: e.title, text: clip(text, maxChars) }
  }
  const m = methods.find((x) => x.id === id)
  if (m) return { kind: 'methods', title: m.title, text: clip(`# ${m.title} (Methods)\n\n${m.body}`, maxChars) }
  return null
}
