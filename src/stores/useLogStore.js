// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { defineStore } from 'pinia'
import { useLog } from '../composables/useLog.js'
import * as opfs from '../utils/opfs.js'
import { registerProjectStore } from './projectStores.js'
import { quietTimer } from '../utils/quietTimer.js'
import { useProjectsStore } from './useProjectsStore.js'

// Project-scoped persistence for the dev console.
//
// The console entries live in the useLog() singleton (shared by every logging
// call). This store gives them a per-project lifecycle and, crucially, streams
// *every* line to an append-only OPFS file (`log.ndjson`) so the record is
// complete even though the in-memory display window is capped (MAX_BUFFER). That
// file is the source of truth: scroll-back loads older chunks from it, and TXT
// export reads all of it. So:
//   a) opening a different project starts from that project's own console,
//   b) reopening a project restores the tail it had when you left, and
//   c) no line is ever lost to the buffer cap — only shifted out of view.
export const useLogStore = registerProjectStore(
  defineStore('log', () => {
    const { entries, log, onLog, takePending, MAX_BUFFER } = useLog()
    const projects = useProjectsStore()

    const isPersisting = () => projects.isPersisting

    // Debounced, single-flight appender. Logging bursts (hundreds of lines during
    // a pipeline), so coalesce into batched appends ~0.8s after activity, but at most
    // 5 s after a burst's first line: a stage that logs a line per pair for minutes is
    // never quiet, and a tab that crashes then would lose the whole stage's record.
    // Appends must serialise — each reads the file size to seek to the end — so keep ≤1
    // in flight with a trailing re-run, like the document saver (utils/documentSaver.js),
    // but appending.
    const timer = quietTimer(() => flush(), { quietMs: 800, maxWaitMs: 5000 })
    let inFlight = false
    let again = false
    const cancelTimer = () => timer.cancel()
    function schedule() {
      if (!isPersisting()) return
      timer.poke()
    }
    // A tab put in the background may be closed or discarded without another chance:
    // write what is queued now.
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && timer.pending()) flush()
      })
    async function flush() {
      cancelTimer()
      if (inFlight) {
        again = true
        return
      }
      const pid = projects.currentProjectId
      // Not attributable to a project (pre-open boot logs): drop from the queue so
      // it can't grow unbounded, but leave the display window intact.
      if (!isPersisting() || !pid) {
        takePending()
        return
      }
      const batch = takePending()
      if (batch.length === 0) return
      inFlight = true
      try {
        await opfs.appendLog(pid, batch)
      } catch (err) {
        writeFailed(err)
      }
      inFlight = false
      if (again) {
        again = false
        flush()
      }
    }
    // A log that cannot be written to project storage: said once a session, as a line of
    // its own (which then fails to save too, silently).
    let writeWarned = false
    function writeFailed(err) {
      if (writeWarned) return
      writeWarned = true
      log(
        `Saving the log to project storage failed: ${err?.message ?? err}; export it from the console to keep it`,
        'warn',
        'System',
      )
    }
    // Every logged line schedules a flush; the queue itself lives in useLog.
    onLog(schedule)

    // A project document there but unreadable when the project opened (utils/opfs/documents.js).
    opfs.onUnreadableDocument(({ name, error, keptAs }) =>
      log(
        `Reading ${name} failed: ${error?.message ?? error}. The project opened without it; ` +
          (keptAs
            ? `the file is kept as ${name.replace(/[^/]+$/, keptAs)}`
            : 'it is left as it was and nothing is saved over it: reopen the project to load it'),
        'error',
        'Project',
      ),
    )

    // Await all queued lines onto disk — used before reading the stream (export /
    // scroll-back) so the file reflects everything currently displayed.
    async function flushNow() {
      cancelTimer()
      while (inFlight) await new Promise((r) => setTimeout(r, 20))
      const pid = projects.currentProjectId
      if (!isPersisting() || !pid) {
        takePending()
        return
      }
      const batch = takePending()
      if (batch.length === 0) return
      inFlight = true
      try {
        await opfs.appendLog(pid, batch)
      } catch (err) {
        writeFailed(err)
      }
      inFlight = false
      // A flush asked for meanwhile waited for this write: run it now, or its lines wait
      // for the next one logged.
      if (again) {
        again = false
        flush()
      }
    }

    // The complete stream for this project (export + scroll-back read from here).
    async function readAll() {
      const pid = projects.currentProjectId
      if (!pid) return []
      await flushNow()
      return (await opfs.readLog(pid)) || []
    }

    // Project-store contract: load this project's saved console.
    //
    // Seeds the display with the *tail* of the stream (last MAX_BUFFER lines),
    // placed in front of whatever restore-time messages have already accumulated
    // this open (sensors/images restore before us), so the user sees prior history
    // followed by the fresh restore activity. Unlike the old whole-array save,
    // appends are incremental, so no de-duplication is needed here.
    async function restore({ projectId }) {
      cancelTimer()
      const saved = await opfs.readLogTail(projectId, MAX_BUFFER)
      if (!Array.isArray(saved) || saved.length === 0) return
      entries.value = [...saved, ...entries.value]
      if (entries.value.length > MAX_BUFFER) entries.value = entries.value.slice(-MAX_BUFFER)
    }

    // Project-store contract: reset the console. On a plain clear (leaving a
    // project) flush any queued lines; on a purge (new project / delete) drop the
    // saved stream entirely. The lifecycle flushes the project being left BEFORE
    // switching (flushProjectWork), so lines still queued here were logged after
    // currentProjectId moved and belong to the project being opened.
    function clear(opts = {}) {
      cancelTimer()
      const pid = projects.currentProjectId
      if (opts.purge) {
        takePending()
        if (isPersisting() && pid) opfs.deleteLog(pid).catch(() => {})
      } else {
        const batch = takePending()
        if (isPersisting() && pid && batch.length) opfs.appendLog(pid, batch).catch(writeFailed)
      }
      entries.value = []
    }

    // User "Clear" button: wipe both the display and the on-disk stream for the
    // current project (distinct from the lifecycle clear() above, which preserves
    // the file when leaving a project).
    async function clearConsole() {
      cancelTimer()
      takePending()
      entries.value = []
      const pid = projects.currentProjectId
      if (isPersisting() && pid) await opfs.truncateLog(pid).catch(() => {})
    }

    return {
      // project-store contract
      clear,
      restore,
      // console-facing API
      flushNow,
      readAll,
      clearConsole,
    }
  }),
)
