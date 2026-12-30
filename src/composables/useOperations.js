// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The operation registry (core/operations.js) bound to the app: list what WebSfM can
// do, check an operation against the project now, run it and wait for its result. A
// script or browser agent reaches it through `window.websfm`, the assistant through its
// proposals. The running itself is core/operationRun.js, through
// the console's environment (useConsoleEnv.js, built in App.vue), so an operation does
// exactly what its console line does and is logged the same way.
import { shallowRef } from 'vue'
import { OPERATIONS, getOperation } from '../core/operations.js'
import { checkOperation, runOperation } from '../core/operationRun.js'
import { boundConsoleEnv } from './useCommands.js'
import { readSources } from './readSources.js'
import { useLog } from './useLog.js'
import { APP_VERSION } from '../utils/appBuild.js'

const NOT_READY = 'WebSfM is still starting'

/** Who started the run or edit in progress ('script', 'assistant'), or null: the progress dialog says so. */
export const operationCaller = shallowRef(null)

/** Collect the lines logged from now on; returns stop() → those entries. */
export function tapLog() {
  const { entries, onLog } = useLog()
  const got = []
  // Each listener call follows its line's push.
  const off = onLog(() => got.push(entries.value[entries.value.length - 1]))
  return () => {
    off()
    return got
  }
}

export function useOperations() {
  // The console's environment, with what a run's result needs.
  function env() {
    const c = boundConsoleEnv()
    return c ? { ...c, tapLog, readSources: readSources() } : null
  }

  return {
    /** Every operation: id, kind, title, description, inputSchema, readOnly, destructive, needs, console. */
    list: () => OPERATIONS,
    /** Whether it can run now: null, or { reason }. */
    check(id, input = {}) {
      const e = env()
      if (!e) return { reason: NOT_READY }
      const r = checkOperation(id, input, e)
      return r.error ? { reason: r.error } : null
    },
    /** Run it and wait: core/operationRun.js runOperation's result. `via`: 'script' or 'assistant'. */
    async run(id, input = {}, { via = 'script' } = {}) {
      const e = env()
      if (!e) return { ok: false, cancelled: false, reason: NOT_READY, seconds: 0, console: null, log: [] }
      // Marked once the run passed its check: a refused call leaves alone the caller of
      // the run that holds the app.
      let started = false
      const onStart = () => {
        started = true
        operationCaller.value = via
      }
      try {
        return await runOperation(id, input, e, { via, onStart })
      } finally {
        if (started) operationCaller.value = null
      }
    },
    /** Stop the running operation, as the console's `stop` does. → false when nothing runs. */
    cancel() {
      const e = env()
      const status = e?.workflowStatus() ?? {}
      if (!status.running && !status.pause) return false
      e.stopWorkflow()
      return true
    },
  }
}

// A copy a script cannot change the registry through, and that crosses to it whole.
const copy = (x) => (x == null ? x : structuredClone(x))

/**
 * `window.websfm`: what a script or browser agent in this tab can do (Playwright's
 * page.evaluate, an extension, Claude driving a browser). Plain data in and out:
 *   websfm.version            the app's version
 *   websfm.list()             every operation (core/operations.js)
 *   websfm.check(id, input)   null, or { reason } why it cannot run now
 *   websfm.run(id, input)     run it and wait → { ok, cancelled, reason?, seconds, console, log, … }
 *   websfm.read(id, input)    a read (read_log, project_summary …) → { ok, text | reason }
 *   websfm.cancel()           stop the running operation, as the console's `stop` does
 * and, from `project` (scriptProject.js), what comes before and after the steps:
 *   websfm.newProject({ name, type, crs })   → { ok, id | reason }
 *   websfm.addPhotos(files)                  File objects → { ok, added, skipped, photos, crs }
 *   websfm.importGcps(files, { crs })        File(s) → { ok, added, gcps, crs | reason }
 *   websfm.importCalibration(file)           File → { ok, created, updated, assigned, sensors | reason }
 *   websfm.saveProject({ includeDerived })   downloads the .websfm file → { ok, fileName, bytes | reason }
 *   websfm.exportResult(kind, { format })    downloads the file → { ok, message | reason }
 * A run is logged as the line that does the same ("Script › run dense"), and the
 * progress dialog says a script started it. Set up once by App.vue.
 */
export function installScriptApi(target = window, project = {}) {
  const ops = useOperations()
  target.websfm = Object.freeze({
    version: APP_VERSION,
    list: () => copy(ops.list()),
    check: (id, input) => copy(ops.check(id, copy(input ?? {}))),
    run: async (id, input) => copy(await ops.run(id, copy(input ?? {}), { via: 'script' })),
    async read(id, input) {
      if (getOperation(id) && getOperation(id).kind !== 'read')
        return {
          ok: false,
          cancelled: false,
          reason: `${id} is not a read: use run`,
          seconds: 0,
          console: null,
          log: [],
        }
      return copy(await ops.run(id, copy(input ?? {}), { via: 'script' }))
    },
    cancel: () => ops.cancel(),
    ...project,
  })
  return target.websfm
}
