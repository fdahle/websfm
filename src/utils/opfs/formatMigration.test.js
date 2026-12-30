// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach } from 'vitest'
import { migrateProjectFormat } from './formatMigration.js'
import { clearProjectRoot, setProjectRoot } from './base.js'
import { shouldArchivePath } from '../../core/io/projectArchive.js'

// An in-memory project folder. `failAfter` makes the (n+1)-th write throw, which is a
// tab that died in the middle of a migration.
let writes = 0
let failAfter = Infinity

function makeDir(name) {
  const files = new Map()
  const dirs = new Map()
  return {
    name,
    files,
    dirs,
    async *keys() {
      yield* dirs.keys()
      yield* files.keys()
    },
    async getDirectoryHandle(n, opts) {
      if (!dirs.has(n)) {
        if (!opts?.create) throw Object.assign(new Error(`no dir ${n}`), { name: 'NotFoundError' })
        dirs.set(n, makeDir(n))
      }
      return dirs.get(n)
    },
    async getFileHandle(n, opts) {
      if (!files.has(n)) {
        if (!opts?.create) throw Object.assign(new Error(`no file ${n}`), { name: 'NotFoundError' })
        files.set(n, { data: '' })
      }
      const entry = files.get(n)
      return {
        async getFile() {
          if (entry.unreadable) throw Object.assign(new Error('The file is locked'), { name: 'NotReadableError' })
          return {
            size: entry.data.length,
            text: async () => entry.data,
            arrayBuffer: async () => new TextEncoder().encode(entry.data).buffer,
          }
        },
        async createWritable() {
          let buf = ''
          return {
            async write(chunk) {
              buf += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
            },
            async close() {
              if (writes++ >= failAfter) throw new Error('tab killed')
              entry.data = buf
            },
            async abort() {},
          }
        },
      }
    },
    async removeEntry(n) {
      if (!files.delete(n) && !dirs.delete(n)) throw Object.assign(new Error(`no ${n}`), { name: 'NotFoundError' })
    },
  }
}

const put = (dir, name, doc) => dir.files.set(name, { data: JSON.stringify(doc) })
const get = (dir, name) => (dir.files.has(name) ? JSON.parse(dir.files.get(name).data) : undefined)

// Version 1 → 2: rename a GCP field, tag every product, drop one product, add a document.
const steps = [
  {
    from: 1,
    note: 'test migration',
    documents: ['gcps.json', 'products/*.json', 'notes.json'],
    migrate(docs) {
      const g = docs['gcps.json']
      docs['gcps.json'] = { ...g, gcps: g.gcps.map(({ xyz, ...p }) => ({ ...p, coordinates: xyz })) }
      for (const path of Object.keys(docs)) {
        if (path.startsWith('products/') && docs[path]) docs[path] = { ...docs[path], kind: 'dem' }
      }
      docs['products/old.json'] = null
      docs['notes.json'] = { created: true }
      return docs
    },
  },
]

function makeProject() {
  const root = makeDir('p1')
  put(root, 'project.json', { name: 'P', images: [] })
  put(root, 'gcps.json', { gcps: [{ id: 'a', xyz: [1, 2, 3] }] })
  put(root, 'poses.json', { poses: [7] })
  const products = makeDir('products')
  root.dirs.set('products', products)
  put(products, 'dem.json', { width: 4 })
  put(products, 'old.json', { width: 2 })
  products.files.set('dem.json.g1.data.bin', { data: 'binary' })
  return root
}

// Every document's content, by path: what a finished migration leaves.
function snapshot(dir, prefix = '') {
  const out = {}
  for (const [n, f] of dir.files) out[prefix + n] = f.data
  for (const [n, d] of dir.dirs) Object.assign(out, snapshot(d, `${prefix}${n}/`))
  return out
}

async function openProject(root) {
  return migrateProjectFormat('p1', JSON.parse(root.files.get('project.json').data), { steps, to: 2 })
}

beforeEach(() => {
  writes = 0
  failAfter = Infinity
})

