// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// An in-memory File System Access directory for the unit tests: files hold bytes, a
// missing entry throws NotFoundError, and a file in `locked` is there but cannot be
// read, as when a sync client or another program holds it.
//
// `dir.disk` is shared by a whole tree and can be set at any time:
//   refuse(name)   called before each write, which fails with what it throws (a full disk)
//   onChange(root) called after each file made, written or removed: what `root.copy()`
//                  holds then is all that a tab leaves that dies at that moment

const missing = (name) => Object.assign(new Error(`no ${name}`), { name: 'NotFoundError' })
let clock = 1_700_000_000_000 // a file written later is newer, however fast the test

export function memoryDir(name = '', disk = {}) {
  const files = new Map() // name → Uint8Array
  const times = new Map() // name → when it was last written
  const dirs = new Map()
  const locked = new Set()
  const store = (n, bytes) => {
    files.set(n, bytes)
    times.set(n, ++clock)
  }
  const changed = () => disk.onChange?.(disk.root)
  const fileHandle = (n) => ({
    kind: 'file',
    name: n,
    async getFile() {
      if (!files.has(n)) throw missing(n)
      if (locked.has(n)) throw Object.assign(new Error('The file is locked'), { name: 'NotReadableError' })
      return new File([files.get(n)], n, { lastModified: times.get(n) })
    },
    async createWritable({ keepExistingData = false } = {}) {
      let staged = keepExistingData ? new Blob([files.get(n)]) : new Blob([])
      return {
        async seek() {},
        async write(chunk) {
          disk.refuse?.(n)
          staged = new Blob([staged, chunk])
        },
        async close() {
          store(n, new Uint8Array(await staged.arrayBuffer()))
          changed()
        },
        async abort() {},
      }
    },
  })
  const dir = {
    kind: 'directory',
    name,
    files,
    dirs,
    locked,
    disk,
    async getDirectoryHandle(n, opts) {
      if (!dirs.has(n)) {
        if (!opts?.create) throw missing(n)
        dirs.set(n, memoryDir(n, disk))
      }
      return dirs.get(n)
    },
    async getFileHandle(n, opts) {
      if (!files.has(n)) {
        if (!opts?.create) throw missing(n)
        store(n, new Uint8Array())
        changed()
      }
      return fileHandle(n)
    },
    async removeEntry(n) {
      if (!files.delete(n) && !dirs.delete(n)) throw missing(n)
      changed()
    },
    async *keys() {
      yield* [...dirs.keys(), ...files.keys()]
    },
    async *entries() {
      for (const [n, d] of [...dirs]) yield [n, d]
      for (const n of [...files.keys()]) yield [n, fileHandle(n)]
    },
    [Symbol.asyncIterator]() {
      return this.entries()
    },
    // For the tests: a file's content as text or JSON, and writing one directly.
    text: (n) => new TextDecoder().decode(files.get(n)),
    json: (n) => JSON.parse(new TextDecoder().decode(files.get(n))),
    put: (n, value) => store(n, new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))),
    // The tree as it is now, on a disk of its own.
    copy(itsDisk = {}) {
      const twin = memoryDir(name, itsDisk)
      for (const [n, bytes] of files) {
        twin.files.set(n, bytes)
        twin.times.set(n, times.get(n))
      }
      for (const [n, d] of dirs) twin.dirs.set(n, d.copy(itsDisk))
      return twin
    },
    times,
  }
  disk.root ??= dir
  return dir
}

/** The directory at `path` under `dir`, made as needed. */
export async function memoryPath(dir, path) {
  let d = dir
  for (const part of path.split('/')) d = await d.getDirectoryHandle(part, { create: true })
  return d
}

/** A `navigator` whose private storage is `root`. */
export const memoryNavigator = (root) => ({
  storage: {
    getDirectory: async () => root,
    estimate: async () => ({ quota: 1e12, usage: 0 }),
    persist: async () => true,
    persisted: async () => true,
  },
})
