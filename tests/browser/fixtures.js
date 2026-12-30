// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { availableParallelism } from 'node:os'
import { test as base, expect } from '@playwright/test'

// WebKit keeps no browser storage (OPFS) in Playwright's usual ephemeral contexts, as
// Safari keeps none in a private window, so the app could not create a project. Under
// WebKit each test gets a persistent context in its own empty profile instead: storage
// works as in a normal window, and no test sees another's. The profile sits in the
// system's temporary folder: WebKit's launcher refuses a path with a non-ASCII letter,
// which a test title (▸) puts into the test's own output folder.
export const test = base.extend({
  context: async ({ browserName, context, playwright, baseURL }, use) => {
    if (browserName !== 'webkit') return use(context)
    const profile = mkdtempSync(join(tmpdir(), 'websfm-webkit-'))
    // Playwright's WebKit on Linux can stop for good while it collects garbage beside a
    // depth map: its collector and marking threads wait for each other, no code of ours on
    // any stack. Without the concurrent collector it does not (docs/development.md).
    const env = { ...process.env, JSC_useConcurrentGC: '0' }
    const persistent = await playwright.webkit.launchPersistentContext(profile, { baseURL, env })
    try {
      await use(persistent)
    } finally {
      await persistent.close()
      rmSync(profile, { recursive: true, force: true })
    }
  },
  // Firefox and WebKit show the "In this browser" warning in the bottom-right corner, over
  // whatever a test clicks there (the image viewer's zoom readout, above the console).
  // No test is about the warning, so every page starts with it dismissed. Most tests
  // reload into the project list and pick a project from it, so the last project is
  // not opened on start unless a test turns it on (startup.spec.js).
  // With several Playwright workers, each page gets its share of the cores as its compute
  // workers (Settings ▸ Compute ▸ Compute workers), unless a test sets them: six pages of
  // eight workers each on 20 cores ran a step past its 5 s expect.
  page: async ({ page }, use, testInfo) => {
    const share =
      testInfo.config.workers > 1 ? Math.max(2, Math.floor(availableParallelism() / testInfo.config.workers)) : 0
    await page.addInitScript((share) => {
      localStorage.setItem('browserWarningDismissed', 'true')
      if (localStorage.getItem('websfm.ui.openLastProject') == null)
        localStorage.setItem('websfm.ui.openLastProject', 'false')
      if (share && localStorage.getItem('websfm.compute.workerCount') == null)
        localStorage.setItem('websfm.compute.workerCount', String(share))
    }, share)
    await use(page)
  },
})

export { expect }