describe('migrateProjectFormat', () => {
  it('migrates past a corrupt document only once its bytes are set aside, and says so', async () => {
    const root = makeProject()
    root.dirs.get('products').files.set('dem.json', { data: '{"width": 4, "he' })
    setProjectRoot('p1', root)
    try {
      const { notes } = await openProject(root)
      expect(notes).toContain('products/dem.json could not be read; it is kept as products/dem.unreadable.json')
      expect(root.dirs.get('products').files.get('dem.unreadable.json').data).toBe('{"width": 4, "he')
      expect(get(root, 'project.json').formatVersion).toBe(2)
    } finally {
      clearProjectRoot('p1')
    }
  })

  it('migrates nothing while a document cannot be read at all', async () => {
    const root = makeProject()
    root.files.get('gcps.json').unreadable = true
    setProjectRoot('p1', root)
    try {
      await expect(openProject(root)).rejects.toThrow(/gcps\.json could not be read/)
      expect(get(root, 'project.json').formatVersion).toBeUndefined()
      root.files.get('gcps.json').unreadable = false
      const { data } = await openProject(root)
      expect(data.formatVersion).toBe(2)
      expect(get(root, 'gcps.json').gcps[0].coordinates).toEqual([1, 2, 3])
    } finally {
      clearProjectRoot('p1')
    }
  })

  it('migrates the documents, keeps a copy of each and writes the version last', async () => {
    const root = makeProject()
    setProjectRoot('p1', root)
    try {
      const { data, notes } = await openProject(root)
      expect(data).toEqual({ name: 'P', images: [], formatVersion: 2 })
      expect(notes).toEqual(['format 1 → 2: test migration'])
      expect(get(root, 'project.json').formatVersion).toBe(2)
      expect(get(root, 'gcps.json').gcps[0]).toEqual({ id: 'a', coordinates: [1, 2, 3] })
      expect(get(root, 'notes.json')).toEqual({ created: true })
      const products = root.dirs.get('products')
      expect(get(products, 'dem.json')).toEqual({ width: 4, kind: 'dem' })
      expect(products.files.has('old.json')).toBe(false)
      expect(products.files.get('dem.json.g1.data.bin').data).toBe('binary') // binaries untouched
      // The copies undo it by hand, in internal/backups/ with the folders of the
      // documents; the list is gone once the migration finished.
      const internal = root.dirs.get('internal')
      const backups = internal.dirs.get('backups')
      expect(get(backups, 'gcps.json.v1.bak')).toEqual({ gcps: [{ id: 'a', xyz: [1, 2, 3] }] })
      expect(get(backups, 'project.json.v1.bak')).toEqual({ name: 'P', images: [] })
      expect(get(backups.dirs.get('products'), 'old.json.v1.bak')).toEqual({ width: 2 })
      expect([...root.files.keys()].filter((n) => n.endsWith('.bak'))).toEqual([])
      expect(internal.files.has('format-migration.json')).toBe(false)
      expect(root.files.has('format-migration.json')).toBe(false)
      expect(backups.files.has('notes.json.v1.bak')).toBe(false) // it did not exist before
      expect(backups.files.has('poses.json.v1.bak')).toBe(false) // not named by any step
    } finally {
      clearProjectRoot('p1')
    }
  })

  it('does nothing to a project in this version', async () => {
    const root = makeProject()
    setProjectRoot('p1', root)
    try {
      const before = snapshot(root)
      const data = { name: 'P', formatVersion: 2 }
      expect(await migrateProjectFormat('p1', data, { steps, to: 2 })).toEqual({ data, notes: [] })
      expect(snapshot(root)).toEqual(before)
    } finally {
      clearProjectRoot('p1')
    }
  })

  it('ends where an uninterrupted run ends, whichever write the tab died at', async () => {
    const clean = makeProject()
    setProjectRoot('p1', clean)
    await openProject(clean)
    const expected = snapshot(clean)
    const total = writes
    expect(total).toBeGreaterThan(5)
    for (let k = 0; k < total; k++) {
      const root = makeProject()
      setProjectRoot('p1', root)
      writes = 0
      failAfter = k
      await expect(openProject(root)).rejects.toThrow('tab killed')
      // The next open reads project.json again: still version 1 until the last write.
      expect(get(root, 'project.json').formatVersion).toBeUndefined()
      writes = 0
      failAfter = Infinity
      await openProject(root)
      expect(snapshot(root), `killed after ${k} writes`).toEqual(expected)
    }
    clearProjectRoot('p1')
  })

  it("continues an older version's interrupted run from the copies it left beside the documents", async () => {
    const root = makeProject()
    setProjectRoot('p1', root)
    try {
      // The older run had copied gcps.json, then rewritten it, then died.
      put(root, 'format-migration.json', {
        from: 1,
        to: 2,
        present: ['project.json', 'gcps.json', 'products/dem.json', 'products/old.json'],
      })
      put(root, 'gcps.json.v1.bak', { gcps: [{ id: 'a', xyz: [1, 2, 3] }] })
      put(root, 'gcps.json', { gcps: [{ id: 'a', coordinates: [1, 2, 3] }] })
      await openProject(root)
      // Migrated once, from the copy, not twice.
      expect(get(root, 'gcps.json').gcps[0]).toEqual({ id: 'a', coordinates: [1, 2, 3] })
      expect(root.files.has('format-migration.json')).toBe(false)
    } finally {
      clearProjectRoot('p1')
    }
  })

  it('refuses a version it has no step from', async () => {
    const root = makeProject()
    setProjectRoot('p1', root)
    try {
      await expect(migrateProjectFormat('p1', { formatVersion: 1 }, { steps: [], to: 2 })).rejects.toThrow(
        /no format migration from version 1/,
      )
      expect(root.files.has('format-migration.json')).toBe(false)
    } finally {
      clearProjectRoot('p1')
    }
  })
})

describe('archives', () => {
  it('leave out what a migration kept', () => {
    expect(shouldArchivePath('gcps.json.v1.bak')).toBe(false)
    expect(shouldArchivePath('products/dem.json.v12.bak')).toBe(false)
    expect(shouldArchivePath('format-migration.json')).toBe(false)
    expect(shouldArchivePath('gcps.json')).toBe(true)
    expect(shouldArchivePath('images/v1.bak.jpg')).toBe(true)
  })
})
