// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as opfs from './opfs.js'
import { shouldArchivePath } from '../core/io/projectArchive.js'

// Small log segments, so a roll-over and the retention run on a few lines.
vi.mock('../core/projectLayout.js', async (importOriginal) => ({
  ...(await importOriginal()),
  LOG_SEGMENT_BYTES: 1000,
  LOG_KEEP_SEGMENTS: 3,
}))
import { getSubDir } from './opfs/base.js'

// A minimal in-memory File System Access backend that reproduces the behaviour
// this module's write queue exists for: Chromium stages a createWritable() in a
// sibling `<name>.crswap` file, so a SECOND writable on the same file collides on
// that name and throws. Reported from a folder-backed project (2026-08-18), where
// real-disk latency widens the window OPFS usually wins by luck.
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function makeFile(name) {
  return {
    name,
    data: '',
    open: 0,
    async getFile() {
      const { data } = this
      return {
        size: data.length,
        text: async () => data,
        arrayBuffer: async () => new TextEncoder().encode(data).buffer,
        slice: (start = 0) => ({ text: async () => data.slice(start) }),
      }
    },
    async createWritable(opts) {
      if (this.open > 0) {
        throw new Error("Failed to execute 'createWritable' on 'FileSystemHandle': " + 'Failed to create swap file.')
      }
      this.open++
      const handle = this
      let buf = opts?.keepExistingData ? this.data : ''
      let pos = 0
      return {
        async seek(p) {
          await tick()
          pos = p
        },
        async write(chunk) {
          await tick()
          buf = buf.slice(0, pos) + (typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk))
          pos = buf.length
        },
        async close() {
          await tick()
          handle.data = buf
          handle.open--
        },
      }
    },
  }
}

function makeDir(name) {
  const files = new Map()
  const dirs = new Map()
  return {
    name,
    files,
    dirs,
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
        files.set(n, makeFile(n))
      }
      return files.get(n)
    },
    // Chromium refuses a second removal of a file while the first is under way
    // (NoModificationAllowedError).
    removing: new Set(),
    async removeEntry(n) {
      if (this.removing.has(n)) {
        throw Object.assign(new Error('An attempt was made to modify an object where modifications are not allowed.'), {
          name: 'NoModificationAllowedError',
        })
      }
      this.removing.add(n)
      await tick()
      files.delete(n)
      dirs.delete(n)
      this.removing.delete(n)
    },
    async *keys() {
      yield* [...files.keys(), ...dirs.keys()]
    },
  }
}

let root
const projectDir = (id) => root.dirs.get('websfm').dirs.get('projects').dirs.get(id)
// The folders of format version 3 (core/projectLayout.js).
const dataDir = (id) => projectDir(id).dirs.get('data')
const internalDir = (id) => projectDir(id).dirs.get('internal')

beforeEach(() => {
  root = makeDir('')
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
})

