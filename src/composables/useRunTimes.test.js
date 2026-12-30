// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { armRunTime, disarmRunTime, runTimes, startRunTime, watchRunTimes } from './useRunTimes.js'

describe('useRunTimes', () => {
  it('records a finished run that its dialog armed, and nothing else', async () => {
    const lastRun = ref(null)
    watchRunTimes(lastRun)
    const key = { step: 'dense', projectId: 'p1', n: 40, sig: 'abc' }
    armRunTime(key)
    startRunTime('dense')
    disarmRunTime('dense') // the dialog closes as its run starts
    const t0 = Date.now()
    lastRun.value = { ok: true, cancelled: false, startedAt: t0, endedAt: t0 + 90_000 }
    await nextTick()
    expect(runTimes.value.p1.steps.dense).toEqual({ seconds: 90, n: 40, sig: 'abc' })

    // A stopped run records nothing; nor does a run no dialog armed.
    armRunTime({ ...key, step: 'mesh' })
    startRunTime('mesh')
    lastRun.value = { ok: true, cancelled: true, startedAt: t0 + 1, endedAt: t0 + 5000 }
    await nextTick()
    startRunTime('dem')
    lastRun.value = { ok: true, cancelled: false, startedAt: t0 + 2, endedAt: t0 + 5000 }
    await nextTick()
    expect(Object.keys(runTimes.value.p1.steps)).toEqual(['dense'])
  })
})
