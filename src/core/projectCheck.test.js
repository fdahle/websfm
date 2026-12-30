// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { ORPHAN_MIN_AGE_MS, checkProject, checkRows, depthIndexWithout } from './projectCheck.js'
import { renderAll } from './i18n/index.js'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const GONE = '99999999-9999-4999-8999-999999999999'
const NOW = 1_800_000_000_000
const OLD = NOW - 2 * ORPHAN_MIN_AGE_MS

// A healthy two-photo project: originals, features, a model, matches, one ortho, depth maps.
function project() {
  const f = (path, bytes = 10, modified = OLD) => ({ path, bytes, modified })
  const files = [
    f('project.json'),
    f('images/index.csv'),
    f(`images/${A}`, 1000),
    f(`images/${B}`, 1000),
    f(`images-derived/${A}.thumb`),
    f(`keypoints/${A}.bin`),
    f(`descriptors/${B}.u8`),
    f(`masks/${A}.png`),
    f('reconstruction/reconstruction.json'),
    f('reconstruction/reconstruction.json.g1.pos.bin', 120),
    f('matches/matches.json'),
    f('matches/matches.json.g1.pairs.bin', 64),
    f('products/o1.json'),
    f('products/o1.json.g1.cog.bin', 300),
    f('depthmaps/index.json'),
    ...['depth', 'cost', 'rgb', 'nrm'].map((k) => f(`depthmaps/${A}.${k}.bin`, 40)),
    f(`depthmaps/${A}.png`),
  ]
  const docs = {
    'reconstruction/reconstruction.json': {
      binaryFiles: { pos: { name: 'reconstruction.json.g1.pos.bin', bytes: 120 } },
    },
    'matches/matches.json': { binaryFiles: { pairs: { name: 'matches.json.g1.pairs.bin', bytes: 64 } } },
    'products/o1.json': { name: 'Ortho 1', binaryFiles: { cog: { name: 'o1.json.g1.cog.bin', bytes: 300 } } },
  }
  return {
    files,
    docs,
    imageUuids: [A, B],
    depthIndex: { version: 1, maps: [{ uuid: A, hasNormals: true }] },
    journals: [],
    now: NOW,
  }
}

const kinds = (r) => r.findings.map((x) => x.kind)

