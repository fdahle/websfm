// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { shortcut } from './shortcuts.js'
import { readFileSync, readdirSync } from 'node:fs'
import { parseGuideDoc, getAllGuideDocs, getGuideDoc, getParam } from './guide.js'
import { getGlossaryEntry } from './glossary.js'

// GitHub's heading anchor: lower case, every character but letters, digits, spaces,
// hyphens and underscores dropped, each space a hyphen.
const githubSlug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-')

describe('For experts', () => {
  it('is parsed out of the settings, with its METHODS.md anchor', () => {
    const doc = parseGuideDoc(
      [
        '---',
        'id: x',
        '---',
        'Intro.',
        '## Ratio',
        '<!-- param: ratio -->',
        'Text.',
        '## For experts',
        '<!-- methods: 45-bundle-adjustment -->',
        'Levenberg–Marquardt.',
      ].join('\n'),
    )
    expect(doc.order).toEqual(['ratio'])
    expect(doc.experts).toEqual({ anchor: '45-bundle-adjustment', body: 'Levenberg–Marquardt.' })
  })
  it('links to a heading METHODS.md has', () => {
    const methods = readFileSync(new URL('../../../docs/METHODS.md', import.meta.url), 'utf8')
    const anchors = new Set(
      methods
        .split('\n')
        .filter((l) => /^#{2,4} /.test(l))
        .map((l) => githubSlug(l.replace(/^#+ /, '').trim())),
    )
    expect(anchors.has('4-sparse-sfm--incremental-reconstruction')).toBe(true)
    const docs = getAllGuideDocs().filter((d) => d.experts)
    for (const d of docs) expect(anchors, `${d.id}: #${d.experts.anchor}`).toContain(d.experts.anchor)
  })
  it('is in every article of a pipeline step', () => {
    for (const id of [
      'detect-features',
      'match-features',
      'sparse-reconstruction',
      'georeferencing',
      'depth-maps',
      'dense-cloud',
      'mesh',
      'texture-mesh',
      'dem',
      'orthophoto',
    ])
      expect(getGuideDoc(id)?.experts?.body, id).toBeTruthy()
  })
})

describe('parseGuideDoc', () => {
  const raw = [
    '---',
    'id: match-features',
    'title: Match Features',
    'summary: Finds correspondences between image pairs.',
    'category: Reconstruction pipeline',
    'order: 30',
    '---',
    'Intro prose about matching.',
    '',
    '## Ratio threshold',
    '<!-- param: ratioThreshold  default: 0.75 -->',
    "Lowe's ratio test. Lower = stricter.",
    '',
    '## Min inlier ratio',
    '<!-- param: minInlierRatio -->',
    'Reject pairs below this inlier fraction.',
  ].join('\n')

  it('parses frontmatter and intro (text before the first section)', () => {
    const doc = parseGuideDoc(raw)
    expect(doc.id).toBe('match-features')
    expect(doc.title).toBe('Match Features')
    expect(doc.summary).toBe('Finds correspondences between image pairs.')
    expect(doc.category).toBe('Reconstruction pipeline')
    expect(doc.sortOrder).toBe(30)
    expect(doc.intro).toBe('Intro prose about matching.')
  })

  it('splits `## ` headings into parameter sections bound to their keys', () => {
    const doc = parseGuideDoc(raw)
    expect(doc.order).toEqual(['ratioThreshold', 'minInlierRatio'])
    const ratio = doc.params.get('ratioThreshold')
    expect(ratio.label).toBe('Ratio threshold')
    expect(ratio.defaultText).toBe('0.75')
    expect(ratio.body).toBe("Lowe's ratio test. Lower = stricter.")
  })

  it('strips the param marker from the section body', () => {
    const doc = parseGuideDoc(raw)
    expect(doc.params.get('minInlierRatio').body).not.toMatch(/param:/)
    expect(doc.params.get('minInlierRatio').defaultText).toBeNull()
  })

  it('falls back to a slug when a section has no param marker', () => {
    const doc = parseGuideDoc('---\nid: x\n---\nintro\n\n## Some Label\nbody')
    expect(doc.order).toEqual(['some-label'])
    expect(doc.params.get('some-label').label).toBe('Some Label')
  })

  it('falls back to id as title when omitted', () => {
    const doc = parseGuideDoc('---\nid: foo\n---\nbody')
    expect(doc.title).toBe('foo')
    expect(doc.summary).toBe('')
    expect(doc.category).toBe('More')
    expect(doc.sortOrder).toBe(999)
    expect(doc.order).toEqual([])
  })

  it('throws when frontmatter or id is missing', () => {
    expect(() => parseGuideDoc('no frontmatter here')).toThrow(/frontmatter/)
    expect(() => parseGuideDoc('---\ntitle: X\n---\nbody')).toThrow(/id/)
  })
})

describe('bundled guide', () => {
  it('loads the main user journey and resolves its guide cross-links', () => {
    const docs = getAllGuideDocs()
    const ids = new Set(docs.map((d) => d.id))
    for (const id of [
      'getting-started',
      'projects-storage',
      'detect-features',
      'match-features',
      'sparse-reconstruction',
      'depth-maps',
      'dense-cloud',
      'georeferencing',
      'dem',
      'orthophoto',
      'mesh',
      'quality-report',
    ])
      expect(ids.has(id), `missing guide article: ${id}`).toBe(true)

    for (const doc of docs) {
      const markdown = [doc.intro, ...doc.params.values()].map((v) => v?.body ?? v).join('\n')
      for (const match of markdown.matchAll(/\]\(guide:([^)]+)\)/g)) {
        expect(getGuideDoc(match[1]), `${doc.id} links to missing guide:${match[1]}`).not.toBeNull()
      }
      for (const match of markdown.matchAll(/\]\(help:([^)]+)\)/g)) {
        expect(getGlossaryEntry(match[1]), `${doc.id} links to missing help:${match[1]}`).not.toBeNull()
      }
      for (const match of markdown.matchAll(/\]\(key:([^)]+)\)/g)) {
        expect(() => shortcut(match[1]), `${doc.id} names missing key:${match[1]}`).not.toThrow()
      }
      // A key is named through a key: link, so a Mac shows ⌥ and ⌘ (core/help/shortcuts.js).
      expect(markdown.replace(/\[[^\]]*\]\(key:[^)]+\)/g, ''), `${doc.id} types a modifier key`).not.toMatch(
        /\b(Ctrl|Alt)[+-]/,
      )
    }
  })

  // A renamed setting or guide heading would otherwise just turn the label plain.
  it('resolves every help label in the components', () => {
    const dir = new URL('../../components/', import.meta.url)
    for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.vue'))) {
      const src = readFileSync(new URL(file, dir), 'utf8')
      for (const [, op, param] of src.matchAll(/<FieldHelp\s+op="([^"]+)"\s+param="([^"]+)"/g)) {
        expect(getParam(op, param), `${file}: FieldHelp ${op}/${param}`).not.toBeNull()
      }
      for (const [, id] of src.matchAll(/<GlossaryTerm (?:v-else )?id="([^"]+)"/g)) {
        expect(getGlossaryEntry(id), `${file}: GlossaryTerm ${id}`).not.toBeNull()
      }
    }
  })
})
