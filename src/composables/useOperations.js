// The operation registry (core/operations.js) bound to the app: list what WebSfM can
// do, check an operation against the project now, run it and wait for its result. A
// script or browser agent reaches it through `window.websfm`, the assistant through its
// proposals (dev plan: operations). The running itself is core/operationRun.js, through
// the console's environment (useConsoleEnv.js, built in App.vue), so an operation does
// exactly what its console line does and is logged the same way.
import { OPERATIONS } from '../core/operations.js'
import { checkOperation, runOperation } from '../core/operationRun.js'
import { boundConsoleEnv } from './useCommands.js'
import { readSources } from './readSources.js'
import { useLog } from './useLog.js'

const NOT_READY = 'WebSfM is still starting'

export function useOperations() {
  const { entries, onLog } = useLog()

  // Collect the lines logged from now on (each listener call follows its line's push).
  function tapLog() {
    const got = []
    const off = onLog(() => got.push(entries.value[entries.value.length - 1]))
    return () => {
      off()
      return got
    }
  }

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
      return runOperation(id, input, e, { via })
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
