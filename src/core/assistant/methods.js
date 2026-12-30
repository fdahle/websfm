// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// docs/METHODS.md as the assistant reads it: one document per section (4.5 Bundle
// adjustment, 7.3 Cross-view consistency filter …), so a search returns the section
// that explains a step and a read sends that section alone, not the whole file. Pure:
// the composable loads the file's text with the assistant (a `?raw` import), the tests
// read it from disk.

// Not explanations: the table of contents.
const SKIP = new Set(['contents'])

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')

/**
 * The sections of the methods document: [{ id: 'methods-4-5-bundle-adjustment', title,
 * summary, body }]. A `##` section's text before its first `###` is a section of its
 * own; each `###` is one. The document's title and introduction are left out.
 */
export function methodSections(markdown) {
  const out = []
  let chapter = null
  let cur = null
  const flush = () => {
    if (cur && cur.lines.join('').trim()) {
      const body = cur.lines.join('\n').trim()
      out.push({
        id: `methods-${slug(cur.title)}`,
        title: cur.parent ? `${cur.title} (${cur.parent})` : cur.title,
        summary: body
          .split(/\n\s*\n/)[0]
          .replace(/\s+/g, ' ')
          .slice(0, 200),
        body,
      })
    }
    cur = null
  }
  for (const line of String(markdown ?? '').split('\n')) {
    const h2 = /^## (.+)$/.exec(line)
    const h3 = /^### (.+)$/.exec(line)
    if (h2) {
      flush()
      chapter = h2[1].trim()
      cur = SKIP.has(slug(chapter)) ? null : { title: chapter, parent: null, lines: [] }
    } else if (h3) {
      flush()
      cur = { title: h3[1].trim(), parent: chapter, lines: [] }
    } else if (cur) cur.lines.push(line)
  }
  flush()
  return out
}