describe('write serialization', () => {
  it('survives concurrent writes to the same file', async () => {
    // Without the queue this rejects with "Failed to create swap file" — the
    // production symptom, reached from usePosesStore.save racing itself during
    // an EXIF-GPS sync.
    await Promise.all([
      opfs.savePoses('p1', { crs: 'EPSG:4326', poses: [1] }),
      opfs.savePoses('p1', { crs: 'EPSG:4326', poses: [1, 2] }),
      opfs.savePoses('p1', { crs: 'EPSG:4326', poses: [1, 2, 3] }),
    ])
    const written = JSON.parse(dataDir('p1').files.get('poses.json').data)
    // Last writer wins, and the file is complete JSON rather than interleaved.
    expect(written.poses).toEqual([1, 2, 3])
  })

  it('keeps a failed write from cancelling the ones queued behind it', async () => {
    await opfs.savePoses('p2', { poses: [] })
    const fh = dataDir('p2').files.get('poses.json')
    const realCreate = fh.createWritable.bind(fh)
    let first = true
    fh.createWritable = async function (opts) {
      if (first) {
        first = false
        throw new Error('disk full')
      }
      return realCreate(opts)
    }

    const results = await Promise.allSettled([
      opfs.savePoses('p2', { poses: ['doomed'] }),
      opfs.savePoses('p2', { poses: ['survivor'] }),
    ])
    expect(results[0].status).toBe('rejected')
    expect(results[1].status).toBe('fulfilled')
    expect(JSON.parse(fh.data).poses).toEqual(['survivor'])
  })

  it('says storage is full when a write exceeds the quota, and passes other errors through', async () => {
    await opfs.savePoses('p3', { poses: [] })
    const fh = dataDir('p3').files.get('poses.json')
    const fail = (name, message) => {
      fh.createWritable = async () => {
        throw Object.assign(new Error(message), { name })
      }
    }
    fail(
      'QuotaExceededError',
      'The operation failed because it would cause the application to exceed its storage quota.',
    )
    const err = await opfs.savePoses('p3', { poses: [1] }).catch((e) => e)
    expect(opfs.isStorageFull(err)).toBe(true)
    expect(err.message).toMatch(
      /^Storage is full: the browser or the disk refused to save project data\. Free space .*\(poses\.json\)$/,
    )
    expect(err.cause.message).toMatch(/storage quota/)
    fail('NotAllowedError', 'denied')
    const other = await opfs.savePoses('p3', { poses: [2] }).catch((e) => e)
    expect(opfs.isStorageFull(other)).toBe(false)
    expect(other.message).toBe('denied')
    // A quota hit part-way through a write: Chromium says AbortError "Failed to write
    // data to data pipe", while the estimate still shows space.
    navigator.storage.estimate = async () => ({ usage: 1e6, quota: 100e9 })
    fail('AbortError', 'Failed to write data to data pipe')
    expect(opfs.isStorageFull(await opfs.savePoses('p3', { poses: [3] }).catch((e) => e))).toBe(true)
    // Any other aborted write passes through, unless the space left is below the write.
    fail('AbortError', 'The user aborted a request.')
    const aborted = await opfs.savePoses('p3', { poses: [4] }).catch((e) => e)
    expect(opfs.isStorageFull(aborted)).toBe(false)
    expect(aborted.message).toBe('The user aborted a request.')
    navigator.storage.estimate = async () => ({ usage: 99.5e6, quota: 100e6 })
    expect(opfs.isStorageFull(await opfs.savePoses('p3', { poses: [5] }).catch((e) => e))).toBe(true)
  })

  it('does not serialize unrelated files', async () => {
    await Promise.all([opfs.savePoses('p3', { poses: [1] }), opfs.saveGcps('p3', [{ id: 'g1' }])])
    expect(JSON.parse(dataDir('p3').files.get('poses.json').data).poses).toEqual([1])
    expect(JSON.parse(dataDir('p3').files.get('gcps.json').data)).toEqual([{ id: 'g1' }])
  })

  it('appends without losing a concurrent entry', async () => {
    // The offset is read inside the lock: reading it outside would give both
    // appends the same start and one would overwrite the other.
    await Promise.all([opfs.appendLog('p4', [{ m: 'a' }]), opfs.appendLog('p4', [{ m: 'b' }])])
    const lines = internalDir('p4').files.get('log.ndjson').data.trim().split('\n')
    expect(lines.map((l) => JSON.parse(l).m).sort()).toEqual(['a', 'b'])
  })

  it('reads only the requested tail of a large log', async () => {
    const entries = Array.from({ length: 3000 }, (_, i) => ({ i, m: 'x'.repeat(40) }))
    await opfs.appendLog('p5', entries)
    const tail = await opfs.readLogTail('p5', 25)
    expect(tail).toHaveLength(25)
    expect(tail[0].i).toBe(2975)
    expect(tail[24].i).toBe(2999)
  })

  it('rolls the log into segments: an append copies one at most, every line reads back in order', async () => {
    const line = (i) => ({ i, m: 'x'.repeat(80) }) // ~100 bytes a line, 10 to a segment
    for (let i = 0; i < 25; i++) await opfs.appendLog('p6', [line(i)])
    const names = () => [...internalDir('p6').files.keys()].sort()
    expect(names()).toEqual(['log-0001.ndjson', 'log-0002.ndjson', 'log.ndjson'])
    for (const name of names()) expect(internalDir('p6').files.get(name).data.length).toBeLessThan(1200)
    expect((await opfs.readLog('p6')).map((e) => e.i)).toEqual([...Array(25).keys()])
    // The tail reads back into the segments before when the newest holds too few.
    expect((await opfs.readLogTail('p6', 12)).map((e) => e.i)).toEqual([...Array(12).keys()].map((k) => k + 13))
    // Two appends at once still lose nothing across a roll-over.
    await Promise.all([opfs.appendLog('p6', [line(25)]), opfs.appendLog('p6', [line(26)])])
    expect((await opfs.readLog('p6')).map((e) => e.i).sort((a, b) => a - b)).toEqual([...Array(27).keys()])
  })

  it('keeps the newest segments only, and a truncate or delete takes them all', async () => {
    for (let i = 0; i < 80; i++) await opfs.appendLog('p8', [{ i, m: 'x'.repeat(80) }])
    const segments = [...internalDir('p8').files.keys()].filter((n) => n !== 'log.ndjson').sort()
    expect(segments).toHaveLength(3)
    expect(segments.at(-1)).toBe('log-0007.ndjson')
    const kept = (await opfs.readLog('p8')).map((e) => e.i)
    expect(kept.at(-1)).toBe(79)
    expect(kept[0]).toBeGreaterThan(0) // the oldest went
    await opfs.truncateLog('p8')
    expect([...internalDir('p8').files.keys()]).toEqual(['log.ndjson'])
    expect(await opfs.readLog('p8')).toEqual([])
    await opfs.appendLog('p8', [{ i: 0 }])
    await opfs.deleteLog('p8')
    expect([...internalDir('p8').files.keys()]).toEqual([])
    // Neither the log nor its segments go into a project file.
    expect(shouldArchivePath('internal/log-0007.ndjson')).toBe(false)
    expect(shouldArchivePath('internal/log.ndjson')).toBe(false)
    expect(shouldArchivePath('internal/dialogs.json')).toBe(true)
  })

  it('survives two overlapping removals of the same files', async () => {
    // Gradual selection retires the depth maps: each image's preview delete and the
    // sweep of all planes removed the same files at once (2026-11-02).
    const plane = new Uint8Array(4).buffer
    await opfs.saveDepthPlane('p7', 'u1', { depth: plane, cost: plane, rgb: plane })
    await Promise.all([opfs.deleteDepth('p7', 'u1'), opfs.deleteDepthPlanes('p7')])
    expect([...projectDir('p7').dirs.get('depthmaps').files.keys()]).toEqual([])
  })

  it('round-trips and deletes project workflows', async () => {
    const data = {
      workflows: [{ id: 'w1', name: 'Survey recipe', blocks: [] }],
      activeId: 'w1',
      runs: [],
    }

    await opfs.saveWorkflows('p6', data)
    expect(await opfs.loadWorkflows('p6')).toEqual(data)

    await opfs.deleteWorkflows('p6')
    expect(await opfs.loadWorkflows('p6')).toBeNull()
  })
})

