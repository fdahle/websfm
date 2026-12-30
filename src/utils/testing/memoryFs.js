// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// An in-memory File System Access directory for the unit tests: files hold bytes, a
// missing entry throws NotFoundError, and a file in `locked` is there but cannot be
// read, as when a sync client or another program holds it.

const missing = (name) => Object.assign(new Error(`no ${name}`), { name: 'NotFoundError' })

export function memoryDir(name = '') {
  const files = new Map() // name → Uint8Array
  const dirs = new Map()
  const locked = new Set()
  const fileHandle = (n) => ({
    kind: 'file',
    name: n,
    async getFile() {
      if (!files.has(n)) throw missing(n)
      if (locked.has(n)) throw Object.assign(new Error('The file is locked'), { name: 'NotReadableError' })
      return new File([files.get(n)], n)
    },
    async createWritable({ keepExistingData = false } = {}) {
      let staged = keepExistingData ? new Blob([files.get(n)]) : new Blob([])
      return {
        async seek() {},
        async write(chunk) {
          staged = new Blob([staged, chunk])
        },
        async close() {
          files.set(n, new Uint8Array(await staged.arrayBuffer()))
        },
        async abort() {},
      }
    },
  })
  return {
    kind: 'directory',
    name,
    files,
    dirs,
    locked,
    async getDirectoryHandle(n, opts) {
      if (!dirs.has(n)) {
        if (!opts?.create) throw missing(n)
        dirs.set(n, memoryDir(n))
      }
      return dirs.get(n)
    },
    async getFileHandle(n, opts) {
      if (!files.has(n)) {
        if (!opts?.create) throw missing(n)
        files.set(n, new Uint8Array())
      }
      return fileHandle(n)
    },
    async removeEntry(n) {
      if (!files.delete(n) && !dirs.delete(n)) throw missing(n)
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
    put: (n, value) =>
      files.set(n, new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))),
  }
}

/** The directory at `path` under `dir`, made as needed. */
export async function memoryPath(dir, path) {
  let d = dir
  for (const part of path.split('/')) d = await d.getDirectoryHandle(part, { create: true })
  return d
}