describe('checkProject', () => {
  it('finds nothing in a healthy project', () => {
    const r = checkProject(project())
    expect(r.findings).toEqual([])
    expect(r.files).toBe(project().files.length)
  })

  it('names a document whose saved part is missing or cut short, and what makes it again', () => {
    const p = project()
    p.files = p.files.filter((f) => f.path !== 'products/o1.json.g1.cog.bin')
    p.files.find((f) => f.path.startsWith('matches/matches.json.g1')).bytes = 10
    const r = checkProject(p)
    expect(kinds(r)).toEqual(['missingPart', 'missingPart'])
    const text = renderAll(r.findings.map((x) => x.message))
    expect(text[0]).toMatch(/^The matches: a file is missing or cut short.*Run Match Features again/)
    expect(text[1]).toMatch(/^“Ortho 1”: a file is missing.*Build the DEM or orthophoto again/)
    expect(r.findings.every((x) => x.fix === null && x.level === 'error')).toBe(true)
  })

  it('takes a model part left at the folder top as found', () => {
    const p = project()
    p.files.find((f) => f.path === 'reconstruction/reconstruction.json.g1.pos.bin').path =
      'reconstruction.json.g1.pos.bin'
    expect(checkProject(p).findings).toEqual([])
  })

  it('offers to remove parts no document names, but not ones written moments ago', () => {
    const p = project()
    p.files.push({ path: 'products/o1.json.g0.cog.bin', bytes: 500, modified: OLD })
    p.files.push({ path: 'products/gone.json.g0.data.bin', bytes: 50, modified: OLD })
    p.files.push({ path: 'products/o1.json.g2.cog.bin', bytes: 300, modified: NOW - 1000 })
    const r = checkProject(p)
    expect(kinds(r)).toEqual(['orphanParts'])
    expect(r.findings[0]).toMatchObject({
      fix: 'remove',
      bytes: 550,
      paths: ['products/o1.json.g0.cog.bin', 'products/gone.json.g0.data.bin'],
    })
  })

  it('reports missing originals, and offers to remove the files of photos no longer listed', () => {
    const p = project()
    p.files = p.files.filter((f) => f.path !== `images/${B}`)
    p.files.push(
      { path: `images/${GONE}`, bytes: 900, modified: OLD },
      { path: `keypoints/${GONE}.bin`, bytes: 30, modified: OLD },
      { path: `masks/${GONE}.paint.png`, bytes: 5, modified: OLD },
    )
    const r = checkProject(p)
    expect(kinds(r)).toEqual(['missingPhotos', 'orphanPhotoFiles'])
    expect(r.findings[0]).toMatchObject({ level: 'error', fix: null, paths: [`images/${B}`] })
    expect(r.findings[1]).toMatchObject({ fix: 'remove', bytes: 935 })
    // index.csv names no photo: never a left-over.
    expect(r.findings[1].paths).not.toContain('images/index.csv')
  })

  it('finds depth maps without their files, and planes of maps the index does not list', () => {
    const p = project()
    p.files = p.files.filter((f) => f.path !== `depthmaps/${A}.nrm.bin`)
    p.files.push(
      { path: `depthmaps/${B}.depth.bin`, bytes: 40, modified: OLD },
      { path: `depthmaps/${A}.g.depth.bin`, bytes: 40, modified: OLD },
    )
    const r = checkProject(p)
    expect(kinds(r)).toEqual(['depthIncomplete', 'orphanDepth'])
    expect(r.findings[0]).toMatchObject({ fix: 'dropDepthMaps', uuids: [A] })
    expect(r.findings[1].paths.sort()).toEqual([`depthmaps/${A}.g.depth.bin`, `depthmaps/${B}.depth.bin`])
    // While a depth run's journal is there, its planes are its own.
    expect(kinds(checkProject({ ...p, journals: ['depth'] }))).toEqual(['depthIncomplete'])
  })

  it('offers nothing for removal that an unreadable document may name', () => {
    // Every photo, model part and depth plane would be "left over" if the documents
    // that name them read as empty: a sync client holding project.json must not cost
    // the user their photos.
    const p = project()
    p.files.push({ path: `keypoints/${GONE}.bin`, bytes: 10, modified: OLD })
    const r = checkProject({
      ...p,
      docs: { ...p.docs, 'reconstruction/reconstruction.json': null },
      imageUuids: [],
      depthIndex: null,
      unreadable: ['project.json', 'depthmaps/index.json'],
    })
    expect(kinds(r)).toEqual(['unreadable'])
    expect(r.findings[0]).toMatchObject({ level: 'error', fix: null })
    expect(r.findings[0].paths).toEqual(['project.json', 'depthmaps/index.json', 'reconstruction/reconstruction.json'])
    expect(renderAll([r.findings[0].message])[0]).toMatch(
      /^3 files, project\.json among them, are there but could not be read/,
    )
    // Read again, the same folder offers the left-over keypoints of the photo gone.
    expect(kinds(checkProject(p))).toEqual(['orphanPhotoFiles'])
  })

  it('keeps depth planes while an earlier version’s run journal (runs/) is there', () => {
    const p = project()
    p.files.push({ path: `depthmaps/${B}.depth.bin`, bytes: 40, modified: OLD })
    expect(kinds(checkProject(p))).toEqual(['orphanDepth'])
    expect(kinds(checkProject({ ...p, journals: ['depth'] }))).toEqual([])
  })

  it('leaves the index without the maps a repair drops', () => {
    const index = { version: 1, mapsKey: 'k', maps: [{ uuid: A }, { uuid: B }] }
    expect(depthIndexWithout(index, [A])).toEqual({ version: 1, mapsKey: 'k', maps: [{ uuid: B }] })
  })
})

describe('checkRows', () => {
  it('puts every kind of left-over file in one row with one button, after what is missing', () => {
    const p = project()
    p.files = p.files.filter((f) => f.path !== `images/${B}` && f.path !== `depthmaps/${A}.nrm.bin`)
    p.files.push(
      { path: `keypoints/${GONE}.bin`, bytes: 30, modified: OLD },
      { path: 'products/gone.json.g0.data.bin', bytes: 50, modified: OLD },
      { path: `depthmaps/${B}.depth.bin`, bytes: 40, modified: OLD },
    )
    const rows = checkRows(checkProject(p))
    expect(rows.map((r) => [r.id, r.action])).toEqual([
      ['missingPhotos', null],
      ['depthIncomplete', 'takeOut'],
      ['unused', 'remove'],
    ])
    expect(rows[2].bytes).toBe(120)
    expect(rows[2].findings.flatMap((f) => f.paths)).toHaveLength(3)
    expect(renderAll([rows[2].message])[0]).toMatch(/^3 files are not used any more/)
  })

  it('has no rows for a healthy project', () => {
    expect(checkRows(checkProject(project()))).toEqual([])
  })
})