// The .websfm save archives each binary document under the lock its saves hold.
describe('a document there but unreadable', () => {
  const told = []
  beforeEach(() => {
    told.length = 0
    opfs.onUnreadableDocument((x) => told.push(x))
  })

  it('reads a missing document as none, and says nothing', async () => {
    await opfs.saveGcps('m0', { gcps: [] })
    expect(await opfs.loadSensors('m0')).toBeNull()
    expect(told).toEqual([])
  })

  it('sets a corrupt document aside before the project goes on without it', async () => {
    await opfs.saveSensors('m1', { sensors: [{ id: 's', focal: 35 }] })
    const fh = dataDir('m1').files.get('sensors.json')
    fh.data = '{"sensors": [{"id": "s", "foc' // a write cut short
    expect(await opfs.loadSensors('m1')).toBeNull()
    expect(told).toHaveLength(1)
    expect(told[0]).toMatchObject({ name: 'data/sensors.json', keptAs: 'sensors.unreadable.json' })
    expect(dataDir('m1').files.get('sensors.unreadable.json').data).toBe(fh.data)
    // Its bytes are safe, so a save may go ahead.
    await opfs.saveSensors('m1', { sensors: [] })
    expect(dataDir('m1').files.get('sensors.unreadable.json').data).toContain('"foc')
  })

  it('holds a document whose bytes cannot be read: no save over it until it reads again', async () => {
    await opfs.saveSensors('m2', { sensors: [{ id: 's', focal: 35 }] })
    const fh = dataDir('m2').files.get('sensors.json')
    const realGetFile = fh.getFile.bind(fh)
    fh.getFile = async () => {
      throw Object.assign(new Error('The file is locked'), { name: 'NotReadableError' })
    }
    expect(await opfs.loadSensors('m2')).toBeNull()
    expect(told[0]).toMatchObject({ name: 'data/sensors.json', keptAs: null })
    await expect(opfs.saveSensors('m2', { sensors: [] })).rejects.toThrow(/could not be read when the project opened/)
    await expect(opfs.deleteSensors('m2')).rejects.toThrow(/could not be read/)
    // The sync client lets go: the next open reads it, and saves work again.
    fh.getFile = realGetFile
    expect((await opfs.loadSensors('m2')).sensors[0].focal).toBe(35)
    await opfs.saveSensors('m2', { sensors: [] })
    expect(JSON.parse(fh.data).sensors).toEqual([])
  })
})

