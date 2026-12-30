// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The ribbon's command search (Ribbon ▸ Search commands): every command the ribbon shows,
// with where it lives, and the ones a typed query finds, best first. Pure: the ribbon
// passes its tabs and its words (the user's language), so the places read as the ribbon
// does and the tests pass their own tables.

/** A ribbon label as one line: 'Geo-\nreference' → 'Georeference'. */
const oneLine = (s) =>
  String(s ?? '')
    .replace(/-\n/g, '')
    .replace(/\n/g, ' ')

/**
 * Every command of the given tabs with its place. `tabs`: [{ id, label, groups }], the
 * groups as the ribbon shows them. `words`: { tab(label), group(label), label(cmd),
 * tip(cmd) } in the user's language. → [{ cmd, tabId, label, path, tip }] in ribbon order,
 * each id once (its first place). A menu's rows are under 'Tab ▸ Group ▸ Menu', or
 * 'Tab ▸ Group' when the menu is named as its group. A stepper (a value, not an action)
 * and a hidden command (`hidden(cmd)`) are left out.
 */
export function ribbonPlaces(tabs, words, hidden = () => false) {
  const out = []
  const seen = new Set()
  const add = (cmd, tabId, path) => {
    if (!cmd.id || cmd.stepper || seen.has(cmd.id) || hidden(cmd)) return
    seen.add(cmd.id)
    out.push({ cmd, tabId, label: oneLine(words.label(cmd)), path, tip: oneLine(words.tip(cmd) ?? '') })
  }
  for (const tab of tabs) {
    const tabName = words.tab(tab.label)
    for (const g of tab.groups) {
      if (g.hidden) continue
      const groupPath = `${tabName} ▸ ${words.group(g.label)}`
      for (const c of g.commands) {
        if (c.pair) for (const p of c.pair) add(p, tab.id, groupPath)
        else if (c.menu) {
          const menuName = oneLine(words.label(c))
          const path = menuName === words.group(g.label) ? groupPath : `${groupPath} ▸ ${menuName}`
          for (const row of c.menu) if (!row.section) add(row, tab.id, path)
        } else add(c, tab.id, groupPath)
      }
    }
  }
  return out
}

const fold = (s) =>
  s
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/**
 * The places a query finds, best first, at most `max`. Every word of the query must be in
 * the label, the place or the tip (case and accents ignored). A label that starts with the
 * query comes first, then one with a word that starts with it, then one that holds it,
 * then a match through the place or the tip; ties keep ribbon order. An empty query
 * finds nothing.
 */
export function searchRibbon(places, query, max = 12) {
  const q = fold(query.trim())
  if (!q) return []
  const terms = q.split(/\s+/)
  const scored = []
  places.forEach((p, i) => {
    const label = fold(p.label)
    const all = `${label} ${fold(p.path)} ${fold(p.tip)}`
    if (!terms.every((t) => all.includes(t))) return
    let rank = 3
    if (label.startsWith(q)) rank = 0
    else if (label.split(/[\s/()·,-]+/).some((w) => w.startsWith(q))) rank = 1
    else if (label.includes(q)) rank = 2
    else if (terms.every((t) => label.includes(t))) rank = 2
    scored.push({ p, rank, i })
  })
  scored.sort((a, b) => a.rank - b.rank || a.i - b.i)
  return scored.slice(0, max).map((s) => s.p)
}
