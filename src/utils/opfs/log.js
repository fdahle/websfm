// The developer console's persisted log.
import { trackPersistence, ignoreMissing } from '../persistence.js'
import { getProjectDir, writeBin, writeFileIn } from './base.js'
import {
  INTERNAL_DIR,
  LOG_NAME,
  LOG_SEGMENT_BYTES,
  LOG_KEEP_SEGMENTS,
  logSegmentName,
  logSegmentNumber,
} from '../../core/projectLayout.js'

// internal/log.ndjson (core/projectLayout.js). A project saved before format version 3
// has it at its top: the first use in a page moves it (FileSystemHandle.move, else a
// copy), and until that has run the old one is read.
const adopted = new Set()
async function logDir(projectId, create = false) {
  const root = await getProjectDir(projectId, create)
  if (!adopted.has(projectId)) {
    adopted.add(projectId)
    try {
      const old = await root.getFileHandle(LOG_NAME)
      const dir = await root.getDirectoryHandle(INTERNAL_DIR, { create: true })
      let present = true
      try {
        await dir.getFileHandle(LOG_NAME)
      } catch {
        present = false
      }
      if (!present) {
        if (typeof old.move === 'function') await old.move(dir)
        else {
          await writeBin(dir, LOG_NAME, await (await old.getFile()).arrayBuffer())
          await root.removeEntry(LOG_NAME)
        }
      }
    } catch {
      // No old log, or it could not be moved: the log starts afresh in internal/.
    }
  }
  return root.getDirectoryHandle(INTERNAL_DIR, { create })
}

// ── Dev console log ──────────────────────────────────────────────────────────────
// Append-only NDJSON (`internal/log.ndjson`): one { id, time, level, message, source }
// object per line. The console keeps only a bounded live *tail* in memory (SfM runs are
// verbose — thousands of lines); the files are the full record, so scroll-back and TXT
// export read from them rather than memory.
//
// In segments (core/projectLayout.js): the browser appends by copying the whole file, so
// once log.ndjson holds LOG_SEGMENT_BYTES it moves aside as the next log-NNNN.ndjson and a
// fresh one starts; the oldest past LOG_KEEP_SEGMENTS are removed. A version that knows
// only log.ndjson reads and appends to the newest segment.
//
// Every operation on one project's log runs in turn (size, move and write belong
// together); useLogStore keeps at most one append in flight besides.

const chains = new Map()
function inTurn(projectId, fn) {
  const key = String(projectId)
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn)
  const tail = run.then(
    () => {},
    () => {},
  )
  chains.set(key, tail)
  tail.then(() => chains.get(key) === tail && chains.delete(key))
  return run
}

async function segmentNumbers(dir) {
  const out = []
  for await (const name of dir.keys()) {
    const n = logSegmentNumber(name)
    if (n != null) out.push(n)
  }
  return out.sort((a, b) => a - b)
}

async function sizeOf(dir, name) {
  try {
    return (await (await dir.getFileHandle(name)).getFile()).size
  } catch {
    return 0
  }
}

// log.ndjson → the next segment (a rename where the browser has one, else a copy, which
// the fresh write after it truncates), then the oldest past the limit removed.
async function rollOver(dir) {
  const numbers = await segmentNumbers(dir)
  const next = (numbers.at(-1) ?? 0) + 1
  const fh = await dir.getFileHandle(LOG_NAME)
  let moved = false
  if (typeof fh.move === 'function') {
    try {
      await fh.move(logSegmentName(next))
      moved = true
    } catch {
      // Not on this storage: copied below.
    }
  }
  if (!moved) await writeBin(dir, logSegmentName(next), await (await fh.getFile()).arrayBuffer())
  for (const n of [...numbers, next].slice(0, -LOG_KEEP_SEGMENTS)) {
    await dir.removeEntry(logSegmentName(n)).catch(() => {})
  }
}

export async function appendLog(projectId, entries) {
  return trackPersistence('appendLog:' + String(projectId), () =>
    inTurn(projectId, async () => {
      if (!entries || entries.length === 0) return
      const dir = await logDir(projectId, true)
      const text = entries.map((e) => JSON.stringify(e)).join('\n') + '\n'
      const size = await sizeOf(dir, LOG_NAME)
      if (size >= LOG_SEGMENT_BYTES) await rollOver(dir)
      // After a roll-over the file is written afresh: nothing of the old one is copied.
      await writeFileIn(dir, LOG_NAME, text, { append: size > 0 && size < LOG_SEGMENT_BYTES })
    }),
  )
}

const parseLines = (text, out = []) => {
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      out.push(JSON.parse(line))
    } catch (error) {
      ignoreMissing(error)
    }
  }
  return out
}

// The log's files, oldest first: the moved-aside segments, then log.ndjson. Null when
// there is none.
async function logFiles(dir) {
  const files = []
  for (const n of await segmentNumbers(dir)) {
    try {
      files.push(await (await dir.getFileHandle(logSegmentName(n))).getFile())
    } catch {
      // Removed meanwhile (the oldest, by a roll-over): read the rest.
    }
  }
  try {
    files.push(await (await dir.getFileHandle(LOG_NAME)).getFile())
  } catch (error) {
    if (!files.length) throw error
  }
  return files
}

export async function readLog(projectId) {
  try {
    const dir = await logDir(projectId)
    const out = []
    for (const file of await logFiles(dir)) parseLines(await file.text(), out)
    return out
  } catch {
    return null
  }
}

// The last `limit` entries of one file, read from its end.
async function fileTail(file, limit) {
  if (!file.size || limit <= 0) return []
  let bytes = Math.min(file.size, Math.max(64 * 1024, limit * 256))
  while (true) {
    const start = file.size - bytes
    const lines = (await file.slice(start).text()).split('\n')
    if (start > 0) lines.shift()
    const out = parseLines(lines.join('\n'))
    if (out.length >= limit || start === 0) return out.slice(-limit)
    bytes = Math.min(file.size, bytes * 2)
  }
}

// Read only the live console window from the end of the log, into the segments before
// when the newest holds fewer lines. Export/scroll-back still use readLog(), which
// deliberately returns everything.
export async function readLogTail(projectId, limit) {
  try {
    const dir = await logDir(projectId)
    const files = await logFiles(dir)
    if (limit <= 0) return []
    let out = []
    for (let k = files.length - 1; k >= 0 && out.length < limit; k--) {
      out = [...(await fileTail(files[k], limit - out.length)), ...out]
    }
    return out.slice(-limit)
  } catch {
    return null
  }
}

async function removeSegments(dir) {
  for (const n of await segmentNumbers(dir)) await dir.removeEntry(logSegmentName(n)).catch(() => {})
}

export async function truncateLog(projectId) {
  return trackPersistence('truncateLog:' + String(projectId), () =>
    inTurn(projectId, async () => {
      try {
        const dir = await logDir(projectId, true)
        await removeSegments(dir)
        await writeFileIn(dir, LOG_NAME, null) // no keepExistingData ⇒ truncates
      } catch (error) {
        ignoreMissing(error)
      }
    }),
  )
}

export async function deleteLog(projectId) {
  return trackPersistence('deleteLog:' + String(projectId), () =>
    inTurn(projectId, async () => {
      try {
        const dir = await logDir(projectId)
        await removeSegments(dir)
        await dir.removeEntry(LOG_NAME)
      } catch (error) {
        ignoreMissing(error)
      }
    }),
  )
}