describe('octree temporary files', () => {
  // Web Locks as the browser grants them: one holder per name, `ifAvailable` refused
  // while it is held.
  function fakeLocks() {
    const held = new Set()
    return {
      async request(name, opts, work) {
        if (typeof opts === 'function') [work, opts] = [opts, {}]
        if (held.has(name)) {
          if (opts.ifAvailable) return work(null)
          throw new Error('fake locks: a waiting request is not modelled')
        }
        held.add(name)
        try {
          return await work({ name })
        } finally {
          held.delete(name)
        }
      },
    }
  }

  it("removes the folders of builds no tab runs, and leaves another tab's alone", async () => {
    const { holdLock } = await import('./heldLock.js')
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => root }, locks: fakeLocks() })
    await opfs.saveGcps('t1', { gcps: [] }) // makes the project
    const tmp = await (await root.getDirectoryHandle('websfm')).getDirectoryHandle('tmp', { create: true })
    for (const n of ['build-a1', 'edit-b2', 'lod-c3']) await tmp.getDirectoryHandle(n, { create: true })
    // Another tab builds b2 (holds its lock); a1 and c3 were left by a tab that closed.
    const release = holdLock(opfs.lodBuildLock('b2'))
    await tick()
    await opfs.pruneLodFiles('t1', new Set())
    expect([...tmp.dirs.keys()]).toEqual(['edit-b2'])
    release()
    await tick()
    await opfs.pruneLodFiles('t1', new Set())
    expect([...tmp.dirs.keys()]).toEqual([])
  })
})

describe('match files of the old layout', () => {
  it('counts the per-pair files of a format-1 project, not the packed document', async () => {
    const dir = await getSubDir('old', 'matches')
    for (const name of ['a--b.json', 'a--c.json', 'matches.json', 'matches.json.0f3a.counts.bin']) {
      await dir.getFileHandle(name, { create: true })
    }
    expect(await opfs.countLegacyPairFiles('old')).toBe(2)
    expect(await opfs.countLegacyPairFiles('new')).toBe(0)
  })
})

