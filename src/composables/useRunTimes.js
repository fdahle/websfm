// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The time each processing step took last in each project, kept in this browser
// (core/runTimes.js says what is said with it). The open dialog's footer hint
// (RunTimeHint.vue) arms what its Run would time: the step, the project, the photos and
// a fingerprint of the settings. The dialog's Run handler (useDialogRuns.js) takes that
// up, and the run's end (usePipeline's lastRun) records its wall time, when it finished.
import { ref, watch } from 'vue'
import { recordRunTime } from '../core/runTimes.js'

const KEY = 'websfm.runTimes'

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

// { [projectId]: { at, steps: { [step]: { seconds, n, sig } } } }
export const runTimes = ref(typeof localStorage === 'undefined' ? {} : load())

let armed = null // { step, projectId, n, sig } of the dialog open now
let pending = null // the same, once its Run was clicked, with `at`

export function armRunTime(key) {
  armed = key
}
export function disarmRunTime(step) {
  if (armed?.step === step) armed = null
}

// A dialog's Run handler: time the run that starts now, if its dialog armed it.
export function startRunTime(step) {
  pending = armed?.step === step && armed.projectId ? { ...armed, at: Date.now() } : null
}

// Record the pending run's time when `lastRun` ({ ok, cancelled, startedAt, endedAt })
// says it ended. A run that failed or was stopped records nothing.
export function watchRunTimes(lastRun) {
  watch(lastRun, (r) => {
    const p = pending
    if (!p || !r || r.startedAt < p.at - 1000) return
    pending = null
    if (!r.ok || r.cancelled || !(r.endedAt > r.startedAt)) return
    const entry = { seconds: (r.endedAt - r.startedAt) / 1000, n: p.n, sig: p.sig }
    runTimes.value = recordRunTime(runTimes.value, p.projectId, p.step, entry)
    try {
      localStorage.setItem(KEY, JSON.stringify(runTimes.value))
    } catch {
      // A full storage only loses the hint.
    }
  })
}
