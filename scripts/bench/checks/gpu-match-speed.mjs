// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// How many WebGPU match calls a second this machine's browser makes under the app's load
// shape (tests/bench/gpuMatchSpeed.js: subset-gate 800² and full 10,000² calls from a
// worker, `concurrency` in flight). Firefox answers each GPU read on a 100 ms tick, so
// there the calls in flight, not the kernel, can set the pace. Chrome runs headed with the
// bench's GPU flags (README ▸ Linux); Firefox reaches the GPU headless.
//
//   node scripts/bench/checks/gpu-match-speed.mjs [--firefox] ['{"concurrency":32}' …]
//   options: images, full, gate (keypoints), gateCalls, fullCalls, concurrency,
//   kind ('u8': stored SIFT, the default, or 'f32')
import { chromium, firefox } from 'playwright'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const port = 4193
const ff = process.argv.includes('--firefox')
const runs = process.argv
  .slice(2)
  .filter((a) => a.startsWith('{'))
  .map((a) => JSON.parse(a))
if (!runs.length) runs.push({})
const url = `http://127.0.0.1:${port}/tests/bench/gpuMatchSpeed.html`
const vite = spawn(
  process.execPath,
  [join(repo, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { cwd: repo, stdio: 'ignore' },
)
try {
  for (let t0 = Date.now(); ;) {
    try {
      if ((await fetch(url)).ok) break
    } catch {
      // not up yet: try again
    }
    if (Date.now() - t0 > 60_000) throw new Error('vite did not start')
    await new Promise((r) => setTimeout(r, 300))
  }
  const browser = ff
    ? await firefox.launch({ headless: true, firefoxUserPrefs: { 'dom.webgpu.enabled': true } })
    : await chromium.launch({
        channel: 'chrome',
        headless: false,
        args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
      })
  const page = await browser.newPage()
  await page.goto(url)
  await page.waitForFunction(() => window.checkReady === true, null, { timeout: 60_000 })
  for (const o of runs)
    console.log(JSON.stringify(o), '→', JSON.stringify(await page.evaluate((x) => window.run(x), o)))
  await browser.close()
} finally {
  vite.kill()
}