describe('binary documents as one unit', () => {
  it("names each document by its metadata path and its saves' lock", () => {
    expect(opfs.binaryDocumentLockKey('p', 'reconstruction.json')).toBe('reconstruction:p')
    expect(opfs.binaryDocumentLockKey('p', 'reconstruction/reconstruction.json')).toBe('reconstruction:p')
    expect(opfs.binaryDocumentLockKey('p', 'matches/matches.json')).toBe('matches:p')
    expect(opfs.binaryDocumentLockKey('p', 'products/ortho.json')).toBe('product:p:ortho')
    expect(opfs.binaryDocumentLockKey('p', 'project.json')).toBeNull()
    expect(opfs.binaryDocumentLockKey('p', 'depthmaps/index.json')).toBeNull()
  })

  it('maps a generation file to its document, and nothing else', () => {
    expect(opfs.binaryDocumentOf('reconstruction.json.0f3a.cloud.1.pos.bin')).toBe('reconstruction.json')
    expect(opfs.binaryDocumentOf('reconstruction/reconstruction.json.0f3a.cloud.1.pos.bin')).toBe(
      'reconstruction/reconstruction.json',
    )
    expect(opfs.binaryDocumentOf('matches/matches.json.0f3a.matches.bin')).toBe('matches/matches.json')
    expect(opfs.binaryDocumentOf('products/dem.json.0f3a.data.bin')).toBe('products/dem.json')
    expect(opfs.binaryDocumentOf('products/dem_data.bin')).toBeNull()
    expect(opfs.binaryDocumentOf('depthmaps/abc.depth.bin')).toBeNull()
    expect(opfs.binaryDocumentOf('reconstruction.json')).toBeNull()
  })
})

describe('tree walks during writes', () => {
  const file = (size) => ({ kind: 'file', getFile: async () => ({ size }) })
  const gone = {
    kind: 'file',
    getFile: async () => {
      throw Object.assign(new Error('A requested file or directory could not be found'), { name: 'NotFoundError' })
    },
  }
  const dir = (entries) => ({
    kind: 'directory',
    async *[Symbol.asyncIterator]() {
      yield* Object.entries(entries)
    },
  })

  it("leaves out a write's swap file and a file removed while it walks", async () => {
    const tree = dir({
      'project.json': file(10),
      'log.ndjson.crswap': file(5),
      'removed.bin': gone,
      'images': dir({ 'a.jpg': file(100), 'a.jpg.crswap': file(40) }),
    })
    expect(await opfs.measureTree(tree)).toEqual({ files: 2, bytes: 110 })
    expect(await opfs.measureTree(tree, { skip: (p) => p === 'project.json' })).toEqual({ files: 1, bytes: 100 })
  })
})

describe('moving a file (base.js moveFile)', () => {
  // A handle whose move takes only (directory, name), as Safari's does: one argument is
  // "Not enough arguments".
  const safariMove = (parent, handle) => {
    handle.move = async function (dir, newName) {
      if (arguments.length < 2) throw new TypeError('Not enough arguments')
      parent.files.delete(handle.name)
      handle.name = newName
      dir.files.set(newName, handle)
    }
  }
  const stagePlane = async () => {
    await opfs.saveStagedDepthPlane('p1', 'u1', { depth: new Uint8Array([1, 2, 3, 4]).buffer }, 'g')
    return await getSubDir('p1', 'depthmaps')
  }

  it('promotes a staged depth plane where move takes a directory and a name', async () => {
    const dir = await stagePlane()
    safariMove(dir, dir.files.get('u1.g.depth.bin'))
    await opfs.promoteStagedDepthPlanes('p1', ['u1'], 'g')
    expect(dir.files.has('u1.g.depth.bin')).toBe(false)
    expect(dir.files.get('u1.depth.bin')?.data.length).toBe(4)
  })

  it('copies where the browser has no move, or refuses it', async () => {
    let dir = await stagePlane()
    await opfs.promoteStagedDepthPlanes('p1', ['u1'], 'g')
    expect([dir.files.has('u1.g.depth.bin'), dir.files.get('u1.depth.bin')?.data.length]).toEqual([false, 4])
    dir = await stagePlane()
    dir.files.get('u1.g.depth.bin').move = async () => {
      throw Object.assign(new Error('not supported'), { name: 'NotSupportedError' })
    }
    await opfs.promoteStagedDepthPlanes('p1', ['u1'], 'g')
    expect([dir.files.has('u1.g.depth.bin'), dir.files.get('u1.depth.bin')?.data.length]).toEqual([false, 4])
  })
})
